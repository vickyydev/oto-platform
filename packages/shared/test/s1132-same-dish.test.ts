import { describe, expect, it } from 'vitest';
import {
  PARTY_ADULTS_ONLY,
  PARTY_KIDS_ONLY,
  PARTY_NOT_ON_TILL_MENU,
  PARTY_SLIP_COMPOSER,
  composePartySlips,
  partyAdultsNoteMark,
  partyAdultsPreorderOf,
  type PartyKitchenPlan,
  type PartySettleLine,
} from '../src/index';

/**
 * SCRUM-1132 — THE SAME DISH FOR THE KIDS AND THE ADULTS, ON THE PARTY'S SLIPS.
 *
 * The owner's ruling of 3 December 2026: "print according to right quantity in
 * right sections". With the adults' own menu, the kids' list and the adults'
 * list are two lists: a dish on both is two lines on the kitchen slip (and the
 * bar slip, where its till product prints), the kids' line with the kids'
 * count marked "kids only" and the adults' line with the adults' count marked
 * "adults only", each with its own note and time. Nothing folds an adults' line
 * into a kids' line, whatever their names, counts and till codes. A plan from
 * the OTO App's view before app migration 0067 (0048's `adultsNote`, 0060's
 * `adultServing`) prints as it did.
 */

type ComposePlan = Pick<PartyKitchenPlan, 'setMenu' | 'barItems' | 'kitchen' | 'counts' | 'cake' | 'adultsMode'>;
type Line = ComposePlan['setMenu'][number];

const CATALOGUE: Record<string, 'kitchen' | 'bar' | 'none'> = { 'CF-42': 'kitchen', 'CF-43': 'kitchen', 'CF-24': 'kitchen', 'CF-66': 'bar' };

const dish = (name: string, qty: number | null, over: Partial<Line> = {}): Line => ({
  productCode: 'CF-42',
  name,
  qty,
  choiceGroup: null,
  chosenOption: null,
  note: null,
  origin: 'extra',
  ...over,
});
const kids = (name: string, qty: number | null, over: Partial<Line> = {}) => dish(name, qty, { audience: 'kids', ...over });
const adults = (name: string, qty: number | null, over: Partial<Line> = {}) => dish(name, qty, { audience: 'adults', ...over });

const plan = (setMenu: Line[], over: Partial<ComposePlan> = {}): ComposePlan => ({
  counts: { kidsExpected: 10, adultsExpected: 4 },
  kitchen: { kidsFoodTime: '14:00', adultsFoodTime: '15:30', readyOffsetMinutes: 20, slipsTime: '11:00' },
  setMenu,
  barItems: [],
  cake: null,
  adultsMode: 'own',
  ...over,
});

const compose = (p: ComposePlan) =>
  composePartySlips({ plan: p, partyName: 'ZZ TEST 1132', location: 'Party room 1', prepStationOf: (code) => CATALOGUE[code] ?? null, printedAt: '11:00' });
const kitchenLines = (p: ComposePlan) => compose(p).kitchen?.lines;

describe('a dish on both lists is two lines, each its own count', () => {
  it("the fold's own case: the same name, count and till code", () => {
    expect(kitchenLines(plan([kids('Pad Thai', 4), adults('Pad Thai', 4)]))).toEqual([
      { qty: 4, name: 'Pad Thai', note: PARTY_KIDS_ONLY },
      { qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY },
    ]);
  });

  it('another count: the kids\' count and the adults\', never "kids N · adults M"', () => {
    const lines = kitchenLines(plan([kids('Pad Thai', 10), adults('pad  thai ', 4)]));
    expect(lines).toEqual([
      { qty: 10, name: 'Pad Thai', note: PARTY_KIDS_ONLY },
      { qty: 4, name: 'pad  thai', note: PARTY_ADULTS_ONLY },
    ]);
    expect(JSON.stringify(lines)).not.toMatch(/kids \d+ · adults \d+/);
  });

  it('another till code, another note: each line keeps its own', () => {
    expect(kitchenLines(plan([kids('Pad Thai', 4, { note: 'no peanuts' }), adults('Pad Thai', 4, { productCode: 'CF-43', note: 'spicy' })]))).toEqual([
      { qty: 4, name: 'Pad Thai', note: `no peanuts · ${PARTY_KIDS_ONLY}` },
      { qty: 4, name: 'Pad Thai', note: `${PARTY_ADULTS_ONLY} · spicy` },
    ]);
  });

  it("the adults' own serving time: their line prints at it, the kids' at theirs", () => {
    expect(kitchenLines(plan([kids('Pad Thai', 4, { serviceTime: '14:30' }), adults('Pad Thai', 4, { serviceTime: '15:45', serviceGroup: 'Mains' })]))).toEqual([
      { qty: 4, name: 'Pad Thai', note: PARTY_KIDS_ONLY, time: '14:30' },
      { qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY, time: '15:45', group: 'Mains' },
    ]);
  });

  it("the kids' dish in the package (a set-menu choice) beside the adults' own order of it", () => {
    const lines = kitchenLines(
      plan([
        kids('Fried rice', 10, { choiceGroup: 'Fried rice', chosenOption: 'Pad Thai', origin: 'set_menu' }),
        adults('Pad Thai', 4),
      ]),
    );
    expect(lines).toEqual([
      { qty: 10, name: 'Fried rice: Pad Thai', note: PARTY_KIDS_ONLY },
      { qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY },
    ]);
  });

  it("the family's set-menu choice for the kids beside the adults' set line of the same dish", () => {
    expect(
      kitchenLines(
        plan([
          kids('Pizza', 2, { productCode: 'CF-24', choiceGroup: 'Pizza', chosenOption: 'Margherita', origin: 'set_menu' }),
          adults('Margherita', 2, { productCode: 'CF-24', origin: 'set_menu' }),
        ]),
      ),
    ).toEqual([
      { qty: 2, name: 'Pizza: Margherita', note: PARTY_KIDS_ONLY },
      { qty: 2, name: 'Margherita', note: PARTY_ADULTS_ONLY },
    ]);
  });

  it('a dish whose till product prints at the bar: two lines on the bar slip', () => {
    const slips = compose(plan([kids('Kids juice', 10, { productCode: 'CF-66' }), adults('Kids juice', 4, { productCode: 'CF-66' })]));
    expect(slips.kitchen).toBeNull();
    expect(slips.bar?.lines).toEqual([
      { qty: 10, name: 'Kids juice', note: PARTY_KIDS_ONLY },
      { qty: 4, name: 'Kids juice', note: PARTY_ADULTS_ONLY },
    ]);
  });

  it('a dish no till product carries: both lines marked "not on the till menu"', () => {
    expect(kitchenLines(plan([kids('Fruit skewers', 2, { productCode: null }), adults('Fruit skewers', 4, { productCode: null })]))).toEqual([
      { qty: 2, name: 'Fruit skewers', note: `${PARTY_KIDS_ONLY} · ${PARTY_NOT_ON_TILL_MENU}` },
      { qty: 4, name: 'Fruit skewers', note: `${PARTY_ADULTS_ONLY} · ${PARTY_NOT_ON_TILL_MENU}` },
    ]);
  });

  it('inside one list a repeated line reads as it did: two lines', () => {
    expect(kitchenLines(plan([adults('Pad Thai', 4), adults('Pad Thai', 4)]))).toEqual([
      { qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY },
      { qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY },
    ]);
  });
});

describe('what does not change', () => {
  it('Same as kids and No adults\' food: the kids\' lines as they are, nothing for the adults', () => {
    const lines = [dish('Pad Thai', 4), dish('French fries', 2)];
    for (const mode of ['same', 'none'] as const) {
      expect(kitchenLines(plan(lines, { adultsMode: mode }))).toEqual([
        { qty: 4, name: 'Pad Thai' },
        { qty: 2, name: 'French fries' },
      ]);
    }
  });

  it('a plan with no dish on both lists prints its kids\' lines and the adults\' own as before', () => {
    expect(kitchenLines(plan([kids('Pad Thai', 4), kids('Mango sticky rice', 2, { productCode: null }), adults('Spring rolls', 3, { note: 'sweet chilli' })]))).toEqual([
      { qty: 4, name: 'Pad Thai', note: PARTY_KIDS_ONLY },
      { qty: 2, name: 'Mango sticky rice', note: `${PARTY_KIDS_ONLY} · ${PARTY_NOT_ON_TILL_MENU}` },
      { qty: 3, name: 'Spring rolls', note: `${PARTY_ADULTS_ONLY} · sweet chilli` },
    ]);
  });

  it('a plan from a view before app migration 0067 prints what it carries as it did', () => {
    // 0048: the one line it kept of the dish, the adults' note beside it.
    expect(kitchenLines(plan([dish('Pad Thai', 4, { adultsNote: 'spicy' })]))).toEqual([{ qty: 4, name: 'Pad Thai', note: partyAdultsNoteMark('spicy') }]);
    // 0060: the adults' own serving time on the kids' line: two lines, the bill one charge (as it was).
    expect(kitchenLines(plan([dish('Pad Thai', 4, { serviceTime: '14:30', adultServing: { serviceTime: '15:45', note: null } })]))).toEqual([
      { qty: 4, name: 'Pad Thai', note: PARTY_KIDS_ONLY, time: '14:30' },
      { qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY, time: '15:45' },
    ]);
  });

  it("the composer's generation is raised to 7: a slip printed before is taken as the plan now composes it", () => {
    expect(PARTY_SLIP_COMPOSER).toBe(7);
  });
});

describe("the adults' preorder when one charge covers the kids' line and the adults' line of a dish", () => {
  const charge = (quantity: number, totalSatang: number, beoLines: NonNullable<NonNullable<PartySettleLine['source']>['beoLines']>): PartySettleLine => ({
    role: 'add_on',
    label: 'Pad Thai',
    quantity,
    unitSatang: Math.round(totalSatang / quantity),
    totalSatang,
    source: { kind: 'beo_line', planId: null, beoLines },
  });

  it('the same count on both lists: the adults\' half, to the satang', () => {
    const lines = [charge(8, 144_000, [{ lineId: 'k-pad', area: 'food', audience: 'kids', qty: 4 }, { lineId: 'a-pad', area: 'food', audience: 'adults', qty: 4 }])];
    expect(partyAdultsPreorderOf(lines)).toEqual({ lines: 1, portions: 4, totalSatang: 72_000 });
  });

  it('another count: the adults\' share by count', () => {
    const lines = [charge(14, 252_000, [{ lineId: 'k-pad', area: 'food', audience: 'kids', qty: 10 }, { lineId: 'a-pad', area: 'food', audience: 'adults', qty: 4 }])];
    expect(partyAdultsPreorderOf(lines)).toEqual({ lines: 1, portions: 4, totalSatang: 72_000 });
  });
});
