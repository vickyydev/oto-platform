import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { FamilyHistoryRows, FamilyOrders, familyTotal } from '@/components/history/FamilyOrders';
import type { HistoryTxn } from '@/api/history';

Object.assign(globalThis, { React });

function order(id: string, kind: HistoryTxn['kind'], gross: number, refund = 0, covered = false): HistoryTxn {
  return { id, kind, reference: id, total: gross / 100, customerLabel: 'ZZ TEST Family', operatorName: 'ZZ TEST Till',
    status: 'paid', badge: 'paid', createdAt: '2026-12-12T01:00:00Z',
    ledger: { familyId: 'family', totals: { grossSatang: gross, refundedSatang: refund }, coveredByTabBill: covered },
  } as unknown as HistoryTxn;
}

it('counts settlement once, subtracts a refund and opens the matching receipt inside the whole family', () => {
  const ticket = order('T1-000001', 'ticket', 75000, 5000);
  const food = order('F1-000002', 'fnb', 15000, 0, true);
  const bill = order('F1-000003', 'fnb', 15000);
  const shop = order('S1-000004', 'merch', 3000);
  const rows = [ticket, food, bill, shop];
  expect(familyTotal(rows)).toBe(88000);
  const filtered = renderToStaticMarkup(createElement(FamilyHistoryRows, { all: rows, visible: [food],
    filtered: true, openFamily() {}, openSale() {} }));
  expect(filtered).toContain('4 orders');
  expect(filtered).toContain(food.reference);
  expect(filtered).not.toContain(shop.reference);
  const view = renderToStaticMarkup(createElement(FamilyOrders, {
    rows, focus: { id: 'family', saleId: food.id }, back() {}, openSale() {},
  }));
  for (const item of rows) expect(view).toContain(item.reference);
  for (const heading of ['Tickets and care', 'F&amp;B', 'Shop']) expect(view).toContain(heading);
});
