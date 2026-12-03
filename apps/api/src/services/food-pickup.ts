import { and, eq, gt, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { foodPickup, sale, station } from '@oto/db';
import { errors } from '../lib/errors';
import { routeOnBox } from './print';
import type { Tx } from './tx';

type Counter = Pick<typeof station.$inferSelect, 'id' | 'operatorId' | 'branchId' | 'boxId'>;
interface Claim { id: string; code: string }

async function kitchenOf(tx: Tx, counter: Counter) {
  const printer = counter.boxId ? await routeOnBox(tx, counter.boxId, 'kitchen', counter.id) : null;
  return printer?.deviceId ?? counter.branchId;
}

export async function claimFoodNumber(tx: Tx, counter: Counter, staffId: string, claim: Claim, useAnyway: boolean) {
  const kitchen = await kitchenOf(tx, counter);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`pickup:${counter.branchId}:${kitchen}:${claim.code}`}))`);
  const [own] = await tx.select().from(foodPickup).where(eq(foodPickup.id, claim.id)).for('update');
  if (own && (own.stationId !== counter.id || own.claimedBy !== staffId || own.saleId)) {
    throw errors.conflict('PICKUP_ALREADY_USED', 'Start a new pickup for this order.');
  }
  const [other] = await tx.select({ station: station.name, receipt: sale.receiptNumber })
    .from(foodPickup).innerJoin(station, eq(station.id, foodPickup.stationId))
    .leftJoin(sale, eq(sale.id, foodPickup.saleId))
    .where(and(eq(foodPickup.operatorId, counter.operatorId), eq(foodPickup.branchId, counter.branchId),
      eq(foodPickup.kitchenScope, kitchen), eq(foodPickup.code, claim.code), ne(foodPickup.id, claim.id),
      isNull(foodPickup.collectedAt), or(
        and(isNull(foodPickup.saleId), gt(foodPickup.expiresAt, new Date())),
        and(notInArray(sale.status, ['voided', 'refunded']), or(eq(sale.status, 'finalised'), gt(foodPickup.expiresAt, new Date())))
      ))).limit(1);
  if (other && !useAnyway) return { reserved: false, other };
  const values = { kitchenScope: kitchen, code: claim.code, expiresAt: new Date(Date.now() + 20 * 60_000) };
  if (own) await tx.update(foodPickup).set(values).where(eq(foodPickup.id, own.id));
  else await tx.insert(foodPickup).values({ ...values, id: claim.id, stationId: counter.id,
    operatorId: counter.operatorId, branchId: counter.branchId, claimedBy: staffId });
  return { reserved: true, other: null };
}

export async function bindFoodNumber(tx: Tx, counter: Counter, staffId: string, saleId: string, code: string, claimId?: string) {
  if (claimId) {
    const [claim] = await tx.select().from(foodPickup).where(eq(foodPickup.id, claimId)).for('update');
    if (!claim || claim.operatorId !== counter.operatorId || claim.stationId !== counter.id || claim.claimedBy !== staffId ||
      claim.code !== code || (claim.saleId !== null && claim.saleId !== saleId) || (claim.saleId === null && claim.expiresAt.getTime() <= Date.now())) {
      throw errors.conflict('PICKUP_RECHECK', 'Return to the pickup number and confirm it again.');
    }
    await tx.update(foodPickup).set({ saleId }).where(eq(foodPickup.id, claim.id));
    return;
  }
  // Sales from older tills or a reconnected box still appear for the next cashier.
  const kitchen = await kitchenOf(tx, counter);
  await tx.insert(foodPickup).values({ id: saleId, operatorId: counter.operatorId, branchId: counter.branchId,
    stationId: counter.id, kitchenScope: kitchen, code, saleId, claimedBy: staffId, expiresAt: new Date(Date.now() + 20 * 60_000) })
    .onConflictDoNothing({ target: foodPickup.saleId });
}
