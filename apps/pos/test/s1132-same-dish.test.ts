import { describe, expect, it } from 'vitest';
import type { PartyKitchenPlan } from '@oto/shared';
import { partyMenuLineLabel } from '@/lib/partyKitchen';
import { kitchenChangesOf, kitchenDraftOf } from '@/lib/partyKitchenEdit';

/**
 * SCRUM-1132 — THE SAME DISH FOR THE KIDS AND THE ADULTS ON THE POS'S PARTY
 * PAGE AND ITS EDIT FORM.
 *
 * The owner's ruling of 3 December 2026: "print according to right quantity in
 * right sections". The plan the POS reads gives a dish on both lists as two
 * lines (the OTO App's view, app migration 0068): the Kitchen plan card names
 * each with its mark and its own count, as the kitchen slip prints them, and
 * the edit form changes the line it names and no other.
 */

const PLAN: Pick<PartyKitchenPlan, 'setMenu' | 'barItems' | 'cake'> = {
  setMenu: [
    { lineId: 'k-pad', productCode: 'CF-42', name: 'Pad Thai', qty: 10, choiceGroup: null, chosenOption: null, note: null, origin: 'extra', onTillMenu: true, audience: 'kids' },
    { lineId: 'a-pad', productCode: 'CF-42', name: 'Pad Thai', qty: 4, choiceGroup: null, chosenOption: null, note: 'spicy', origin: 'extra', onTillMenu: true, audience: 'adults' },
  ],
  barItems: [],
  cake: null,
};

describe("a dish on both lists on the party page and its edit form", () => {
  it("the Kitchen plan card names each line with its mark; its count is the line's own", () => {
    expect(PLAN.setMenu.map((m) => [partyMenuLineLabel(m), m.qty === null ? '' : `×${m.qty}`])).toEqual([
      ['Pad Thai · kids only', '×10'],
      ['Pad Thai · spicy · adults', '×4'],
    ]);
  });

  it("the edit form holds the two lines apart, and a change of the kids' line names the kids' line alone", () => {
    const draft = kitchenDraftOf(PLAN);
    expect(draft.lines.map((l) => [l.key, l.qty, l.audience])).toEqual([
      ['food:k-pad', 10, 'kids'],
      ['food:a-pad', 4, 'adults'],
    ]);
    const changed = { ...draft, lines: draft.lines.map((l) => (l.lineId === 'k-pad' ? { ...l, qty: 12 } : l)) };
    expect(kitchenChangesOf(PLAN, changed)).toEqual([{ op: 'set', lineId: 'k-pad', qty: 12 }]);
  });
});
