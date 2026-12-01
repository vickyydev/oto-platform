import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  activityLog,
  attentionItems,
  employeeAssets,
  employeeChanges,
  employeeEngagements,
  employeeLetters,
  employeeOffboarding,
  employees,
  offboardingChecklist,
  payrollOffboarding,
  CANCEL_OFFBOARDING_TOO_OLD,
  CANCEL_OFFBOARDING_WITHIN_DAYS,
  type EmployeeOffboarding,
} from "@shared/schema";
import { storage, type DbExecutor } from "../storage";
import { getEmployeeDisplayName } from "./employeeDisplayName";
import { liftPayOnlyIfWorkingWithin, platformRestrictionDelivered, PAY_ONLY } from "./payOnlyAccess";
import {
  CANCEL_ACTION,
  checkActionReceipt,
  keepActionReceipt,
  payloadHashOf,
  snapshotOf,
  type OffboardingSnapshot,
} from "./offboardingConfirm";

/**
 * SCRUM-1091: "Cancel offboarding (started by mistake)". The profile goes back
 * to how it was before the offboarding was confirmed, and the activity log
 * keeps the record of both.
 *
 * One transaction, under offboarding's own per-employee lock (the lock of the
 * confirm and of Onboard Again), used by the route
 * (`../offboarding-cancel-routes.ts`) and by the one-off revert job of the plan:
 *
 *  - refused, in words, while an Onboard Again employment is planned (cancel
 *    that first), once the resignation or termination letter is signed, and
 *    when the offboarding was recorded, or its last working day passed, more
 *    than CANCEL_OFFBOARDING_WITHIN_DAYS days ago (Onboard Again keeps them
 *    on instead);
 *  - the status, employment state, offboarding type, end reason, last working
 *    day and notice date put back from the confirm's snapshot; an offboarding
 *    confirmed before the snapshot existed goes back to a working profile
 *    (active, ACTIVE, the four cleared), the state Onboard Again's start
 *    writes;
 *  - each property item's return date put back when the offboarding set it
 *    (one a manager has changed since is left alone);
 *  - a login the offboarding put in My pay only reaches the whole app again
 *    (the night batch's own rule: not while another profile of the login has
 *    ended). The login is never switched off or on here (SCRUM-794/769);
 *  - what the offboarding made is removed: its checklist, its unsigned
 *    resignation or termination letters (their signing links then find
 *    nothing), its Staff Movements record and the row itself; its coverage
 *    alert is resolved;
 *  - shifts the night batch or a last-day change removed are not brought back
 *    (no record keeps them), and payroll's own exit record is payroll's: the
 *    answer says both.
 */

export interface CancelInput {
  employeeId: string;
  tenantId: string;
  offboardingId: string;
  reason: string;
  actorId: string;
  actionId?: string;
  /** Whether the caller holds hr.terminate_employee (a termination is theirs to cancel). */
  canTerminate: boolean;
  /** Whether the profile's login is the profile's park group's (the confirm's own backstop). */
  loginInParkGroup: boolean;
  now?: Date;
}

export interface CancelAnswer {
  cancelled: true;
  status: string;
  employmentState: string;
  loginLifted: boolean;
  platformRolesTakenBack: boolean;
  shiftsNotRestored: boolean;
  payrollExitRecorded: boolean;
}

export type CancelOutcome =
  | { ok: true; status: number; answer: CancelAnswer; replayed: boolean }
  | { ok: false; status: number; message: string };

const refuse = (status: number, message: string): CancelOutcome => ({ ok: false, status, message });
const DAY_MS = 86_400_000;
/** The Bangkok calendar day of an instant, `YYYY-MM-DD`. */
const bangkokDayOf = (instant: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok" }).format(instant);
/** Whole days from one `YYYY-MM-DD` day to another (negative when `to` is earlier). */
const daysFrom = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const LEFT_STATUSES = new Set(["resigned", "terminated"]);
const dateOrNull = (value: string | null | undefined) => (value ? new Date(value) : null);
const letterWord = (type: string) => (type.toLowerCase().startsWith("termin") ? "Termination" : "Resignation");

export async function cancelOffboardingWithin(tx: DbExecutor, input: CancelInput): Promise<CancelOutcome> {
  const now = input.now ?? new Date();
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('employee_offboarding'), hashtext(${input.employeeId}))`);
  const payloadHash = payloadHashOf({ offboardingId: input.offboardingId, reason: input.reason });
  if (input.actionId) {
    const receipt = await checkActionReceipt(tx, input.actionId, {
      employeeId: input.employeeId, actorId: input.actorId, action: CANCEL_ACTION, payloadHash,
    });
    if (receipt.kind === "reused") return refuse(409, "This confirmation was already used for something else. Reload the profile and try again.");
    if (receipt.kind === "replay") return { ok: true, status: receipt.status, answer: receipt.result as CancelAnswer, replayed: true };
  }

  const [current] = await tx.select().from(employees)
    .where(and(eq(employees.id, input.employeeId), eq(employees.tenantId, input.tenantId))).for("update");
  if (!current) return refuse(404, "Employee not found");
  const [offboarding] = await tx.select().from(employeeOffboarding)
    .where(and(eq(employeeOffboarding.employeeId, current.id), isNull(employeeOffboarding.reonboardedAt)))
    .orderBy(desc(employeeOffboarding.createdAt)).limit(1).for("update");
  if (!offboarding) return refuse(404, "No offboarding to cancel.");
  if (offboarding.id !== input.offboardingId) return refuse(409, "This offboarding has changed. Reload the profile.");
  const isTermination = String(offboarding.offboardingType).toLowerCase().startsWith("termin");
  if (isTermination && !input.canTerminate) {
    return refuse(403, "Terminating an employee needs the hr.terminate_employee right");
  }
  // Its last working day and the Bangkok day it was confirmed on, read in the
  // database (the stored times have no zone; the database wrote them).
  const [days] = await tx.select({
    lastDay: sql<string>`to_char(${employeeOffboarding.lastWorkingDay}, 'YYYY-MM-DD')`,
    confirmedOn: sql<string>`to_char(${employeeOffboarding.createdAt}::timestamptz at time zone 'Asia/Bangkok', 'YYYY-MM-DD')`,
  }).from(employeeOffboarding).where(eq(employeeOffboarding.id, offboarding.id));
  const lastDay = days!.lastDay;
  // A recent mistake only: an old offboarding, or a departure long past, is not
  // brought back from here (one confirmed before the snapshot existed would
  // come back as a working profile with the whole app).
  const today = bangkokDayOf(now);
  if (daysFrom(days!.confirmedOn, today) > CANCEL_OFFBOARDING_WITHIN_DAYS || daysFrom(lastDay, today) > CANCEL_OFFBOARDING_WITHIN_DAYS) {
    return refuse(409, CANCEL_OFFBOARDING_TOO_OLD);
  }
  const [planned] = await tx.select({ id: employeeEngagements.id }).from(employeeEngagements)
    .where(and(eq(employeeEngagements.employeeId, current.id), eq(employeeEngagements.status, "planned"))).limit(1);
  if (planned) return refuse(409, "Cancel the planned Onboard Again employment first.");
  const letters = await tx.select().from(employeeLetters).where(eq(employeeLetters.offboardingId, offboarding.id)).for("update");
  const leavingLetters = letters.filter((l) => l.letterType === "resignation" || l.letterType === "termination");
  const signed = leavingLetters.find((l) => l.status === "signed" || !!l.signedAt);
  if (signed) {
    return refuse(409, `${letterWord(signed.letterType)} letter already signed, so this offboarding can't be cancelled. Use Onboard Again to keep them on.`);
  }

  // The confirm's snapshot, when it kept one (offboardings confirmed before SCRUM-1091 have none).
  // The instant the confirm wrote everything at (one transaction, one now()),
  // read in the database: a JavaScript date keeps milliseconds, the column micro.
  const confirmedAt = sql`(select o.created_at from employee_offboarding o where o.id = ${offboarding.id})`;
  const started = await tx.select({ metadataJson: activityLog.metadataJson }).from(activityLog)
    .where(and(
      eq(activityLog.employeeId, current.id),
      eq(activityLog.activityType, "offboarding_started"),
      sql`${activityLog.createdAt} >= ${confirmedAt}`,
    ))
    .orderBy(desc(activityLog.createdAt));
  const snapshot: OffboardingSnapshot | null = started.map((row) => snapshotOf(row.metadataJson, offboarding.id)).find(Boolean) ?? null;

  // 1. The profile, as it was.
  const restored = snapshot ? {
    status: snapshot.before.status as typeof current.status,
    employmentState: snapshot.before.employmentState as typeof current.employmentState,
    offboardingType: snapshot.before.offboardingType as typeof current.offboardingType,
    endReason: snapshot.before.endReason,
    lastWorkingDay: dateOrNull(snapshot.before.lastWorkingDay),
    noticeDate: dateOrNull(snapshot.before.noticeDate),
  } : {
    status: (LEFT_STATUSES.has(current.status) ? "active" : current.status) as typeof current.status,
    employmentState: "ACTIVE" as const,
    offboardingType: null,
    endReason: null,
    lastWorkingDay: null,
    noticeDate: null,
  };
  const [updated] = await tx.update(employees)
    .set({ ...restored, updatedAt: now, updatedBy: input.actorId })
    .where(eq(employees.id, current.id))
    .returning();

  // 2. Company property: the return dates the offboarding set (still its last day) put back.
  const dueOnLastDay = await tx.select({ id: employeeAssets.id }).from(employeeAssets).where(and(
    eq(employeeAssets.employeeId, current.id),
    eq(employeeAssets.returnRequired, true),
    isNull(employeeAssets.returnedAt),
    sql`to_char(${employeeAssets.expectedReturnBy}, 'YYYY-MM-DD') = ${lastDay}`,
  ));
  for (const asset of dueOnLastDay) {
    const before = snapshot?.before.assets.find((a) => a.id === asset.id);
    await tx.update(employeeAssets)
      .set({ expectedReturnBy: dateOrNull(before?.expectedReturnBy), updatedAt: now })
      .where(eq(employeeAssets.id, asset.id));
  }

  // 3. The login: out of My pay only, unless it was there before or another of its profiles has ended.
  let loginLifted = false;
  let platformRolesTakenBack = false;
  if (current.userId && input.loginInParkGroup && snapshot?.before.loginAccessMode !== PAY_ONLY) {
    loginLifted = await liftPayOnlyIfWorkingWithin(tx, current.userId, now);
    platformRolesTakenBack = loginLifted && await platformRestrictionDelivered(tx, current.userId);
  }

  // 4. Its coverage alert, resolved by whoever cancelled.
  const coverage = await tx.update(attentionItems)
    .set({ status: "resolved", resolvedAt: now, resolvedBy: input.actorId, updatedAt: now })
    .where(and(
      eq(attentionItems.employeeId, current.id),
      eq(attentionItems.type, "SHIFT_NEEDS_COVERAGE"),
      eq(attentionItems.status, "open"),
      snapshot?.made.attentionItemId
        ? eq(attentionItems.id, snapshot.made.attentionItemId)
        : sql`${attentionItems.createdAt} = ${confirmedAt}`,
    ))
    .returning({ id: attentionItems.id });

  // What does not come back: shifts the night batch removed once the last day
  // had passed (the profile went from Leaving to Left), or a last-day change
  // removed (its own activity row).
  const confirmedLeaving = lastDay >= days!.confirmedOn;
  const [removedByChange] = await tx.select({ id: activityLog.id }).from(activityLog).where(and(
    eq(activityLog.employeeId, current.id),
    // The last-day change's own row (a type the activity list does not name; the column is text).
    sql`${activityLog.activityType} = 'schedule_assignment_removed'`,
    sql`${activityLog.createdAt} >= ${confirmedAt}`,
  )).limit(1);
  const shiftsNotRestored = !!removedByChange || (current.employmentState === "LEFT" && confirmedLeaving);
  const [payrollExit] = await tx.select({ id: payrollOffboarding.id }).from(payrollOffboarding)
    .where(and(eq(payrollOffboarding.tenantId, current.tenantId), eq(payrollOffboarding.employeeId, current.id))).limit(1);

  // 5. What the offboarding made, removed; the row itself last (its letters
  // and checklist point at it).
  const checklist = await tx.delete(offboardingChecklist)
    .where(eq(offboardingChecklist.offboardingId, offboarding.id)).returning({ id: offboardingChecklist.id });
  const withdrawnLetters = leavingLetters.map((l) => l.id);
  if (withdrawnLetters.length > 0) await tx.delete(employeeLetters).where(inArray(employeeLetters.id, withdrawnLetters));
  // A warning letter made while it was open stays on the profile, no longer tied to it.
  const otherLetters = letters.filter((l) => !withdrawnLetters.includes(l.id)).map((l) => l.id);
  if (otherLetters.length > 0) {
    await tx.update(employeeLetters).set({ offboardingId: null, updatedAt: now }).where(inArray(employeeLetters.id, otherLetters));
  }
  const changes = await tx.delete(employeeChanges)
    .where(and(
      eq(employeeChanges.employeeId, current.id),
      snapshot
        ? eq(employeeChanges.id, snapshot.made.changeId)
        : and(inArray(employeeChanges.changeType, ["resigned", "terminated"]), sql`${employeeChanges.createdAt} = ${confirmedAt}`),
    ))
    .returning({ id: employeeChanges.id });
  await tx.delete(employeeOffboarding).where(eq(employeeOffboarding.id, offboarding.id));

  // 6. The record: the start's row stays; the cancel and the state change are added.
  const name = getEmployeeDisplayName(current);
  const removedOffboarding: EmployeeOffboarding = offboarding;
  await storage.logActivity({
    branchId: current.branchId || undefined,
    employeeId: current.id,
    activityType: "offboarding_cancelled",
    summaryText: `${name}'s offboarding was cancelled: ${input.reason}`,
    metadataJson: JSON.stringify({
      actionId: input.actionId ?? null,
      reason: input.reason,
      offboarding: removedOffboarding,
      restored,
      snapshotUsed: !!snapshot,
      removed: {
        checklist: checklist.length,
        letterIds: withdrawnLetters,
        changeIds: changes.map((c) => c.id),
        attentionIds: coverage.map((c) => c.id),
      },
      loginLifted,
      shiftsNotRestored,
    }),
    createdBy: input.actorId,
  }, tx);
  if (current.employmentState !== updated!.employmentState) {
    await storage.logActivity({
      branchId: current.branchId || undefined,
      employeeId: current.id,
      activityType: "employment_state_changed",
      summaryText: `${name} employment state changed from ${current.employmentState} to ${updated!.employmentState}`,
      createdBy: input.actorId,
    }, tx);
  }

  const answer: CancelAnswer = {
    cancelled: true,
    status: updated!.status,
    employmentState: updated!.employmentState,
    loginLifted,
    platformRolesTakenBack,
    shiftsNotRestored,
    payrollExitRecorded: !!payrollExit,
  };
  if (input.actionId) {
    await keepActionReceipt(tx, {
      actionId: input.actionId, tenantId: current.tenantId, employeeId: current.id, actorId: input.actorId,
      action: CANCEL_ACTION, payloadHash, status: 200, result: answer,
    });
  }
  return { ok: true, status: 200, answer, replayed: false };
}
