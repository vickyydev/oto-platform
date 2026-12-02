// seed: none: no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1095 (BEO redesign story C, C2; BUILD_PLAN.md 4.4, 2.3, 2.4, D6, D8, D12, D16; PART_ROUTES.md
// 5): the Food & Drinks window's model (client/src/components/beo/record/windows/foodWindowModel.ts):
//
//   1. the draft is seeded from the read: the Allergy box from the one value's own place only (the
//      older places are read, never copied in); the lists from the plan's own, else its older copy;
//      every line held whole; the adults' own dishes only when their food is their own;
//   2. nothing changed: no body; the Save sends the Food & Drinks version and only what changed,
//      never a field of another part, a deposit or a cake price; a count 2 to 3 sends the whole line
//      with its keys;
//   3. the adults' food (D6): Own starts with the adults' own dishes only, never the kids'; Same and
//      None send no dish; a time alone sends the mode with it;
//   4. a line the POS has taken money for: lowered, removed or put in the set is refused in today's
//      words; raised is not; an adults' paid dish keeps their food their own;
//   5. the additional-bill question: asked only when the Save writes the kitchen or the bar and
//      may bill (a settled party with a priced extra above what was billed), in today's words;
//   6. new lines: a dish from the POS menu takes its name, code and price (D16); a dish not on the
//      menu its typed price; a set-menu choice as the family's link writes it;
//   7. the words under a dish, the unpriced extras, the adults' preorder, the words after a Save,
//      the refusals before one; the phone's sheet sends the allergy alone.
//
// Run from apps/oto-app: npx tsx tests/beo-food-window.check.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { saleAnswer, quoteAnswer } from "./fixtures/till-billing";

const model = await import("../client/src/components/beo/record/windows/foodWindowModel");
const { resolveSetMenuLines } = await import("../server/lib/setMenuResolve");
const { beoAllergyOf } = await import("../shared/beoAllergy");
const { BEO_PAID_LINE_REFUSAL } = await import("../shared/beoPaidLines");
const {
  adultsModeRefusal,
  adultsPreorderOf,
  allergyBodyOf,
  bodyBillsAtSave,
  BILL_AT_SAVE_QUESTION,
  choiceLineOf,
  dishSubOf,
  foodBodyOf,
  foodDraftOf,
  foodRefusalOf,
  foodSavedWordsOf,
  lineFromMenu,
  lineWithItsPrice,
  mayBillOf,
  openChoicesOf,
  paidChangeRefusal,
  paidLinesHeldOf,
  setMenuItemsOf,
  unpricedWords,
} = model;

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => void | Promise<void>) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL ${title}\n${error instanceof Error ? error.stack : String(error)}`);
  }
};

const V = { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) };
const margherita = { id: "zz-k1", itemName: "ZZ TEST Margherita", quantity: 2, productCode: "ZZ-PIZ-1", source: "additional", chargeApproved: true, included: false, price: 220, notes: "no basil", serviceTime: "15:00", serviceGroup: "ZZ Pizza", zzKeptKey: "kept" };
const choice = { id: "zz-k2", itemName: "ZZ TEST Hawaiian", quantity: 1, notes: "(Pizza 1)", source: "set_menu", groupId: "g-pizza-1", included: true, price: 0 };
const fries = { id: "zz-k3", itemName: "ZZ TEST French Fries", quantity: 3, source: "set_menu", groupId: "g-fries", included: true, price: 0 };
const padThai = { id: "zz-a1", itemName: "ZZ TEST Pad Thai", quantity: 4, source: "additional", chargeApproved: true, included: false, price: 180 };
const lemonade = { id: "zz-b1", itemName: "ZZ TEST Lemonade", quantity: 6, productCode: "ZZ-LEM-1", chargeApproved: true, included: false, price: 60 };
const ITEMS = [
  { id: "g-pizza-1", type: "choice_group", label: "Pizza 1", options: ["ZZ TEST Margherita", "ZZ TEST Hawaiian"], allowMultiple: false },
  { id: "g-pizza-2", type: "choice_group", label: "Pizza 2", options: ["ZZ TEST Margherita", "ZZ TEST Hawaiian"], allowMultiple: false, qty: 2 },
  { id: "g-fries", type: "always_included", label: "ZZ TEST French Fries", qty: 3 },
];

/** The invented party of the approved board, as `GET /beo` answers it. */
const read = (over: Record<string, unknown> = {}) => ({
  eventDate: "2099-12-12",
  beoStepsDoneAt: "2099-11-30T00:00:00.000Z",
  decoration: "ZZ TEST balloons",
  allergy: beoAllergyOf({ allergiesNotes: "One child allergic to peanuts", dietaryNotes: "No pork", specialRequests: "Allergy: sesame" }),
  kitchenPlan: {
    foodRequired: true,
    kitchenNotes: "Cut the grapes in half",
    setMenuEnabled: true,
    setMenuTemplateId: "t-set",
    setMenuTemplate: { id: "t-set", name: "ZZ TEST Floresta set", items: ITEMS },
    menus: { kids: [margherita, choice, fries], adults: [padThai], adultsDiffer: true, adultsMode: "own", kidsFoodTime: "14:45:00", adultsFoodTime: "15:30" },
    cakeMode: "EXTERNAL",
    cakeTime: "16:00",
    cakeNotes: "Candles",
    cakeQuantity: null,
  },
  barPlan: { serviceTime: "14:30", items: [lemonade] },
  setupPlan: { setupNotes: "ZZ TEST quiet corner", setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A", responsibleId: "e-1", responsibleType: "employee", simplifiedTasks: [{ id: "t1", itemLabel: "Balloon arch" }] } },
  packageSnapshot: { slipsTime: "11:00:00" },
  partVersions: V,
  ...over,
});
const OWN_KEYS = ["version", "allergies", "kitchenNotes", "foodRequired", "setMenu", "kids", "adults", "bar", "setup", "cake", "slipsTime"];

await check("1. seeded from the read: the Allergy box from its own place only; the lists from the plan's own, else its older copy, each line whole; the adults' own dishes only when theirs", () => {
  const draft = foodDraftOf(read());
  assert.equal(draft.allergy, "One child allergic to peanuts", "the box's own words; the Day-of view's and the requests' are read, not copied in");
  assert.deepEqual(draft.kids, [margherita, choice, fries], "every key of each line kept");
  assert.deepEqual(draft.adults, [padThai]);
  assert.equal(draft.adultsMode, "own");
  assert.deepEqual([draft.kidsTime, draft.adultsTime, draft.barTime, draft.readyBy, draft.cakeTime, draft.slipsTime], ["14:45", "15:30", "14:30", "13:30", "16:00", "11:00"]);
  assert.deepEqual([draft.who, draft.whoId, draft.whoType, draft.setupNotes, draft.decoration], ["ZZ TEST Host A", "e-1", "employee", "ZZ TEST quiet corner", "ZZ TEST balloons"]);
  assert.deepEqual(draft.tasks, [{ id: "t1", itemLabel: "Balloon arch", notes: "" }]);
  assert.deepEqual([draft.cake, draft.cakeQty, draft.cakeNote, draft.food, draft.setMenuOn, draft.setMenuId], ["EXTERNAL", "1", "Candles", true, true, "t-set"]);
  // Nothing recorded in the box itself: an empty box, the older places still read by the one value.
  assert.equal(foodDraftOf(read({ allergy: beoAllergyOf({ dietaryNotes: "No pork" }) })).allergy, "");
  assert.equal(foodDraftOf(read({ allergy: null })).allergy, "");
  // An older plan: its lists only in the older copy.
  const older = foodDraftOf(read({ kitchenPlan: { menus: { kidsFoodTime: "14:45" }, simplifiedMenus: { kids: [{ itemName: "ZZ TEST Brownie", quantity: 12 }], adults: [{ itemName: "ZZ TEST Pad Thai", quantity: 4 }] } } }));
  assert.deepEqual(older.kids.map((l) => [l.itemName, l.quantity]), [["ZZ TEST Brownie", 12]]);
  assert.ok(older.kids[0]!.id, "a line of before is given an id to be told apart");
  assert.equal(older.adultsMode, "own", "an older adults' list of its own reads Own, as it always has");
  assert.deepEqual(older.adults.map((l) => l.itemName), ["ZZ TEST Pad Thai"]);
  // Same as kids, with a copy of the kids' list stored from before: never shown as the adults' own.
  const same = foodDraftOf(read({ kitchenPlan: { menus: { kids: [margherita], adults: [margherita], adultsDiffer: false } } }));
  assert.equal(same.adultsMode, "same");
  assert.deepEqual(same.adults, []);
});

await check("2. nothing changed: no body; a count 2 to 3 sends the Food & Drinks version and the kids' list, each line whole; never a field of another part, a deposit or a cake price", () => {
  const seed = foodDraftOf(read());
  assert.equal(foodBodyOf({ draft: seed, seed, versions: V }), null);
  assert.equal(foodBodyOf({ draft: { ...seed, kidsTime: "1445" }, seed, versions: V }), null, "14:45 typed another way is no change");
  const draft = { ...seed, kids: seed.kids.map((l) => (l.id === "zz-k1" ? { ...l, quantity: 3 } : l)) };
  const body = foodBodyOf({ draft, seed, versions: V })!;
  assert.deepEqual(body, { version: V.food, kids: { lines: [{ ...margherita, quantity: 3 }, choice, fries] } });
  // Everything changed at once: only the part's own fields.
  const all = foodBodyOf({
    draft: { ...draft, allergy: "Peanuts", kitchenNotes: "", food: false, adultsTime: "15:45", bar: [], barTime: "14:40", readyBy: "13:00", who: "", whoId: "", whoType: "", decoration: "", tasks: [], setupNotes: "", cake: "INTERNAL", cakeQty: "2", cakeTime: "16:30", cakeNote: "", slipsTime: "10:30", setMenuOn: false, setMenuId: "" },
    seed,
    versions: V,
  })!;
  assert.deepEqual(Object.keys(all).filter((k) => !OWN_KEYS.includes(k)), [], JSON.stringify(Object.keys(all)));
  assert.doesNotMatch(JSON.stringify(all), /prepayment|deposit|cakePrice|specialRequests|requests|finalMessage|eventDate|startTime/i);
  assert.deepEqual(all.cake, { mode: "INTERNAL", quantity: 2, time: "16:30", notes: null });
  assert.deepEqual(all.setup, { readyBy: "13:00", responsible: null, responsibleId: null, responsibleType: null, tasks: [], notes: null, decoration: null });
  assert.deepEqual(all.setMenu, { enabled: false, templateId: null });
  assert.equal(all.allergies, "Peanuts");
  assert.equal(all.kitchenNotes, null);
  assert.equal(all.foodRequired, false);
  assert.equal(all.slipsTime, "10:30");
  assert.deepEqual(all.bar, { items: [], serviceTime: "14:40" });
});

await check("3. the adults' food (D6): Own starts with their own dishes only, never the kids'; Same and None send no dish; a time alone sends the mode with it", () => {
  const seed = foodDraftOf(read({ kitchenPlan: { menus: { kids: [margherita, choice], adults: [], adultsDiffer: false, adultsMode: "same", adultsFoodTime: "15:30" } } }));
  assert.equal(seed.adultsMode, "same");
  const own = foodBodyOf({ draft: { ...seed, adultsMode: "own" }, seed, versions: V })!;
  assert.deepEqual(own, { version: V.food, adults: { mode: "own", lines: [] } }, "Own with no dish: nothing copied from the kids'");
  const withDish = foodBodyOf({ draft: { ...seed, adultsMode: "own", adults: [padThai] }, seed, versions: V })!;
  assert.deepEqual(withDish.adults, { mode: "own", lines: [padThai] });
  const ownSeed = foodDraftOf(read());
  assert.deepEqual(foodBodyOf({ draft: { ...ownSeed, adultsMode: "same" }, seed: ownSeed, versions: V })!.adults, { mode: "same" });
  assert.deepEqual(foodBodyOf({ draft: { ...ownSeed, adultsMode: "none" }, seed: ownSeed, versions: V })!.adults, { mode: "none" });
  assert.deepEqual(foodBodyOf({ draft: { ...ownSeed, adultsTime: "16:00" }, seed: ownSeed, versions: V })!.adults, { mode: "own", foodTime: "16:00" }, "their stored dishes stay");
  // A new party never chosen: "not chosen yet", and a time alone keeps it so.
  const fresh = foodDraftOf(read({ beoStepsDoneAt: null, kitchenPlan: { menus: { kids: [margherita] } } }));
  assert.equal(fresh.adultsMode, "unset");
  assert.deepEqual(foodBodyOf({ draft: { ...fresh, adultsTime: "15:00" }, seed: fresh, versions: V })!.adults, { mode: "unset", foodTime: "15:00" });
});

await check("4. a line the POS has taken money for: lowered, removed or put in the set is refused in today's words; raised is not; a paid adults' dish keeps their food their own", () => {
  const seed = foodDraftOf(read());
  const reading = { status: "ok" as const, billing: { ...saleAnswer("zz"), beoLines: [{ lineId: "zz-k1", billedQuantity: 2, paidQuantity: 2 }, { lineId: "zz-a1", billedQuantity: 4, paidQuantity: 4 }, { lineId: "zz-k2", billedQuantity: 1, paidQuantity: 1 }] }, readAt: "2099-12-01T00:00:00.000Z" };
  const held = paidLinesHeldOf(seed, reading as never);
  assert.deepEqual([...held.entries()].sort(), [["zz-a1", 4], ["zz-k1", 2]], "a set-menu dish is never a paid line");
  const line = seed.kids[0]!;
  const words = `${BEO_PAID_LINE_REFUSAL} ZZ TEST Margherita: 2 billed and paid at the POS.`;
  assert.equal(paidChangeRefusal(line, { ...line, quantity: 1 }, held), words);
  assert.equal(paidChangeRefusal(line, null, held), words);
  assert.equal(paidChangeRefusal(line, { ...line, source: "set_menu" }, held), words, "put in the set it would no longer be billed");
  assert.equal(paidChangeRefusal(line, { ...line, quantity: 3 }, held), null);
  assert.equal(paidChangeRefusal(line, { ...line, notes: "no chilli" }, held), null);
  assert.equal(paidChangeRefusal(seed.kids[1]!, null, held), null, "an unpaid line may go");
  assert.equal(adultsModeRefusal(seed, "same", held), `${BEO_PAID_LINE_REFUSAL} ZZ TEST Pad Thai: 4 billed and paid at the POS.`);
  assert.equal(adultsModeRefusal(seed, "own", held), null);
  assert.equal(paidLinesHeldOf(seed, { status: "ok", billing: quoteAnswer("zz"), readAt: "x" } as never).size, 0, "nothing paid before the party is settled");
});

await check("5. the additional-bill question: in today's words, asked only when the Save writes the kitchen or the bar and may bill", () => {
  const editor = readFileSync(new URL("../client/src/components/beo/beo-event-editor.tsx", import.meta.url), "utf8");
  assert.ok(editor.includes(`window.confirm("${BILL_AT_SAVE_QUESTION}")`), "word for word today's editor's question");
  const seed = foodDraftOf(read());
  const sale = (billed: number) => ({ status: "ok", billing: { ...saleAnswer("zz"), beoLines: [{ lineId: "zz-k1", billedQuantity: billed, paidQuantity: billed }, { lineId: "zz-a1", billedQuantity: 4, paidQuantity: 4 }, { lineId: "zz-b1", billedQuantity: 6, paidQuantity: 6 }] }, readAt: "x" }) as never;
  const raised = { ...seed, kids: seed.kids.map((l) => (l.id === "zz-k1" ? { ...l, quantity: 3 } : l)) };
  assert.equal(mayBillOf(raised, sale(2)), true, "settled, a priced extra above what was billed");
  assert.equal(mayBillOf(seed, sale(2)), false, "nothing above what was billed");
  assert.equal(mayBillOf(raised, { status: "ok", billing: quoteAnswer("zz"), readAt: "x" } as never), false, "not settled: the POS bills at settlement");
  assert.equal(mayBillOf({ ...seed, kids: [choice, fries], adults: [], bar: [] }, null), false, "no priced extra: never asked");
  assert.equal(mayBillOf(raised, null), true, "the POS not read: asked, as today");
  assert.equal(bodyBillsAtSave({ version: "v", allergies: "x" }), false, "the allergy alone bills nothing");
  assert.equal(bodyBillsAtSave({ version: "v", setup: {} }), false);
  for (const key of ["kids", "adults", "bar", "kitchenNotes", "cake", "setMenu", "foodRequired"]) assert.equal(bodyBillsAtSave({ version: "v", [key]: {} }), true, key);
});

await check("6. new lines: from the POS menu its name, code and price (D16); not on the menu its typed price; a set-menu choice as the family's link writes it", () => {
  const dish = lineFromMenu({ code: "ZZ-PAD-1", name: "ZZ TEST Pad Thai", priceSatang: 18_000 }, "adults");
  assert.deepEqual({ ...dish, id: "x" }, { id: "x", itemName: "ZZ TEST Pad Thai", productCode: "ZZ-PAD-1", quantity: 1, notes: "", included: false, chargeApproved: true, price: 180, source: "additional" });
  assert.match(dish.id, /^menu_/);
  const drink = lineFromMenu({ code: "ZZ-ICE-1", name: "ZZ TEST Iced tea", priceSatang: 0 }, "bar");
  assert.equal(drink.source, undefined, "a bar extra carries no set mark");
  assert.equal(drink.included, true, "free on the POS menu is included");
  assert.match(drink.id, /^bar_/);
  const typed = lineWithItsPrice("  ZZ TEST Birthday platter ", 450, "kids");
  assert.deepEqual({ ...typed, id: "x" }, { id: "x", itemName: "ZZ TEST Birthday platter", quantity: 1, notes: "", included: false, chargeApproved: true, price: 450, source: "additional" });
  const made = choiceLineOf(ITEMS[1]!, "ZZ TEST Hawaiian");
  const link = resolveSetMenuLines(ITEMS, [{ groupId: "g-pizza-2", chosenOptions: ["ZZ TEST Hawaiian"] }]).find((l) => l.groupId === "g-pizza-2")!;
  assert.deepEqual({ ...made, id: "x" }, { ...link, id: "x" }, "the line the family's link writes, its portions included");
  // The open choices and the set menu's items.
  const seed = foodDraftOf(read());
  const items = setMenuItemsOf(seed, read(), []);
  assert.deepEqual(openChoicesOf(items, seed.kids).map((g) => g.label), ["Pizza 2"]);
  assert.deepEqual(openChoicesOf(items, [...seed.kids, made]), []);
  assert.deepEqual(setMenuItemsOf({ ...seed, setMenuId: "t-other" }, read(), [{ id: "t-other", items: [ITEMS[0]] }]).map((i) => i.label), ["Pizza 1"], "another set menu chosen in the window: its items from the park's list");
  assert.deepEqual(setMenuItemsOf({ ...seed, setMenuOn: false }, read(), []), []);
});

await check("7. the words under a dish, unpriced extras, the adults' preorder, after a Save and before one; the phone's sheet sends the allergy alone", () => {
  const seed = foodDraftOf(read());
  const items = setMenuItemsOf(seed, read(), []);
  const ctx = { items, menuTime: "14:45", charge: { till: { known: false, byCode: new Map() }, partyDate: "2099-12-12" } };
  assert.equal(dishSubOf(seed.kids[0]!, "kids", ctx), "Extra · ฿220 each on the POS · at ZZ Pizza · 15:00 · no basil");
  assert.equal(dishSubOf(seed.kids[1]!, "kids", ctx), "In the set · Pizza 1", "the slot label is not a note for the kitchen");
  assert.equal(dishSubOf({ id: "u", itemName: "ZZ TEST Platter", quantity: 1, source: "additional" }, "kids", ctx), "Extra · no price yet · not charged");
  assert.equal(dishSubOf({ id: "c", itemName: "ZZ TEST Nuggets", quantity: 1, source: "additional", productCode: "ZZ-NUG" }, "kids", ctx), "Extra · priced at the POS", "a POS dish whose price is not read here");
  assert.equal(dishSubOf({ ...lemonade, audience: "kids" }, "bar", { ...ctx, paid: 6 }), "Extra · ฿60 each on the POS · for the kids · 6 paid at the POS");
  assert.equal(unpricedWords(0), null);
  assert.equal(unpricedWords(1), "1 extra has no price yet. The POS does not charge it until a price is set.");
  assert.equal(unpricedWords(2), "2 extras have no price yet. The POS does not charge them until a price is set.");
  assert.equal(adultsPreorderOf([padThai, { ...padThai, id: "z2", itemName: "ZZ TEST Spring rolls", quantity: 3 }]), "Adults' preorder: 2 dishes, 7 portions · priced at the POS");
  assert.equal(adultsPreorderOf([]), null);
  assert.equal(foodSavedWordsOf({ paidLinesKept: [{ id: "zz-k1", itemName: "ZZ TEST Margherita", list: "kids", paidQuantity: 2 }] }), "Kept as billed: ZZ TEST Margherita (2 paid). Everything else was saved.");
  assert.equal(foodSavedWordsOf({ paidLinesKept: [], additionalBilling: { status: "synced", added: 1, message: "x" } }), "Saved. New approved items are linked to the party's additional bill; the original paid receipt is unchanged.");
  assert.equal(foodSavedWordsOf({ paidLinesKept: [], additionalBilling: { status: "pending", message: "The till did not answer." } }), "Saved. The POS did not answer.");
  assert.equal(foodSavedWordsOf({ paidLinesKept: [], additionalBilling: { status: "plan_only", message: "x" } }), "Saved. The POS uses this plan now.");
  assert.equal(foodRefusalOf({ ...seed, kidsTime: "25:00" }, seed), "The kids' serving time is a time such as 14:00, or empty.");
  assert.equal(foodRefusalOf({ ...seed, slipsTime: "" }, seed), "The slips time is a time such as 11:00.");
  assert.equal(foodRefusalOf({ ...seed, cake: "INTERNAL", cakeQty: "0" }, seed), "The number of cakes is a whole number from 1 to 99.");
  assert.equal(foodRefusalOf(seed, seed), null);
  // The phone's sheet: the allergy alone (PART_ROUTES 5), even with other changes held.
  assert.deepEqual(allergyBodyOf({ draft: { ...seed, allergy: "Peanuts\nSesame ", kitchenNotes: "x" }, seed, versions: V }), { version: V.food, allergies: "Peanuts\nSesame" });
  assert.equal(allergyBodyOf({ draft: { ...seed, allergy: " One child allergic to peanuts\n" }, seed, versions: V }), null);
  assert.deepEqual(allergyBodyOf({ draft: { ...seed, allergy: "  " }, seed, versions: V }), { version: V.food, allergies: null }, "emptied: the box cleared, never \"all clear\"");
});

await check("8. \"Load the newest\" after a refusal keeps another person's (or the family's) change to a list: the person's own lines on top, line by line, never their whole list of before over the newest", async () => {
  const { mergeOwnChanges } = await import("../client/src/components/beo/record/useWindowDraft");
  const seed = foodDraftOf(read());
  // The person: Margherita 2 → 3, the Hawaiian choice removed, a platter added; the setup task's words changed.
  const platter = { id: "zz-k8", itemName: "ZZ TEST Birthday platter", quantity: 1, source: "additional", chargeApproved: true, included: false, price: 450, notes: "" };
  const mine = {
    ...seed,
    kids: [{ ...seed.kids[0]!, quantity: 3 }, seed.kids[2]!, platter],
    tasks: [{ ...seed.tasks[0]!, itemLabel: "Balloon arch, gold" }],
  };
  // Meanwhile: the family chose Pizza 2 (a new line), another person wrote a note on the Margherita
  // and on the lemonade, and added a setup task.
  const familyChoice = { id: "zz-k9", itemName: "ZZ TEST Margherita", quantity: 2, notes: "(Pizza 2)", source: "set_menu", groupId: "g-pizza-2", included: true, price: 0 };
  const newest = foodDraftOf(read({
    kitchenPlan: { ...read().kitchenPlan, menus: { ...read().kitchenPlan.menus, kids: [{ ...margherita, notes: "well done" }, choice, fries, familyChoice] } },
    barPlan: { serviceTime: "14:30", items: [{ ...lemonade, notes: "no ice" }] },
    setupPlan: { setupNotes: "ZZ TEST quiet corner", setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A", responsibleId: "e-1", responsibleType: "employee", simplifiedTasks: [{ id: "t1", itemLabel: "Balloon arch" }, { id: "t2", itemLabel: "ZZ TEST table cloths" }] } },
  }));
  const merged = mergeOwnChanges(seed, mine, newest);
  assert.deepEqual(merged.kids.map((l) => [l.id, l.quantity, l.notes]), [["zz-k1", 3, "well done"], ["zz-k3", 3, undefined], ["zz-k9", 2, "(Pizza 2)"], ["zz-k8", 1, ""]], "the count the person typed on top of the newest Margherita; the choice they removed stays removed; the family's new choice kept; the platter added");
  assert.deepEqual(merged.bar, newest.bar, "a list the person did not touch is the newest");
  assert.deepEqual(merged.tasks.map((t) => t.itemLabel), ["Balloon arch, gold", "ZZ TEST table cloths"], "the other person's new task kept");
  const body = foodBodyOf({ draft: merged, seed: newest, versions: { ...V, food: "f".repeat(64) } })!;
  assert.deepEqual((body.kids as { lines: Array<{ id: string }> }).lines.map((l) => l.id), ["zz-k1", "zz-k3", "zz-k9", "zz-k8"], "the Save keeps the family's choice");
  assert.equal("bar" in body, false, "nor writes the bar over the other person's note");
  // A line of before with no id of its own is matched by nothing but its place: such a list is the person's as they left it.
  const older = { kitchenPlan: { menus: { kidsFoodTime: "14:45" }, simplifiedMenus: { kids: [{ itemName: "ZZ TEST Brownie", quantity: 12 }] } } };
  const olderSeed = foodDraftOf(read(older));
  const olderMine = { ...olderSeed, kids: [{ ...olderSeed.kids[0]!, quantity: 10 }] };
  const olderNewest = foodDraftOf(read({ kitchenPlan: { menus: { kidsFoodTime: "14:45" }, simplifiedMenus: { kids: [{ itemName: "ZZ TEST Cookie", quantity: 4 }, { itemName: "ZZ TEST Brownie", quantity: 12 }] } } }));
  assert.deepEqual(mergeOwnChanges(olderSeed, olderMine, olderNewest).kids.map((l) => [l.itemName, l.quantity]), [["ZZ TEST Brownie", 10]], "never matched by place to another dish");
});

if (failed.length > 0) {
  console.log(`\nbeo-food-window.check: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-food-window.check: ${checks} checks passed`);
