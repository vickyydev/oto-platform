import { describe, expect, it } from 'vitest';
import { priceCartLine, type TicketCampaign } from '@oto/shared';
import { buildCartPayload, localQuote, type CartIdentity, type SaleCartPayload } from '@/api/sales';
import { buildGroupLine, groupAdultsNoPrice, groupAdultsPayBlocked, GROUP_ADULTS_PAY_OFFLINE } from '@/lib/campaigns';
import { engineCartLine, packagePricingShape, pricingContext } from '@/lib/cartWire';
import { computeLineBreakdown, computeLineTotal, groupAdultUnitTHB, lineFreeNotes } from '@/lib/pricing';
import type { TicketType } from '@/types';

/**
 * SCRUM-1203 — "ADULTS FREE" OR "ADULTS PAY" ON A GROUP SALE. Staff choose,
 * per School or International sale, whether its accompanying adults go in free
 * (the starting choice, unchanged to the cent) or pay. When they pay, each is
 * charged the adult price set on the ticket in the Console for the day, priced
 * by the same shared rule the platform applies; the till sends the choice,
 * never a price. Every name and figure here is invented.
 */

const campaign = (over: Partial<TicketCampaign> & { name: string }): TicketCampaign => ({
  mode: 'standard', validFrom: null, validUntil: null, voucherRequired: false, fixedTier: null, goldenOption: null, ...over,
});
const school: TicketType = {
  id: 't-school', name: 'ZZ TEST School Admission', durationLabel: 'Full Day', hours: 8,
  prices: { tourist: { weekday: 250, weekend: 250 }, thai: { weekday: 250, weekend: 250 } },
  adultRules: { tourist: { kind: 'set_price', price: { weekday: 350, weekend: 500 } } },
  campaign: campaign({ name: 'ZZ TEST School Admission Ticket', mode: 'group' }),
};
const noAdultPrice: TicketType = { ...school, id: 't-intl', name: 'ZZ TEST International Admission', adultRules: undefined };
const identity: CartIdentity = {
  branchId: 'b-zz', stationId: 's-zz', tier: 'tourist', accountId: 'account-zz', accountName: 'ZZ TEST Reception',
};

describe('"Adults free", the starting choice, is exactly as before', () => {
  it('children × price, the adults on a ฿0 row, and nothing sent but the counts', () => {
    const line = buildGroupLine(school, 12, 'g1', false, 2);
    expect(line.groupAdultsPay).toBeUndefined();
    expect(line.lineTotal).toBe(12 * 250);
    expect(computeLineBreakdown(line, 'weekend').map((row) => [row.key, row.quantity, row.subtotal])).toEqual([
      ['kids', 12, 12 * 250],
      ['adults-free', 2, 0],
    ]);
    const quoted = localQuote([line], [], [], { mode: 'weekday' }).satang!;
    const payload = buildCartPayload([line], [], [], identity, quoted, { mode: 'weekday' });
    expect(payload.lines[0]).not.toHaveProperty('groupAdultsPay');
    expect(payload.lines[0]).toMatchObject({ adults: 2, lineTotalSatang: 12 * 25_000 });
  });
});

describe('"Adults pay": each accompanying adult at the ticket\'s adult price for the day', () => {
  it('weekday ฿350 and weekend ฿500, from the ticket, on the line, its rows and its notes', () => {
    const line = buildGroupLine(school, 12, 'g1', false, 2, true);
    expect(line.groupAdultsPay).toBe(true);
    expect(computeLineTotal(line, 'weekday')).toBe(12 * 250 + 2 * 350);
    expect(computeLineTotal(line, 'weekend')).toBe(12 * 250 + 2 * 500);
    expect(computeLineBreakdown(line, 'weekday').map((row) => [row.key, row.label, row.quantity, row.unitPrice, row.subtotal])).toEqual([
      ['kids', 'Kids', 12, 250, 12 * 250],
      ['adults', 'Adults', 2, 350, 700],
    ]);
    expect(lineFreeNotes(line, 'weekday').adults).toBeUndefined();
    // A change of adults on the order panel keeps the choice and prices it.
    expect(computeLineTotal({ ...line, adults: 5 }, 'weekday')).toBe(12 * 250 + 5 * 350);
    expect(groupAdultUnitTHB(school, 'tourist', 'weekday')).toBe(350);
    expect(groupAdultUnitTHB(school, 'tourist', 'weekend')).toBe(500);
  });

  it('the till sends the choice, and the platform\'s engine prices it to the same satang', () => {
    const line = { ...buildGroupLine(school, 12, 'g1', false, 2, true), lineTotal: 12 * 250 + 2 * 350 };
    const quoted = localQuote([line], [], [], { mode: 'weekday' }).satang!;
    const payload = buildCartPayload([line], [], [], identity, quoted, { mode: 'weekday' });
    expect(payload.lines[0]).toMatchObject({ kids: 12, adults: 2, groupAdultsPay: true });
    // No price for the adults travels: only the counts and the choice.
    expect(Object.keys(payload.lines[0]!).some((key) => /adult.*(price|satang)/i.test(key))).toBe(false);
    const engine = priceCartLine(engineCartLine(line), pricingContext('weekday'));
    expect(engine).toBe(12 * 25_000 + 2 * 35_000);
    expect(packagePricingShape(school, true).adultRules?.tourist).toEqual({ kind: 'set_price', price: { weekday: 35_000, weekend: 50_000 } });
    expect(packagePricingShape(school).adultRules?.tourist).toMatchObject({ kind: 'free_adults' });
  });
});

describe('when "Adults pay" is greyed', () => {
  it('a ticket with no adult price set in the Console (none, or ฿0 today)', () => {
    expect(groupAdultUnitTHB(noAdultPrice, 'tourist', 'weekday')).toBe(0);
    // It says what to do: where in the Console the adult price is set.
    expect(groupAdultsPayBlocked(0, false, noAdultPrice.name)).toBe(groupAdultsNoPrice(noAdultPrice.name));
    expect(groupAdultsNoPrice(noAdultPrice.name)).toBe(
      'Adults pay is locked: this ticket has no adult price. Set it in the Console: Tickets → ZZ TEST International Admission → Adult price. Until then adults are free on this sale.',
    );
    const zero: TicketType = { ...school, adultRules: { tourist: { kind: 'set_price', price: { weekday: 0, weekend: 0 } } } };
    expect(groupAdultUnitTHB(zero, 'tourist', 'weekday')).toBe(0);
    // "Same as kid price" is not an adult price set on the ticket.
    const sameAsKid: TicketType = { ...school, adultRules: { tourist: { kind: 'same_as_kid' } } };
    expect(groupAdultUnitTHB(sameAsKid, 'tourist', 'weekday')).toBe(0);
    // A line that somehow carries the choice with no price keeps its adults free.
    expect(buildGroupLine(noAdultPrice, 12, 'g1', false, 2, true).lineTotal).toBe(12 * 250);
  });

  it('offline: Adults free still sells', () => {
    expect(groupAdultsPayBlocked(350, true, school.name)).toBe(GROUP_ADULTS_PAY_OFFLINE);
    expect(groupAdultsPayBlocked(350, false, school.name)).toBeNull();
  });
});

describe('the counter box never takes "Adults pay"', () => {
  it('is refused on the box lane in plain words, before the box is asked', async () => {
    const { GROUP_ADULTS_PAY_NEEDS_INTERNET, cartChargesGroupAdults, finaliseOnBox, rungUpOnBox } = await import('@/api/boxSales');
    const cartOf = (groupAdultsPay?: boolean) => ({
      branchId: 'zz-branch', stationId: 'zz-station', tier: 'tourist', items: [], promos: [], manualDiscounts: [],
      lines: [{ id: 'zz-line', packageId: 'zz-package', kids: 12, adults: 2, socks: 0, addOns: [], lineTotalSatang: 370_000,
        ...(groupAdultsPay ? { groupAdultsPay } : {}) }],
    }) as unknown as SaleCartPayload;
    const saleOf = (cart: SaleCartPayload) => ({
      stationId: 'zz-station', saleId: 'zz-sale', actionId: 'zz-action', occurredAt: new Date().toISOString(), cart, visitId: null, note: null,
    });
    expect(cartChargesGroupAdults(cartOf(true))).toBe(true);
    expect(cartChargesGroupAdults(cartOf())).toBe(false);
    await expect(rungUpOnBox(saleOf(cartOf(true)))).rejects.toThrow(GROUP_ADULTS_PAY_NEEDS_INTERNET);
    await expect(finaliseOnBox({ ...saleOf(cartOf(true)), lane: 'platform', answer: null }, undefined, 'zz-press')).rejects.toThrow(
      GROUP_ADULTS_PAY_NEEDS_INTERNET,
    );
    expect(GROUP_ADULTS_PAY_NEEDS_INTERNET).toBe(
      'Charging the accompanying adults needs the internet — this counter is offline. Choose Adults free, or take this sale when the connection is back.',
    );
  });
});
