import { and, asc, eq, inArray, isNotNull, isNull, notInArray } from 'drizzle-orm';
import { account, checkin, employee, paymentAttempt, sale, saleExtension, saleSupervisionAddition } from '@oto/db';
import type { PayLaterOwed } from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { applyExtensionTime } from './sale-extension-lifecycle';
import type { ActorContext } from './sale';
import type { SalePrintJobView } from './sale-printing';
import type { Exec, Tx } from './tx';

/**
 * SCRUM-1223 — PAY LATER ON EXTRA DROP-OFF TIME, SETTLED AT PICK-UP (the
 * owner's five answers of 11 Dec 2026, docs/progress/plans/pay-later/PLAN.md):
 *   1. any reception staff may give it; who and when are kept and shown;
 *   2. only where a child of the admission is in Drop-Off or Nanny care;
 *   3. several may wait on one admission, all paid at pick-up;
 *   4. the child is not released while any is owed, unless a manager
 *      releases with a reason;
 *   5. End of Day lists them and will not close while any is owed, unless a
 *      manager marks it "not collected" with a reason.
 * Owed = applied as Pay later, its charge still open and unpaid, not marked
 * "not collected".
 */

/** A stay still booked or in the park: what Pay later and the release read. */
const LIVE_STAYS = ['registered', 'in_park'] as const;
/** A tender in these states took nothing and never will. */
const NOTHING_TAKEN = ['declined', 'cancelled', 'not_found'] as const;

export const PAY_LATER_REFUSALS = {
  NOT_SUPERVISED: 'Pay later is only for a child in Drop-Off or Nanny care. Take the payment now.',
  MONEY_STARTED: 'A payment has already started on this charge. Finish it, or void it, before choosing Pay later.',
  NOT_PENDING: 'This time was already paid, given as Pay later or voided.',
} as const;

/** The words a release or a day close is refused with while money is owed. */
export function payLaterOwedMessage(owed: PayLaterOwed, whereTo: 'release' | 'close'): string {
  const amount = `฿${(owed.totalSatang / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  return whereTo === 'release'
    ? `${amount} is owed from Pay later. Take the payment (scan the pick-up QR, or Owed below), then release. A manager can release anyway with a reason.`
    : `${amount} is still owed from Pay later. Take the payment at pick-up, or a manager marks it not collected with a reason.`;
}

/** Whether a child of this admission is in Drop-Off or Nanny care now (booked or in the park). */
export async function supervisedOnAdmission(db: Exec, operatorId: string, sourceSaleId: string): Promise<boolean> {
  const [own] = await db.select({ id: checkin.id }).from(checkin)
    .where(and(eq(checkin.operatorId, operatorId), eq(checkin.saleId, sourceSaleId),
      inArray(checkin.service, ['drop_off', 'nanny']), inArray(checkin.status, [...LIVE_STAYS]))).limit(1);
  if (own) return true;
  // SCRUM-1204 — a Drop-Off or Nanny added to a child already inside.
  const [added] = await db.select({ id: checkin.id }).from(saleSupervisionAddition)
    .innerJoin(checkin, eq(checkin.id, saleSupervisionAddition.checkinId))
    .where(and(eq(saleSupervisionAddition.sourceSaleId, sourceSaleId), eq(saleSupervisionAddition.status, 'applied'),
      inArray(checkin.status, [...LIVE_STAYS]))).limit(1);
  return Boolean(added);
}

const owedColumns = {
  extensionId: saleExtension.id,
  sourceSaleId: saleExtension.sourceSaleId,
  chargeSaleId: saleExtension.chargeSaleId,
  label: saleExtension.label,
  amountSatang: saleExtension.amountSatang,
  payLaterAt: saleExtension.payLaterAt,
  payLaterByName: saleExtension.payLaterByName,
  businessDate: sale.businessDate,
};

type OwedRow = { extensionId: string; sourceSaleId: string; chargeSaleId: string; label: string; amountSatang: number;
  payLaterAt: Date | null; payLaterByName: string | null; businessDate: string };

function owedOf(rows: readonly OwedRow[], receipts: ReadonlyMap<string, string | null> = new Map()): PayLaterOwed {
  return {
    totalSatang: rows.reduce((sum, row) => sum + row.amountSatang, 0),
    items: rows.map((row) => ({ extensionId: row.extensionId, sourceSaleId: row.sourceSaleId, chargeSaleId: row.chargeSaleId,
      label: row.label, amountSatang: row.amountSatang, addedAt: (row.payLaterAt ?? new Date(0)).toISOString(),
      addedByName: row.payLaterByName, businessDate: row.businessDate,
      receiptNumber: receipts.get(row.sourceSaleId) ?? null })),
  };
}

/** The owed condition: given as Pay later, still applied, its charge open and unpaid, not written off. */
const owedWhere = () => and(isNotNull(saleExtension.payLaterAt), eq(saleExtension.status, 'applied'),
  isNull(saleExtension.notCollectedAt), eq(sale.status, 'tendering'));

/** What is owed on these admissions. */
export async function payLaterOwedOn(db: Exec, operatorId: string, sourceSaleIds: readonly string[]): Promise<PayLaterOwed> {
  if (sourceSaleIds.length === 0) return { totalSatang: 0, items: [] };
  const rows = await db.select(owedColumns).from(saleExtension).innerJoin(sale, eq(sale.id, saleExtension.chargeSaleId))
    .where(and(eq(saleExtension.operatorId, operatorId), inArray(saleExtension.sourceSaleId, [...sourceSaleIds]), owedWhere()))
    .orderBy(asc(saleExtension.payLaterAt));
  return owedOf(rows);
}

/** What is owed for one stay: its admission's, and for a Drop-Off added inside, the admission it was added to. */
export async function payLaterOwedForStay(db: Exec, stay: { id: string; operatorId: string; saleId: string | null }): Promise<PayLaterOwed> {
  const ids = new Set<string>();
  if (stay.saleId) ids.add(stay.saleId);
  const added = await db.select({ sourceSaleId: saleSupervisionAddition.sourceSaleId }).from(saleSupervisionAddition)
    .where(eq(saleSupervisionAddition.checkinId, stay.id));
  for (const row of added) ids.add(row.sourceSaleId);
  return payLaterOwedOn(db, stay.operatorId, [...ids]);
}

/** End of Day's "Owed, Pay later": the day's charges still owed at this branch. */
export async function payLaterOwedOfDay(db: Exec, operatorId: string, branchId: string, date: string): Promise<PayLaterOwed> {
  const rows = await db.select(owedColumns).from(saleExtension).innerJoin(sale, eq(sale.id, saleExtension.chargeSaleId))
    .where(and(eq(saleExtension.operatorId, operatorId), eq(saleExtension.branchId, branchId), eq(sale.businessDate, date), owedWhere()))
    .orderBy(asc(saleExtension.payLaterAt));
  const sources = rows.length
    ? await db.select({ id: sale.id, receiptNumber: sale.receiptNumber }).from(sale).where(inArray(sale.id, rows.map((row) => row.sourceSaleId)))
    : [];
  return owedOf(rows, new Map(sources.map((row) => [row.id, row.receiptNumber])));
}

/**
 * Pay later: the pending time is applied now — the clocks, the bracelets and
 * their reprint, as a paid one is — and its charge stays open to be paid at
 * pick-up. Pressing it again answers the first.
 */
export async function payLaterExtension(
  tx: Tx,
  actor: ActorContext,
  sourceSaleId: string,
  extensionId: string,
  input: { actionId: string; stationId: string },
  now = new Date(),
): Promise<{ replay: boolean; extensionId: string; jobs: SalePrintJobView[]; notes: string[] }> {
  const [source] = await tx.select().from(sale).where(and(eq(sale.id, sourceSaleId), eq(sale.operatorId, actor.operatorId))).for('update').limit(1);
  if (!source) throw errors.notFound('Sale not found');
  await actor.assertBranchAllowed?.(source.branchId);
  const [extension] = await tx.select().from(saleExtension)
    .where(and(eq(saleExtension.id, extensionId), eq(saleExtension.sourceSaleId, source.id))).for('update').limit(1);
  if (!extension) throw errors.notFound('Time extension not found');
  if (extension.payLaterAt) return { replay: true, extensionId: extension.id, jobs: [], notes: [] };
  if (extension.status !== 'pending') throw errors.conflict('PAY_LATER_NOT_PENDING', PAY_LATER_REFUSALS.NOT_PENDING);
  const [charge] = await tx.select().from(sale).where(eq(sale.id, extension.chargeSaleId)).for('update').limit(1);
  if (!charge || charge.status !== 'tendering') throw errors.conflict('PAY_LATER_NOT_PENDING', PAY_LATER_REFUSALS.NOT_PENDING);
  const [started] = await tx.select({ id: paymentAttempt.id }).from(paymentAttempt)
    .where(and(eq(paymentAttempt.saleId, charge.id), notInArray(paymentAttempt.status, [...NOTHING_TAKEN]))).limit(1);
  if (started) throw errors.conflict('PAY_LATER_MONEY_STARTED', PAY_LATER_REFUSALS.MONEY_STARTED);
  if (source.status !== 'finalised') throw errors.conflict('EXTENSION_SOURCE_CHANGED', 'This admission is no longer eligible for extra time.');
  if (!(await supervisedOnAdmission(tx, actor.operatorId, source.id))) {
    throw errors.conflict('PAY_LATER_NOT_SUPERVISED', PAY_LATER_REFUSALS.NOT_SUPERVISED);
  }
  const [person] = await tx.select({ name: employee.name }).from(account).leftJoin(employee, eq(employee.id, account.employeeId))
    .where(eq(account.id, actor.accountId)).limit(1);
  const name = person?.name ?? null;
  await audit.record(tx, { actorAccountId: actor.accountId, operatorId: actor.operatorId, branchId: source.branchId,
    requestId: actor.requestId, actionId: input.actionId, action: 'sale.extension.pay_later', entityType: 'sale_extension', entityId: extension.id,
    before: { status: extension.status, payLater: false },
    after: { status: 'applied', payLater: true, sourceSaleId: source.id, chargeSaleId: charge.id, amountSatang: extension.amountSatang,
      minutesAdded: extension.minutesAdded, stationId: input.stationId, givenByName: name } });
  const printed = await applyExtensionTime(tx, extension, charge, actor, now, { accountId: actor.accountId, name });
  return { replay: false, extensionId: extension.id, ...printed };
}

export interface NotCollectedActor {
  accountId: string;
  operatorId: string;
  requestId?: string | null;
  /** `pos:cash:approve` at the branch: a manager. */
  canApprove: boolean;
}

/**
 * End of Day: a manager marks a Pay later amount "not collected", with a
 * reason, so the day can close. The charge stays open and unpaid on the
 * ledger; if the family pays it later, it is taken as any open charge is.
 */
export async function markPayLaterNotCollected(
  tx: Tx,
  actor: NotCollectedActor,
  branchId: string,
  extensionId: string,
  input: { reason: string },
  now = new Date(),
): Promise<{ replay: boolean; extensionId: string }> {
  if (!actor.canApprove) {
    throw new AppError(403, 'NOT_COLLECTED_NOT_ALLOWED', 'Only a manager can mark a Pay later amount not collected. Ask a manager.');
  }
  const reason = input.reason.trim();
  if (!reason) throw new AppError(400, 'REASON_REQUIRED', 'Write why the amount was not collected.');
  const [extension] = await tx.select().from(saleExtension)
    .where(and(eq(saleExtension.id, extensionId), eq(saleExtension.operatorId, actor.operatorId), eq(saleExtension.branchId, branchId)))
    .for('update').limit(1);
  if (!extension || !extension.payLaterAt) throw errors.notFound('Pay later amount not found at this park');
  if (extension.notCollectedAt) {
    if (extension.notCollectedReason === reason) return { replay: true, extensionId: extension.id };
    throw errors.conflict('ALREADY_NOT_COLLECTED', 'This amount is already marked not collected.');
  }
  const [charge] = await tx.select({ status: sale.status }).from(sale).where(eq(sale.id, extension.chargeSaleId)).limit(1);
  if (extension.status !== 'applied' || charge?.status !== 'tendering') {
    throw errors.conflict('PAY_LATER_NOT_OWED', 'This amount is no longer owed: it was paid or voided.');
  }
  await tx.update(saleExtension).set({ notCollectedAt: now, notCollectedByAccountId: actor.accountId, notCollectedReason: reason, updatedAt: now })
    .where(eq(saleExtension.id, extension.id));
  await audit.record(tx, { actorAccountId: actor.accountId, operatorId: actor.operatorId, branchId,
    requestId: actor.requestId ?? null, action: 'sale.extension.not_collected', entityType: 'sale_extension', entityId: extension.id,
    before: { notCollected: false }, after: { notCollected: true, reason, amountSatang: extension.amountSatang,
      chargeSaleId: extension.chargeSaleId, sourceSaleId: extension.sourceSaleId } });
  return { replay: false, extensionId: extension.id };
}
