import { and, asc, eq, inArray } from 'drizzle-orm';
import { auditLog, branch, refund, sale, saleLine, stockItem, stockMovement } from '@oto/db';
import { businessDate, parseDayStart } from '@oto/shared';
import { errors } from '../lib/errors';
import { audit } from './audit';
import type { ActorContext } from './sale';
import { applyMovements, syncStockAttention } from './stock';
import type { Exec, Tx } from './tx';

const REMOVE_SOCKS = 'sale.free_socks.remove';
type Line = typeof saleLine.$inferSelect;

// A manually selected zero-price add-on has the product itself as its component key.
// Bundled pairs, admission, paid socks and a paid product reduced to zero are different rows.
export function isFreeSocksAddOn(line: Line): boolean {
  return line.kind === 'addon' && line.productId !== null && line.componentKey === line.productId &&
    /^free socks(?: \(.+\))?$/i.test(line.label.trim()) && line.quantity > 0 &&
    [line.unitSatang, line.baseSatang, line.discountSatang, line.netSatang, line.serviceChargeSatang,
      line.taxSatang, line.grossSatang].every(amount => amount === 0);
}

function correctionRows(db: Exec, operatorId: string, lineIds: string[]) {
  return db.select({ lineId: auditLog.entityId, after: auditLog.after }).from(auditLog).where(and(
    eq(auditLog.operatorId, operatorId), eq(auditLog.entityType, 'sale_line'),
    eq(auditLog.action, REMOVE_SOCKS), inArray(auditLog.entityId, lineIds),
  ));
}

/** Keep the paid ledger intact. History, reprints and refunds read the same effective order. */
export async function withoutRemovedSocks(db: Exec, lines: Line[]): Promise<Line[]> {
  const eligible = lines.filter(isFreeSocksAddOn);
  if (!eligible.length) return lines;
  const removed = await correctionRows(db, eligible[0]!.operatorId, eligible.map(line => line.id));
  const ids = new Set(removed.map(row => row.lineId));
  return lines.filter(line => !ids.has(line.id));
}

export async function effectiveSaleLines(db: Exec, saleId: string): Promise<Line[]> {
  const lines = await db.select().from(saleLine).where(eq(saleLine.saleId, saleId)).orderBy(asc(saleLine.lineNo));
  return withoutRemovedSocks(db, lines);
}

export async function removeFreeSocks(tx: Tx, actor: ActorContext, saleId: string, lineId: string, returnToStock: boolean) {
  // The refund path locks this same sale. A second till sees the first committed correction.
  const [order] = await tx.select().from(sale).where(and(eq(sale.id, saleId), eq(sale.operatorId, actor.operatorId))).for('update');
  if (!order) throw errors.notFound('Sale not found');
  await actor.assertBranchAllowed?.(order.branchId);
  const [line] = await tx.select().from(saleLine).where(and(eq(saleLine.id, lineId), eq(saleLine.saleId, order.id),
    eq(saleLine.operatorId, order.operatorId), eq(saleLine.branchId, order.branchId)));
  if (!line || !isFreeSocksAddOn(line)) throw errors.conflict('FREE_SOCKS_INELIGIBLE', 'Choose the zero-price Free Socks add-on on this order.');
  const disposition = returnToStock ? 'restore' : 'unchanged';
  const [existing] = await correctionRows(tx, order.operatorId, [line.id]);
  if (existing) {
    const recorded = existing.after as { stockDisposition: string; stockUnitsRestored: number };
    if (recorded.stockDisposition !== disposition) throw errors.conflict('FREE_SOCKS_ALREADY_REMOVED', 'These pairs were already removed with a different stock choice. Refresh the order.');
    return { saleLineId: line.id, quantityRemoved: line.quantity, stockUnitsRestored: recorded.stockUnitsRestored, replay: true };
  }
  if (order.status !== 'finalised') throw errors.conflict('FREE_SOCKS_ORDER_NOT_PAID', 'Only an active paid order can be corrected.');
  const earlier = await tx.select({ lines: refund.lines }).from(refund).where(eq(refund.saleId, order.id));
  if (earlier.some(row => row.lines.some(entry => entry.saleLineId === line.id))) {
    throw errors.conflict('FREE_SOCKS_ALREADY_RETURNED', 'A refund already covers these pairs. Refresh the order.');
  }
  const now = new Date();
  let restored = 0;
  if (returnToStock) {
    const movements = await tx.select({ move: stockMovement, archivedAt: stockItem.archivedAt }).from(stockMovement)
      .innerJoin(stockItem, eq(stockItem.id, stockMovement.stockItemId))
      .where(and(eq(stockMovement.operatorId, order.operatorId), eq(stockMovement.branchId, order.branchId),
        eq(stockMovement.saleId, order.id), eq(stockMovement.saleLineId, line.id))).orderBy(asc(stockMovement.id));
    if (movements.some(({ move }) => move.kind !== 'sale' && move.kind !== 'offline_sale')) {
      throw errors.conflict('FREE_SOCKS_STOCK_CHANGED', 'Stock was already corrected for these pairs. Review the movement before returning stock.');
    }
    const deducted = movements.filter(({ move }) => move.quantity < 0);
    if (deducted.some(row => row.archivedAt !== null)) throw errors.conflict('FREE_SOCKS_STOCK_ARCHIVED', 'The original stock item is archived. Review its stock before returning these pairs.');
    const [park] = await tx.select({ timezone: branch.timezone, start: branch.businessDayStart }).from(branch).where(eq(branch.id, order.branchId));
    const applied = await applyMovements(tx, {
      operatorId: order.operatorId, branchId: order.branchId, actorAccountId: actor.accountId,
      stationId: order.stationId, occurredAt: now,
      businessDate: businessDate(now, park?.timezone ?? order.timezone, parseDayStart(park?.start ?? order.businessDayStart)),
    }, deducted.map(({ move }) => ({
      stockItemId: move.stockItemId, stockLocationId: move.stockLocationId, kind: 'adjust', quantity: -move.quantity,
      actionId: 'free-socks-return:' + move.id, saleId: order.id, saleLineId: line.id, unitCostSatang: move.unitCostSatang,
      reasonType: 'other', reason: 'Complimentary socks removed from the order and returned to stock.',
    })));
    restored = applied.reduce((sum, move) => sum + move.quantity, 0);
    await syncStockAttention(tx, { operatorId: order.operatorId, branchId: order.branchId, accountId: actor.accountId },
      now, [...new Set(applied.map(move => move.stockItemId))]);
  }
  await audit.record(tx, {
    actorAccountId: actor.accountId, operatorId: order.operatorId, branchId: order.branchId, requestId: actor.requestId,
    actionId: 'free-socks-remove:' + line.id, action: REMOVE_SOCKS, entityType: 'sale_line', entityId: line.id,
    sourceApp: 'pos', reason: 'Complimentary socks removed in Edit order.',
    before: { saleId, quantity: line.quantity, grossSatang: 0 },
    after: { saleId, quantityRemoved: line.quantity, stockDisposition: disposition, stockUnitsRestored: restored },
  });
  return { saleLineId: line.id, quantityRemoved: line.quantity, stockUnitsRestored: restored, replay: false };
}
