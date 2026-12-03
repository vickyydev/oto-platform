import { describe, expect, it } from 'vitest';
import {
  PARTY_ADULTS_MODES,
  PARTY_ADULTS_NOT_CHOSEN,
  PARTY_ADULTS_ONLY,
  PARTY_KIDS_ONLY,
  PARTY_NO_ADULTS_FOOD,
  PARTY_SLIP_COMPOSER,
  PartyKitchenPlanSchema,
  composePartySlips,
  isPartyAdultsMode,
  partyAdultsFoodSaid,
  partyAdultsPreorderOf,
  type PartyAdultsMode,
  type PartyKitchenPlan,
  type PartySettleLine,
} from '../src/index';

/**
 * SCRUM-1097 (BEO redesign story E, E3 and E4; decisions D6 and D7) — THE
 * ADULTS' FOOD ON THE POS.
 *
 * The BEO chooses the adults' food: their own menu, the kids' menu for both, no
 * food for the adults, or not chosen yet; the OTO App's view publishes the mode
 * (`kitchen_plan.adults_mode`, app migration 0065). The kitchen slip and the
 * POS's party page read it: an own menu lists the adults' dishes as since 0048;
 * the kids' menu for both counts the kids' dishes as it always has; no food
 * prints nothing for the adults; not chosen yet says "Adults' food not chosen
 * yet: ask the birthday manager" and prints no adults' food. A plan with no
 * mode (a view before 0065) reads exactly as before.
 *
 * And the adults' preorder as the POS prices it (D7): what the bill charges
 * for the BEO lines of the adults' own menu, at the POS's own prices, so the
 * BEO shows the POS's figure and adds nothing up itself.
 */

type ComposePlan = Pick<PartyKitchenPlan, 'setMenu' | 'barItems' | 'kitchen' | 'counts' | 'cake' | 'adultsMode'>;

const CATALOGUE: Record<string, 'kitchen' | 'bar' | 'none'> = { 'CF-24': 'kitchen', 'CF-11': 'kitchen', 'PT-1': 'kitchen', 'CF-66-1': 'bar' };

/** The kids' menu as the view gives it with no adults' list of their own. */
const KIDS: ComposePlan['setMenu'] = [
  { productCode: 'CF-24', name: 'Pizza', qty: 3, choiceGroup: 'Pizza', chosenOption: 'Margherita', note: null, origin: 'set_menu' },
  { productCode: 'CF-11', name: 'French fries', qty: 2, choiceGroup: null, chosenOption: null, note: null, origin: 'set_menu' },
];

const plan = (over: Partial<ComposePlan> = {}): ComposePlan => ({
  counts: { kidsExpected: 10, adultsExpected: 4 },
  kitchen: { kidsFoodTime: '14:00', adultsFoodTime: '15:30', readyOffsetMinutes: 20, slipsTime: '11:00' },
  setMenu: KIDS,
  barItems: [{ productCode: 'CF-66-1', name: 'Kids juice', qty: 10 }],
  cake: null,
  ...over,
});

const compose = (p: ComposePlan) =>
  composePartySlips({
    plan: p,
    partyName: 'ZZ TEST Mila turns 6',
    location: 'Party room 1',
    prepStationOf: (code) => CATALOGUE[code] ?? null,
    printedAt: '11:00',
  });

/** Every word a slip prints, lines and details alike. */
const wordsOf = (p: ComposePlan) => JSON.stringify(compose(p));

describe('the mode as the plan carries it', () => {
  it('four modes, read by name; a plan without one is a plan of before', () => {
    expect(PARTY_ADULTS_MODES).toEqual(['own', 'same', 'none', 'unset']);
    expect(['own', 'same', 'none', 'unset', 'Own', '', null, 1].map(isPartyAdultsMode)).toEqual([true, true, true, true, false, false, false, false]);
    const base = { eventId: 'e', partyDate: '2026-12-12', startTime: '14:00', endTime: '17:00', ...plan() };
    expect(PartyKitchenPlanSchema.parse({ ...base, adultsMode: 'none' }).adultsMode).toBe('none');
    expect('adultsMode' in PartyKitchenPlanSchema.parse(base)).toBe(false);
    expect(PartyKitchenPlanSchema.safeParse({ ...base, adultsMode: 'later' }).success).toBe(false);
  });

  it('the words: not chosen asks the birthday manager; no adults\' food is said on the page only', () => {
    expect(PARTY_ADULTS_NOT_CHOSEN).toBe("Adults' food not chosen yet: ask the birthday manager");
    expect(PARTY_NO_ADULTS_FOOD).toBe("No adults' food");
    expect(partyAdultsFoodSaid('unset')).toEqual({ words: PARTY_ADULTS_NOT_CHOSEN, warn: true });
    expect(partyAdultsFoodSaid('none')).toEqual({ words: PARTY_NO_ADULTS_FOOD, warn: false });
    for (const mode of ['own', 'same', undefined] as const) expect(partyAdultsFoodSaid(mode)).toBeNull();
  });
});

describe('the kitchen slip for each mode', () => {
  it('Own: the adults\' dishes are listed, each "adults only" with its own count, a dish the kids have too among them (SCRUM-1132)', () => {
    const own = plan({
      adultsMode: 'own',
      setMenu: [
        { ...KIDS[0]!, audience: 'kids' },
        { ...KIDS[1]!, audience: 'kids' },
        { productCode: 'PT-1', name: 'Pad Thai', qty: 4, choiceGroup: null, chosenOption: null, note: null, origin: 'extra', audience: 'adults' },
        { productCode: 'CF-11', name: 'French fries', qty: 4, choiceGroup: null, chosenOption: null, note: null, origin: 'extra', audience: 'adults' },
      ],
    });
    const slips = compose(own);
    expect(slips.kitchen?.lines).toEqual([
      { qty: 3, name: 'Pizza: Margherita', note: PARTY_KIDS_ONLY },
      { qty: 2, name: 'French fries', note: PARTY_KIDS_ONLY },
      { qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY },
      // SCRUM-1132: the adults' French fries are a line of their own, in their own count.
      { qty: 4, name: 'French fries', note: PARTY_ADULTS_ONLY },
    ]);
    expect(slips.kitchen?.details).toEqual(['Room: Party room 1', 'Children: 10']);
    // The mode changes nothing the slip of before printed for the same lines.
    expect(compose({ ...own, adultsMode: undefined })).toEqual(slips);
  });

  it('Same: the kids\' dishes, counted as they are, for kids and adults alike; no adults\' line and no warning', () => {
    const slips = compose(plan({ adultsMode: 'same' }));
    expect(slips.kitchen?.lines).toEqual([
      { qty: 3, name: 'Pizza: Margherita' },
      { qty: 2, name: 'French fries' },
    ]);
    expect(slips.kitchen?.details).toEqual(['Room: Party room 1', 'Children: 10']);
    expect(compose(plan({ adultsMode: 'same' }))).toEqual(compose(plan()));
  });

  it('None: nothing is printed for the adults, not even their time', () => {
    const slips = compose(plan({ adultsMode: 'none' }));
    expect(slips).toEqual(compose(plan()));
    const words = wordsOf(plan({ adultsMode: 'none' }));
    for (const said of ['adults', 'Adults', '15:30', PARTY_NO_ADULTS_FOOD]) expect(words).not.toContain(said);
  });

  it('Not chosen: the kitchen slip says so under the party\'s details and prints no adults\' food; the bar slip does not', () => {
    const slips = compose(plan({ adultsMode: 'unset' }));
    expect(slips.kitchen?.details).toEqual(['Room: Party room 1', 'Children: 10', PARTY_ADULTS_NOT_CHOSEN]);
    expect(slips.kitchen?.lines).toEqual(compose(plan()).kitchen?.lines);
    expect(slips.kitchen?.lines.some((l) => /adults/i.test(`${l.name} ${l.note ?? ''}`))).toBe(false);
    expect(slips.bar?.details).toEqual(['Room: Party room 1', 'Children: 10']);
    expect(slips.bar?.lines).toEqual(compose(plan()).bar?.lines);
  });

  it('a view without the key reads exactly as today, whatever the lines', () => {
    for (const mode of [undefined, 'own', 'same', 'none'] as (PartyAdultsMode | undefined)[]) {
      expect(compose(plan({ adultsMode: mode }))).toEqual(compose(plan()));
    }
  });

  it('a party whose kitchen gets nothing has no kitchen slip to carry the warning', () => {
    const slips = compose(plan({ adultsMode: 'unset', setMenu: [] }));
    expect(slips.kitchen).toBeNull();
    expect(slips.bar?.details).not.toContain(PARTY_ADULTS_NOT_CHOSEN);
  });

  it('the composer\'s generation is raised: an unchanged plan of a party not chosen now prints the warning', () => {
    expect(PARTY_SLIP_COMPOSER).toBeGreaterThanOrEqual(6);
  });
});

// =============================================================================
// E4 (D7): the adults' preorder, priced by the POS
// =============================================================================

const beoLine = (label: string, quantity: number, totalSatang: number, beoLines: NonNullable<NonNullable<PartySettleLine['source']>['beoLines']>): PartySettleLine => ({
  role: 'add_on',
  label,
  quantity,
  unitSatang: quantity > 0 ? Math.round(totalSatang / quantity) : 0,
  totalSatang,
  source: { kind: 'beo_line', planId: null, beoLines },
});

describe("the adults' preorder at the POS's prices", () => {
  it('the BEO lines of the adults\' own menu the bill charges, their portions and what they come to', () => {
    const lines: PartySettleLine[] = [
      { role: 'package', label: 'Birthday package', quantity: 1, unitSatang: 1_760_000, totalSatang: 1_760_000, source: { kind: 'package', planId: null } },
      beoLine('Pad Thai', 4, 72_000, [{ lineId: 'a1', area: 'food', audience: 'adults', qty: 4 }]),
      beoLine('Spring rolls', 3, 45_000, [{ lineId: 'a2', area: 'food', audience: 'adults', qty: 3 }]),
      // A kids' extra: not the adults'.
      beoLine('Mango sticky rice', 2, 24_000, [{ lineId: 'k1', area: 'food', audience: 'kids', qty: 2 }]),
      // A drink: the bar has no audience.
      beoLine('Beer', 6, 60_000, [{ lineId: 'b1', area: 'bar', audience: null, qty: 6 }]),
    ];
    expect(partyAdultsPreorderOf(lines)).toEqual({ lines: 2, portions: 7, totalSatang: 117_000 });
  });

  it('one charge for one dish at one price, kids\' and adults\' lines together: the adults take their share of its total by count', () => {
    const lines = [
      beoLine('French fries', 6, 60_000, [
        { lineId: 'k2', area: 'food', audience: 'kids', qty: 2 },
        { lineId: 'a3', area: 'food', audience: 'adults', qty: 4 },
      ]),
    ];
    expect(partyAdultsPreorderOf(lines)).toEqual({ lines: 1, portions: 4, totalSatang: 40_000 });
    // A share that does not divide evenly is rounded to the satang, once per charge.
    expect(partyAdultsPreorderOf([beoLine('Wings', 3, 10_000, [{ lineId: 'k', area: 'food', audience: 'kids', qty: 1 }, { lineId: 'a', area: 'food', audience: 'adults', qty: 2 }])])).toEqual({ lines: 1, portions: 2, totalSatang: 6_667 });
  });

  it('a 0-baht line the POS charges nothing for is counted at ฿0; a bill with no adults\' line answers none', () => {
    expect(partyAdultsPreorderOf([beoLine('Kids water', 2, 0, [{ lineId: 'a4', area: 'food', audience: 'adults', qty: 2 }])])).toEqual({ lines: 1, portions: 2, totalSatang: 0 });
    expect(partyAdultsPreorderOf([])).toBeNull();
    expect(partyAdultsPreorderOf([beoLine('Mango sticky rice', 2, 24_000, [{ lineId: 'k1', area: 'food', audience: null, qty: 2 }])])).toBeNull();
    // A line priced by a platform before the sources (or a sale settled before them) names none.
    const before: PartySettleLine = { role: 'add_on', label: 'Pad Thai', quantity: 4, unitSatang: 18_000, totalSatang: 72_000 };
    expect(partyAdultsPreorderOf([before])).toBeNull();
    expect(partyAdultsPreorderOf([{ ...beoLine('Pad Thai', 4, 72_000, []), source: { kind: 'beo_line', planId: null } }])).toBeNull();
  });
});
