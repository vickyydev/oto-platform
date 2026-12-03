import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { box, branch, endOfDay, station, syncQuarantine, tradingDayStop } from '@oto/db';
import { newId } from '@oto/shared';
import { errors } from '../lib/errors';
import type { Exec, Tx } from './tx';

interface Stop { date: string; generation: number; blocked: boolean }

export async function stopOf(db: Exec, branchId: string, date: string) {
  const [stop] = await db.select().from(tradingDayStop).where(and(eq(tradingDayStop.branchId, branchId), eq(tradingDayStop.businessDate, date)));
  return stop ?? null;
}

export async function counterDayInstructions(db: Exec, operatorId: string, branchId: string): Promise<Stop[]> {
  return db.select({ date: tradingDayStop.businessDate, generation: tradingDayStop.generation, blocked: tradingDayStop.blocked })
    .from(tradingDayStop).where(and(eq(tradingDayStop.operatorId, operatorId), eq(tradingDayStop.branchId, branchId)))
    .orderBy(desc(tradingDayStop.businessDate)).limit(40);
}

export async function changeCounterStop(tx: Tx, operatorId: string, branchId: string, date: string, actorId: string, blocked: boolean) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'end_of_day:' + branchId + ':' + date}))`);
  const current = await stopOf(tx, branchId, date);
  // A registered controller can take cash for every live till on it even while its WAN link is down.
  const counters = await tx.selectDistinct({ id: box.id }).from(box).innerJoin(station, eq(station.boxId, box.id))
    .where(and(eq(box.operatorId, operatorId), eq(box.branchId, branchId),
      isNull(box.archivedAt), isNotNull(box.registeredAt), isNull(station.archivedAt), eq(station.kind, 'till')));
  const counterBoxIds = [...new Set([...(current?.blocked && blocked ? current.counterBoxIds : []), ...counters.map(b => b.id)])].sort();
  if (current?.blocked === blocked && counterBoxIds.join() === [...current.counterBoxIds].sort().join()) return current;
  const change = { generation: (current?.generation ?? 0) + 1, changedBy: actorId, blocked, counterBoxIds };
  const [row] = await tx.insert(tradingDayStop).values({ id: newId(), operatorId, branchId, businessDate: date, ...change })
    .onConflictDoUpdate({ target: [tradingDayStop.branchId, tradingDayStop.businessDate], set: change }).returning();
  return row!;
}

export async function waitingCounters(db: Exec, stop: typeof tradingDayStop.$inferSelect) {
  if (!stop.blocked || !stop.counterBoxIds.length) return [];
  const rows = await db.select({ id: box.id, name: box.name, status: box.lastStatus }).from(box)
    .where(and(eq(box.operatorId, stop.operatorId), inArray(box.id, stop.counterBoxIds))).orderBy(asc(box.name));
  // A completed upload can still be waiting for replay in Admin. Such a sale has not reached the ledger.
  const disputed = await db.selectDistinct({ id: syncQuarantine.boxId }).from(syncQuarantine)
    .innerJoin(box, eq(box.id, syncQuarantine.boxId)).innerJoin(branch, eq(branch.id, box.branchId))
    .where(and(eq(branch.id, stop.branchId), inArray(syncQuarantine.boxId, stop.counterBoxIds),
      eq(syncQuarantine.status, 'open'), inArray(syncQuarantine.type, ['sale.finalised', 'payment.recorded', 'wallet.spent']),
      sql`(${syncQuarantine.occurredAt} is null or
        ((${syncQuarantine.occurredAt} at time zone ${branch.timezone}) - ${branch.businessDayStart}::interval)::date = ${stop.businessDate}::date)`));
  const disputedIds = new Set(disputed.map(row => row.id));
  const missing = stop.counterBoxIds.filter(id => !rows.some(row => row.id === id));
  const waiting = rows.filter(row => {
    const last = row.status as { stoppedDays?: Stop[] } | null;
    return disputedIds.has(row.id) || !last?.stoppedDays?.some(s => s.date === stop.businessDate && s.generation === stop.generation && s.blocked);
  }).map(row => row.name);
  return [...waiting, ...missing.map(id => 'Unconfirmed counter ' + id)];
}

export async function prepareCounterClose(tx: Tx, actor: { operatorId: string; accountId: string }, branchId: string, date: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'end_of_day:' + branchId + ':' + date}))`);
  const [signed] = await tx.select({ id: endOfDay.id }).from(endOfDay).where(and(eq(endOfDay.branchId, branchId), eq(endOfDay.businessDate, date)));
  if (signed) return [];
  const stop = await changeCounterStop(tx, actor.operatorId, branchId, date, actor.accountId, true);
  return waitingCounters(tx, stop);
}

export function awaitingCounterStop(names: string[], branchId: string, date: string) {
  return errors.conflict('COUNTERS_STILL_TRADING',
    `Waiting for ${names.join(', ')} to reconnect, finish syncing sales and confirm the stop. Review any rejected uploads in Admin. Recheck the drawer before pressing Close Day again.`,
    { branchId, date, counters: names });
}
