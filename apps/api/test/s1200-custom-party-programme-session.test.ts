import { describe, expect, it } from 'vitest';
import { composePartySettlement } from '@oto/shared';
import type { SeamEventPackage } from '../src/services/otoapp-events';
import { partyPlanOfRow } from '../src/services/party-plan';

/**
 * SCRUM-1200 (CUSTOM_PARTY_CONTRACT, open point 7): on a Custom Party built at the POS a programme
 * is one session at the price on its line. The plan the platform reads (app migration 0077's
 * `package.custom`) counts no extra child on it, so the settlement adds no "extra child" line, a
 * programme Free as agreed bills nothing, and a template with a children limit and no extra price
 * no longer blocks the quote. A fixed package keeps its extra-children charge exactly as before.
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

function rowOf(custom: boolean | undefined, entertainment: unknown[]): SeamEventPackage {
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
      included_lines: [],
    },
    counts: { kids_expected: 30, adults_expected: 10 },
    addOns: [],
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

describe('a Custom Party programme is one session at the price on its line', () => {
  it('counts no extra child on a Custom Party programme, at its price or free as agreed', () => {
    const plan = partyPlanOfRow(rowOf(true, [show(), show({ template_id: '0193f9a0-0000-7000-8000-0000000000a2', name: 'ZZ TEST Free show', price_satang: 0 })]))!;
    expect(plan.entertainment.map((e) => [e.name, e.priceSatang, e.extraChildren])).toEqual([
      ['ZZ TEST Magic show', 300_000, 0],
      ['ZZ TEST Free show', 0, 0],
    ]);
    const composed = settle(plan);
    expect(composed.ok).toBe(true);
    if (composed.ok) expect(composed.composition.entertainment.every((e) => e.extraChildren === 0)).toBe(true);
  });

  it('a programme with a children limit and no extra price does not block a Custom Party quote', () => {
    const plan = partyPlanOfRow(rowOf(true, [show({ extra_child_price_satang: null })]))!;
    expect(settle(plan)).toMatchObject({ ok: true });
  });

  it('a fixed package keeps its extra-children charge and its refusal exactly as before', () => {
    const fixed = partyPlanOfRow(rowOf(false, [show()]))!;
    expect(fixed.entertainment[0]!.extraChildren).toBe(10);
    const composed = settle(fixed);
    expect(composed.ok && composed.composition.entertainment[0]!.extraChildren).toBe(10);
    const unpriced = partyPlanOfRow(rowOf(undefined, [show({ extra_child_price_satang: null })]))!;
    expect(settle(unpriced)).toMatchObject({ ok: false, code: 'PARTY_ENTERTAINMENT_NOT_PRICED' });
  });
});
