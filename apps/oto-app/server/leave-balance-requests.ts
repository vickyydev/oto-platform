import type { Express } from "express";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { requireAuth } from "./auth";
import { requireManager, requireAdmin, canUserAccessBranch } from "./auth-middleware";
import { employeeDynamicLeaveBalances } from "./leave-types";
import { employees, leaveBalanceRequests } from "../shared/schema";
import { notifications } from "./db/coreSchema";

const correction = z.object({
  id: z.string().uuid(),
  leaveTypeId: z.string().uuid(),
  original: z.number().finite(),
  requested: z.number().finite().min(-3660).max(3660).multipleOf(0.01),
  reason: z.string().trim().min(1).max(500),
});
const correctable = new Set(["ANNUAL", "CHANGE_DAY_OFF", "SICK", "BUSINESS"]);
const currentYear = () => Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Bangkok", year: "numeric" }).format(new Date()));
const sameAmount = (a: number, b: number) => Math.abs(a - b) < 0.0001;

class RequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
function unavailable() { return new RequestError(404, "Employee or balance request unavailable."); }
function handleConflict(error: unknown) {
  if (error instanceof RequestError) return error;
  const code = (error as {code?: string; cause?: {code?: string}})?.cause?.code ?? (error as {code?: string})?.code;
  if (code === "23505" || code === "40001") return new RequestError(409, "The balance or request changed. Refresh and try again.");
}

export function registerLeaveBalanceRequests(app: Express) {
  app.post("/api/leave-balance-requests/employee/:employeeId", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.userWithAccess;
      const parsed = correction.safeParse(req.body);
      if (!user?.tenantId || user.role !== "manager") return res.status(403).json({ message: "A branch manager is required." });
      if (!parsed.success) return res.status(400).json({ message: "Enter a valid balance and a reason." });
      const { id, original, requested, leaveTypeId, reason } = parsed.data;
      const result = await db.transaction(async tx => {
        const [employee] = await tx.select().from(employees).where(and(eq(employees.id, req.params.employeeId), eq(employees.tenantId, user.tenantId!)));
        if (!employee || employee.status !== "active" || !employee.branchId || !canUserAccessBranch(user, employee.branchId)) throw unavailable();
        const [prior] = await tx.select().from(leaveBalanceRequests).where(eq(leaveBalanceRequests.id, id));
        if (prior) {
          if (prior.requestedBy !== user.id || prior.employeeId !== employee.id || prior.leaveTypeId !== leaveTypeId || prior.reason !== reason || !sameAmount(prior.requestedBalance, requested) || !sameAmount(prior.originalBalance, original)) throw unavailable();
          return { id, status: prior.status };
        }
        const year = currentYear();
        const balances = await employeeDynamicLeaveBalances(employee.id, user.tenantId!, year, tx);
        const balance = balances?.balances.find(b => b.leaveTypeId === leaveTypeId && b.isActive && correctable.has(b.code));
        if (!balance) throw unavailable();
        if (!sameAmount(original, balance.balance)) throw new RequestError(409, "The leave balance changed. Check the current balance and resubmit.");
        if (sameAmount(requested, original)) throw new RequestError(400, "Enter a different balance.");
        await tx.insert(leaveBalanceRequests).values({ id, tenantId: user.tenantId!, employeeId: employee.id, leaveTypeId, balanceYear: year, originalBalance: balance.balance, requestedBalance: requested, reason, requestedBy: user.id });
        const title = `Leave balance request for ${employee.nickname || employee.fullName}`;
        const body = `${balance.name}: ${balance.balance} → ${requested} days. ${user.fullName}: ${reason}`;
        const recipients = await tx.execute(sql`
          insert into notifications (tenant_id, recipient_user_id, type, title, body, reference_type, reference_id, actor_user_id)
          select ${user.tenantId}::uuid, u.id, 'announcement', ${title}, ${body}, 'leave_balance_request', ${id}, ${user.id}
            from users u where u.is_active and u.access_mode='full' and u.role in ('admin','operator_admin','global_admin')
              and exists (select 1 from user_branch_access a where a.user_id=u.id and a.tenant_id=${user.tenantId}::uuid
                and (a.access_scope='all_branches' or a.branch_id=${employee.branchId}))
          returning id`);
        if (!recipients.rows.length) throw new RequestError(409, "No active admin has access to review this branch.");
        return { id, status: "pending" };
      }, { isolationLevel: "serializable" });
      res.status(200).json(result);
    } catch (error) { const known = handleConflict(error); if (known) return res.status(known.status).json({ message: known.message }); next(error); }
  });

  app.post("/api/leave-balance-requests/:id/decision", requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const user = req.userWithAccess;
      const decision = z.enum(["approved", "rejected"]).safeParse(req.body?.decision);
      if (!user?.tenantId || !decision.success || !z.string().uuid().safeParse(req.params.id).success) return res.status(400).json({ message: "Invalid decision or request." });
      const status = await db.transaction(async tx => {
        const [r] = await tx.select().from(leaveBalanceRequests).where(and(eq(leaveBalanceRequests.id, req.params.id), eq(leaveBalanceRequests.tenantId, user.tenantId!))).for("update");
        if (!r) throw unavailable();
        const [employee] = await tx.select().from(employees).where(and(eq(employees.id, r.employeeId), eq(employees.tenantId, r.tenantId)));
        if (!employee?.branchId || !canUserAccessBranch(user, employee.branchId)) throw unavailable();
        const [recipient] = await tx.select({id: notifications.id}).from(notifications).where(and(eq(notifications.tenantId, r.tenantId), eq(notifications.recipientUserId, user.id), eq(notifications.referenceId, r.id), sql`${notifications.referenceType} in ('leave_balance_request','leave_balance_decision')`));
        if (!recipient || user.id === r.requestedBy) throw unavailable();
        if (r.status === decision.data) return r.status;
        if (r.status !== "pending") throw new RequestError(409, "An admin has already decided this request.");
        if (decision.data === "approved") {
          const balances = await employeeDynamicLeaveBalances(r.employeeId, r.tenantId, r.balanceYear, tx);
          const balance = balances?.balances.find(b => b.leaveTypeId === r.leaveTypeId && b.isActive);
          if (employee.status !== "active" || currentYear() !== r.balanceYear || !balance || !sameAmount(balance.balance, r.originalBalance)) throw new RequestError(409, "The employee or balance changed. Reject this request and have the manager submit the current value.");
        }
        await tx.update(leaveBalanceRequests).set({ status: decision.data, decidedAt: new Date(), decidedBy: user.id }).where(eq(leaveBalanceRequests.id, r.id));
        const title = `Leave balance request ${decision.data}`;
        await tx.update(notifications).set({title, referenceType:"leave_balance_decision"}).where(and(eq(notifications.tenantId, r.tenantId), eq(notifications.referenceId,r.id), eq(notifications.referenceType,"leave_balance_request")));
        await tx.insert(notifications).values({ tenantId:r.tenantId, recipientUserId:r.requestedBy, actorUserId:user.id, type:"announcement", title, body:`${employee.nickname || employee.fullName}: ${r.originalBalance} → ${r.requestedBalance} days. ${r.reason}`, referenceId:r.id, referenceType:"leave_balance_decision" });
        return decision.data;
      }, { isolationLevel: "serializable" });
      res.json({ status });
    } catch (error) { const known = handleConflict(error); if (known) return res.status(known.status).json({ message: known.message }); next(error); }
  });
}
