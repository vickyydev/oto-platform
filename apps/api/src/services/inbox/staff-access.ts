import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { account, department, employee, role, roleAssignment, rolePermission } from '@oto/db';
import { newId } from '@oto/shared';
import { audit } from '../audit';
import type { Tx } from '../tx';

/**
 * SCRUM-1087 — EVERY STAFF LOGIN HAS A SEAT IN THE INBOX, AND KEEPS IT WHEN
 * THEIR DEPARTMENT CHANGES.
 *
 * The Inbox makes a person a member of a team through one grant:
 * `inbox_agent` scoped to the team's DEPARTMENT (`packages/shared`
 * `INBOX_ROLES`). At a department no team points at, the same grant is a
 * personal seat: the person opens the Inbox, sees the conversations they are
 * put on, and can be assigned. Nothing used to turn the HR app's department
 * into that grant, so a new hire had no Inbox and a reception member moved to
 * the kitchen kept the reception queue.
 *
 * The employee copy (`otoapp-employee-sync.ts`) now calls this at its two
 * moments, inside its own transaction and under its operator lock:
 *
 *  - an account is LINKED to its employee copy: `inbox_agent` at the
 *    employee's department, when it has one;
 *  - the department copy MOVES a person (`employee.mirror_department`):
 *    `inbox_agent` at the new department, and the one at the old department
 *    withdrawn.
 *
 * The rule of ownership, so an administrator's own grant is never taken: the
 * copy owns `inbox_agent` at an HR-MIRRORED department (`external_id` set)
 * and nothing else. A grant at the Inbox's own departments (Birthdays &
 * Events, Marketing, GM: made by platform-sync, never mirrored), any other
 * role (`inbox_manager`, `inbox_admin`) and a grant at another HR department
 * than the one being left are never touched. There is no sweep: a grant an
 * administrator removed stays removed until that person's next department
 * change.
 *
 * Nobody is given a seat who should not have one: an account that is not
 * active, one whose employee copy is archived (a leaver), one the HR app has
 * limited to My pay (the leaver restriction of SCRUM-769, which withdraws
 * every role but the OTO App's), and one that already reads the whole
 * operator's Inbox (an operator administrator) are left exactly as they are.
 * An operator without the `inbox_agent` role (platform-sync lays it) is left
 * alone too: the role is never created here.
 *
 * Every write is insert-if-absent on `role_assignment_unique`, so a replay
 * leaves one row, and audited `role_assignment.create` / `.delete` with the
 * system actor and `source: 'inbox-staff-access'`. A run that changes nothing
 * writes nothing.
 */

export const INBOX_STAFF_ACCESS_SOURCE = 'inbox-staff-access';
const AGENT_ROLE = 'inbox_agent';
/** Whoever holds this operator-wide already reads every conversation. */
const OPERATOR_WIDE_READ = 'inbox:conversation:read';
/** The HR app's word for a login limited to My pay (SCRUM-769). */
const PAY_ONLY = 'pay_only';

export interface InboxSeatChange {
  added: string | null;
  removed: string | null;
  skipped: null | 'no_role' | 'not_active' | 'operator_reader' | 'leaver' | 'pay_only';
}

/** SCRUM-1087: what one employee copy run did to `inbox_agent` grants. */
export interface InboxSeatCounts {
  added: number;
  removed: number;
}

/** Fold one seat change into a run's counts. */
export function countInboxSeat(counts: InboxSeatCounts, change: InboxSeatChange): void {
  if (change.added) counts.added += 1;
  if (change.removed) counts.removed += 1;
}

const unchanged = (skipped: InboxSeatChange['skipped'] = null): InboxSeatChange => ({ added: null, removed: null, skipped });

/** The operator's own `inbox_agent` role, when platform-sync has laid it. */
async function agentRoleOf(tx: Tx, operatorId: string): Promise<string | null> {
  const [row] = await tx.select({ id: role.id }).from(role)
    .where(and(eq(role.name, AGENT_ROLE), eq(role.operatorId, operatorId))).limit(1);
  return row?.id ?? null;
}

/**
 * Whether the HR app has limited this login to My pay. Read through a JSON
 * projection, and only once the table is known to be there and readable: a
 * failed statement would end the employee copy's whole transaction.
 */
async function limitedToMyPay(tx: Tx, accountId: string): Promise<boolean> {
  const [table] = (await tx.execute<{ readable: boolean | null }>(sql`
    select case when to_regclass('otoapp.users') is null then false
      else has_table_privilege(to_regclass('otoapp.users')::oid, 'SELECT') end as readable
  `)).rows;
  if (!table?.readable) return false;
  const [row] = (await tx.execute<{ limited: boolean }>(sql`
    select exists (
      select 1 from otoapp.users u
      where u.platform_user_id::text = ${accountId} and to_jsonb(u)->>'access_mode' = ${PAY_ONLY}
    ) as limited
  `)).rows;
  return row?.limited === true;
}

/** Why this account is not one the copy seats, or null when it is. */
async function seatRefusal(tx: Tx, operatorId: string, accountId: string): Promise<InboxSeatChange['skipped']> {
  const [held] = await tx.select({ status: account.status, employeeId: account.employeeId }).from(account)
    .where(and(eq(account.id, accountId), eq(account.operatorId, operatorId))).limit(1);
  if (!held || held.status !== 'active') return 'not_active';
  if (held.employeeId) {
    const [copy] = await tx.select({ archivedAt: employee.archivedAt }).from(employee)
      .where(eq(employee.id, held.employeeId)).limit(1);
    if (copy?.archivedAt) return 'leaver';
  }
  const [reader] = await tx.select({ id: roleAssignment.id }).from(roleAssignment)
    .innerJoin(rolePermission, eq(rolePermission.roleId, roleAssignment.roleId))
    .where(and(
      eq(roleAssignment.accountId, accountId),
      isNull(roleAssignment.archivedAt),
      eq(roleAssignment.scopeType, 'operator'),
      or(isNull(roleAssignment.scopeId), eq(roleAssignment.scopeId, operatorId)),
      eq(rolePermission.permission, OPERATOR_WIDE_READ),
    )).limit(1);
  if (reader) return 'operator_reader';
  if (await limitedToMyPay(tx, accountId)) return 'pay_only';
  return null;
}

/** The HR-mirrored departments of this operator among these ids, with whether each is live. */
async function mirroredDepartments(tx: Tx, operatorId: string, ids: string[]) {
  if (ids.length === 0) return new Map<string, { branchId: string | null; live: boolean }>();
  const rows = await tx.select({ id: department.id, branchId: department.branchId, externalId: department.externalId,
    archivedAt: department.archivedAt }).from(department)
    .where(and(eq(department.operatorId, operatorId), inArray(department.id, ids)));
  return new Map(rows.filter((row) => row.externalId !== null)
    .map((row) => [row.id, { branchId: row.branchId, live: row.archivedAt === null }]));
}

/**
 * Seat one account at `to` and withdraw its seat at `from`, by the rule
 * above. Either may be null. A department that is not HR-mirrored is never
 * granted at or withdrawn from; an archived one is never granted at.
 */
export async function moveInboxSeat(tx: Tx, input: {
  operatorId: string;
  accountId: string;
  from: string | null;
  to: string | null;
  employeeId?: string | null;
  reason: 'account_linked' | 'department_moved';
}): Promise<InboxSeatChange> {
  const { operatorId, accountId } = input;
  const from = input.from !== input.to ? input.from : null;
  const to = input.to;
  if (from === null && to === null) return unchanged();
  const roleId = await agentRoleOf(tx, operatorId);
  if (!roleId) return unchanged('no_role');
  const refusal = await seatRefusal(tx, operatorId, accountId);
  if (refusal) return unchanged(refusal);

  const owned = await mirroredDepartments(tx, operatorId, [from, to].filter((id): id is string => id !== null));
  const change: InboxSeatChange = { added: null, removed: null, skipped: null };
  const facts = { accountId, roleName: AGENT_ROLE, scopeType: 'department' as const, employeeId: input.employeeId ?? null,
    source: INBOX_STAFF_ACCESS_SOURCE, reason: input.reason };

  const target = to !== null ? owned.get(to) : undefined;
  if (to !== null && target?.live) {
    const id = newId();
    const [made] = await tx.insert(roleAssignment)
      .values({ id, accountId, roleId, scopeType: 'department', scopeId: to })
      .onConflictDoNothing()
      .returning({ id: roleAssignment.id });
    if (made) {
      await audit.record(tx, { actorAccountId: null, operatorId, branchId: target.branchId,
        action: 'role_assignment.create', entityType: 'role_assignment', entityId: made.id,
        after: { ...facts, scopeId: to } });
      change.added = to;
    }
  }

  const left = from !== null ? owned.get(from) : undefined;
  if (from !== null && left) {
    const gone = await tx.delete(roleAssignment).where(and(
      eq(roleAssignment.accountId, accountId),
      eq(roleAssignment.roleId, roleId),
      eq(roleAssignment.scopeType, 'department'),
      eq(roleAssignment.scopeId, from),
    )).returning();
    for (const before of gone) {
      await audit.record(tx, { actorAccountId: null, operatorId, branchId: left.branchId,
        action: 'role_assignment.delete', entityType: 'role_assignment', entityId: before.id,
        before, after: { ...facts, scopeId: from, movedTo: to } });
      change.removed = from;
    }
  }
  return change;
}

/** An account was just linked to its employee copy: seated at that copy's department. */
export async function seatLinkedAccount(tx: Tx, input: { operatorId: string; accountId: string; employeeId: string }) {
  const [copy] = await tx.select({ departmentId: employee.departmentId }).from(employee)
    .where(and(eq(employee.id, input.employeeId), eq(employee.operatorId, input.operatorId))).limit(1);
  if (!copy?.departmentId) return unchanged();
  return moveInboxSeat(tx, { ...input, from: null, to: copy.departmentId, reason: 'account_linked' });
}

/** The department copy moved an employee: every account linked to them follows. */
export async function followDepartmentMove(tx: Tx, input: {
  operatorId: string; employeeId: string; from: string | null; to: string | null;
}) {
  const linked = await tx.select({ id: account.id }).from(account)
    .where(and(eq(account.operatorId, input.operatorId), eq(account.employeeId, input.employeeId)));
  const changes: InboxSeatChange[] = [];
  for (const row of linked) {
    changes.push(await moveInboxSeat(tx, { operatorId: input.operatorId, accountId: row.id, from: input.from,
      to: input.to, employeeId: input.employeeId, reason: 'department_moved' }));
  }
  return changes;
}
