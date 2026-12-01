import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Employee, Branch, Template, templateTypeLabels, templateTypeColors, TemplateType, templateTypes, EmployeeAsset, offboardingReasons, offboardingReasonLabels } from "@shared/schema";
import { roleCanPerformAction } from "@shared/permissions";

const getSafeType = (type: string | null | undefined): TemplateType => {
  return (type && templateTypes.includes(type as TemplateType) ? type : "employment") as TemplateType;
};
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogBody,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2, UserX, FileSignature, AlertTriangle, Copy, Check, ExternalLink, Package } from "lucide-react";
import { formatDate } from "@/lib/format-utils";

// The form's words for each reason, now kept in shared/schema.ts so the
// employee's Offboarding panel shows the same ones (S2-17b round 6).
const offboardingReasonCodes = offboardingReasons.map((value) => ({ value, label: offboardingReasonLabels[value] }));

const DAY_MS = 86_400_000;
/** Today's calendar day in Bangkok, as the server compares last working days. */
const bangkokToday = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok" }).format(new Date());
const dayAfter = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const dayOf = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString().slice(0, 10) : null);

const offboardingSchema = z.object({
  offboardingType: z.enum(["resignation", "termination"]),
  reasonCode: z.string().min(1, "Reason is required"),
  reasonText: z.string().optional(),
  noticeDate: z.string().optional(),
  lastWorkingDay: z.string().min(1, "Last working day is required"),
  leavePublicHolidaysDays: z.number().min(0).optional(),
  leaveAnnualDays: z.number().min(0).optional(),
  leaveOtherDays: z.number().min(0).optional(),
  leaveOtherLabel: z.string().optional(),
  notes: z.string().optional(),
  generateLetter: z.boolean().default(true),
  templateId: z.string().optional(),
});

type OffboardingFormData = z.infer<typeof offboardingSchema>;

/** The letter to make, fixed when it is asked for: never read from the form afterwards. */
interface LetterChoice {
  letterType: "resignation" | "termination";
  templateId?: string;
}

/** What one press of Confirm offboarding sends and then does, captured at the press. */
interface ConfirmPress {
  details: Omit<OffboardingFormData, "generateLetter" | "templateId">;
  /** The letter to make after the confirm, or null for "No letter now". */
  letter: LetterChoice | null;
  actionId: string | null;
}

interface OffboardingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: Employee;
  onSuccess?: () => void;
  /**
   * The offboarding is already recorded: open straight at the letter step for
   * that departure (the profile's "Generate Letter"), never at the details
   * step, whose confirm would try to record a second offboarding.
   */
  letterFor?: "resignation" | "termination";
}

type Step = "details" | "letter" | "review" | "complete";

/**
 * SCRUM-1091: Offboard writes nothing until it is confirmed. Three steps —
 * Details, Letter, Check and confirm — then Done. Opening, reading or filling
 * them changes nothing; "Confirm offboarding", behind a tick box, is the one
 * write. Closing with anything filled in asks before discarding it; while the
 * confirm (or its letter) is on its way the dialog cannot be closed or stepped
 * back, and the letter made after it is the one chosen at the press.
 */
export function OffboardingModal({ open, onOpenChange, employee, onSuccess, letterFor }: OffboardingModalProps) {
  const { toast } = useToast();
  const { user } = useAuth();
  const canTerminate = roleCanPerformAction(user?.role, "hr.terminate_employee", "hr");
  const firstStep: Step = letterFor ? "letter" : "details";
  const [step, setStep] = useState<Step>(firstStep);
  const [signingLink, setSigningLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [checked, setChecked] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [letterProblem, setLetterProblem] = useState<string | null>(null);
  /** The confirm has been recorded (the letter may still be on its way): nothing is "not started" any more. */
  const [confirmedDone, setConfirmedDone] = useState(false);
  /** One id per confirmation, kept for its retries: a lost reply and a retry start one offboarding. */
  const actionId = useRef<string | null>(null);
  /** Set on the first press, before React re-renders: a second press of the same click sends nothing. */
  const confirming = useRef(false);
  /**
   * A write is on its way (the confirm, or the letter after it): the dialog
   * cannot be closed or stepped back until it answers, so nothing is reset
   * under it and "Nothing has been saved" is never said while it may save.
   * Set with the press, before React re-renders.
   */
  const sending = useRef(false);

  const { data: branch } = useQuery<Branch>({
    queryKey: ["/api/branches", employee.branchId],
    enabled: !!employee.branchId,
  });

  const { data: templates } = useQuery<Template[]>({
    queryKey: ["/api/templates"],
  });

  const { data: assets } = useQuery<EmployeeAsset[]>({
    queryKey: ["/api/employees", employee.id, "assets"],
  });

  const unreturnedAssets = assets?.filter(a => a.returnRequired && !a.returnedAt) || [];

  const form = useForm<OffboardingFormData>({
    resolver: zodResolver(offboardingSchema),
    defaultValues: {
      offboardingType: letterFor ?? "resignation",
      reasonCode: "",
      reasonText: "",
      noticeDate: new Date().toISOString().split('T')[0],
      lastWorkingDay: "",
      leavePublicHolidaysDays: 0,
      leaveAnnualDays: 0,
      leaveOtherDays: 0,
      leaveOtherLabel: "",
      notes: "",
      generateLetter: true,
      templateId: "",
    },
  });

  const offboardingType = form.watch("offboardingType");
  const generateLetter = form.watch("generateLetter");
  const typeWord = offboardingType === "resignation" ? "Resignation" : "Termination";
  const leaverWord = offboardingType === "resignation" ? "Resigned" : "Terminated";

  const reset = () => {
    form.reset();
    setStep(firstStep);
    setSigningLink(null);
    setCopied(false);
    setChecked(false);
    setLetterProblem(null);
    setConfirmedDone(false);
    actionId.current = null;
    confirming.current = false;
    sending.current = false;
  };

  const close = () => {
    const done = step === "complete" || confirmedDone;
    reset();
    onOpenChange(false);
    if (done) onSuccess?.();
  };

  const createLetterMutation = useMutation({
    // The letter's type and template come with the call, as chosen when it was
    // asked for; the form is never read again here.
    mutationFn: async (letter: LetterChoice) => {
      const res = await apiRequest("POST", `/api/employees/${employee.id}/letters`, {
        letterType: letter.letterType,
        templateId: letter.templateId || undefined,
      });
      return await res.json();
    },
    onSettled: () => {
      sending.current = false;
    },
    onSuccess: (letter) => {
      queryClient.invalidateQueries({ queryKey: ["/api/employees", employee.id, "letters"] });
      const link = `${window.location.origin}/letter-sign/${letter.signingToken}`;
      setSigningLink(link);
      setStep("complete");
      toast({
        title: "Letter created",
        description: "Signing link has been generated.",
      });
    },
    onError: (error: Error) => {
      if (letterFor) {
        toast({ title: "Error", description: error.message, variant: "destructive" });
        return;
      }
      // The offboarding is confirmed already; the letter is made from the profile.
      setLetterProblem(error.message);
      setStep("complete");
    },
  });

  const confirmOffboardingMutation = useMutation({
    mutationFn: async (press: ConfirmPress) => {
      const res = await apiRequest("POST", `/api/employees/${employee.id}/offboarding`, {
        ...press.details,
        confirmed: true,
        actionId: press.actionId ?? undefined,
      });
      return await res.json();
    },
    // Everything after the answer comes from the press, never from the form.
    onSuccess: (_offboarding, press) => {
      setConfirmedDone(true);
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees", employee.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/employees", employee.id, "offboarding"] });
      queryClient.invalidateQueries({ queryKey: ["/api/activity"] });
      if (press.letter) {
        createLetterMutation.mutate(press.letter);
      } else {
        sending.current = false;
        setStep("complete");
      }
    },
    onError: (error: Error) => {
      // The same action id is kept, so pressing again cannot start a second one.
      confirming.current = false;
      sending.current = false;
      toast({
        title: "Not confirmed",
        description: error.message,
        variant: "destructive",
      });
    },
  });
  const confirmOffboarding = () => {
    if (confirming.current) return;
    confirming.current = true;
    sending.current = true;
    // What is confirmed is what step 3 shows at the press: the details, and the letter chosen.
    const { generateLetter: wantLetter, templateId: chosenTemplateId, ...details } = form.getValues();
    confirmOffboardingMutation.mutate({
      details,
      letter: wantLetter ? { letterType: details.offboardingType, templateId: chosenTemplateId || undefined } : null,
      actionId: actionId.current,
    });
  };
  /** The profile's Generate Letter (the offboarding is already recorded). */
  const generateLetterNow = () => {
    if (sending.current) return;
    sending.current = true;
    createLetterMutation.mutate({ letterType: offboardingType, templateId: form.getValues("templateId") || undefined });
  };

  /** The confirm or its letter is on its way. */
  const isSending = () => sending.current || confirmOffboardingMutation.isPending || createLetterMutation.isPending;
  const busy = confirmOffboardingMutation.isPending || createLetterMutation.isPending;

  /** Closing (Cancel, X, Escape, a click outside): asks first when there is something to lose. */
  const requestClose = () => {
    // While the confirm or its letter is on its way, closing waits for the answer.
    if (isSending()) return;
    if (!letterFor && !confirmedDone && step !== "complete" && (form.formState.isDirty || step !== "details")) {
      setDiscardOpen(true);
      return;
    }
    close();
  };

  const toLetter = () => setStep("letter");
  const toReview = () => {
    if (!actionId.current) actionId.current = crypto.randomUUID();
    setChecked(false);
    setStep("review");
  };

  const handleCopyLink = () => {
    if (signingLink) {
      navigator.clipboard.writeText(signingLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast({
        title: "Link copied",
        description: "Signing link has been copied to clipboard.",
      });
    }
  };

  const filteredTemplates = templates?.filter(t => {
    // Only show active templates with matching type
    if (t.status !== "active") return false;
    const type = t.templateType || "employment";
    if (offboardingType === "resignation") return type === "resignation";
    if (offboardingType === "termination") return type === "termination";
    return false;
  });
  const templateId = form.watch("templateId");
  const chosenTemplate = filteredTemplates?.find((t) => t.id === templateId);

  // ── What Confirm offboarding will do (step 3) ──────────────────────────────
  const values = form.watch();
  const today = bangkokToday();
  const lastDay = values.lastWorkingDay ? values.lastWorkingDay.slice(0, 10) : "";
  const timing: "future" | "today" | "past" = !lastDay || lastDay > today ? "future" : lastDay === today ? "today" : "past";
  const lastDayWords = lastDay ? formatDate(lastDay) : "—";
  const nextDayWords = lastDay ? formatDate(dayAfter(lastDay)) : "—";
  const inDays = lastDay ? daysBetween(today, lastDay) : 0;
  const reasonLabel = offboardingReasonLabels[values.reasonCode as keyof typeof offboardingReasonLabels] ?? values.reasonCode;
  const startDay = dayOf(employee.startDate);
  const leave = [values.leavePublicHolidaysDays ?? 0, values.leaveAnnualDays ?? 0, values.leaveOtherDays ?? 0];
  const summary: Array<{ label: string; value: string; testId: string }> = [
    { label: "Employee", value: `${employee.fullName} · ${branch?.name || "No branch"}`, testId: "employee" },
    { label: "Type", value: typeWord, testId: "type" },
    { label: "Reason", value: values.reasonText ? `${reasonLabel}. Details: ${values.reasonText}` : reasonLabel, testId: "reason" },
    { label: "Notice date", value: values.noticeDate ? formatDate(values.noticeDate) : "Not set", testId: "notice-date" },
    {
      label: "Last working day",
      value: timing === "future" ? `${lastDayWords} (in ${inDays} day${inDays === 1 ? "" : "s"})`
        : timing === "today" ? `${lastDayWords} (today)` : `${lastDayWords} (already passed)`,
      testId: "last-working-day",
    },
    {
      label: "Status",
      value: timing === "future"
        ? `Shows as Leaving from now. Works as usual until ${lastDayWords}. From ${nextDayWords}: ${leaverWord}.`
        : timing === "today"
          ? `Becomes ${leaverWord} now and works until the end of today.`
          : `The employment ends now: ${leaverWord}, shown as Left.`,
      testId: "status",
    },
    {
      label: "Login and face",
      value: !employee.userId
        ? "No login."
        : timing === "past"
          ? "From now, the login opens My pay only and the face no longer clocks in."
          : `Kept and working until ${lastDayWords}. From ${nextDayWords}, the login opens My pay only and the face no longer clocks in.`,
      testId: "login",
    },
    {
      label: "Shifts after the last day",
      value: timing === "past"
        ? "Flagged on Attention to reassign or remove."
        : `Flagged on Attention now, and removed the night after ${lastDayWords} (single shifts they are invited to stay).`,
      testId: "shifts",
    },
    {
      label: "Company property",
      value: unreturnedAssets.length > 0
        ? `${unreturnedAssets.length} item${unreturnedAssets.length === 1 ? "" : "s"} to return by ${lastDayWords}`
        : "Nothing to return.",
      testId: "property",
    },
    ...(leave.some((d) => d > 0) ? [{
      label: "Leave balances",
      value: `Public holidays ${leave[0]} · Annual ${leave[1]} · Other ${leave[2]}`,
      testId: "leave",
    }] : []),
    {
      label: "Letter",
      value: generateLetter
        ? `A ${offboardingType} letter with a signing link (${chosenTemplate?.name ?? "basic letter"}).`
        : "No letter now.",
      testId: "letter",
    },
  ];
  const warnings = [
    ...(timing === "past" ? ["The last working day has already passed."] : []),
    // Allowed (a notice can follow the last day worked, as for absence); said so it is not a typo.
    ...(values.noticeDate && lastDay && values.noticeDate.slice(0, 10) > lastDay ? ["The notice date is after the last working day."] : []),
    ...(startDay && lastDay && lastDay < startDay ? [`The last working day is before the start date (${formatDate(startDay)}).`] : []),
  ];

  const title = step === "complete"
    ? (letterFor ? "Letter made" : "Offboarding confirmed")
    : step === "review" ? "Check and confirm" : letterFor ? "Generate Letter" : "Offboard Employee";

  return (
    <>
    <Dialog open={open} onOpenChange={(next) => { if (!next) requestClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserX className="h-5 w-5" />
            {title}
          </DialogTitle>
          <DialogDescription>
            {step === "details" && `Record ${employee.fullName}'s departure. Step 1 of 3.`}
            {step === "letter" && !letterFor && `Choose the letter. Step 2 of 3.`}
            {step === "letter" && letterFor && `This makes a ${offboardingType} letter for ${employee.fullName} with a signing link to send them.`}
            {step === "review" && `Step 3 of 3. This is what happens when you confirm.`}
            {step === "complete" && !letterFor && (timing === "past"
              ? `${employee.fullName}'s employment has ended. Last working day: ${lastDayWords}.`
              : `${employee.fullName} now shows as Leaving. Last working day: ${lastDayWords}.`)}
            {step === "complete" && letterFor && `The ${offboardingType} letter is ready to sign.`}
          </DialogDescription>
          {!letterFor && !confirmedDone && step !== "complete" && (
            <div className="flex items-center gap-2 pt-1 text-sm text-muted-foreground" data-testid="offboarding-not-started">
              <Badge variant="secondary">Not started</Badge>
              <span>Nothing changes until you press Confirm offboarding.</span>
            </div>
          )}
        </DialogHeader>

        {step === "details" && (
          <Form {...form}>
            {/* Its submit is Next: Enter moves on after the checks and never writes. */}
            <form onSubmit={form.handleSubmit(toLetter)} className="flex min-h-0 flex-1 flex-col gap-4">
              <DialogBody className="space-y-4">
              <FormField
                control={form.control}
                name="offboardingType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Type</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger data-testid="select-offboarding-type">
                          <SelectValue placeholder="Select type" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="resignation">Resignation</SelectItem>
                        <SelectItem value="termination" disabled={!canTerminate} data-testid="option-termination">
                          {canTerminate ? "Termination" : "Termination (needs an admin)"}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="reasonCode"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Reason</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger data-testid="select-reason-code">
                          <SelectValue placeholder="Select reason" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {offboardingReasonCodes.map(reason => (
                          <SelectItem key={reason.value} value={reason.value}>
                            {reason.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="reasonText"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Additional Details</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Enter any additional details about the departure..."
                        data-testid="input-reason-text"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="noticeDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Notice Date</FormLabel>
                      <FormControl>
                        <DatePicker
                          value={field.value || ""}
                          onChange={field.onChange}
                          data-testid="input-notice-date"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="lastWorkingDay"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Last Working Day *</FormLabel>
                      <FormControl>
                        <DatePicker
                          value={field.value || ""}
                          onChange={field.onChange}
                          data-testid="input-last-working-day"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="space-y-3 pt-2">
                <p className="text-sm font-medium">Leave Balances (days)</p>
                <div className="grid grid-cols-3 gap-3">
                  <FormField
                    control={form.control}
                    name="leavePublicHolidaysDays"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Public Holidays</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min="0"
                            step="0.5"
                            data-testid="input-leave-public-holidays"
                            {...field}
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="leaveAnnualDays"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Annual Leave</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min="0"
                            step="0.5"
                            data-testid="input-leave-annual"
                            {...field}
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="leaveOtherDays"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Other</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            min="0"
                            step="0.5"
                            data-testid="input-leave-other"
                            {...field}
                            onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Internal Notes</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Notes for HR reference (not included in letter)..."
                        data-testid="input-notes"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>These notes are for internal reference only.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              </DialogBody>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={requestClose} data-testid="button-cancel-offboarding-dialog">
                  Cancel
                </Button>
                <Button type="submit" data-testid="button-offboarding-next">
                  Next
                </Button>
              </DialogFooter>
            </form>
          </Form>
        )}

        {step === "letter" && (
          <div className="flex min-h-0 flex-1 flex-col gap-4">
            <DialogBody className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <FileSignature className="h-4 w-4" />
                  {typeWord} Letter
                </CardTitle>
                <CardDescription>
                  {letterFor ? "A letter for the employee to sign electronically." : "Choose now; nothing is made until you confirm."}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {!letterFor && (
                  <RadioGroup
                    value={generateLetter ? "make" : "none"}
                    onValueChange={(value) => form.setValue("generateLetter", value === "make", { shouldDirty: true })}
                    className="space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="make" id="offboarding-letter-make" data-testid="radio-letter-make" />
                      <Label htmlFor="offboarding-letter-make">Make a {offboardingType} letter to sign</Label>
                    </div>
                    <div className="flex items-start gap-2">
                      <RadioGroupItem value="none" id="offboarding-letter-none" data-testid="radio-letter-none" className="mt-0.5" />
                      <div>
                        <Label htmlFor="offboarding-letter-none">No letter now</Label>
                        <p className="text-xs text-muted-foreground">You can make one later from the Offboarding section.</p>
                      </div>
                    </div>
                  </RadioGroup>
                )}
                {(letterFor || generateLetter) && (filteredTemplates && filteredTemplates.length > 0 ? (
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Select Template</label>
                    <Select
                      value={form.watch("templateId") || ""}
                      onValueChange={(value) => form.setValue("templateId", value)}
                    >
                      <SelectTrigger data-testid="select-letter-template">
                        <SelectValue placeholder="Choose a template" />
                      </SelectTrigger>
                      <SelectContent>
                        {filteredTemplates.map(template => {
                          const safeType = getSafeType(template.templateType);
                          return (
                            <SelectItem key={template.id} value={template.id}>
                              <div className="flex items-center gap-2">
                                <Badge className={`${templateTypeColors[safeType]} text-xs`}>
                                  {templateTypeLabels[safeType]}
                                </Badge>
                                <span>{template.name}</span>
                              </div>
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                  <div className="rounded-md bg-muted p-3 text-sm">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 mt-0.5 text-amber-500 shrink-0" />
                      <div>
                        <p className="font-medium">No templates available</p>
                        <p className="text-muted-foreground mt-1">
                          No {offboardingType} letter templates have been created yet.
                          A basic letter will be generated.
                        </p>
                      </div>
                    </div>
                  </div>
                ))}

                {letterFor && (
                  <div className="rounded-md border p-3 space-y-2">
                    <p className="text-sm font-medium">Employee Details</p>
                    <div className="grid grid-cols-2 gap-2 text-sm text-muted-foreground">
                      <div>Name: <span className="text-foreground">{employee.fullName}</span></div>
                      <div>Branch: <span className="text-foreground">{branch?.name || "N/A"}</span></div>
                      <div>Type: <span className="text-foreground capitalize">{offboardingType}</span></div>
                      <div>Last Day: <span className="text-foreground">{formatDate(employee.lastWorkingDay)}</span></div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            </DialogBody>

            <DialogFooter>
              {letterFor ? (
                <>
                  <Button type="button" variant="outline" disabled={busy} onClick={requestClose}>
                    Cancel
                  </Button>
                  <Button
                    onClick={generateLetterNow}
                    disabled={busy}
                    data-testid="button-generate-letter"
                  >
                    {createLetterMutation.isPending && (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    )}
                    Generate Letter
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" variant="outline" onClick={() => setStep("details")} data-testid="button-offboarding-letter-back">
                    Back
                  </Button>
                  <Button type="button" onClick={toReview} data-testid="button-offboarding-letter-next">
                    Next
                  </Button>
                </>
              )}
            </DialogFooter>
          </div>
        )}

        {step === "review" && (
          <div className="flex min-h-0 flex-1 flex-col gap-4">
            <DialogBody className="space-y-4">
              <dl className="divide-y rounded-md border text-sm" data-testid="offboarding-summary">
                {summary.map((line) => (
                  <div key={line.testId} className="grid grid-cols-3 gap-2 p-2" data-testid={`summary-${line.testId}`}>
                    <dt className="text-muted-foreground">{line.label}</dt>
                    <dd className="col-span-2">{line.value}</dd>
                  </div>
                ))}
              </dl>
              {warnings.length > 0 && (
                <div
                  className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                  data-testid="offboarding-warnings"
                >
                  {warnings.map((w) => (
                    <p key={w} className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{w}</span>
                    </p>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2">
                <Checkbox
                  id="offboarding-checked"
                  checked={checked}
                  disabled={confirmedDone || busy}
                  onCheckedChange={(value) => setChecked(value === true)}
                  data-testid="checkbox-offboarding-checked"
                />
                <Label htmlFor="offboarding-checked">I have checked these details.</Label>
              </div>
            </DialogBody>
            <DialogFooter>
              {/* Held while the confirm is on its way: the letter choice cannot change under it. */}
              <Button
                type="button"
                variant="outline"
                disabled={confirmedDone || busy}
                onClick={() => { if (!isSending()) setStep("letter"); }}
                data-testid="button-offboarding-review-back"
              >
                Back
              </Button>
              {/* A plain button outside any form: Enter can never press it. */}
              <Button
                type="button"
                variant="destructive"
                disabled={!checked || busy}
                onClick={confirmOffboarding}
                data-testid="button-confirm-offboarding"
              >
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Confirm offboarding
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === "complete" && (
          <div className="flex min-h-0 flex-1 flex-col gap-4">
            <DialogBody className="space-y-4">
            <div className="rounded-md bg-muted/50 p-4 text-center space-y-2">
              <Badge variant="default" className="bg-green-600" data-testid="badge-offboarding-confirmed">
                <Check className="h-3 w-3 mr-1" />
                {letterFor ? "Signing link ready" : "Confirmed"}
              </Badge>
            </div>

            {letterProblem && (
              <div
                className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
                data-testid="text-letter-not-made"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>The letter was not made: {letterProblem}. Make it from the Offboarding section.</p>
              </div>
            )}

            {!letterFor && unreturnedAssets.length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Package className="h-4 w-4" />
                    Company Property to Return ({unreturnedAssets.length})
                  </CardTitle>
                  <CardDescription>
                    The following items need to be returned by the employee's last working day.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {unreturnedAssets.map(asset => (
                      <div
                        key={asset.id}
                        className="flex items-center justify-between gap-2 p-2 rounded-md bg-muted/50"
                        data-testid={`offboard-asset-${asset.id}`}
                      >
                        <div className="flex items-center gap-2">
                          <Package className="h-4 w-4 text-muted-foreground" />
                          <span className="text-sm">{asset.assetNameSnapshot}</span>
                          {asset.serialNumber && (
                            <span className="text-xs text-muted-foreground">(SN: {asset.serialNumber})</span>
                          )}
                        </div>
                        <Badge variant="outline" className="text-amber-600 border-amber-500/50">
                          Pending
                        </Badge>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground mt-3">
                    You can mark items as returned from the employee's profile page.
                  </p>
                </CardContent>
              </Card>
            )}

            {signingLink && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Signing Link</CardTitle>
                  <CardDescription>
                    Share this link with the employee to sign their letter.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Input
                      readOnly
                      value={signingLink}
                      className="text-sm"
                      data-testid="input-signing-link"
                    />
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={handleCopyLink}
                      data-testid="button-copy-link"
                    >
                      {copied ? (
                        <Check className="h-4 w-4 text-green-600" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => window.open(signingLink, "_blank")}
                      data-testid="button-open-link"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    This link allows the employee to view and sign their {offboardingType} letter.
                  </p>
                </CardContent>
              </Card>
            )}

            </DialogBody>

            <DialogFooter>
              <Button onClick={close} data-testid="button-done">
                Done
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>

    <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Discard this offboarding?</AlertDialogTitle>
          <AlertDialogDescription>
            Nothing has been saved. {employee.fullName}'s profile is unchanged.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="button-keep-editing-offboarding">Keep editing</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => { setDiscardOpen(false); close(); }}
            data-testid="button-discard-offboarding"
          >
            Discard
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
