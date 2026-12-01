import type { Employee } from "@shared/schema";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format-utils";

/**
 * SCRUM-1091: the Status in a profile's Offboarding section. While the person
 * works out their notice (Leaving, the status still active) it reads
 * "Leaving · Resignation on <last day>", as the header and the confirm's
 * summary say; "Resigned" or "Terminated" shows only once the status really
 * is that.
 */
export function OffboardingStatusBadge({ employee, isResigning }: {
  employee: Pick<Employee, "status" | "employmentState" | "lastWorkingDay">;
  isResigning: boolean;
}) {
  if (employee.status === "active" && employee.employmentState === "LEAVING") {
    return (
      <Badge variant="secondary" className="bg-amber-500" data-testid="text-offboarding-status">
        Leaving · {isResigning ? "Resignation" : "Termination"} on {formatDate(employee.lastWorkingDay)}
      </Badge>
    );
  }
  return (
    <Badge
      variant="secondary"
      className={isResigning ? "bg-amber-600" : "bg-red-600"}
      data-testid="text-offboarding-status"
    >
      {isResigning ? "Resigned" : "Terminated"}
    </Badge>
  );
}
