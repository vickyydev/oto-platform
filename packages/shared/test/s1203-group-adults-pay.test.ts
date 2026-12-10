import { describe, expect, it } from 'vitest';
import {
  computeLineBreakdown,
  groupAdultPricePair,
  groupAdultRules,
  groupAdultRulesFor,
  groupAdultUnit,
  priceCartLine,
  saleReceiptDocument,
  type PricingContext,
  type SalePrintSnapshot,
  type TicketCartLine,
} from '../src/index';

/**
 * SCRUM-1203 — "ADULTS PAY" ON A GROUP SALE. The one shared rule the till, the
 * platform and the box read: free stays free to the satang; paying adults are
 * each charged the adult price set on the ticket for the day; a ticket with
 * none has no "Adults pay"; the receipt names the paid adults under the group.
 */

const flat = (satang: number) => ({ weekday: satang, weekend: satang });
const ctx = (mode: 'weekday' | 'weekend'): PricingContext => ({
  mode, socks: { addOnId: 'a-socks', price: 0, label: 'Regular Socks' },
});
const ticketRules = { tourist: { kind: 'set_price' as const, price: { weekday: 35_000, weekend: 50_000 } } };
const groupLine = (adultRules: TicketCartLine['package']['adultRules']): TicketCartLine => ({
  id: 'g1', packageId: 'p-school', package: { prices: { tourist: flat(25_000) }, adultRules },
  tier: 'tourist', kids: 12, adults: 2, socks: 0, addOns: [], lineTotal: 0,
});

describe('the adult price a group\'s paying adults are charged', () => {
  it('is the ticket\'s "Set adult price", or the price a "Free adults, then charge" rule charges', () => {
    expect(groupAdultPricePair(ticketRules.tourist)).toEqual({ weekday: 35_000, weekend: 50_000 });
    expect(groupAdultPricePair({ kind: 'free_adults', freeAdults: 1, overflow: 'set_price', price: flat(30_000) })).toEqual(flat(30_000));
    expect(groupAdultUnit(ticketRules.tourist, 'weekday')).toBe(35_000);
    expect(groupAdultUnit(ticketRules.tourist, 'weekend')).toBe(50_000);
  });

  it('is none for "Same as kid price", no rule, or free adults with no price of their own', () => {
    expect(groupAdultPricePair({ kind: 'same_as_kid' })).toBeNull();
    expect(groupAdultPricePair(undefined)).toBeNull();
    expect(groupAdultPricePair({ kind: 'free_adults', freeAdults: 2, overflow: 'same_as_kid' })).toBeNull();
    expect(groupAdultUnit(undefined, 'weekday')).toBe(0);
    expect(groupAdultUnit({ kind: 'set_price', price: flat(0) }, 'weekend')).toBe(0);
  });
});

describe('a group line priced by the choice', () => {
  it('"Adults free" is the rule as before, to the satang', () => {
    expect(groupAdultRulesFor(ticketRules, ['tourist'], false)).toEqual(groupAdultRules(['tourist']));
    expect(priceCartLine(groupLine(groupAdultRulesFor(ticketRules, ['tourist'], false)), ctx('weekend'))).toBe(12 * 25_000);
  });

  it('"Adults pay": every adult at the ticket\'s price for the day, on a paid Adults row', () => {
    const rules = groupAdultRulesFor(ticketRules, ['tourist'], true);
    expect(priceCartLine(groupLine(rules), ctx('weekday'))).toBe(12 * 25_000 + 2 * 35_000);
    expect(priceCartLine(groupLine(rules), ctx('weekend'))).toBe(12 * 25_000 + 2 * 50_000);
    expect(computeLineBreakdown(groupLine(rules), ctx('weekday'))).toEqual([
      expect.objectContaining({ key: 'kids', quantity: 12, subtotal: 12 * 25_000 }),
      expect.objectContaining({ key: 'adults', kind: 'adults', quantity: 2, unitPrice: 35_000, subtotal: 70_000 }),
    ]);
  });

  it('a rate with no adult price keeps its adults free (the platform refuses such a sale first)', () => {
    const rules = groupAdultRulesFor(null, ['tourist', 'thai'], true);
    expect(rules).toEqual(groupAdultRules(['tourist', 'thai']));
  });
});

describe('the receipt', () => {
  it('names the paid accompanying adults under the group line', () => {
    const line = (over: Partial<SalePrintSnapshot['lines'][number]>): SalePrintSnapshot['lines'][number] => ({
      id: 'l-kids', kind: 'kids', label: 'School Admission Ticket', quantity: 12, grossSatang: 12 * 25_000,
      ticket: true, payload: { campaign: { name: 'School Admission Ticket', voucherRequired: false, mode: 'group' } },
      stayHours: 8, stayDurationLabel: 'Full Day', ...over,
    });
    const doc = saleReceiptDocument({
      saleId: '018f0000-0000-7000-8000-0000005a1e05', receiptNumber: 'T1-000047', at: '2026-12-10T07:05:00.000Z',
      timezone: 'Asia/Bangkok', operatorName: 'OTO', branchName: 'HKT Central', staffName: 'ZZ TEST Staff', memberNickname: null,
      lines: [line({}), line({ id: 'l-adults', kind: 'adults_paid', label: 'Adults', quantity: 2, grossSatang: 70_000 })],
      subtotalSatang: 370_000, grossSatang: 370_000,
      taxBreakdown: {
        netSubtotal: 0, discountTotal: 0, serviceChargeTotal: 0, exclusiveTaxTotal: 0, inclusiveTaxTotal: 0, taxTotal: 0, categories: [],
      } as unknown as SalePrintSnapshot['taxBreakdown'],
      tenders: [], bands: [], orderChildren: [], note: null,
    });
    const notes = doc.lines.map((l) => l.note);
    expect(notes).toContain('12 children × ฿250 per child');
    expect(notes).toContain('2 accompanying adults × ฿350 per adult');
  });
});
