import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { branch, fnbGuestTab, fnbTabOrder, paymentAttempt, sale, saleHold, saleLine, station, stockMovement } from '@oto/db';
import { isPaymentReversalPending, PAYMENT_ATTEMPT_TAKEN_STATUSES, PAYMENT_ATTEMPT_TERMINAL_STATUSES, type FnbTabOrderInput } from '@oto/shared';
import { errors } from '../lib/errors';
import { audit } from './audit';
import { assertSalePrepaidServable, redeemSalePrepaid } from './band-food';
import { assertSaleBenefitsLive, releaseSaleBenefits } from './benefit-checkout';
import { assertDayTakesPayments } from './closed-day-payments';
import { bindFoodNumber } from './food-pickup';
import { readGuestTab, tabBand, tabScope, type TabActor } from './fnb-tab-read';
import { assertSalePromoUsesLeft } from './promo-codes';
import { prepareTabSlips } from './fnb-tab-slips';
import { applyMovements, assertRetailStockAtPayment, takeStockForClose } from './stock';
import type { Tx } from './tx';
import { assertSaleVouchersHeld, consumeSaleVouchers } from './vouchers';

export async function tabCounter(tx: Tx, actor: TabActor) {
  if (!actor.stationId) throw errors.forbidden('Select a counter to change an F&B tab.');
  const [counter] = await tx.select().from(station).where(and(eq(station.id, actor.stationId),
    eq(station.operatorId, actor.operatorId), eq(station.branchId, actor.branchId)));
  if (!counter || counter.archivedAt) throw errors.forbidden('Select a counter at this park.');
  return counter;
}

export async function lockTab(tx: Tx, actor: TabActor, id: string) {
  const [tab] = await tx.select().from(fnbGuestTab).where(and(tabScope(actor), eq(fnbGuestTab.id, id))).for('update');
  if (!tab) throw errors.notFound('F&B tab not found at this park');
  return tab;
}

export const tabAudit = (tx: Tx, who: TabActor, action: string, id: string, after: Record<string, unknown>) =>
  audit.record(tx, { actorAccountId: who.accountId, operatorId: who.operatorId, branchId: who.branchId,
    requestId: who.requestId, action, entityType: 'fnb_guest_tab', entityId: id, after });

export async function assertNoTabPayment(tx: Tx, id: string) {
  const attempts = await tx.select({ status: paymentAttempt.status, payload: paymentAttempt.payload })
    .from(paymentAttempt).where(eq(paymentAttempt.saleId, id));
  if (attempts.some(a => PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status) || !PAYMENT_ATTEMPT_TERMINAL_STATUSES.includes(a.status) || isPaymentReversalPending(a.payload))) {
    throw errors.conflict('FNB_TAB_PAYMENT_STARTED', 'A payment has already started. Resolve it on the payment screen first.');
  }
}

/** The saved draft is the durable order. Its sale row lock serialises a normal tender with Pay later. */
export async function addFnbTabOrder(tx: Tx, actor: TabActor, input: FnbTabOrderInput, now = new Date()) {
  const counter = await tabCounter(tx, actor);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'fnb-tab:' + input.tabId}, 0))`);
  const [source] = await tx.select().from(sale).where(and(eq(sale.id, input.saleId),
    eq(sale.operatorId, actor.operatorId), eq(sale.branchId, actor.branchId))).for('update');
  if (!source) throw errors.notFound('F&B order not found at this park');
  const [already] = await tx.select().from(fnbTabOrder).where(eq(fnbTabOrder.saleId, source.id));
  if (already) {
    if (already.tabId !== input.tabId) throw errors.conflict('FNB_TAB_ALREADY_SENT', 'This order was sent to a different tab.');
    return readGuestTab(tx, actor, input.tabId);
  }
  const [park] = await tx.select({ enabled: branch.fnbGuestTabsEnabled }).from(branch)
    .where(and(eq(branch.id, actor.branchId), eq(branch.operatorId, actor.operatorId))).for('share');
  if (!park?.enabled) throw errors.conflict('FNB_TABS_DISABLED', 'This park is currently settling existing tabs only.');
  if (source.stationId !== counter.id || source.status !== 'tendering' || source.salesChannel !== 'fnb' || source.fnbTabBill) {
    throw errors.conflict('FNB_TAB_ORDER_INELIGIBLE', 'Open a fresh unpaid F&B order from this counter.');
  }
  const [hold] = await tx.select({ id: saleHold.id }).from(saleHold).where(and(eq(saleHold.saleId, source.id), isNull(saleHold.releasedAt)));
  if (hold) throw errors.conflict('FNB_TAB_ORDER_HELD', 'Resume the held order first.');
  await assertNoTabPayment(tx, source.id);
  await assertDayTakesPayments(tx, actor.operatorId, actor.branchId, source.businessDate);
  const heldBand = input.band ? await tabBand(tx, actor, input.band) : null;
  const memberId = source.memberId ?? heldBand?.memberId ?? null;
  if (input.create) {
    const [created] = await tx.insert(fnbGuestTab).values({ id: input.tabId, operatorId: actor.operatorId, branchId: actor.branchId,
      label: input.label || null, memberId, admissionSaleId: heldBand?.saleId ?? null,
      openedBy: actor.accountId, openedAt: now }).onConflictDoNothing().returning({ id: fnbGuestTab.id });
    if (!created) throw errors.conflict('FNB_TAB_ALREADY_OPEN', 'This tab already exists. Open it to confirm the next order.');
  }
  const tab = await lockTab(tx, actor, input.tabId);
  if (tab.leftAt || tab.settlementSaleId || tab.writtenOffAt) throw errors.conflict('FNB_TAB_CLOSED', 'This tab is no longer accepting orders.');
  if (heldBand?.saleId && tab.admissionSaleId && heldBand.saleId !== tab.admissionSaleId) {
    throw errors.conflict('FNB_TAB_OTHER_FAMILY', 'The wristband belongs to a different admission.');
  }
  const sameAdmission = Boolean(heldBand?.saleId && heldBand.saleId === tab.admissionSaleId);
  if (memberId && tab.memberId && memberId !== tab.memberId && !sameAdmission) {
    throw errors.conflict('FNB_TAB_OTHER_CUSTOMER', 'The order and tab belong to different customers.');
  }
  if ((!tab.memberId && memberId) || (!tab.admissionSaleId && heldBand?.saleId)) {
    await tx.update(fnbGuestTab).set({ memberId: tab.memberId ?? memberId,
      admissionSaleId: tab.admissionSaleId ?? heldBand?.saleId ?? null }).where(eq(fnbGuestTab.id, tab.id));
  }
  const lines = await tx.select().from(saleLine).where(eq(saleLine.saleId, source.id)).orderBy(asc(saleLine.lineNo));
  if (!lines.length || lines.some(l => l.kind !== 'fnb_item')) throw errors.conflict('FNB_TAB_CONTENTS', 'Only F&B items can go on this tab.');
  const [previous] = await tx.select({ number: sql<number>`coalesce(max(${fnbTabOrder.number}), 0)`.mapWith(Number),
    active: sql<number>`count(*) filter (where ${fnbTabOrder.cancelledAt} is null)`.mapWith(Number) })
    .from(fnbTabOrder).where(eq(fnbTabOrder.tabId, tab.id));
  if (!input.create && previous?.number && !previous.active) {
    throw errors.conflict('FNB_TAB_CLOSED', 'All orders on this tab were cancelled. Start a new tab.');
  }
  const number = (previous?.number ?? 0) + 1;
  const first = lines[0]!.payload as { pickupCode?: string } | null;
  const pickupCode = first?.pickupCode ?? input.pickupCode ?? `T${tab.reference}-${number}`;
  if (!first?.pickupCode) {
    await bindFoodNumber(tx, counter, actor.accountId, source.id, pickupCode);
    for (const line of lines) await tx.update(saleLine).set({
      payload: { ...(line.payload as Record<string, unknown> | null), pickupCode },
    }).where(eq(saleLine.id, line.id));
  }
  const voucherScope = { saleId: source.id, operatorId: actor.operatorId, branchId: actor.branchId, stationId: counter.id };
  await assertSalePromoUsesLeft(tx, source);
  await assertSaleBenefitsLive(tx, source.id);
  await assertSaleVouchersHeld(tx, voucherScope, now);
  await assertSalePrepaidServable(tx, source);
  await assertRetailStockAtPayment(tx, source);
  const { prizes } = await consumeSaleVouchers(tx, voucherScope, actor, now);
  await takeStockForClose(tx, source, { actorAccountId: actor.accountId, requestId: actor.requestId, offline: false, now }, prizes);
  await redeemSalePrepaid(tx, source, { accountId: actor.accountId, requestId: actor.requestId }, now, 'refuse');
  await tx.insert(fnbTabOrder).values({ saleId: source.id, tabId: tab.id, bandId: heldBand?.id ?? null,
    number, addedAt: now, addedBy: actor.accountId });
  await tx.update(sale).set({ status: 'on_tab' }).where(eq(sale.id, source.id));
  await prepareTabSlips(tx, actor, source, counter, `FB-${tab.reference}/${number}`, now);
  await tabAudit(tx, actor, 'fnb_tab.order', tab.id, { saleId: source.id, number, stationId: counter.id, amountSatang: source.grossSatang });
  return readGuestTab(tx, actor, tab.id);
}

export async function cancelTabOrder(tx: Tx, actor: TabActor, tabId: string, saleId: string,
  input: { reason: string; stock: 'prepared' | 'returned' }, now = new Date()) {
  const tab = await lockTab(tx, actor, tabId);
  const [entry] = await tx.select({ order: fnbTabOrder, source: sale, counter: station }).from(fnbTabOrder)
    .innerJoin(sale, eq(sale.id, fnbTabOrder.saleId)).innerJoin(station, eq(station.id, sale.stationId))
    .where(and(eq(fnbTabOrder.tabId, tab.id), eq(fnbTabOrder.saleId, saleId)));
  if (!entry) throw errors.notFound('Order not found on this tab');
  if (entry.order.cancelledAt) return readGuestTab(tx, actor, tabId);
  if (tab.settlementSaleId || tab.writtenOffAt) throw errors.conflict('FNB_TAB_CLOSED', 'Resolve the collection before changing this order. A paid tab is refunded from History.');
  if (input.stock === 'returned') {
    const issued = await tx.select().from(stockMovement).where(and(eq(stockMovement.saleId, saleId), eq(stockMovement.kind, 'sale')));
    await applyMovements(tx, { operatorId: actor.operatorId, branchId: actor.branchId, stationId: entry.counter.id,
      actorAccountId: actor.accountId, businessDate: entry.source.businessDate, occurredAt: now },
    issued.filter(m => m.quantity < 0).map(m => ({ kind: 'adjust', stockItemId: m.stockItemId, stockLocationId: m.stockLocationId,
      quantity: -m.quantity, actionId: `tab-return:${m.id}`, saleId, saleLineId: m.saleLineId,
      reason: input.reason, unitCostSatang: m.unitCostSatang })));
  }
  await prepareTabSlips(tx, actor, entry.source, entry.counter, `FB-${tab.reference}/${entry.order.number}`, now, input.reason);
  await tx.update(fnbTabOrder).set({ cancelledAt: now, cancelledBy: actor.accountId, cancelReason: input.reason }).where(eq(fnbTabOrder.saleId, saleId));
  await tx.update(sale).set({ status: 'voided', voidedAt: now, voidedByAccountId: actor.accountId, voidReason: input.reason }).where(eq(sale.id, saleId));
  await releaseSaleBenefits(tx, saleId, actor, 'voided', now);
  await tabAudit(tx, actor, 'fnb_tab.order_cancelled', tabId, { saleId, reason: input.reason, stock: input.stock });
  return readGuestTab(tx, actor, tabId);
}
