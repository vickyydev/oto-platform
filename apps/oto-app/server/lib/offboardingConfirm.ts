import { createHash } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { employeeActionReceipts, employeeAssets, employees, users, type Employee } from "@shared/schema";
import type { DbExecutor } from "../storage";

/**
 * SCRUM-1091: an offboarding starts only when it is confirmed.
 *
 * The Offboard dialog used to record the offboarding on its first screen's
 * "Continue" (or Enter in any of its boxes): someone only looking at the form
 * set the profile to Leaving. Now the dialog writes nothing until its last
 * step's "Confirm offboarding", and the server refuses a start without
 * `confirmed: true`. The pieces here are shared by the confirm door
 * (`POST /api/employees/:employeeId/offboarding`), the last-day change, the
 * general employee edit and the cancel (`./offboardingCancel.ts`).
 *
 *  - The confirm keeps, in its `offboarding_started` activity row, what the
 *    profile looked like before (`OffboardingSnapshot`), so a cancel can put
 *    it back exactly. No pay field is kept.
 *  - A confirm or a cancel carrying an `actionId` is answered once: the same
 *    id again (a double press, a lost reply and a retry) gets the first
 *    answer and writes nothing; the id on another action is refused. The
 *    receipt is the app's own (`employee_action_receipts`, migration 0015).
 */

export const CONFIRM_ACTION = "offboarding-confirm";
export const CANCEL_ACTION = "offboarding-cancel";

// What a screen older than SCRUM-1091 meets: it sent the write without the new
// question, so it is told to reload, not pointed at a button it does not have.
export const NOT_CONFIRMED = "This page is out of date. Reload it, then review the offboarding and confirm it.";
export const LAST_DAY_NOT_CONFIRMED = "This page is out of date. Reload it, then change the last working day again and confirm it.";
export const EDIT_REFUSED = "Offboarding is changed from the Offboarding section, not here.";
export const ACTION_ID_REUSED = "This confirmation was already used for something else. Reload the profile and try again.";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The `YYYY-MM-DD` day a request's date names, or null when it names none. */
export function isoDayOf(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const day = value.split("T")[0]!;
  if (!ISO_DAY.test(day)) return null;
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : null;
}

/**
 * What is wrong with an offboarding's dates, in words, or null. Only that each
 * is a date: a notice given after the last day worked is a real case (a
 * termination for absence, recorded after the fact), so it is not refused.
 */
export function offboardingDatesProblem(lastWorkingDay: string, noticeDate?: string | null): string | null {
  if (!isoDayOf(lastWorkingDay)) return "The last working day is not a date.";
  if (noticeDate && !isoDayOf(noticeDate)) return "The notice date is not a date.";
  return null;
}

const instant = (value: Date | string | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

/** The profile as it was before the offboarding: what a cancel puts back. */
export interface OffboardingBefore {
  status: string;
  employmentState: string;
  offboardingType: string | null;
  endReason: string | null;
  lastWorkingDay: string | null;
  noticeDate: string | null;
  /** The login's access mode, when the profile has a login. */
  loginAccessMode: string | null;
  /** Each company property item still to give back, with the return date it had. */
  assets: Array<{ id: string; expectedReturnBy: string | null }>;
}

export interface OffboardingSnapshot {
  actionId: string | null;
  offboardingId: string;
  before: OffboardingBefore;
  /** What the confirm made beside the offboarding row. */
  made: { changeId: string; attentionItemId: string | null };
}

/** Read on the confirm's transaction, before its first write. */
export async function readOffboardingBefore(tx: DbExecutor, employeeId: string): Promise<OffboardingBefore | null> {
  const [current] = await tx.select().from(employees).where(eq(employees.id, employeeId)).for("update");
  if (!current) return null;
  const [login] = current.userId
    ? await tx.select({ accessMode: users.accessMode }).from(users).where(eq(users.id, current.userId))
    : [];
  const assets = await tx.select({ id: employeeAssets.id, expectedReturnBy: employeeAssets.expectedReturnBy })
    .from(employeeAssets)
    .where(and(
      eq(employeeAssets.employeeId, employeeId),
      eq(employeeAssets.returnRequired, true),
      isNull(employeeAssets.returnedAt),
    ));
  return {
    status: current.status,
    employmentState: current.employmentState,
    offboardingType: current.offboardingType ?? null,
    endReason: current.endReason ?? null,
    lastWorkingDay: instant(current.lastWorkingDay),
    noticeDate: instant(current.noticeDate),
    loginAccessMode: login?.accessMode ?? null,
    assets: assets.map((a) => ({ id: a.id, expectedReturnBy: instant(a.expectedReturnBy) })),
  };
}

/** The snapshot an `offboarding_started` row carries, when it carries one for this offboarding. */
export function snapshotOf(metadataJson: string | null | undefined, offboardingId: string): OffboardingSnapshot | null {
  if (!metadataJson) return null;
  try {
    const parsed = JSON.parse(metadataJson) as Partial<OffboardingSnapshot> | null;
    if (!parsed || typeof parsed !== "object" || parsed.offboardingId !== offboardingId || !parsed.before || !parsed.made) return null;
    return parsed as OffboardingSnapshot;
  } catch {
    // A row written before SCRUM-1091, or by another writer: no snapshot.
    return null;
  }
}

// ─── One answer per action id ────────────────────────────────────────────────

const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
  : value !== null && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]))
    : value;

export const payloadHashOf = (payload: unknown): string =>
  createHash("sha256").update(JSON.stringify(canonical(payload ?? null))).digest("hex");

export type ReceiptCheck =
  | { kind: "none" }
  | { kind: "replay"; status: number; result: unknown }
  | { kind: "reused" };

/**
 * Under the employee's offboarding lock: the action id's own lock (the one the
 * employee action receipts use), then its receipt. The same action again
 * answers its first answer; the id on anything else is refused.
 */
export async function checkActionReceipt(
  tx: DbExecutor,
  actionId: string,
  expected: { employeeId: string; actorId: string; action: string; payloadHash: string },
): Promise<ReceiptCheck> {
  await tx.execute(sql`select pg_advisory_xact_lock(516, hashtext(${actionId}))`);
  const [receipt] = await tx.select().from(employeeActionReceipts).where(eq(employeeActionReceipts.id, actionId));
  if (!receipt) return { kind: "none" };
  if (receipt.employeeId !== expected.employeeId || receipt.actorId !== expected.actorId ||
      receipt.action !== expected.action || receipt.payloadHash !== expected.payloadHash) {
    return { kind: "reused" };
  }
  return { kind: "replay", status: receipt.responseStatus, result: receipt.responseBody.result };
}

export async function keepActionReceipt(
  tx: DbExecutor,
  receipt: { actionId: string; tenantId: string; employeeId: string; actorId: string; action: string; payloadHash: string; status: number; result: unknown },
): Promise<void> {
  await tx.insert(employeeActionReceipts).values({
    id: receipt.actionId,
    tenantId: receipt.tenantId,
    employeeId: receipt.employeeId,
    actorId: receipt.actorId,
    action: receipt.action,
    payloadHash: receipt.payloadHash,
    responseStatus: receipt.status,
    responseBody: { result: JSON.parse(JSON.stringify(receipt.result ?? null)), branchIds: [] },
  });
}

// ─── The general employee edit ───────────────────────────────────────────────

const LEAVER_STATUSES = new Set(["resigned", "terminated"]);
const dayText = (value: unknown): string | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = new Date(value as string);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : String(value);
};
const text = (value: unknown): string | null => (value === null || value === undefined || value === "" ? null : String(value));

/**
 * Whether a `PATCH /api/employees/:id` body changes the offboarding: the
 * status to or from resigned/terminated, the employment state, the
 * offboarding type, or a last working day, end reason or notice date other
 * than the stored one. Values sent back unchanged (an older screen still
 * sends the whole form) are not a change.
 */
export function changesOffboarding(body: unknown, stored: Employee): boolean {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  const sent = (key: string) => key in b && b[key] !== undefined;
  if (sent("status") && b.status !== stored.status &&
      (LEAVER_STATUSES.has(String(b.status)) || LEAVER_STATUSES.has(stored.status))) return true;
  if (sent("employmentState") && b.employmentState !== stored.employmentState) return true;
  if (sent("offboardingType") && text(b.offboardingType) !== text(stored.offboardingType)) return true;
  if (sent("endReason") && text(b.endReason) !== text(stored.endReason)) return true;
  for (const key of ["lastWorkingDay", "noticeDate"] as const) {
    if (sent(key) && dayText(b[key]) !== dayText(stored[key])) return true;
  }
  return false;
}
