import { describe, expect, it } from 'vitest';
import {
  computeLineBreakdown,
  groupAdultRules,
  priceCartLine,
  saleReceiptDocument,
  type PricingContext,
  type SalePrintSnapshot,
  type TicketCartLine,
} from '../src/index';

/**
 * SCRUM-1203 — A GROUP ADMISSION'S ACCOMPANYING ADULTS: included at ฿0, priced
 * by the one shared rule the till and the platform both apply, and named on the
 * receipt under the group line.
 */

const ctx: PricingContext = { mode: 'weekday', socks: { addOnId: 'a-socks', price: 0, label: 'Regular Socks' } };
const flat = (satang: number) => ({ weekday: satang, weekend: satang });

const groupLine = (kids: number, adults: number, adultRules: TicketCartLine['package']['adultRules']): TicketCartLine => ({
  id: 'g1',
  packageId: 'p-school',
  package: { prices: { tourist: flat(25_000), thai: flat(20_000) }, adultRules },
  tier: 'tourist',
  kids,
  adults,
  socks: 0,
  addOns: [],
  lineTotal: 0,
});

describe('SCRUM-1203 — accompanying adults are priced at ฿0', () => {
  it('children × price, whatever the number of adults, at every rate the ticket prices', () => {
    const rules = groupAdultRules(['tourist', 'thai']);
    expect(priceCartLine(groupLine(12, 2, rules), ctx)).toBe(12 * 25_000);
    expect(priceCartLine(groupLine(50, 50, rules), ctx)).toBe(50 * 25_000);
    expect(priceCartLine({ ...groupLine(3, 1, rules), tier: 'thai' }, ctx)).toBe(3 * 20_000);
    // The adults are counted, on a ฿0 row of their own.
    expect(computeLineBreakdown(groupLine(12, 2, rules), ctx)).toEqual([
      expect.objectContaining({ key: 'kids', quantity: 12, subtotal: 12 * 25_000 }),
      expect.objectContaining({ key: 'adults-free', quantity: 2, subtotal: 0 }),
    ]);
  });

  it('a ticket with no such rule still charges its adults, as before', () => {
    expect(priceCartLine(groupLine(12, 2, null), ctx)).toBe(14 * 25_000);
  });
});

describe('SCRUM-1203 — the group line on the receipt', () => {
  const line = (over: Partial<SalePrintSnapshot['lines'][number]>): SalePrintSnapshot['lines'][number] => ({
    id: 'l-kids', kind: 'kids', label: 'School Admission Ticket', quantity: 12, grossSatang: 12 * 20_000,
    ticket: true, payload: { campaign: { name: 'School Admission Ticket', voucherRequired: false, mode: 'group' } },
    stayHours: 8, stayDurationLabel: 'Full Day', ...over,
  });
  const snapshot = (lines: SalePrintSnapshot['lines']): SalePrintSnapshot => ({
    saleId: '018f0000-0000-7000-8000-0000005a1e04',
    receiptNumber: 'T1-000046',
    at: '2026-12-09T07:05:00.000Z',
    timezone: 'Asia/Bangkok',
    operatorName: 'OTO',
    branchName: 'HKT Central',
    staffName: 'ZZ TEST Staff',
    memberNickname: null,
    lines,
    subtotalSatang: 12 * 20_000,
    grossSatang: 12 * 20_000,
    taxBreakdown: {
      netSubtotal: 0, discountTotal: 0, serviceChargeTotal: 0, exclusiveTaxTotal: 0, inclusiveTaxTotal: 0, taxTotal: 0, categories: [],
    } as unknown as SalePrintSnapshot['taxBreakdown'],
    tenders: [],
    bands: [],
    orderChildren: [],
    note: null,
  });

  it('says how many accompanying adults came, included', () => {
    const doc = saleReceiptDocument(snapshot([
      line({}),
      line({ id: 'l-adults', kind: 'adults_free', label: 'Adults (free)', quantity: 2, grossSatang: 0 }),
    ]));
    const notes = doc.lines.map((l) => l.note);
    expect(notes).toContain('12 children × ฿200 per child');
    expect(notes).toContain('2 accompanying adults, included');
    const one = saleReceiptDocument(snapshot([
      line({}),
      line({ id: 'l-adults', kind: 'adults_free', label: 'Adults (free)', quantity: 1, grossSatang: 0 }),
    ]));
    expect(one.lines.map((l) => l.note)).toContain('1 accompanying adult, included');
  });

  it('a free adult on any other ticket prints as before', () => {
    const doc = saleReceiptDocument(snapshot([
      line({ id: 'l-adults', kind: 'adults_free', label: 'Adults (free)', quantity: 1, grossSatang: 0, payload: null }),
    ]));
    expect(doc.lines[0]!.note).toBeUndefined();
  });
});
