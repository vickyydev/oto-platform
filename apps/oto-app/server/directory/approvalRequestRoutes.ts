import { Router, type NextFunction, type Request, type Response } from "express";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { directoryClientOf, requireDirectoryClient } from "./clientAuth";

/**
 * SCRUM-1200 — a manager's approval asked from the POS, the platform's side
 * (contract `docs/progress/plans/birthday-pos-booking/CONTRACT.md` 4.1, 4.2):
 *
 *   POST /api/directory/approval-requests      ask: the row and one bell row per manager
 *   GET  /api/directory/approval-requests/:id  what came of it
 *
 * Under the `events:write` key the platform already holds (`clientAuth.ts`):
 * no new scope, so no key changes anywhere. The tenant is the key's; the branch
 * is the app branch whose `core_branch_id` is the platform branch named.
 *
 * THE CALLER'S ID IS THE REQUEST'S. The platform mints it and sends it again on
 * a retry: the same id with the same request is a replay (200, one row, one set
 * of bell rows); the same id for anything else is refused `id_in_use`. A branch
 * nobody can decide for is refused `no_manager` with nothing written, so a
 * request never waits for a person who does not exist.
 *
 * A manager (4.3): an active user with full access, role global_admin,
 * operator_admin, admin or manager, with branch access at the request's branch
 * or to all branches — the recipients of `leave-balance-requests.ts`, with
 * managers added. Managers decide in the app (`server/approval-requests.ts`).
 */

/** The kinds of request the POS may send. A new kind is a code change here, never a migration. */
export const APPROVAL_REQUEST_TYPES = ["party_fourth_at_time", "party_cancel_deposit"] as const;
export type ApprovalRequestType = (typeof APPROVAL_REQUEST_TYPES)[number];

/** What a manager reads as the request's kind, in the bell's title. */
export const APPROVAL_REQUEST_TYPE_WORDS: Record<ApprovalRequestType, string> = {
  party_fourth_at_time: "a fourth party at the same time",
  /** SCRUM-1200 — a booking cancelled at the till: what is handed back of its deposit and what the park keeps. */
  party_cancel_deposit: "a cancelled booking's deposit",
};

export const approvalRequestBodySchema = z
  .object({
    id: z.string().uuid(),
    coreBranchId: z.string().uuid(),
    requestType: z.enum(APPROVAL_REQUEST_TYPES),
    reason: z.string().trim().min(1).max(1000),
    subject: z
      .object({
        type: z.enum(["party_slot", "party"]),
        id: z.string().trim().min(1).max(64).nullable().optional(),
        label: z.string().trim().min(1).max(300),
      })
      .strict(),
    payload: z.record(z.unknown()).default({}),
    requestedByName: z.string().trim().min(1).max(255),
    requestedByAccountId: z.string().uuid().nullable().optional(),
  })
  .strict();
export type ApprovalRequestBody = z.infer<typeof approvalRequestBodySchema>;

export type ApprovalRequestStatus = "pending" | "approved" | "refused";

/** The request as both sides read it (contract 4.2 `ApprovalRequest`). */
export interface ApprovalRequestView {
  id: string;
  coreBranchId: string | null;
  requestType: string;
  reason: string;
  subject: { type: string; id: string | null; label: string };
  payload: Record<string, unknown>;
  status: ApprovalRequestStatus;
  requestedByName: string;
  decidedByName: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export type Queryable = Pool | PoolClient;

export type DirectoryApprovalOutcome<T> =
  | { ok: true; status: 200 | 201; body: T }
  | { ok: false; status: 400 | 404 | 409; error: string; message: string };

export interface ApprovalRequestRow {
  id: string;
  tenant_id: string;
  branch_id: string;
  core_branch_id: string | null;
  branch_name: string | null;
  request_type: string;
  reason: string;
  subject_type: string;
  subject_id: string | null;
  subject_label: string;
  payload: Record<string, unknown> | null;
  status: ApprovalRequestStatus;
  requested_by_name: string;
  requested_by_account_id: string | null;
  decided_by_user_id: string | null;
  decided_by_name: string | null;
  decision_note: string | null;
  decided_at: Date | string | null;
  used_by_event_id: string | null;
  created_at: Date | string;
}

/** One request with what its readers need beside it: the platform branch, the branch name, who decided. */
export const APPROVAL_REQUEST_SELECT = `
  select r.id, r.tenant_id, r.branch_id, b.core_branch_id, b.name as branch_name,
         r.request_type, r.reason, r.subject_type, r.subject_id, r.subject_label, r.payload,
         r.status, r.requested_by_name, r.requested_by_account_id, r.decided_by_user_id,
         coalesce(nullif(btrim(u.preferred_name), ''), u.full_name) as decided_by_name,
         r.decision_note, r.decided_at, r.used_by_event_id, r.created_at
    from approval_requests r
    join branches b on b.id = r.branch_id
    left join users u on u.id = r.decided_by_user_id`;

const iso = (value: Date | string | null): string | null => (value == null ? null : new Date(value).toISOString());

export function approvalRequestViewOf(row: ApprovalRequestRow): ApprovalRequestView {
  return {
    id: row.id,
    coreBranchId: row.core_branch_id ? row.core_branch_id.toLowerCase() : null,
    requestType: row.request_type,
    reason: row.reason,
    subject: { type: row.subject_type, id: row.subject_id, label: row.subject_label },
    payload: row.payload ?? {},
    status: row.status,
    requestedByName: row.requested_by_name,
    decidedByName: row.decided_by_name,
    decisionNote: row.decision_note,
    decidedAt: iso(row.decided_at),
    createdAt: iso(row.created_at)!,
  };
}

/** The recipients of a request at an app branch: the managers who can decide it. */
export const MANAGERS_OF_BRANCH = `
  select u.id
    from users u
   where u.is_active and u.access_mode = 'full'
     and u.role in ('global_admin', 'operator_admin', 'admin', 'manager')
     and exists (select 1 from user_branch_access a
                  where a.user_id = u.id and a.tenant_id = $1::uuid
                    and (a.access_scope = 'all_branches' or a.branch_id = $2))`;

async function inTransaction<T>(pool: Pool, work: (tx: PoolClient) => Promise<T>): Promise<T> {
  const tx = await pool.connect();
  try {
    await tx.query("begin");
    const result = await work(tx);
    await tx.query("commit");
    return result;
  } catch (error) {
    await tx.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    tx.release();
  }
}

class Refusal extends Error {
  constructor(public readonly status: 404 | 409, public readonly code: string, message: string) {
    super(message);
  }
}

async function requestRowOf(db: Queryable, id: string, lock = false): Promise<ApprovalRequestRow | undefined> {
  const { rows } = await db.query<ApprovalRequestRow>(
    `${APPROVAL_REQUEST_SELECT} where r.id = $1${lock ? " for update of r" : ""}`,
    [id],
  );
  return rows[0];
}

/** Whether a stored request is this body sent again (a replay) rather than another request under its id. */
function sameRequest(row: ApprovalRequestRow, tenantId: string, branchId: string, body: ApprovalRequestBody): boolean {
  return (
    row.tenant_id.toLowerCase() === tenantId.toLowerCase() &&
    row.branch_id === branchId &&
    row.request_type === body.requestType &&
    row.reason === body.reason &&
    row.subject_type === body.subject.type &&
    row.subject_label === body.subject.label &&
    row.requested_by_name === body.requestedByName
  );
}

/** Ask the managers of a platform branch: one row and, in the same transaction, their bell rows. */
export async function createDirectoryApprovalRequest(
  pool: Pool,
  tenantId: string,
  body: ApprovalRequestBody,
): Promise<DirectoryApprovalOutcome<{ request: ApprovalRequestView; replayed: boolean }>> {
  try {
    return await inTransaction(pool, async (tx) => {
      const branch = (
        await tx.query<{ id: string }>(
          `select id from branches where tenant_id = $1 and lower(core_branch_id) = lower($2) limit 1`,
          [tenantId, body.coreBranchId],
        )
      ).rows[0];
      if (!branch) throw new Refusal(404, "branch_not_mapped", "This park has no branch in the OTO App, so no manager can be asked");
      // One request per id at a time: a second call with the same id waits here and then reads the first.
      await tx.query(`select pg_advisory_xact_lock(hashtextextended('otoapp.approval_request:' || $1, 0))`, [body.id]);
      const earlier = await requestRowOf(tx, body.id);
      if (earlier) {
        if (!sameRequest(earlier, tenantId, branch.id, body)) {
          throw new Refusal(409, "id_in_use", "That request id is already used for another request");
        }
        return { ok: true as const, status: 200 as const, body: { request: approvalRequestViewOf(earlier), replayed: true } };
      }
      await tx.query(
        `insert into approval_requests (id, tenant_id, branch_id, request_type, reason, subject_type, subject_id,
                                        subject_label, payload, requested_by_name, requested_by_account_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)`,
        [
          body.id,
          tenantId,
          branch.id,
          body.requestType,
          body.reason,
          body.subject.type,
          body.subject.id ?? null,
          body.subject.label,
          JSON.stringify(body.payload ?? {}),
          body.requestedByName,
          body.requestedByAccountId ?? null,
        ],
      );
      const title = `Approval needed: ${APPROVAL_REQUEST_TYPE_WORDS[body.requestType]}`;
      const told = await tx.query(
        `insert into notifications (tenant_id, recipient_user_id, type, title, body, reference_type, reference_id, actor_name)
         select $1::uuid, m.id, 'approval_request', $3, $4, 'approval_request', $5, $6
           from (${MANAGERS_OF_BRANCH}) m
         returning id`,
        [tenantId, branch.id, title, `${body.requestedByName}: ${body.reason}`, body.id, body.requestedByName],
      );
      if (!told.rows.length) {
        throw new Refusal(409, "no_manager", "No manager in the OTO App has access to this branch, so nobody can approve it");
      }
      const made = await requestRowOf(tx, body.id);
      return { ok: true as const, status: 201 as const, body: { request: approvalRequestViewOf(made!), replayed: false } };
    });
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, status: error.status, error: error.code, message: error.message };
    // Two first calls with one id at once: the advisory lock serialises them, but a
    // unique violation from any other writer is still the same id taken.
    if ((error as { code?: string })?.code === "23505") {
      return { ok: false, status: 409, error: "id_in_use", message: "That request id is already used for another request" };
    }
    throw error;
  }
}

/** What came of a request, for the park group that asked it; another park group's is the same 404 as none. */
export async function readDirectoryApprovalRequest(
  db: Queryable,
  tenantId: string,
  id: string,
): Promise<DirectoryApprovalOutcome<{ request: ApprovalRequestView }>> {
  const row = await requestRowOf(db, id);
  if (!row || row.tenant_id.toLowerCase() !== tenantId.toLowerCase()) {
    return { ok: false, status: 404, error: "approval_request_not_found", message: "No such approval request" };
  }
  return { ok: true, status: 200, body: { request: approvalRequestViewOf(row) } };
}

export function directoryApprovalRequestRouter(pool: Pool): Router {
  const router = Router();
  const auth = requireDirectoryClient(pool, "events:write");

  router.post("/api/directory/approval-requests", auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = approvalRequestBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Validation error", message: "The request body is not valid", details: parsed.error.flatten() });
      }
      const outcome = await createDirectoryApprovalRequest(pool, directoryClientOf(res).tenantId, parsed.data);
      if (outcome.ok) return res.status(outcome.status).json(outcome.body);
      return res.status(outcome.status).json({ error: outcome.error, message: outcome.message });
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/directory/approval-requests/:id", auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!z.string().uuid().safeParse(req.params.id).success) {
        return res.status(404).json({ error: "approval_request_not_found", message: "No such approval request" });
      }
      const outcome = await readDirectoryApprovalRequest(pool, directoryClientOf(res).tenantId, req.params.id);
      if (outcome.ok) return res.status(outcome.status).json(outcome.body);
      return res.status(outcome.status).json({ error: outcome.error, message: outcome.message });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
