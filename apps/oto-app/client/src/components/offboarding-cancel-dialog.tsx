import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, Loader2, RotateCcw } from "lucide-react";
import {
  CANCEL_OFFBOARDING_TOO_OLD,
  CANCEL_OFFBOARDING_WITHIN_DAYS,
  type Employee,
  type EmployeeAsset,
  type EmployeeLetter,
  type EmployeeOffboarding,
} from "@shared/schema";
import { roleCanPerformAction } from "@shared/permissions";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PLATFORM_ROLES_WITHDRAWN, usePlannedEmployment } from "@/components/employee-onboard-again-actions";

interface CancelAnswer {
  cancelled: true;
  status: string;
  employmentState: string;
  loginLifted: boolean;
  platformRolesTakenBack: boolean;
  shiftsNotRestored: boolean;
  payrollExitRecorded: boolean;
}

export const PAYROLL_EXIT_STAYS = "Payroll's Month end still lists an exit for them; payroll corrects it there.";

const DAY_MS = 86_400_000;
const bangkokDayOf = (value: Date | string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok" }).format(new Date(value));
const daysFrom = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/**
 * Whether an offboarding is too old to cancel here: recorded, or its last
 * working day passed, more than CANCEL_OFFBOARDING_WITHIN_DAYS days ago (the
 * server's own rule; it refuses in the same words).
 */
export function offboardingTooOldToCancel(offboarding: Pick<EmployeeOffboarding, "createdAt" | "lastWorkingDay">, now = new Date()): boolean {
  const today = bangkokDayOf(now);
  const recordedOn = offboarding.createdAt ? bangkokDayOf(offboarding.createdAt) : today;
  const lastDay = offboarding.lastWorkingDay ? new Date(offboarding.lastWorkingDay).toISOString().slice(0, 10) : today;
  return daysFrom(recordedOn, today) > CANCEL_OFFBOARDING_WITHIN_DAYS || daysFrom(lastDay, today) > CANCEL_OFFBOARDING_WITHIN_DAYS;
}

/**
 * SCRUM-1091: "Cancel offboarding (started by mistake)", at the foot of the
 * profile's Offboarding section. For managers who may edit the offboarding
 * (a termination needs hr.terminate_employee, as editing one does). The
 * dialog says what goes back and what does not; the server puts the profile
 * back as it was before the offboarding was confirmed and logs it.
 */
export function CancelOffboardingAction({ employee }: { employee: Employee }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const isManager = !!user && user.role !== "staff";
  const { data: offboarding } = useQuery<EmployeeOffboarding | null>({
    queryKey: ["/api/employees", employee.id, "offboarding"],
    enabled: isManager,
  });
  const planned = usePlannedEmployment(employee, isManager);
  const { data: letters } = useQuery<EmployeeLetter[]>({
    queryKey: ["/api/employees", employee.id, "letters"],
    enabled: isManager,
  });
  const { data: assets } = useQuery<EmployeeAsset[]>({
    queryKey: ["/api/employees", employee.id, "assets"],
    enabled: isManager,
  });
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("Started by mistake");
  /** One id per cancel, kept for its retries. */
  const actionId = useRef<string | null>(null);

  const isTermination = String(offboarding?.offboardingType ?? "").toLowerCase().startsWith("termin");
  const allowed = isManager && (!isTermination || roleCanPerformAction(user?.role, "hr.terminate_employee", "hr"));
  const typeWord = isTermination ? "termination" : "resignation";

  const cancel = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/employees/${employee.id}/offboarding/cancel`, {
        confirmed: true,
        offboardingId: offboarding!.id,
        reason: reason.trim(),
        actionId: actionId.current ?? undefined,
      });
      return res.json() as Promise<CancelAnswer>;
    },
    onSuccess: (answer) => {
      setOpen(false);
      actionId.current = null;
      for (const key of [
        ["/api/employees"],
        ["/api/employees", employee.id],
        ["/api/employees", employee.id, "offboarding"],
        ["/api/employees", employee.id, "letters"],
        ["/api/employees", employee.id, "assets"],
        ["/api/employees", employee.id, "changes"],
        ["/api/activity"],
      ]) queryClient.invalidateQueries({ queryKey: key });
      const extra = [
        answer.platformRolesTakenBack ? PLATFORM_ROLES_WITHDRAWN : "",
        answer.payrollExitRecorded ? PAYROLL_EXIT_STAYS : "",
        answer.shiftsNotRestored ? "Shifts removed after the last working day are not brought back; add them again on the rota." : "",
      ].filter(Boolean).join(" ");
      toast({ title: "Offboarding cancelled", description: `${employee.fullName} is active again.${extra ? ` ${extra}` : ""}` });
    },
    onError: (error: Error) => {
      toast({ title: "Not cancelled", description: error.message, variant: "destructive" });
    },
  });

  if (!allowed || !offboarding) return null;
  if (offboardingTooOldToCancel(offboarding)) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="text-cancel-offboarding-too-old">
        {CANCEL_OFFBOARDING_TOO_OLD}
      </p>
    );
  }
  const plannedEmployment = !!planned.data?.engagement;
  const unsignedLetter = (letters ?? []).some((l) =>
    (l.letterType === "resignation" || l.letterType === "termination") && l.offboardingId === offboarding.id && l.status !== "signed");
  const propertyDue = (assets ?? []).some((a) => a.returnRequired && !a.returnedAt && !!a.expectedReturnBy);
  const ended = employee.employmentState === "LEFT";
  const lines = [
    "Status back to Active; the last working day, reason and notice date are cleared.",
    ...(unsignedLetter ? [`The unsigned ${typeWord} letter is withdrawn; its signing link stops working.`] : []),
    ...(propertyDue ? ["Company property return dates are set back."] : []),
    ...(ended && employee.userId ? ["The login opens the whole app again."] : []),
    "The offboarding checklist and its Attention alerts are removed.",
    "The activity log keeps a record of the offboarding and of this cancellation.",
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3" data-testid="cancel-offboarding-area">
      <div className="text-sm">
        <p className="font-medium">Started by mistake?</p>
        {plannedEmployment && (
          <p className="text-muted-foreground" data-testid="text-cancel-offboarding-planned">
            Cancel the planned Onboard Again employment first.
          </p>
        )}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={plannedEmployment}
        onClick={() => {
          if (!actionId.current) actionId.current = crypto.randomUUID();
          setReason("Started by mistake");
          setOpen(true);
        }}
        data-testid="button-cancel-offboarding"
      >
        <RotateCcw className="mr-2 h-4 w-4" />
        Cancel offboarding
      </Button>

      <AlertDialog open={open} onOpenChange={(next) => { if (!cancel.isPending) setOpen(next); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this offboarding?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>Use this when it was started by mistake. {employee.fullName}'s profile goes back to how it was before:</p>
                <ul className="list-disc space-y-1 pl-5" data-testid="list-cancel-offboarding">
                  {lines.map((line) => <li key={line}>{line}</li>)}
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {ended && (
            <div
              className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
              data-testid="text-cancel-offboarding-shifts"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>Shifts removed after the last working day are not brought back; add them again on the rota.</p>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="cancel-offboarding-reason">Why?</Label>
            <Input
              id="cancel-offboarding-reason"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              data-testid="input-cancel-offboarding-reason"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancel.isPending} data-testid="button-keep-offboarding">Keep offboarding</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={!reason.trim() || cancel.isPending}
              onClick={() => cancel.mutate()}
              data-testid="button-confirm-cancel-offboarding"
            >
              {cancel.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Cancel offboarding
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
