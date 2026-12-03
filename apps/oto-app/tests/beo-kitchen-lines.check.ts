// seed: none — no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1098 (BEO redesign story F, F1): the one kitchen builder both kitchen
// papers print from (server/lib/beoKitchenLines.ts), on ZZ TEST parties only
// (tests/fixtures/beo-staff-print.ts, the Mila party of the approved boards).
// The rules of BUILD_PLAN.md 5.1 and 5.2 the builder holds:
//
//   1. one line per dish, "Margherita × 2": no "1x", no badge, no price, no
//      slot label once the set menu has its kitchen names (D13, D16, D19);
//   2. the same dish in the same list at the same time adds up, a set dish
//      and an extra of it included (D17), its notes under it ("3 of them: no
//      chilli"); a dish of its own time under "At 16:00";
//   3. slot labels by the line's group id, kitchen names and portions from
//      Settings (D14 C); a set menu not all of whose choices have a kitchen
//      name prints as before, labels included (R6);
//   4. a count written in a name or label is the count, never 1; a count a
//      person raised or lowered stands; a choice not made is its own bold line;
//   5. the adults: own list, "Adults eat the kids' menu", "No adults' food",
//      "Adults' food not chosen yet" (D6); "Adult Waffles" applied last (D20);
//   6. the allergy is the one Allergies value, never "all clear" (D8); the
//      serving times (the Kitchen sheet's strip); the kitchen notes; the cake;
//   7. Settings' reading of a set menu's kitchen names (F4's warning).
//
// Run from apps/oto-app: npx tsx tests/beo-kitchen-lines.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1098";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
// The fixtures read the PDF module, which reads the app's config; nothing here connects to a database.
process.env.DATABASE_URL ??= "postgres://zz-test-1098@127.0.0.1:1/none";

const K = await import("../server/lib/beoKitchenLines");
const N = await import("../shared/setMenuKitchenNames");
const { NO_ALLERGY_RECORDED } = await import("../shared/beoAllergy");
const { milaParty, milaSetMenu, milaSetMenuUnnamed, milaKids, chosenLine, alwaysLine, dish } = await import("./fixtures/beo-staff-print");
type Source = import("../server/lib/beoKitchenLines").BeoKitchenSource;
type List = import("../server/lib/beoKitchenLines").KitchenList;

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL  ${title}\n${error instanceof Error ? error.message : String(error)}`);
  }
};

/** A list as the kitchen reads it: "Margherita × 2", each note "  · 3 of them: no chilli", each time "At 16:00". */
const read = (list: List | null | undefined): string[] => {
  if (!list) return [];
  const out: string[] = [];
  for (const t of list.times) {
    const at = K.kitchenTimeWords(t);
    if (at && t.lines.length) out.push(at);
    for (const line of t.lines) {
      out.push(`${line.name} ${K.kitchenCountWords(line.count)}`);
      for (const note of line.notes) out.push(`  · ${K.kitchenNoteWords(note)}`);
    }
  }
  return [...out, ...list.openChoices.map((c) => `! ${c}`)];
};
/** The Mila party's kitchen with its kids' list, set menu and anything else replaced. */
const mila = (over: Partial<Source> & { kids?: unknown[]; adults?: unknown[]; menus?: Record<string, unknown> } = {}): Source => {
  const { kids, adults, menus, ...rest } = over;
  const kp = milaParty.kitchenPlan!;
  const baseMenus = kp.menus as unknown as Record<string, unknown>;
  return {
    ...milaParty,
    ...rest,
    kitchenPlan: {
      ...kp,
      ...(rest.kitchenPlan ?? {}),
      menus: { ...baseMenus, ...(kids ? { kids } : {}), ...(adults ? { adults } : {}), ...(menus ?? {}) },
    },
  } as Source;
};

const board = K.beoKitchenBlockOf(milaParty);
/** SCRUM-1138: the Mila set menu's three always-included dishes as the kitchen reads them, listed whoever made the choices. */
const ALWAYS_NAMED = ["French Fries × 3", "Fruit Skewers × 2", "Vegetable Sticks × 2"];

// ── 1. The boards' Kitchen: one line per dish, kitchen names, portions ───────

await check("the Mila party reads the boards' kids' menu: dish × count, no label, no badge, no price, no '1x'", () => {
  assert.deepEqual(read(board.kids), [
    "Margherita × 2", "Hawaiian × 1", "Chicken Fried Rice × 3", "Fish Fingers × 2", "Chicken Schnitzel × 2",
    "Mini Pancakes × 2", "French Fries × 3", "Fruit Skewers × 2", "Vegetable Sticks × 2",
  ]);
  assert.equal(board.setMenu?.kitchenNames, "complete");
  const words = JSON.stringify(board);
  for (const never of ["Pizza 1", "Pizza 2", "(Fried Rice)", "Mains", "SET", "EXTRA", "฿", "1x", "*"]) assert.equal(words.includes(never), false, never);
  assert.equal(board.kids!.portions, 19);
});

await check("the menus' headings keep their guests and serving time (D18): '12 kids, 2 more may come · served 14:45'", () => {
  assert.equal(K.kitchenMenuHeading(board.kids!), "Kids' menu · 12 kids, 2 more may come · served 14:45");
  assert.equal(board.adults?.mode, "own");
  if (board.adults?.mode !== "own") return;
  assert.equal(K.kitchenMenuHeading(board.adults.menu), "Adults' menu · own menu · 10 adults, 3 more may come · served 15:30");
  assert.deepEqual(read(board.adults.menu), ["Pad Thai × 4", "Spring Rolls × 2", "Fruit Platter × 1"]);
  // One kid, one adult, no extra guests, no time: said as it is.
  const one = K.beoKitchenBlockOf(mila({ numChildren: 1, numAdults: 1, expectedExtraKids: 0, expectedExtraAdults: null, menus: { kidsFoodTime: "", adultsFoodTime: "" } }));
  assert.equal(K.kitchenMenuHeading(one.kids!), "Kids' menu · 1 kid");
  assert.equal(one.adults?.mode === "own" && K.kitchenMenuHeading(one.adults.menu), "Adults' menu · own menu · 1 adult");
});

await check("the bar: drink × count, no price, served at its time; the Kitchen sheet's times strip in clock order", () => {
  assert.deepEqual(read(board.bar), ["Lemonade × 6", "Orange Juice × 4"]);
  assert.equal(board.bar?.servedAt, "14:30");
  assert.deepEqual(board.times.map((t) => `${t.label} ${t.time}${t.detail ? ` · ${t.detail}` : ""}`), [
    "Drinks 14:30", "Kids' menu 14:45 · 12 kids", "Adults' menu 15:30 · Own menu · 7 portions", "Cake 16:00 · Own cake · candles",
  ]);
  assert.deepEqual(board.cake, { kind: "own", words: "Own cake", quantity: 1, time: "16:00", notes: "candles" });
  // The cake's count in the strip, as the Staff BEO's Cake block says it (one set of words for both papers).
  const twoCakes = K.beoKitchenBlockOf(mila({ kitchenPlan: { ...milaParty.kitchenPlan!, cakeQuantity: 2 } }));
  assert.equal(twoCakes.times.at(-1)?.detail, "Own cake · × 2 · candles");
  assert.equal(K.kitchenCakeWords(twoCakes.cake!), "Own cake · × 2 · candles");
  assert.equal(K.kitchenCakeWords(board.cake!), "Own cake · candles");
});

await check("the allergy is the party's one value, in full; with none, 'No allergy recorded. Ask the family.', never 'all clear'", () => {
  assert.deepEqual(board.allergy, { text: "One child is allergic to peanuts. No nuts at the kids' table.", state: "recorded", words: "One child is allergic to peanuts. No nuts at the kids' table." });
  // The three places joined, each line once (shared/beoAllergy.ts): the box, the Day-of view's dietary notes, Special Requests' "Allergy:" lines.
  const joined = K.beoKitchenBlockOf(mila({ allergiesNotes: "Peanuts", specialRequests: "Allergy: sesame\nA photo please", kitchenPlan: { ...milaParty.kitchenPlan!, dietaryNotes: "No pork\npeanuts" } as Source["kitchenPlan"] }));
  assert.equal(joined.allergy.text, "Peanuts\nNo pork\nsesame");
  const none = K.beoKitchenBlockOf(mila({ allergiesNotes: "", specialRequests: "A photo please" }));
  assert.deepEqual(none.allergy, { text: null, state: "none_recorded", words: NO_ALLERGY_RECORDED });
  assert.equal(/all clear|no allerg(y|ies)$/i.test(JSON.stringify(none)), false);
});

await check("the kitchen notes print as written with the kitchen needed; the kitchen set to Not Needed prints no menus, notes or cake", () => {
  assert.equal(board.kitchenNotes, "Cut the grapes in half. No chilli in the kids' food.");
  assert.equal(board.food, "needed");
  assert.equal(board.printsKitchen, true);
  const notNeeded = K.beoKitchenBlockOf(mila({ kitchenPlan: { ...milaParty.kitchenPlan!, required: false } }));
  assert.deepEqual([notNeeded.food, notNeeded.kids, notNeeded.adults, notNeeded.kitchenNotes, notNeeded.cake, notNeeded.printsKitchen], ["not_needed", null, null, null, null, true]);
  assert.equal(notNeeded.allergy.state, "recorded", "the allergy still prints with the block");
  // No kitchen plan, or one with nothing on it: no Kitchen at all, nothing inferred (SCRUM-978).
  const noPlan = K.beoKitchenBlockOf({ ...milaParty, kitchenPlan: undefined });
  assert.deepEqual([noPlan.food, noPlan.printsKitchen, noPlan.kids, noPlan.adults], ["no_plan", false, null, null]);
  const empty = K.beoKitchenBlockOf({ numChildren: 12, numAdults: 10, kitchenPlan: { required: true, menus: { kids: [], adults: [] } } });
  assert.deepEqual([empty.food, empty.printsKitchen], ["needed", false]);
});

// ── 2. Adding up, notes, times of their own ──────────────────────────────────

await check("D17: the same dish adds up in one line, a set dish and an extra of it included; its notes under it with how many; one till code, two names, two lines", () => {
  const kids = [
    ...milaKids,
    dish("Chicken Fried Rice", 1, { notes: "no chilli" }),
    dish("Margherita", 2, { notes: "no olives" }),
    dish("French fries", 1, { notes: "no salt" }),
  ];
  assert.deepEqual(read(K.beoKitchenBlockOf(mila({ kids })).kids), [
    "Margherita × 4", "  · 2 of them: no olives",
    "Hawaiian × 1",
    "Chicken Fried Rice × 4", "  · 1 of them: no chilli",
    "Fish Fingers × 2", "Chicken Schnitzel × 2", "Mini Pancakes × 2",
    "French Fries × 4", "  · 1 of them: no salt",
    "Fruit Skewers × 2", "Vegetable Sticks × 2",
  ]);
  // A note on every one of them is said once, with no count.
  // SCRUM-1138: with the set menu on, the dishes it always includes are listed too, the set's lines first.
  assert.deepEqual(read(K.beoKitchenBlockOf(mila({ kids: [dish("Nuggets", 3, { notes: "no sauce" }), dish("nuggets ", 2, { notes: "No sauce" })] })).kids).filter((l) => !l.startsWith("!")), [...ALWAYS_NAMED, "Nuggets × 5", "  · no sauce"]);
  // Two names of one till code stay two lines: a word typed into a dish's name is never lost.
  const byCode = [chosenLine("zz_mila_rice", "Chicken", "Fried Rice"), dish("Fried rice (Chicken)", 1, { productCode: "ZZ-CFR", price: 160 }), dish("Margherita", 1, { productCode: "ZZ-MAR" }), dish("Margherita no cheese", 1, { productCode: "ZZ-MAR" })];
  assert.deepEqual(read(K.beoKitchenBlockOf(mila({ kids: byCode })).kids).filter((l) => !l.startsWith("!")), ["Chicken Fried Rice × 3", ...ALWAYS_NAMED, "Fried rice (Chicken) × 1", "Margherita × 1", "Margherita no cheese × 1"]);
});

await check("a dish with a time of its own prints under 'At 16:00' (with its group), after the menu's own; the same dish at two times is two lines", () => {
  const kids = [
    dish("Nuggets", 4),
    dish("Fruit Skewers", 2, { serviceTime: "16:00" }),
    dish("Brownies", 3, { serviceTime: "16:00", serviceGroup: "Dessert" }),
    dish("Nuggets", 2, { serviceTime: "16:00" }),
    dish("Soup", 1, { serviceTime: "14:45" }),
    dish("Jelly", 2, { serviceTime: "13:00" }),
  ];
  assert.deepEqual(read(K.beoKitchenBlockOf(mila({ kids, menus: { setMenuEnabled: false } , kitchenPlan: { ...milaParty.kitchenPlan!, setMenuEnabled: false } })).kids), [
    "Nuggets × 4", "Soup × 1",
    "At 13:00", "Jelly × 2",
    "At 16:00 · Dessert", "Fruit Skewers × 2", "Brownies × 3", "Nuggets × 2",
  ]);
});

// ── 3. Slot labels, kitchen names, portions; as before until named (R6) ──────

await check("R6: a set menu not every choice of which has a kitchen name prints as before, its labels included, and says so", () => {
  const unnamed = K.beoKitchenBlockOf({ ...milaParty, setMenuItems: milaSetMenuUnnamed });
  assert.equal(unnamed.setMenu?.kitchenNames, "missing");
  assert.deepEqual(read(unnamed.kids), [
    "Margherita (Pizza 1) × 1", "Hawaiian (Pizza 2) × 1", "Margherita (Pizza 3) × 1", "Chicken (Fried Rice) × 1",
    "Fish Fingers (Sea Bass) (Mains 1) × 1", "Chicken schnitzel (Mains 2) × 1",
    // The count in the group's label of its one choice, and in an always-included item's name: read, printed once.
    "Mini Pancakes (Sweets) × 2", "French fries × 3", "Fruit skewers × 2", "Vegetable sticks × 2",
  ]);
  // One kitchen name missing is enough: the whole set menu prints as before.
  const oneMissing = milaSetMenu.map((item) => (item.id === "zz_mila_rice" ? { ...item, optionKitchenNames: { Chicken: "Chicken Fried Rice" } } : item));
  const partly = K.beoKitchenBlockOf({ ...milaParty, setMenuItems: oneMissing });
  assert.equal(partly.setMenu?.kitchenNames, "missing");
  assert.equal(read(partly.kids)[0], "Margherita (Pizza 1) × 1");
  // No set menu to read (deleted, or not handed): as before, by the stored notes.
  const none = K.beoKitchenBlockOf({ ...milaParty, setMenuItems: null });
  assert.equal(none.setMenu?.kitchenNames, "no_set_menu");
  assert.equal(read(none.kids)[3], "Chicken (Fried Rice) × 1");
});

await check("labels by group id: a line of before with no group id is matched by its note; a stale label is still the label; a real note goes under the dish", () => {
  const kids = [
    { ...chosenLine("zz_mila_pizza1", "Margherita", "Pizza 1"), groupId: undefined },
    chosenLine("zz_mila_pizza2", "Hawaiian", "Old pizza slot"),
    chosenLine("zz_mila_pizza3", "Pepperoni", "Pizza 3", { notes: "(Pizza 3) cut in eight" }),
    { ...alwaysLine("zz_mila_fries", "French fries x3"), groupId: undefined },
  ];
  assert.deepEqual(read(K.beoKitchenBlockOf(mila({ kids })).kids).filter((l) => !l.startsWith("!")), [
    "Margherita × 1", "Hawaiian × 1", "Pepperoni × 1", "  · cut in eight", "French Fries × 3", "Fruit Skewers × 2", "Vegetable Sticks × 2",
  ]);
  // As before (names missing): the stored label prints, the real note under the dish.
  assert.deepEqual(read(K.beoKitchenBlockOf({ ...mila({ kids }), setMenuItems: milaSetMenuUnnamed }).kids).filter((l) => !l.startsWith("!")), [
    "Margherita (Pizza 1) × 1", "Hawaiian (Old pizza slot) × 1", "Pepperoni (Pizza 3) × 1", "  · cut in eight", "French fries × 3", "Fruit skewers × 2", "Vegetable sticks × 2",
  ]);
});

await check("a choice whose option has no kitchen name (an option since removed) prints as before, never a half name", () => {
  const kids = [chosenLine("zz_mila_rice", "Duck", "Fried Rice")];
  assert.deepEqual(read(K.beoKitchenBlockOf(mila({ kids })).kids).filter((l) => !l.startsWith("!")), ["Duck (Fried Rice) × 1", ...ALWAYS_NAMED]);
});

await check("portions: the option's portions replace the set menu's own count; a count a person raised or lowered stands as typed", () => {
  const kids = [
    chosenLine("zz_mila_pizza1", "Margherita", "Pizza 1", { quantity: 2 }),
    chosenLine("zz_mila_rice", "Chicken", "Fried Rice"),
    alwaysLine("zz_mila_fries", "French fries x3", { quantity: 5 }),
  ];
  assert.deepEqual(read(K.beoKitchenBlockOf(mila({ kids })).kids).filter((l) => !l.startsWith("!")), ["Margherita × 2", "Chicken Fried Rice × 3", "French Fries × 5", "Fruit Skewers × 2", "Vegetable Sticks × 2"]);
  // The set menu's own count (its qty, as resolveSetMenuLines writes it) is the set menu's, not a person's.
  const withQty = milaSetMenu.map((item) => (item.id === "zz_mila_rice" ? { ...item, qty: 2 } : item));
  const block = K.beoKitchenBlockOf({ ...mila({ kids: [chosenLine("zz_mila_rice", "Chicken", "Fried Rice", { quantity: 2 })] }), setMenuItems: withQty });
  assert.deepEqual(read(block.kids).filter((l) => !l.startsWith("!")), ["Chicken Fried Rice × 3", ...ALWAYS_NAMED]);
  // A count below the set menu's own is a person's too (a smaller order, or one choice of a group
  // left after the other was taken out): it stands as typed, the count the POS's slip prints, and
  // the portions never raise it back.
  const fewer = milaSetMenu.map((item) => (item.id === "zz_mila_fries" ? { ...item, qty: 3 } : item.id === "zz_mila_rice" ? { ...item, qty: 2 } : item));
  const lowered = K.beoKitchenBlockOf({
    ...mila({ kids: [alwaysLine("zz_mila_fries", "French fries x3", { quantity: 2 }), chosenLine("zz_mila_rice", "Chicken", "Fried Rice", { quantity: 1 })] }),
    setMenuItems: fewer,
  });
  assert.deepEqual(read(lowered.kids).filter((l) => !l.startsWith("!")), ["French Fries × 2", "Chicken Fried Rice × 1", "Fruit Skewers × 2", "Vegetable Sticks × 2"]);
  // No portions named: the count in the words, else the line's own.
  const noPortions = milaSetMenu.map((item) => {
    const { optionPortions: _p, portions: _q, ...rest } = item;
    return rest;
  });
  const words = K.beoKitchenBlockOf({ ...mila({ kids: [chosenLine("zz_mila_sweets", "Mini Pancakes", "Sweets x2"), alwaysLine("zz_mila_fries", "French fries x3"), chosenLine("zz_mila_pizza1", "Hawaiian", "Pizza 1")] }), setMenuItems: noPortions });
  assert.deepEqual(read(words.kids).filter((l) => !l.startsWith("!")), ["Mini Pancakes × 2", "French Fries × 3", "Hawaiian × 1", "Fruit Skewers × 2", "Vegetable Sticks × 2"]);
});

// ── 4. Counts in words; choices not made ─────────────────────────────────────

await check("a count written in a set line's name is its count when it holds none of its own; never a typed extra's; never a number that is no count", () => {
  const kids = [
    { ...alwaysLine("zz_a", "French fries x3"), groupId: undefined, id: "a" },
    { ...alwaysLine("zz_b", "Vegetable sticks ×2"), groupId: undefined, id: "b" },
    { ...alwaysLine("zz_c", "2x Pizza Margherita"), groupId: undefined, id: "c" },
    { ...alwaysLine("zz_d", "Chicken nuggets x3", { quantity: 2 }), groupId: undefined, id: "d" },
    { ...alwaysLine("zz_e", "Box 3"), groupId: undefined, id: "e" },
    dish("Fries x3"),
  ];
  assert.deepEqual(read(K.beoKitchenBlockOf({ ...mila({ kids }), setMenuItems: null }).kids).filter((l) => !l.startsWith("!")), [
    "French fries × 3", "Vegetable sticks × 2", "Pizza Margherita × 2", "Chicken nuggets x3 × 2", "Box 3 × 1", "Fries x3 × 1",
  ]);
  assert.deepEqual(K.countInWords("Sweets x 2"), { count: 2, rest: "Sweets" });
  assert.equal(K.countInWords("Pizza x0"), null);
  assert.equal(K.countInWords("x3"), null);
});

await check("a label's count is read for its group's one choice only: two choices of 'Sweets x2' share it as the set menu does", () => {
  const two = [chosenLine("zz_mila_sweets", "Mini Pancakes", "Sweets x2"), chosenLine("zz_mila_sweets", "Mini Waffles", "Sweets x2")];
  assert.deepEqual(read(K.beoKitchenBlockOf({ ...mila({ kids: two }), setMenuItems: milaSetMenuUnnamed }).kids).filter((l) => !l.startsWith("!")), [
    "Mini Pancakes (Sweets x2) × 1", "Adult Waffles (Sweets x2) × 1", "French fries × 3", "Fruit skewers × 2", "Vegetable sticks × 2",
  ]);
});

await check("a choice not made prints as its own line, never dropped; the set menu off prints none", () => {
  const kids = milaKids.filter((l) => l.groupId !== "zz_mila_pizza2" && l.groupId !== "zz_mila_mains2");
  const block = K.beoKitchenBlockOf(mila({ kids }));
  assert.deepEqual(block.kids!.openChoices, [`Pizza 2: ${K.CHOICE_NOT_MADE}`, `Mains 2: ${K.CHOICE_NOT_MADE}`]);
  assert.equal(K.CHOICE_NOT_MADE, "not chosen yet, ask the birthday manager");
  // Nothing chosen yet: every group open, and (SCRUM-1138) the dishes the set always includes listed already.
  const nothingYet = K.beoKitchenBlockOf(mila({ kids: [] })).kids!;
  assert.equal(nothingYet.openChoices.length, 7);
  assert.deepEqual(read(nothingYet).filter((l) => !l.startsWith("!")), ALWAYS_NAMED);
  // No set menu to read and nothing of it stored: one line.
  assert.deepEqual(K.beoKitchenBlockOf({ ...mila({ kids: [] }), setMenuItems: null }).kids!.openChoices, [K.SET_MENU_NOT_CHOSEN]);
  // The set menu switched off: no choice is asked for.
  const off = K.beoKitchenBlockOf(mila({ kids, kitchenPlan: { ...milaParty.kitchenPlan!, setMenuEnabled: false } }));
  assert.deepEqual(off.kids!.openChoices, []);
});

// ── 5. The adults; Adult Waffles ─────────────────────────────────────────────

await check("D6: the adults' own list, 'Adults eat the kids' menu', 'No adults' food', and in bold 'Adults' food not chosen yet'", () => {
  const same = K.beoKitchenBlockOf(mila({ menus: { adultsMode: "same", adultsDiffer: false, adults: [] } }));
  assert.deepEqual(same.adults, { mode: "same", line: "Adults eat the kids' menu: the quantities above are for 12 kids and 10 adults", bold: false, servedAt: "15:30" });
  const none = K.beoKitchenBlockOf(mila({ menus: { adultsMode: "none", adultsDiffer: false, adults: [] } }));
  assert.deepEqual(none.adults, { mode: "none", line: "No adults' food", bold: false, servedAt: null });
  const unset = K.beoKitchenBlockOf(mila({ menus: { adultsMode: "unset", adultsDiffer: false, adults: [] } }));
  assert.deepEqual(unset.adults, { mode: "unset", line: "Adults' food not chosen yet: ask the birthday manager", bold: true, servedAt: null });
  // An own menu with no dish says so.
  const ownEmpty = K.beoKitchenBlockOf(mila({ menus: { adultsMode: "own", adultsDiffer: true, adults: [] } }));
  assert.equal(ownEmpty.adults?.mode === "own" && ownEmpty.adults.menu.emptyWords, K.ADULTS_NO_DISHES);
});

await check("D6: a plan from before the mode reads as it always has; a party made since whose steps are open reads 'not chosen yet'", () => {
  const older = { adultsMode: undefined, adultsDiffer: false, adults: [] };
  assert.equal(K.beoKitchenBlockOf(mila({ menus: older })).adults?.mode, "same");
  assert.equal(K.beoKitchenBlockOf(mila({ menus: older, beoStepsDoneAt: new Date("2026-12-01T00:00:00Z") })).adults?.mode, "same");
  assert.equal(K.beoKitchenBlockOf(mila({ menus: older, beoStepsDoneAt: null })).adults?.mode, "unset");
  assert.equal(K.beoKitchenBlockOf(mila({ menus: { adultsMode: undefined, adultsDiffer: true } })).adults?.mode, "own");
});

await check("D20: the package's waffles read Adult Waffles, applied last over a kitchen name; a typed dish and a drink keep their names", () => {
  const kids = [chosenLine("zz_mila_sweets", "Mini Waffles", "Sweets x2"), dish("Mini waffles", 2)];
  const block = K.beoKitchenBlockOf({ ...mila({ kids }), barPlan: { serviceTime: "14:30", items: [{ itemName: "Mini Waffles", quantity: 1, source: "set_menu" }] } });
  assert.deepEqual(read(block.kids).filter((l) => !l.startsWith("!")), ["Adult Waffles × 2", ...ALWAYS_NAMED, "Mini waffles × 2"]);
  assert.deepEqual(read(block.bar), ["Mini Waffles × 1"]);
});

await check("printing changes no stored line; a line with no name is not printed; Thai prints as written", () => {
  const source = mila({ kids: [...milaKids, dish("  "), dish("ข้าวผัดไก่", 4, { notes: "ไม่เผ็ด" })] });
  const before = JSON.stringify(source);
  const block = K.beoKitchenBlockOf(source);
  assert.equal(JSON.stringify(source), before);
  assert.deepEqual(read(block.kids).slice(-2), ["ข้าวผัดไก่ × 4", "  · ไม่เผ็ด"]);
  assert.equal(read(block.kids).some((l) => /^ × /.test(l)), false);
});

// ── 6. Settings' reading of a set menu (F4) ──────────────────────────────────

await check("Settings: a set menu is complete only when every item and option has a kitchen name; what is missing, in words", () => {
  assert.deepEqual(N.setMenuKitchenNamesOf(milaSetMenu), { state: "complete", named: 20, total: 20, missing: [] });
  const unnamed = N.setMenuKitchenNamesOf(milaSetMenuUnnamed);
  assert.equal(unnamed.state, "missing");
  assert.equal(unnamed.missing.length, 20);
  assert.deepEqual(unnamed.missing[0], { itemId: "zz_mila_pizza1", label: "Pizza 1", option: "Margherita" });
  assert.deepEqual(unnamed.missing.at(-1), { itemId: "zz_mila_sticks", label: "Vegetable sticks x2", option: null });
  assert.equal(N.kitchenNamesMissingWords(unnamed), "Kitchen names missing: 20 of 20 choices have no kitchen name yet. Until each has one, the kitchen print shows this set menu as before, with its slot labels.");
  const one = N.setMenuKitchenNamesOf([{ id: "x", type: "always_included", label: "Fries" }, { id: "y", type: "always_included", label: "Rice", kitchenName: " Rice " }]);
  assert.equal(N.kitchenNamesMissingWords(one), "Kitchen names missing: 1 of 2 choices has no kitchen name yet. Until each has one, the kitchen print shows this set menu as before, with its slot labels.");
  assert.equal(N.kitchenNamesMissingWords(N.setMenuKitchenNamesOf(milaSetMenu)), null);
  assert.equal(N.setMenuKitchenNamesOf([]).state, "empty");
  assert.equal(N.setMenuKitchenNamesOf(null).state, "empty");
  // A blank name is none; an option's name is found by its exact text, else case and spacing aside.
  assert.equal(N.kitchenNameOf({ type: "always_included", kitchenName: "   " }, null), null);
  const group = { type: "choice_group", options: ["Fish  fingers"], optionKitchenNames: { "fish fingers": "Fish Fingers" }, optionPortions: { "Fish  fingers": 2 } };
  assert.equal(N.kitchenNameOf(group, N.optionOfItem(group, "FISH FINGERS")), "Fish Fingers");
  assert.equal(N.portionsOf(group, "Fish  fingers"), 2);
  assert.equal(N.portionsCount(0), null);
  assert.equal(N.portionsCount(1001), null);
  assert.equal(N.portionsCount(2.5), null);
});

console.log(`\n${checks} checks passed${failed.length ? `, ${failed.length} failed` : ""}`);
if (failed.length) {
  console.log(failed.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
process.exit(0);
