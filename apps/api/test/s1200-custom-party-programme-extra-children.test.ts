import { describe, expect, it } from 'vitest';
import { composePartySettlement } from '@oto/shared';
import type { SeamEventPackage } from '../src/services/otoapp-events';
import { partyPlanOfRow } from '../src/services/party-plan';

/**
 * SCRUM-1200: on a Custom Party built at the POS a programme charges its extra children, the kids
 * above its limit, as the till showed them: the line "<programme>: extra child" stored under the
 * programme (an add-on, or an included line when free as agreed) gives the price, the kids give the
 * count. The line is charged once, as the programme's extra children. A programme with a limit and
 * no extra-child price charges none and blocks nothing. A fixed package is exactly as before.
 */

const show = (o: Record<string, unknown> = {}) => ({
  template_id: '0193f9a0-0000-7000-8000-0000000000a1',
  name: 'ZZ TEST Magic show',
  category: 'show',
  duration_minutes: 30,
  age_range: null,
  max_kids: 20,
  price_satang: 300_000,
  extra_children: 10,
  extra_child_price_satang: 10_000,
  ...o,
});

function rowOf(
  custom: boolean | undefined,
  entertainment: unknown[],
  more: { addOns?: unknown[]; included?: string[] } = {},
): SeamEventPackage {
  return {
    eventId: '0193f9a0-0000-7000-8000-0000000000e1',
    branchId: '0193f9a0-0000-7000-8000-000000000002',
    partyDate: '2099-07-18',
    startTime: '11:00:00',
    endTime: '14:00:00',
    package: {
      template_id: '0193f9a0-0000-7000-8000-0000000000c1',
      ...(custom === undefined ? {} : { custom }),
      name: custom ? 'Custom Party' : 'ZZ TEST Party 10',
      hours: 3,
      kids_included: custom ? 0 : 10,
      adults_included: 10,
      socks_included: 0,
      price_weekday_satang: custom ? 0 : 1_200_000,
      price_weekend_satang: custom ? 0 : 1_500_000,
      extra_child_weekday_satang: 72_000,
      extra_child_weekend_satang: 72_000,
      extra_adult_weekday_satang: 50_000,
      extra_adult_weekend_satang: 50_000,
      included_lines: (more.included ?? []).map((label) => ({ label })),
    },
    counts: { kids_expected: 30, adults_expected: 10 },
    addOns: more.addOns ?? [],
    entertainment,
    setMenu: [],
    barItems: [],
    kitchen: null,
    settlement: { deposit_satang: 0, pos_sale_id: null },
    kitchenPlan: null,
  };
}

const settle = (plan: NonNullable<ReturnType<typeof partyPlanOfRow>>) =>
  composePartySettlement(plan, { kids: 30, adults: 10, socksGiven: 0, addOnIds: [], entertainmentIds: plan.entertainment.map((e) => e.id) }, 'weekend');

const addOn = (name: string, unit: number, qty = 10) => ({ template_id: null, name, qty, unit_price_satang: unit, fnb_credit_satang: null, prints_voucher: false });
const TABLE = addOn('ZZ TEST Table', 300_000, 1);

describe("a Custom Party programme charges its extra children as the till showed them", () => {
  it('takes the agreed price of the stored line, counts the kids above the limit, and charges it once', () => {
    const plan = partyPlanOfRow(rowOf(true, [show()], { addOns: [TABLE, addOn('ZZ TEST Magic show: extra child', 8_000)] }))!;
    expect(plan.package.custom).toBe(true);
    expect(plan.entertainment.map((e) => [e.name, e.priceSatang, e.extraChildren, e.extraChildPriceSatang])).toEqual([['ZZ TEST Magic show', 300_000, 10, 8_000]]);
    // The stored line is the programme's extra children now, not an add-on as well.
    expect(plan.addOns.map((a) => a.name)).toEqual(['ZZ TEST Table']);
    const composed = settle(plan);
    expect(composed.ok && composed.composition.entertainment[0]!.extraChildren).toBe(10);
  });

  it('a line free as agreed (an included line) charges ฿0 and leaves the included lines', () => {
    const plan = partyPlanOfRow(rowOf(true, [show()], { included: ['ZZ TEST Magic show: extra child', 'ZZ TEST Cake'] }))!;
    expect(plan.entertainment[0]).toMatchObject({ extraChildren: 10, extraChildPriceSatang: 0 });
    expect(plan.package.includedLines).toEqual([{ label: 'ZZ TEST Cake' }]);
  });

  it('a programme marked free as agreed still charges its extra children at the price list', () => {
    const plan = partyPlanOfRow(rowOf(true, [show({ price_satang: 0 })]))!;
    expect(plan.entertainment[0]).toMatchObject({ priceSatang: 0, extraChildren: 10, extraChildPriceSatang: 10_000 });
  });

  it('a programme with a children limit and no extra price charges none and does not block the quote', () => {
    const plan = partyPlanOfRow(rowOf(true, [show({ extra_child_price_satang: null })]))!;
    expect(plan.entertainment[0]!.extraChildren).toBe(0);
    expect(settle(plan)).toMatchObject({ ok: true });
  });

  it('a fixed package keeps its extra-children charge, its add-ons and its refusal exactly as before', () => {
    const fixed = partyPlanOfRow(rowOf(false, [show()], { addOns: [addOn('ZZ TEST Magic show: extra child', 8_000)] }))!;
    expect('custom' in fixed.package).toBe(false);
    expect(fixed.entertainment[0]).toMatchObject({ extraChildren: 10, extraChildPriceSatang: 10_000 });
    expect(fixed.addOns.map((a) => a.name)).toEqual(['ZZ TEST Magic show: extra child']);
    const composed = settle(fixed);
    expect(composed.ok && composed.composition.entertainment[0]!.extraChildren).toBe(10);
    const unpriced = partyPlanOfRow(rowOf(undefined, [show({ extra_child_price_satang: null })]))!;
    expect(settle(unpriced)).toMatchObject({ ok: false, code: 'PARTY_ENTERTAINMENT_NOT_PRICED' });
  });
});
