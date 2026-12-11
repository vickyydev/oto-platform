import { createHash } from 'node:crypto';
import { parsePrinterAddress } from '@oto/shared';
import { and, eq, gt, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { device, foodPickup, sale, station } from '@oto/db';
import { errors } from '../lib/errors';
import { routeOnBox } from './print';
import type { Tx } from './tx';

type Counter = Pick<typeof station.$inferSelect, 'id' | 'operatorId' | 'branchId' | 'boxId'>;
interface Claim { id: string; code: string }

async function kitchenOf(tx: Tx, counter: Counter) {
  const printer = counter.boxId ? await routeOnBox(tx, counter.boxId, 'kitchen', counter.id) : null;
  if (!printer) return counter.branchId;
  const [destination] = await tx.select({ transport: device.transport, address: device.address })
    .from(device).where(eq(device.id, printer.deviceId));
  const address = destination?.transport === 'lan' ? parsePrinterAddress(destination.address) : null;
  if (!address) return printer.deviceId;
  // Each box has its own device row even when both send orders to one network printer.
  // PostgreSQL accepts the first 128 bits as the UUID used for this branch's pickup queue.
  const endpoint = [counter.branchId, 'kitchen', address.host.toLowerCase(), address.port].join('/');
  return createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
}

export async function claimFoodNumber(tx: Tx, counter: Counter, staffId: string, claim: Claim, useAnyway: boolean) {
  const kitchen = await kitchenOf(tx, counter);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`pickup:${counter.branchId}:${kitchen}:${claim.code}`}))`);
  const [own] = await tx.select().from(foodPickup).where(eq(foodPickup.id, claim.id)).for('update');
  if (own && (own.stationId !== counter.id || own.claimedBy !== staffId)) {
    throw errors.conflict('PICKUP_ALREADY_USED', 'Start a new pickup for this order.');
  }
  if (own?.saleId) {
    // Back to the order voids an unpaid sale. Its cashier may confirm the number again.
    const [previous] = await tx.select({ status: sale.status }).from(sale)
      .where(and(eq(sale.id, own.saleId), eq(sale.operatorId, counter.operatorId)));
    if (previous?.status !== 'voided') {
      throw errors.conflict('PICKUP_ALREADY_USED', 'Start a new pickup for this order.');
    }
  }
  const [other] = await tx.select({ station: station.name, receipt: sale.receiptNumber })
    .from(foodPickup).innerJoin(station, eq(station.id, foodPickup.stationId))
    .leftJoin(sale, eq(sale.id, foodPickup.saleId))
    .where(and(eq(foodPickup.operatorId, counter.operatorId), eq(foodPickup.branchId, counter.branchId),
      eq(foodPickup.kitchenScope, kitchen), eq(foodPickup.code, claim.code), ne(foodPickup.id, claim.id),
      isNull(foodPickup.collectedAt), or(
        and(isNull(foodPickup.saleId), gt(foodPickup.expiresAt, new Date())),
        and(notInArray(sale.status, ['voided', 'refunded']), or(inArray(sale.status, ['finalised', 'on_tab']), gt(foodPickup.expiresAt, new Date())))
      ))).limit(1);
  if (other && !useAnyway) return { reserved: false, other };
  const values = { kitchenScope: kitchen, code: claim.code, expiresAt: new Date(Date.now() + 20 * 60_000) };
  if (own) await tx.update(foodPickup).set({ ...values, saleId: null }).where(eq(foodPickup.id, own.id));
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
