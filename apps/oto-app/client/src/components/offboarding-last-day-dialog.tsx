import type { Employee } from "@shared/schema";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatDate } from "@/lib/format-utils";

/** Today's calendar day in Bangkok, as the server compares last working days. */
const bangkokToday = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok" }).format(new Date());

/**
 * SCRUM-1091: the last working day's save asks first and says what the
 * change does — shifts after the new day removed, the employment ended now,
 * or a Left login opened again — before it is sent (with `confirmed: true`;
 * the server refuses a move of the last day without it).
 */
export function LastWorkingDayChangeDialog({ open, onOpenChange, employee, fromDay, toDay, pending, onConfirm }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: Employee;
  /** `YYYY-MM-DD` */
  fromDay: string;
  /** `YYYY-MM-DD` */
  toDay: string;
  pending: boolean;
  onConfirm: () => void;
}) {
  const today = bangkokToday();
  const leaver = String(employee.offboardingType ?? "").toLowerCase().startsWith("termin") ? "Terminated" : "Resigned";
  // A Left profile moved to a later day: the change opens the login again but
  // leaves the status as it is (SCRUM-794's edit sets only Leaving), so the
  // line says exactly that and promises no return to work.
  const statusWord = employee.status === "terminated" ? "Terminated" : employee.status === "resigned" ? "Resigned" : leaver;
  const lines = [
    `Shifts after ${formatDate(toDay)} are removed (single shifts they are invited to stay).`,
    ...(toDay <= today && employee.status === "active"
      ? [`The employment ends now: ${leaver}. From tomorrow the login opens My pay only and the face no longer clocks in.`]
      : []),
    ...(toDay >= today && employee.employmentState === "LEFT"
      ? [employee.userId
        ? `The login opens the whole app again until ${formatDate(toDay)}; the status stays ${statusWord}.`
        : `The status stays ${statusWord}.`]
      : []),
  ];
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!pending) onOpenChange(next); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Change the last working day?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>From {formatDate(fromDay)} to {formatDate(toDay)}.</p>
              <ul className="list-disc space-y-1 pl-5" data-testid="list-last-day-change">
                {lines.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending} data-testid="button-keep-last-working-day">Keep {formatDate(fromDay)}</AlertDialogCancel>
          <Button type="button" disabled={pending} onClick={onConfirm} data-testid="button-confirm-last-working-day">
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Change last day
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
