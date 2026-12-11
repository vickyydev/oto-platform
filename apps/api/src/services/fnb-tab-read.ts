import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { account, branch, employee, fnbGuestTab, fnbTabOrder, member, paymentAttempt, prepSlipPrint, printJob, sale, saleLine, station } from '@oto/db';
import { normalizePhone, PAYMENT_ATTEMPT_TAKEN_STATUSES, type FnbTabLookup, type FnbTabRead, type FnbTabRow } from '@oto/shared';
import { errors } from '../lib/errors';
import { findBandsByCode } from './bands';
import { tabGateDepartures } from './fnb-tab-departures';
import type { Exec } from './tx';

export interface TabScope { operatorId: string; branchId: string }
export interface TabActor extends TabScope { accountId: string; stationId: string | null; requestId: string }
export const tabScope = (scope: TabScope) =>
  and(eq(fnbGuestTab.operatorId, scope.operatorId), eq(fnbGuestTab.branchId, scope.branchId));

export async function tabSettings(db: Exec, scope: TabScope) {
  const [park] = await db.select({ enabled: branch.fnbGuestTabsEnabled }).from(branch)
    .where(and(eq(branch.id, scope.branchId), eq(branch.operatorId, scope.operatorId)));
  if (!park) throw errors.notFound('Park not found');
  return park;
}

export async function tabBand(db: Exec, scope: TabScope, key: string) {
  const matches = await findBandsByCode(db, scope.operatorId, key, scope.branchId);
  if (matches.length !== 1 || matches[0]!.status !== 'active') throw errors.notFound('Active wristband not found at this park');
  return matches[0]!;
}

async function summaries(db: Exec, scope: TabScope, query: FnbTabLookup, id?: string): Promise<FnbTabRow[]> {
  const predicates = [tabScope(scope)];
  if (id) predicates.push(eq(fnbGuestTab.id, id));
  if (query.admissionSaleId) predicates.push(eq(fnbGuestTab.admissionSaleId, query.admissionSaleId));
  if (query.draftSaleId) {
    const [draft] = await db.select({ memberId: sale.memberId }).from(sale)
      .where(and(eq(sale.id, query.draftSaleId), eq(sale.operatorId, scope.operatorId), eq(sale.branchId, scope.branchId)));
    if (!draft) throw errors.notFound('F&B order not found at this park');
    if (draft.memberId) predicates.push(eq(fnbGuestTab.memberId, draft.memberId));
  }
  if (query.band) {
    const held = await tabBand(db, scope, query.band);
    predicates.push(or(held.saleId ? eq(fnbGuestTab.admissionSaleId, held.saleId) : undefined,
      inArray(fnbGuestTab.id, db.select({ id: fnbTabOrder.tabId }).from(fnbTabOrder).where(eq(fnbTabOrder.bandId, held.id)))));
  }
  if (query.saleId) predicates.push(or(eq(fnbGuestTab.settlementSaleId, query.saleId),
    inArray(fnbGuestTab.id, db.select({ id: fnbTabOrder.tabId }).from(fnbTabOrder).where(eq(fnbTabOrder.saleId, query.saleId)))));
  const search = query.search?.trim();
  if (search) {
    const found = /^(?:FB[- ]?)?(\d{1,9})$/i.exec(search);
    const term = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
    predicates.push(or(found ? eq(fnbGuestTab.reference, Number(found[1])) : undefined,
      ilike(fnbGuestTab.label, term), ilike(member.nickname, term), eq(member.phone, normalizePhone(search) ?? search)));
  }
  const tabs = await db.select({ tab: fnbGuestTab, name: member.nickname, billState: sale.status, receipt: sale.receiptNumber })
    .from(fnbGuestTab).leftJoin(member, eq(member.id, fnbGuestTab.memberId))
    .leftJoin(sale, eq(sale.id, fnbGuestTab.settlementSaleId))
    .where(and(...predicates, !id && !query.saleId && !search
      ? and(isNull(fnbGuestTab.writtenOffAt), or(isNull(sale.id), eq(sale.status, 'tendering'), eq(sale.status, 'paid'))) : undefined))
    .orderBy(desc(fnbGuestTab.openedAt));
  if (!tabs.length) return [];
  const sums = await db.select({ tabId: fnbTabOrder.tabId,
    total: sql<number>`coalesce(sum(${sale.grossSatang}),0)`.mapWith(Number), count: sql<number>`count(*)`.mapWith(Number) })
    .from(fnbTabOrder).innerJoin(sale, eq(sale.id, fnbTabOrder.saleId))
    .where(and(inArray(fnbTabOrder.tabId, tabs.map(t => t.tab.id)), isNull(fnbTabOrder.cancelledAt))).groupBy(fnbTabOrder.tabId);
  const billIds = tabs.flatMap(t => t.tab.settlementSaleId ? [t.tab.settlementSaleId] : []);
  const payments = billIds.length ? await db.select({ saleId: paymentAttempt.saleId,
    total: sql<number>`sum(${paymentAttempt.amountSatang})`.mapWith(Number) }).from(paymentAttempt)
    .where(and(inArray(paymentAttempt.saleId, billIds), inArray(paymentAttempt.status, [...PAYMENT_ATTEMPT_TAKEN_STATUSES]))).groupBy(paymentAttempt.saleId) : [];
  const orders = new Map(sums.map(row => [row.tabId, row]));
  const taken = new Map(payments.map(row => [row.saleId, row.total]));
  const departures = await tabGateDepartures(db, tabs.filter(({ tab, billState }) => tab.admissionSaleId && !tab.leftAt && !tab.writtenOffAt
    && (billState === null || billState === 'tendering' || billState === 'paid')).map(({ tab }) => tab.id));
  return tabs.map(({ tab, name, billState, receipt }): FnbTabRow => {
    const group = orders.get(tab.id);
    const state = tab.writtenOffAt ? 'written_off' : !group ? 'cancelled'
      : billState === 'finalised' || billState === 'refunded' ? 'settled' : tab.settlementSaleId ? 'collecting' : 'open';
    const total = group?.total ?? 0;
    const outstanding = state === 'open' || state === 'collecting';
    return { id: tab.id, reference: tab.reference, label: tab.label ?? name, openedAt: tab.openedAt.toISOString(),
      state, leftAt: (tab.leftAt ?? departures.get(tab.id))?.toISOString() ?? null,
      departureSource: tab.leftAt ? 'staff' : departures.has(tab.id) ? 'exit_gate' : null,
      settlementSaleId: tab.settlementSaleId, receipt,
      totalSatang: total, balanceSatang: outstanding ? Math.max(0, total - (taken.get(tab.settlementSaleId) ?? 0)) : 0,
      orderCount: group?.count ?? 0 };
  }).filter(t => id || query.saleId || search || t.state !== 'cancelled');
}

export async function listGuestTabs(db: Exec, scope: TabScope, query: FnbTabLookup) {
  const settings = await tabSettings(db, scope);
  return { ...settings, tabs: await summaries(db, scope, query) };
}

export async function readGuestTab(db: Exec, scope: TabScope, id: string): Promise<FnbTabRead> {
  const [tab] = await summaries(db, scope, {}, id);
  if (!tab) throw errors.notFound('F&B tab not found at this park');
  const rows = await db.select({ order: fnbTabOrder, amount: sale.grossSatang, till: station.name,
    cashier: sql<string | null>`coalesce(${employee.nickname}, ${employee.name})` })
    .from(fnbTabOrder).innerJoin(sale, eq(sale.id, fnbTabOrder.saleId)).innerJoin(station, eq(station.id, sale.stationId))
    .innerJoin(account, eq(account.id, fnbTabOrder.addedBy)).leftJoin(employee, eq(employee.id, account.employeeId))
    .where(eq(fnbTabOrder.tabId, id)).orderBy(asc(fnbTabOrder.number));
  const ids = rows.map(r => r.order.saleId);
  const lines = ids.length ? await db.select().from(saleLine).where(inArray(saleLine.saleId, ids)).orderBy(asc(saleLine.lineNo)) : [];
  const jobs = ids.length ? await db.select({ id: prepSlipPrint.id, saleId: prepSlipPrint.saleId, station: prepSlipPrint.station,
    status: printJob.status, slipStatus: prepSlipPrint.status, variant: prepSlipPrint.variant })
    .from(prepSlipPrint).leftJoin(printJob, eq(printJob.id, prepSlipPrint.printJobId))
    .where(and(inArray(prepSlipPrint.saleId, ids), eq(prepSlipPrint.source, 'fnb_tab'))).orderBy(asc(prepSlipPrint.createdAt)) : [];
  return { tab, orders: rows.map(({ order, amount, till, cashier }) => {
    const items = lines.filter(l => l.saleId === order.saleId);
    return { saleId: order.saleId, number: order.number, addedAt: order.addedAt.toISOString(),
      cancelledAt: order.cancelledAt?.toISOString() ?? null, cashier, station: till, amountSatang: amount,
      pickupCode: (items[0]?.payload as { pickupCode?: string } | null)?.pickupCode ?? null,
      items: items.map(l => ({ label: l.label, quantity: l.quantity, amountSatang: l.grossSatang })),
      slips: jobs.filter(j => j.saleId === order.saleId).map(j => ({ id: j.id, kind: j.station === 'kitchen' ? 'kitchen_ticket' : 'bar_ticket',
        status: j.status ?? j.slipStatus, variant: j.variant })) };
  }) };
}
