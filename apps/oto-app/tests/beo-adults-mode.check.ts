// seed: none. Not a Playwright file: pure functions, no database, no server.
//
// SCRUM-1093 (BEO redesign story A, A2; BUILD_PLAN.md 1.1 M5, 1.2, 2.4): the adults'
// menu as its own choice, Own menu / Same as kids / No adults' food / not chosen yet,
// stored as `menus.adultsMode` beside the switch every reader reads today.
//
//   - adultsModeOf reads every stored shape: a plan from before the mode reads exactly as
//     adultsDifferOf reads it (an adults' list of their own, or the switch saved on, is Own;
//     otherwise Same as kids), never "not chosen"; a plan written since reads its mode; a
//     writer of before that flipped the switch alone is read by the switch; a party made
//     after the release (its steps not finished) with nothing stored reads "not chosen";
//   - adultsModeToStore, what a writer stores: the switch the writer computes today is never
//     changed (the POS's view reads it, app migration 0060), and the mode stored beside it
//     agrees with it: switch on is Own; switch off keeps a mode that is not Own (asked, or
//     the one stored), turns a stored Own into Same as kids, and starts a new party's plan
//     "not chosen";
//   - withAdultsModeStored puts the two together, so `adultsDiffer === (adultsMode === "own")`
//     holds on every plan a writer stores;
//   - SCRUM-1097 (story E, D6): the timeline the BEO makes reads the mode: No adults' food has no
//     adults' row; Own, and an adults' time of its own, are as before; a paid adults' dish kept
//     when the mode moves off Own keeps the Own menu (mode and switch together).
//
// Run from apps/oto-app:
//   npx tsx tests/beo-adults-mode.check.ts
import assert from "node:assert/strict";
import {
  ADULTS_MODES,
  adultsModeOf,
  adultsModeToStore,
  isAdultsMode,
  withAdultsModeStored,
  type AdultsMode,
} from "../shared/kitchenAdults";
import { beoMadeSteps } from "../shared/beoTimeline";
import { keepPaidBeoLines } from "../shared/beoPaidLines";

let checks = 0;
const check = (title: string, fn: () => void) => {
  fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

const line = (itemName: string, quantity = 1, extra: Record<string, unknown> = {}) => ({ id: `l_${itemName}_${quantity}`, itemName, quantity, ...extra });
const kids = [line("Margherita", 2), line("Chicken Fried Rice", 3)];
const sameAsKids = kids.map((l) => ({ ...l, id: `${l.id}_adults` }));
const own = [line("Pad Thai", 4)];
/** A party that existed at the release: its steps were stamped done by app migration 0064. */
const older = { beoStepsDoneAt: new Date("2026-12-02T00:00:00Z") };
/** A party made after the release, its steps not finished yet. */
const fresh = { beoStepsDoneAt: null };

console.log("beo-adults-mode.check");

check("the four modes, and nothing else, are modes", () => {
  assert.deepEqual([...ADULTS_MODES], ["own", "same", "none", "unset"]);
  for (const mode of ADULTS_MODES) assert.equal(isAdultsMode(mode), true);
  for (const other of ["", "Own", "same_as_kids", null, undefined, 1, true, {}]) assert.equal(isAdultsMode(other), false);
});

check("a plan from before the mode reads exactly as adultsDifferOf reads it, never 'not chosen' (BUILD_PLAN 1.2)", () => {
  const cases: [unknown, AdultsMode][] = [
    [null, "same"],
    [undefined, "same"],
    ["not a plan", "same"],
    [[], "same"],
    [{}, "same"],
    [{ kids, adults: [] }, "same"],
    [{ kids, adults: sameAsKids }, "same"],
    [{ kids, adults: own }, "own"],
    [{ kids: [], adults: own }, "own"],
    [{ kids, adults: [], adultsDiffer: true }, "own"],
    [{ kids, adults: sameAsKids, adultsDiffer: true }, "own"],
    [{ kids, adults: [], adultsDiffer: false }, "same"],
    // The switch saved off over an adults' list of their own (a paid line kept, SCRUM-1002):
    // the readers of today (adultsDifferOf) read it as the adults' own.
    [{ kids, adults: own, adultsDiffer: false }, "own"],
  ];
  for (const [menus, mode] of cases) {
    assert.equal(adultsModeOf(menus), mode, JSON.stringify(menus));
    assert.equal(adultsModeOf(menus, older), mode, `older party: ${JSON.stringify(menus)}`);
  }
});

check("a party made after the release, with nothing chosen stored, reads 'not chosen'; its own list still reads Own", () => {
  assert.equal(adultsModeOf(null, fresh), "unset");
  assert.equal(adultsModeOf({}, fresh), "unset");
  assert.equal(adultsModeOf({ kids, adults: [] }, fresh), "unset");
  assert.equal(adultsModeOf({ kids, adults: [], adultsDiffer: false }, fresh), "unset");
  assert.equal(adultsModeOf({ kids, adults: own }, fresh), "own");
  assert.equal(adultsModeOf({ kids, adults: [], adultsDiffer: true }, fresh), "own");
  // A party read with no word of its steps reads as an older one.
  assert.equal(adultsModeOf({}, {}), "same");
  assert.equal(adultsModeOf({}, { beoStepsDoneAt: undefined }), "same");
});

check("a plan written since the mode reads its mode, whatever party it is", () => {
  const stored: [Record<string, unknown>, AdultsMode][] = [
    [{ kids, adults: own, adultsDiffer: true, adultsMode: "own" }, "own"],
    [{ kids, adults: [], adultsDiffer: true, adultsMode: "own" }, "own"],
    [{ kids, adults: [], adultsDiffer: false, adultsMode: "same" }, "same"],
    [{ kids, adults: [], adultsDiffer: false, adultsMode: "none" }, "none"],
    [{ kids, adults: [], adultsDiffer: false, adultsMode: "unset" }, "unset"],
    // The mode alone, no switch beside it.
    [{ kids, adults: [], adultsMode: "none" }, "none"],
    [{ kids, adults: [], adultsMode: "own" }, "own"],
    // No adults' food with a paid adults' line kept (SCRUM-1002): the mode as stored.
    [{ kids, adults: own, adultsDiffer: false, adultsMode: "none" }, "none"],
  ];
  for (const [menus, mode] of stored) {
    for (const party of [undefined, older, fresh]) assert.equal(adultsModeOf(menus, party), mode, JSON.stringify(menus));
  }
});

check("a writer of before that flipped the switch alone is read by the switch", () => {
  // The day-of view's switch turned on over a plan stored "Same as kids".
  assert.equal(adultsModeOf({ kids, adults: sameAsKids, adultsDiffer: true, adultsMode: "same" }), "own");
  assert.equal(adultsModeOf({ kids, adults: [], adultsDiffer: true, adultsMode: "none" }), "own");
  assert.equal(adultsModeOf({ kids, adults: [], adultsDiffer: true, adultsMode: "unset" }, fresh), "own");
  // ...and turned off over a plan stored "Own menu".
  assert.equal(adultsModeOf({ kids, adults: [], adultsDiffer: false, adultsMode: "own" }), "same");
  assert.equal(adultsModeOf({ kids, adults: [], adultsDiffer: false, adultsMode: "own" }, fresh), "same");
});

check("a stored mode that is no mode is not read: the plan reads as one from before", () => {
  assert.equal(adultsModeOf({ kids, adults: own, adultsMode: "Own" }), "own");
  assert.equal(adultsModeOf({ kids, adults: [], adultsMode: "everything" }), "same");
  assert.equal(adultsModeOf({ kids, adults: [], adultsMode: 3 }, fresh), "unset");
});

check("what a writer stores: switch on is Own, whatever was asked or stored", () => {
  for (const stored of [null, { adultsMode: "none", adultsDiffer: false }, { adultsMode: "unset" }, { adultsMode: "same" }]) {
    assert.equal(adultsModeToStore({ kids, adults: own, adultsDiffer: true }, stored, older), "own");
    assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: true, adultsMode: "none" }, stored, fresh), "own");
    // No switch sent: the lists say it, as withAdultsDiffer reads them today.
    assert.equal(adultsModeToStore({ kids, adults: own }, stored, older), "own");
  }
});

check("what a writer stores: switch off keeps a mode that is not Own, asked first, then the one stored", () => {
  assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: false, adultsMode: "none" }, { adultsMode: "same" }, older), "none");
  assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: false, adultsMode: "same" }, { adultsMode: "unset" }, fresh), "same");
  assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: false, adultsMode: "unset" }, { adultsMode: "same" }, older), "unset");
  // A writer of before (the editor's Save, the till's kitchen edit) asks no mode: the stored one stays.
  assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: false }, { kids, adults: [], adultsDiffer: false, adultsMode: "none" }, older), "none");
  assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: false }, { kids, adults: [], adultsDiffer: false, adultsMode: "unset" }, fresh), "unset");
  assert.equal(adultsModeToStore({ kids, adults: sameAsKids }, { kids, adults: [], adultsDiffer: false, adultsMode: "same" }, older), "same");
});

check("what a writer stores: switch off over a stored Own menu is Same as kids (the switch turned off, or Own asked with it off)", () => {
  assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: false }, { kids, adults: own, adultsDiffer: true, adultsMode: "own" }, older), "same");
  assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: false, adultsMode: "own" }, { adultsMode: "own", adultsDiffer: true }, older), "same");
  // A plan from before with an adults' list of its own, switched off by the editor of before.
  assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: false }, { kids, adults: own }, older), "same");
});

check("what a writer stores: a plan's first write with nothing chosen is 'not chosen' on a new party, Same as kids on an older one", () => {
  assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: false }, null, fresh), "unset");
  assert.equal(adultsModeToStore({ kids: [], adults: [] }, undefined, fresh), "unset");
  assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: false }, null, older), "same");
  assert.equal(adultsModeToStore({ kids, adults: [], adultsDiffer: false }, { kids, adults: [] }, older), "same");
});

check("withAdultsModeStored keeps the switch the writer computed and puts the agreeing mode beside it", () => {
  const shapes: [Record<string, unknown>, unknown, { beoStepsDoneAt?: unknown }][] = [
    [{ kids, adults: own, adultsDiffer: true }, null, older],
    [{ kids, adults: own }, { adultsMode: "same", adultsDiffer: false }, older],
    [{ kids, adults: [], adultsDiffer: false }, { adultsMode: "own", adultsDiffer: true }, older],
    [{ kids, adults: [], adultsDiffer: false }, null, fresh],
    [{ kids, adults: [], adultsDiffer: false, adultsMode: "none" }, null, fresh],
    [{ kids, adults: sameAsKids }, null, older],
    [{ kids, adults: [], adultsDiffer: true, adultsMode: "none" }, null, older],
  ];
  for (const [written, stored, party] of shapes) {
    const out = withAdultsModeStored(written, stored, party);
    const differ = typeof written.adultsDiffer === "boolean" ? written.adultsDiffer : out.adultsDiffer;
    assert.equal(out.adultsDiffer, differ, "the switch as the writer computed it");
    assert.equal(typeof out.adultsDiffer, "boolean");
    assert.equal(out.adultsDiffer, out.adultsMode === "own", JSON.stringify(out));
    assert.equal(adultsModeOf(out, party), out.adultsMode, "what is stored reads back as itself");
    assert.deepEqual(out.kids, written.kids, "the lists as written");
    assert.deepEqual(out.adults, written.adults);
  }
  // The other keys of the menus ride along.
  const kept = withAdultsModeStored({ kids, adults: [], adultsDiffer: false, kidsFoodTime: "14:45", cakePrice: 0 }, null, older);
  assert.equal(kept.kidsFoodTime, "14:45");
  assert.equal(kept.cakePrice, 0);
});

check("SCRUM-1097: the timeline reads the adults' food: No adults' food makes no adults' row; Own and an adults' time of its own as before", () => {
  const adultsRows = (menus: Record<string, unknown>) =>
    beoMadeSteps({ startTime: "14:00", kitchenPlan: { foodRequired: true, menus } }).filter((s) => s.key.startsWith("adults_food")).map((s) => [s.key, s.clock?.time ?? null]);
  const times = { kidsFoodTime: "14:45", adultsFoodTime: "15:30" };
  assert.deepEqual(adultsRows({ kids, adults: own, adultsDiffer: true, adultsMode: "own", ...times }), [["adults_food", "15:30"]], "Own");
  assert.deepEqual(adultsRows({ kids, adults: [], adultsDiffer: false, adultsMode: "same", ...times }), [["adults_food", "15:30"]], "Same as kids at a time of its own");
  assert.deepEqual(adultsRows({ kids, adults: [], adultsDiffer: false, adultsMode: "same", kidsFoodTime: "14:45", adultsFoodTime: "14:45" }), [], "Same as kids served with the kids");
  assert.deepEqual(adultsRows({ kids, adults: [], adultsDiffer: false, adultsMode: "none", ...times }), [], "No adults' food: no adults' row, whatever time is stored");
  assert.deepEqual(adultsRows({ kids, adults: [], adultsDiffer: false, adultsMode: "unset", ...times }), [["adults_food", "15:30"]], "not chosen yet: the time stored, as before");
  assert.deepEqual(adultsRows({ kids, adults: own, ...times }), [["adults_food", "15:30"]], "a plan of before with their own list");
});

check("SCRUM-1097: a paid adults' dish kept when the mode moves off Own keeps the Own menu, the switch and the mode together", () => {
  const paidDish = { id: "zz-a1", itemName: "Pad Thai", quantity: 4, chargeApproved: true, included: false, price: 180, source: "additional" };
  const stored = { menus: { kids, adults: [paidDish], adultsDiffer: true, adultsMode: "own" }, barItems: [] };
  for (const mode of ["same", "none"] as const) {
    const held = keepPaidBeoLines(stored, { menus: { kids, adults: [], adultsDiffer: false, adultsMode: mode } }, new Map([["zz-a1", 4]]));
    assert.deepEqual(held.kept.map((l) => [l.id, l.list, l.paidQuantity]), [["zz-a1", "adults", 4]], mode);
    assert.deepEqual([held.menus!.adultsDiffer, held.menus!.adultsMode], [true, "own"], mode);
    assert.deepEqual(held.menus!.adults, [paidDish]);
    assert.equal(adultsModeOf(held.menus), "own");
  }
});

console.log(`beo-adults-mode.check: ${checks} checks passed`);
