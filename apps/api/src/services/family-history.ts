import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { band, fnbGuestTab, fnbTabOrder, member, sale, saleAddition, saleExtension,
  saleLine, saleSupervisionAddition, walletEntry, walletKey } from '@oto/db';
import { listSales, type SaleListItem } from './sale';
import type { Exec } from './tx';

type VisitSale = { id: string; day: string; phone: string | null };
type Edge = { source: string | null; added: string | null };

/** Join explicit order links and verified member phones inside one park trading day. */
export function groupVisitSales(rows: readonly VisitSale[], links: readonly Edge[]): Map<string, string[]> {
  const parents = new Map(rows.map(row => [row.id, row.id]));
  const dates = new Map(rows.map(row => [row.id, row.day]));
  const root = (id: string) => {
    let current = id;
    while (parents.get(current) !== current) {
      const parent = parents.get(current)!;
      const grandparent = parents.get(parent)!;
      parents.set(current, grandparent);
      current = grandparent;
    }
    return current;
  };
  const join = (left: string | null, right: string | null) => {
    if (!left || !right || !parents.has(left) || !parents.has(right) || dates.get(left) !== dates.get(right)) return;
    const a = root(left), b = root(right);
    if (a !== b) parents.set(a < b ? b : a, a < b ? a : b);
  };
  const byPhone = new Map<string, string>();
  for (const row of rows) {
    if (!row.phone) continue;
    const key = row.day + '/' + row.phone;
    join(byPhone.get(key) ?? null, row.id);
    byPhone.set(key, row.id);
  }
  for (const edge of links) join(edge.source, edge.added);
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const key = root(row.id);
    const list = groups.get(key);
    if (list) list.push(row.id);
    else groups.set(key, [row.id]);
  }
  return groups;
}

export async function familyHistoryPage(db: Exec, operatorId: string, branchId: string, page: SaleListItem[]) {
  if (!page.length) return { sales: page };
  const days = [...new Set(page.map(row => row.businessDate))];
  const scope = and(eq(sale.operatorId, operatorId), eq(sale.branchId, branchId), inArray(sale.businessDate, days));
  const rows = await db.select({ id: sale.id, day: sale.businessDate, status: sale.status,
    phone: sql<string | null>`coalesce(${member.phone}, (select m.phone from crm.member m
      where m.operator_id = ${sale.operatorId} and m.phone = ${sale.customerPhone} limit 1))`,
  }).from(sale).leftJoin(member, and(eq(member.id, sale.memberId), eq(member.operatorId, operatorId))).where(scope);
  const scopedIds = db.select({ id: sale.id }).from(sale).where(scope);
  const [added, extensions, care, scannedLines, spends, tabs] = await Promise.all([
    db.select({ source: saleAddition.sourceSaleId, added: saleAddition.addedSaleId }).from(saleAddition)
      .where(inArray(saleAddition.addedSaleId, scopedIds)),
    db.select({ source: saleExtension.sourceSaleId, added: saleExtension.chargeSaleId }).from(saleExtension)
      .where(inArray(saleExtension.chargeSaleId, scopedIds)),
    db.select({ source: saleSupervisionAddition.sourceSaleId, added: saleSupervisionAddition.chargeSaleId }).from(saleSupervisionAddition)
      .where(inArray(saleSupervisionAddition.chargeSaleId, scopedIds)),
    db.selectDistinct({ source: band.saleId, added: saleLine.saleId }).from(saleLine).innerJoin(band, eq(band.id, saleLine.bandId))
      .where(and(eq(band.operatorId, operatorId), inArray(saleLine.saleId, scopedIds))),
    db.selectDistinct({ source: band.saleId, added: walletEntry.saleId }).from(walletEntry)
      .innerJoin(walletKey, and(eq(walletKey.walletId, walletEntry.walletId), eq(walletKey.kind, 'band'), eq(walletKey.operatorId, operatorId)))
      .innerJoin(band, and(eq(band.code, walletKey.value), eq(band.operatorId, operatorId), eq(band.branchId, branchId)))
      .where(and(eq(walletEntry.kind, 'spend'), eq(walletEntry.operatorId, operatorId), inArray(walletEntry.saleId, scopedIds))),
    db.select({ tabId: fnbGuestTab.id, admission: fnbGuestTab.admissionSaleId, settlement: fnbGuestTab.settlementSaleId,
      order: fnbTabOrder.saleId }).from(fnbGuestTab).innerJoin(fnbTabOrder, eq(fnbTabOrder.tabId, fnbGuestTab.id))
      .where(and(eq(fnbGuestTab.operatorId, operatorId), eq(fnbGuestTab.branchId, branchId),
        or(inArray(fnbTabOrder.saleId, scopedIds), inArray(fnbGuestTab.settlementSaleId, scopedIds)))),
  ]);
  const links: Edge[] = [...added, ...extensions, ...care, ...scannedLines, ...spends];
  const dates = new Map(rows.map(row => [row.id, row.day]));
  const paid = new Set(rows.filter(row => row.status === 'finalised' || row.status === 'refunded').map(row => row.id));
  const billedOrders = new Set<string>();
  const tabAnchors = new Map<string, string>();
  for (const tab of tabs) {
    if (tab.settlement && paid.has(tab.settlement)) billedOrders.add(tab.order);
    const key = tab.tabId + '/' + dates.get(tab.order);
    links.push({ source: tab.admission, added: tab.order }, { source: tab.settlement, added: tab.order },
      { source: tabAnchors.get(key) ?? null, added: tab.order });
    tabAnchors.set(key, tab.order);
  }
  const visible = new Set(page.map(row => row.id));
  const familyOf = new Map<string, string>();
  const missing: string[] = [];
  for (const [root, members] of groupVisitSales(rows, links)) {
    if (members.length < 2 || !members.some(id => visible.has(id))) continue;
    for (const id of members) {
      familyOf.set(id, root);
      if (!visible.has(id)) missing.push(id);
    }
  }
  const result = [...page];
  for (let start = 0; start < missing.length; start += 200) {
    const extra = await listSales(db, operatorId, { branchId, saleIds: missing.slice(start, start + 200), limit: 200, offset: 0 });
    result.push(...extra.sales);
  }
  return { sales: result.map(row => familyOf.has(row.id) ? { ...row, familyId: familyOf.get(row.id), ...(billedOrders.has(row.id) && { coveredByTabBill: true }) } : row) };
}
