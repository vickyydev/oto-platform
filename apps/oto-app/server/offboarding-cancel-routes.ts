import type { Express, Request } from "express";
import { z } from "zod";
import type { Employee } from "@shared/schema";
import { roleCanPerformAction } from "@shared/permissions";
import { db } from "./db";
import { requireAuth } from "./auth";
import { canUserAccessBranch, requireManager } from "./auth-middleware";
import { cancelOffboardingWithin, type CancelOutcome } from "./lib/offboardingCancel";

/**
 * SCRUM-1091: POST /api/employees/:employeeId/offboarding/cancel — "Cancel
 * offboarding (started by mistake)". The profile goes back to how it was
 * before the offboarding was confirmed (lib/offboardingCancel.ts); the
 * activity log keeps the record of both.
 *
 * Who: a manager who may edit the offboarding — in the caller's park group
 * and branch reach (another park group's employee is not found), and for a
 * termination the hr.terminate_employee right, as editing one needs. Like
 * SCRUM-794's doors it sits outside the 49 employee doors of the census and
 * proves its own park-group fence (tests/offboarding-confirm.check.ts).
 */

export interface OffboardingCancelDependencies {
  employeeOfParkGroup: (req: Request, employeeId: string) => Promise<Employee | undefined>;
  managedUserTenant: (userId: string) => Promise<string | undefined>;
  /** After a commit that changed an employee: the attention engine's trigger. */
  committed: (employeeId: string) => void;
}

const cancelBody = z.object({
  confirmed: z.boolean().optional(),
  offboardingId: z.string().min(1, "Reload the profile: the offboarding to cancel is missing"),
  reason: z.string().trim().min(1, "Say why the offboarding is cancelled").max(500, "Keep the reason under 500 characters"),
  actionId: z.string().uuid().optional(),
});

export function registerOffboardingCancelRoutes(app: Express, deps: OffboardingCancelDependencies) {
  app.post("/api/employees/:employeeId/offboarding/cancel", requireAuth, requireManager, async (req, res, next) => {
    try {
      const parsed = cancelBody.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Validation failed", errors: parsed.error.errors });
      }
      const body = parsed.data;
      if (body.confirmed !== true) return res.status(400).json({ message: "Press Cancel offboarding in the dialog to confirm." });
      const actor = req.userWithAccess;
      const employee = await deps.employeeOfParkGroup(req, req.params.employeeId);
      if (!actor || !employee || !canUserAccessBranch(actor, employee.branchId)) {
        return res.status(404).json({ message: "Employee not found" });
      }
      const loginInParkGroup = !!employee.userId && (await deps.managedUserTenant(employee.userId)) === employee.tenantId;
      const outcome: CancelOutcome = await db.transaction((tx) => cancelOffboardingWithin(tx, {
        employeeId: employee.id,
        tenantId: employee.tenantId,
        offboardingId: body.offboardingId,
        reason: body.reason,
        actorId: actor.id,
        actionId: body.actionId,
        canTerminate: roleCanPerformAction(actor.role ?? req.user?.role, "hr.terminate_employee", "hr"),
        loginInParkGroup,
      }));
      if (!outcome.ok) return res.status(outcome.status).json({ message: outcome.message });
      if (!outcome.replayed) deps.committed(employee.id);
      res.status(outcome.status).json(outcome.answer);
    } catch (error) {
      next(error);
    }
  });
}

