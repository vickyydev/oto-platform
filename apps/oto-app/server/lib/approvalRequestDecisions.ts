import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import {
  APPROVAL_REQUEST_SELECT,
  approvalRequestViewOf,
  type ApprovalRequestRow,
  type ApprovalRequestView,
} from "../directory/approvalRequestRoutes";

/**
 * SCRUM-1200 — managers decide the approval requests the POS sends; the routes
 * are `server/approval-requests.ts`, this is what they do, kept free of the
 * app's boot so a check can call it on a bare pool
 * (contract `docs/progress/plans/birthday-pos-booking/CONTRACT.md` 4.3, 4.5):
 *
 *   GET  /api/approval-requests/pending        the pending requests at my branches, newest first
 *   POST /api/approval-requests/:id/decision   approve or refuse, with an optional note
 *
 * A manager is an active user with full access and a manager-or-admin role
 * (`requireManager`), deciding only at a branch they can reach
 * (`canUserAccessBranch`'s rule). The decision is final: the same decision
 * again answers what is stored, the other one is refused 409. Deciding marks
 * every manager's bell row for the request read, so the popup closes for the
 * others on their next look.
 */

export const decisionBodySchema = z
  .object({
    decision: z.enum(["approve", "refuse"]),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();
export type DecisionBody = z.infer<typeof decisionBodySchema>;

/** The deciding user as the routes see them (`req.userWithAccess`). */
export interface Decider {
  id: string;
  tenantId?: string | null;
  role: string;
  isActive: boolean;
  accessMode?: string | null;
  hasAllBranchesAccess: boolean;
  allowedBranchIds: string[];
}

const MANAGER_ROLES = new Set(["global_admin", "operator_admin", "admin", "manager"]);

export function isApprovalManager(user: Decider | undefined | null): user is Decider & { tenantId: string } {
  return (
    !!user &&
    !!user.tenantId &&
    user.isActive &&
    (user.accessMode ?? "full") === "full" &&
    MANAGER_ROLES.has(user.role)
  );
}

const reaches = (user: Decider, branchId: string) => user.hasAllBranchesAccess || user.allowedBranchIds.includes(branchId);

export type DecisionOutcome =
  | { ok: true; request: ApprovalRequestView; changed: boolean }
  | { ok: false; status: 400 | 403 | 404 | 409; message: string; request?: ApprovalRequestView };

/** The pending requests of the manager's park group at branches they can reach, newest first. */
export async function pendingApprovalRequestsFor(db: Pool | PoolClient, user: Decider): Promise<ApprovalRequestView[]> {
  if (!isApprovalManager(user)) return [];
  const { rows } = await db.query<ApprovalRequestRow>(
    `${APPROVAL_REQUEST_SELECT}
      where r.tenant_id = $1::uuid and r.status = 'pending'
        and ($2::boolean or r.branch_id = any($3::varchar[]))
      order by r.created_at desc, r.id
      limit 50`,
    [user.tenantId, user.hasAllBranchesAccess, user.allowedBranchIds],
  );
  return rows.map(approvalRequestViewOf);
}

/** Approve or refuse one request. Final: a decided request is never decided again. */
export async function decideApprovalRequest(
  pool: Pool,
  user: Decider,
  id: string,
  body: DecisionBody,
): Promise<DecisionOutcome> {
  if (!isApprovalManager(user)) return { ok: false, status: 403, message: "Only a manager can decide an approval request." };
  if (!z.string().uuid().safeParse(id).success) return { ok: false, status: 404, message: "Approval request not found." };
  const status = body.decision === "approve" ? "approved" : "refused";
  const note = body.note?.trim() ? body.note.trim() : null;
  const tx = await pool.connect();
  try {
    await tx.query("begin");
    const { rows } = await tx.query<ApprovalRequestRow>(`${APPROVAL_REQUEST_SELECT} where r.id = $1 for update of r`, [id]);
    const row = rows[0];
    if (!row || row.tenant_id.toLowerCase() !== user.tenantId.toLowerCase() || !reaches(user, row.branch_id)) {
      await tx.query("rollback");
      return { ok: false, status: 404, message: "Approval request not found." };
    }
    if (row.status !== "pending") {
      await tx.query("rollback");
      const request = approvalRequestViewOf(row);
      if (row.status === status) return { ok: true, request, changed: false };
      return {
        ok: false,
        status: 409,
        message: `This request was already ${row.status}${row.decided_by_name ? ` by ${row.decided_by_name}` : ""}.`,
        request,
      };
    }
    await tx.query(
      `update approval_requests
          set status = $2, decided_by_user_id = $3, decision_note = $4, decided_at = now(), updated_at = now()
        where id = $1`,
      [id, status, user.id, note],
    );
    await tx.query(
      `update notifications set is_read = true, read_at = coalesce(read_at, now())
        where tenant_id = $1::uuid and reference_type = 'approval_request' and reference_id = $2 and not is_read`,
      [row.tenant_id, id],
    );
    const decided = (await tx.query<ApprovalRequestRow>(`${APPROVAL_REQUEST_SELECT} where r.id = $1`, [id])).rows[0]!;
    await tx.query("commit");
    return { ok: true, request: approvalRequestViewOf(decided), changed: true };
  } catch (error) {
    await tx.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    tx.release();
  }
}

