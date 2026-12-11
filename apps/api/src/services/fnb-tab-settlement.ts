import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { branch, fnbGuestTab, fnbTabOrder, sale, saleDiscount, saleLine } from '@oto/db';
import { businessDate, newId, parseDayStart, type TaxBreakdown } from '@oto/shared';
import { errors } from '../lib/errors';
import { assertDayTakesPayments } from './closed-day-payments';
import { assertNoTabPayment, lockTab, tabAudit, tabCounter } from './fnb-tab-orders';
import { readGuestTab, type TabActor } from './fnb-tab-read';
import { voidSale } from './sale';
import type { Tx } from './tx';

type Order = typeof sale.$inferSelect;
const moneyFields = ['subtotalSatang', 'discountSatang', 'manualDiscountSatang', 'promoDiscountSatang',
  'netSatang', 'serviceChargeSatang', 'taxInclusiveSatang', 'taxExclusiveSatang', 'grossSatang', 'unappliedDiscountSatang'] as const;

/** Preserve the actual tax and rounding on each order, including changes of tax rate between orders. */
function totalsOf(orders: Order[]) {
  const total = { netSubtotal: 0, discountTotal: 0, serviceChargeTotal: 0, exclusiveTaxTotal: 0,
    inclusiveTaxTotal: 0, taxTotal: 0, grandTotal: 0, unappliedDiscount: 0, categories: [] } as TaxBreakdown;
  const sums = Object.fromEntries(moneyFields.map(k => [k, 0])) as Record<typeof moneyFields[number], number>;
  for (const order of orders) {
    for (const key of moneyFields) sums[key] += order[key];
    const tax = order.taxBreakdown as TaxBreakdown;
    for (const key of ['netSubtotal', 'discountTotal', 'serviceChargeTotal', 'exclusiveTaxTotal', 'inclusiveTaxTotal',
      'taxTotal', 'grandTotal', 'unappliedDiscount'] as const) total[key] += tax[key] ?? 0;
    total.categories.push(...tax.categories);
  }
  return { ...sums, taxBreakdown: total };
}

export async function prepareTabSettlement(tx: Tx, actor: TabActor, tabId: string, expectedTotal: number, now = new Date()) {
  const counter = await tabCounter(tx, actor);
  const tab = await lockTab(tx, actor, tabId);
  if (tab.writtenOffAt) throw errors.conflict('FNB_TAB_WRITTEN_OFF', 'A manager wrote off this tab.');
  if (tab.settlementSaleId) {
    const [bill] = await tx.select().from(sale).where(eq(sale.id, tab.settlementSaleId));
    if (!bill || bill.stationId !== counter.id || bill.grossSatang !== expectedTotal) {
      throw errors.conflict('FNB_TAB_COLLECTION_BUSY', 'This tab already has a bill. Refresh it to see the amount and collecting counter.');
    }
    return { saleId: bill.id };
  }
  const orders = await tx.select({ source: sale, number: fnbTabOrder.number }).from(fnbTabOrder)
    .innerJoin(sale, eq(sale.id, fnbTabOrder.saleId)).where(and(eq(fnbTabOrder.tabId, tab.id), isNull(fnbTabOrder.cancelledAt)))
    .orderBy(asc(fnbTabOrder.number));
  if (!orders.length) throw errors.conflict('FNB_TAB_EMPTY', 'There are no orders to collect.');
  const totals = totalsOf(orders.map(o => o.source));
  if (totals.grossSatang !== expectedTotal) throw errors.conflict('FNB_TAB_BALANCE_CHANGED', 'Another order changed this total. Review the updated tab.');
  const [park] = await tx.select().from(branch).where(eq(branch.id, actor.branchId));
  const day = businessDate(now, park!.timezone, parseDayStart(park!.businessDayStart));
  await assertDayTakesPayments(tx, actor.operatorId, actor.branchId, day);
  const first = orders[0]!.source;
  const billId = newId();
  await tx.insert(sale).values({ id: billId, ...totals, operatorId: actor.operatorId, branchId: actor.branchId, stationId: counter.id,
    boxId: counter.boxId, origin: 'cloud', salesChannel: 'fnb', businessDate: day, businessDayStart: park!.businessDayStart,
    timezone: park!.timezone, occurredAt: now, receivedAt: now, memberId: tab.memberId, createdByAccountId: actor.accountId,
    pricingMode: first.pricingMode, pricingModeReason: first.pricingModeReason, customerTier: first.customerTier,
    engineVersion: first.engineVersion, taxConfig: first.taxConfig, fnbTabBill: true, note: `F&B tab FB-${tab.reference}` });
  const ids = orders.map(o => o.source.id);
  const ordered = new Map(orders.map(o => [o.source.id, o.number]));
  const lines = await tx.select().from(saleLine).where(inArray(saleLine.saleId, ids)).orderBy(asc(saleLine.lineNo));
  lines.sort((a, b) => ordered.get(a.saleId)! - ordered.get(b.saleId)! || a.lineNo - b.lineNo);
  await tx.insert(saleLine).values(lines.map((line, i) => {
    const payload = { ...(line.payload as Record<string, unknown> | null) };
    // The child already received any prepaid item on the source order.
    delete payload.prepaid;
    return { ...line, id: newId(), saleId: billId, businessDate: day, lineNo: i + 1, createdAt: now,
      fnbTabSourceLineId: line.id, payload: { ...payload, fnbTabOrderNumber: ordered.get(line.saleId) } };
  }));
  const discounts = await tx.select().from(saleDiscount).where(inArray(saleDiscount.saleId, ids)).orderBy(asc(saleDiscount.sequence));
  if (discounts.length) await tx.insert(saleDiscount).values(discounts.map((discount, i) =>
    ({ ...discount, id: newId(), saleId: billId, businessDate: day, sequence: i + 1, benefitApplicationId: null })));
  await tx.update(fnbGuestTab).set({ settlementSaleId: billId }).where(eq(fnbGuestTab.id, tab.id));
  await tabAudit(tx, actor, 'fnb_tab.collection', tab.id, { saleId: billId, counterId: counter.id, amountSatang: totals.grossSatang });
  return { saleId: billId };
}

export async function leaveTabUnpaid(tx: Tx, actor: TabActor, tabId: string, now = new Date()) {
  await tabCounter(tx, actor);
  const tab = await lockTab(tx, actor, tabId);
  const detail = await readGuestTab(tx, actor, tabId);
  if (tab.leftAt) return detail;
  if (!detail.tab.balanceSatang) throw errors.conflict('FNB_TAB_NO_BALANCE', 'This tab has no unpaid balance.');
  await tx.update(fnbGuestTab).set({ leftAt: now, leftBy: actor.accountId }).where(eq(fnbGuestTab.id, tab.id));
  await tabAudit(tx, actor, 'fnb_tab.left_unpaid', tab.id, { balanceSatang: detail.tab.balanceSatang, stationId: actor.stationId });
  return readGuestTab(tx, actor, tabId);
}

export async function releaseTabCollection(tx: Tx, actor: TabActor, tabId: string, now = new Date()) {
  const counter = await tabCounter(tx, actor);
  const tab = await lockTab(tx, actor, tabId);
  if (tab.settlementSaleId) {
    const [bill] = await tx.select().from(sale).where(eq(sale.id, tab.settlementSaleId)).for('update');
    if (!bill || bill.status !== 'tendering') throw errors.conflict('FNB_TAB_COLLECTED', 'Collection has already completed.');
    if (bill.stationId !== counter.id) throw errors.conflict('FNB_TAB_COLLECTION_BUSY', 'Release the unpaid bill from its collecting counter.');
    await assertNoTabPayment(tx, bill.id);
    // Keep the cancelled bill in the audit trail. A later collection creates a new numbered receipt only when paid.
    await voidSale(tx, actor, bill.id, { reason: 'F&B tab collection released' }, now);
    await tx.update(fnbGuestTab).set({ settlementSaleId: null }).where(eq(fnbGuestTab.id, tab.id));
    await tabAudit(tx, actor, 'fnb_tab.collection_released', tab.id, { saleId: bill.id });
  }
  return readGuestTab(tx, actor, tabId);
}

export async function writeOffTab(tx: Tx, actor: TabActor, tabId: string, reason: string, now = new Date()) {
  const tab = await lockTab(tx, actor, tabId);
  if (tab.writtenOffAt) return readGuestTab(tx, actor, tabId);
  if (tab.settlementSaleId) throw errors.conflict('FNB_TAB_COLLECTION_BUSY', 'Resolve or release the collection before writing off a tab.');
  const detail = await readGuestTab(tx, actor, tabId);
  if (!detail.tab.balanceSatang) throw errors.conflict('FNB_TAB_NO_BALANCE', 'There is no balance to write off.');
  await tx.update(fnbGuestTab).set({ writtenOffAt: now, writtenOffBy: actor.accountId, writeOffReason: reason }).where(eq(fnbGuestTab.id, tab.id));
  await tabAudit(tx, actor, 'fnb_tab.write_off', tab.id, { reason, amountSatang: detail.tab.balanceSatang });
  return readGuestTab(tx, actor, tab.id);
}
