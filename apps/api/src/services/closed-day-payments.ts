import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import { branch, closedDaySalesAccess, endOfDay, paymentAttempt, sale } from '@oto/db';
import { businessDate, parseDayStart, PAYMENT_ATTEMPT_TAKEN_STATUSES } from '@oto/shared';
import { errors } from '../lib/errors';
import { changeCounterStop, stopOf } from './trading-day-stop';
import { audit } from './audit';
import type { Exec, Tx } from './tx';

export async function closedDayPaymentSetting(db: Exec, operatorId: string, branchId: string, date: string) {
  const [row] = await db.select({
    id: endOfDay.id,
    closedAt: endOfDay.closedAt,
    allowed: closedDaySalesAccess.allowed,
    reason: closedDaySalesAccess.reason,
    changedAt: closedDaySalesAccess.changedAt,
  }).from(endOfDay)
    .leftJoin(closedDaySalesAccess, eq(closedDaySalesAccess.endOfDayId, endOfDay.id))
    .where(and(eq(endOfDay.operatorId, operatorId), eq(endOfDay.branchId, branchId), eq(endOfDay.businessDate, date)));
  return row ?? null;
}

export async function assertDayTakesPayments(tx: Tx, operatorId: string, branchId: string, date: string) {
  const [park] = await tx.select({ zone: branch.timezone, start: branch.businessDayStart }).from(branch)
    .where(and(eq(branch.id, branchId), eq(branch.operatorId, operatorId)));
  if (!park) throw errors.notFound('Branch not found');
  const today = businessDate(new Date(), park.zone, parseDayStart(park.start));
  // A held sale can belong to an earlier day. Lock both dates in order. Tills share the read lock.
  for (const day of [...new Set([date, today])].sort()) {
    await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext(${`end_of_day:${branchId}:${day}`}))`);
    const setting = await closedDayPaymentSetting(tx, operatorId, branchId, day);
    const closing = !setting && (await stopOf(tx, branchId, day))?.blocked;
    if (closing || (setting && !setting.allowed)) {
      throw errors.conflict('TRADING_DAY_CLOSED',
        closing ? 'Day Close is in progress. Ask a manager or owner to review payment settings.' : 'This trading day is closed. Ask a manager or owner to allow further payments in Admin.',
        { branchId, date: day });
    }
  }
}

export async function lateCounterPayments(db: Exec, operatorId: string, branchId: string, date: string, closedAt: Date) {
  return db.select({ id: paymentAttempt.id, receipt: sale.receiptNumber, method: paymentAttempt.method,
    amountSatang: paymentAttempt.amountSatang, paidAt: paymentAttempt.paidAt })
    .from(paymentAttempt).leftJoin(sale, eq(paymentAttempt.saleId, sale.id))
    .where(and(eq(paymentAttempt.operatorId, operatorId), eq(paymentAttempt.branchId, branchId),
      eq(paymentAttempt.businessDate, date), gt(paymentAttempt.paidAt, closedAt),
      sql`${paymentAttempt.stationId} is not null`, inArray(paymentAttempt.status, [...PAYMENT_ATTEMPT_TAKEN_STATUSES]),
      sql`coalesce(${paymentAttempt.payload}->>'paidOnline', 'false') <> 'true'
        and coalesce(${paymentAttempt.payload}->>'partyDeposit', 'false') <> 'true'`))
    .orderBy(asc(paymentAttempt.paidAt), asc(paymentAttempt.id));
}

export async function setClosedDayPaymentAccess(tx: Tx, actor: { operatorId: string; accountId: string; requestId?: string },
  branchId: string, date: string, allowed: boolean, reason: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`end_of_day:${branchId}:${date}`}))`);
  const current = await closedDayPaymentSetting(tx, actor.operatorId, branchId, date);
  if (!current) throw errors.conflict('DAY_NOT_CLOSED', 'This trading day is open.');
  if (Boolean(current.allowed) === allowed) return current;
  await changeCounterStop(tx, actor.operatorId, branchId, date, actor.accountId, !allowed);
  const change = { allowed, reason, changedBy: actor.accountId, changedAt: new Date() };
  await tx.insert(closedDaySalesAccess).values({ endOfDayId: current.id, ...change })
    .onConflictDoUpdate({ target: closedDaySalesAccess.endOfDayId, set: change });
  await audit.record(tx, { actorAccountId: actor.accountId, operatorId: actor.operatorId, branchId,
    requestId: actor.requestId, entityType: 'end_of_day', entityId: current.id, action: 'end_of_day.payment_access',
    before: { allowed: Boolean(current.allowed) }, after: { date, allowed, reason } });
  return { ...current, ...change };
}
