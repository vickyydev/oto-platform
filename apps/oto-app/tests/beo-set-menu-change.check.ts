// seed: none — no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1138 (fault 2, the verification of 3 December 2026: A's O1, C-O1): A SET
// MENU'S CHOICES BELONG TO THAT SET MENU. On ZZ TEST parties only, with two set
// menus shaped as the park's ("Birthday set" with a Pizza choice and three
// dishes every set includes; "Set Central" with a Pizza choice of its own):
//
//   1. the failing case as the verification saw it: "Birthday set" chosen and
//      its Pizza (Margherita) chosen and saved, then the set menu changed to
//      "Set Central" in the window: the Save sends the kids' list without the
//      old Margherita, and the window says "Changing the set menu removes the
//      choices made for ZZ TEST Birthday set" first; the papers then print no
//      dish of the old set;
//   2. switched off: the same; changed back to the first set menu: nothing is
//      taken and nothing is said;
//   3. what stays: an extra the team added, a dish the team put "in the set" by
//      hand that no group names, the adults' own dishes, the bar; a line the
//      POS has taken money for (the paid-line rule decides);
//   4. a choice made in the window for a set menu since left goes too; the
//      family's link's whole set (its always-included dishes included) goes;
//   5. the shared rule the server and the older editor use (shared/
//      setMenuChange.ts): when a set menu "changes", which lines are a set
//      menu's, a family's link made for another set menu.
//
// Run from apps/oto-app: npx tsx tests/beo-set-menu-change.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1138";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
process.env.DATABASE_URL ??= "postgres://zz-test-1138@127.0.0.1:1/none";

const model = await import("../client/src/components/beo/record/windows/foodWindowModel");
const C = await import("../shared/setMenuChange");
const K = await import("../server/lib/beoKitchenLines");
const { resolveSetMenuLines } = await import("../server/lib/setMenuResolve");
const { normalParty } = await import("./fixtures/beo-staff-print");
type FoodLine = import("../client/src/components/beo/record/windows/foodWindowModel").FoodLine;
type FoodDraft = import("../client/src/components/beo/record/windows/foodWindowModel").FoodDraft;
type Items = import("../client/src/components/beo/record/windows/foodWindowModel").SetMenuItemRead[];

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

// ── Two set menus of the park, and the window's draft ──────────────────────────

const A_ID = "zz-set-a";
const B_ID = "zz-set-b";
const A: Items = [
  { id: "zz_a_pizza", type: "choice_group", label: "Pizza", options: ["Margherita", "Hawaiian"] },
  { id: "zz_a_hot", type: "choice_group", label: "Hot dish", options: ["Chicken schnitzel", "Fish fingers"] },
  { id: "zz_a_fries", type: "always_included", label: "French fries" },
  { id: "zz_a_sticks", type: "always_included", label: "Veggie sticks" },
  { id: "zz_a_skewers", type: "always_included", label: "Fruit skewers" },
];
const B: Items = [
  { id: "zz_b_pizza", type: "choice_group", label: "Pizza", options: ["Peperoni", "Margharita"] },
  { id: "zz_b_mac", type: "choice_group", label: "Mac & cheese", options: ["Mac & cheese"] },
];
const TEMPLATES = [
  { id: A_ID, name: "ZZ TEST Birthday set", items: A },
  { id: B_ID, name: "ZZ TEST Set Central", items: B },
];
const itemsOf = (id: string): Items => (TEMPLATES.find((t) => t.id === id)?.items ?? []) as Items;

const pizzaA = model.choiceLineOf(A[0]!, "Margherita");
const extra: FoodLine = { id: "zz-extra-pad-thai", itemName: "ZZ TEST Pad Thai", quantity: 3, notes: "", source: "additional", included: false, chargeApproved: true, price: 280, productCode: "ZZ-PT" };
const byHand: FoodLine = { id: "zz-by-hand", itemName: "ZZ TEST Birthday cupcakes", quantity: 10, notes: "", source: "set_menu", included: true, price: 0 };
const adultsOwn: FoodLine = { id: "zz-adults-pad-thai", itemName: "ZZ TEST Pad Thai", quantity: 4, notes: "", source: "additional", included: false, chargeApproved: true, price: 280, productCode: "ZZ-PT" };

/** The window's draft as the part was opened with: set menu A on, its lists as stored. */
const opened = (kids: FoodLine[], adults: FoodLine[] = [], mode: "own" | "same" | "none" = "none"): FoodDraft =>
  model.foodDraftOf({
    beoStepsDoneAt: "2026-12-01T00:00:00.000Z",
    kitchenPlan: { setMenuEnabled: true, setMenuTemplateId: A_ID, setMenuTemplate: { id: A_ID, name: "ZZ TEST Birthday set", items: A }, menus: { kids, adults, adultsMode: mode, adultsDiffer: mode === "own" } },
    partVersions: { food: "v1" },
  } as never);
/** The set menus around a draft, as the window reads them (FoodWindow `setsAround`). */
const around = (draft: FoodDraft, seed: FoodDraft) => {
  const current = draft.setMenuOn ? draft.setMenuId : "";
  return { seed: itemsOf(seed.setMenuOn ? seed.setMenuId : ""), current: itemsOf(current), others: TEMPLATES.filter((t) => t.id !== current).map((t) => t.items as Items) };
};
/** What the window's Save sends for a draft (FoodWindow: `foodBodyOf` of the draft without the lines of a set menu left). */
const saved = (draft: FoodDraft, seed: FoodDraft, held: ReadonlyMap<string, number> = new Map()) =>
  model.foodBodyOf({ draft: model.withoutLines(draft, model.linesOfOtherSetMenus(draft, seed, around(draft, seed), held)), seed, versions: { food: "v1" } }) as
    | { kids?: { lines: FoodLine[] }; adults?: { mode: string; lines?: FoodLine[] }; setMenu?: { enabled: boolean; templateId: string | null } }
    | null;
const names = (lines: FoodLine[] | undefined) => (lines ?? []).map((l) => String(l.itemName));
const words = (draft: FoodDraft, seed: FoodDraft) => model.setMenuChangeWordsOf(draft, seed, itemsOf(seed.setMenuId), "ZZ TEST Birthday set");

// ── 1. The failing case ────────────────────────────────────────────────────────

await check("the verification's party 2: Birthday set's Pizza (Margherita) saved, then the set menu changed to Set Central: the Save sends the kids' list without it, and the window said so first", () => {
  const seed = opened([pizzaA, extra]);
  const draft = { ...seed, setMenuId: B_ID };
  const body = saved(draft, seed);
  assert.deepEqual(body?.setMenu, { enabled: true, templateId: B_ID });
  assert.deepEqual(names(body?.kids?.lines), ["ZZ TEST Pad Thai"], "the old set's Margherita goes; the extra stays");
  assert.equal(words(draft, seed), "Changing the set menu removes the choices made for ZZ TEST Birthday set");
  assert.equal(C.setMenuChangeWords("ZZ TEST Birthday set"), "Changing the set menu removes the choices made for ZZ TEST Birthday set");
});

await check("what the kitchen is told after that Save: Set Central's open choices, the extra, and no dish of the Birthday set", () => {
  const seed = opened([pizzaA, extra]);
  const kids = saved({ ...seed, setMenuId: B_ID }, seed)?.kids?.lines ?? [];
  const block = K.beoKitchenBlockOf({ ...normalParty, kitchenPlan: { ...normalParty.kitchenPlan!, required: true, setMenuEnabled: true, menus: { kids, adults: [], adultsMode: "none" } as never }, setMenuItems: B });
  const printed = [...block.kids!.times.flatMap((t) => t.lines.map((l) => `${l.name} × ${l.count}`)), ...block.kids!.openChoices];
  assert.deepEqual(printed, ["ZZ TEST Pad Thai × 3", `Pizza: ${K.CHOICE_NOT_MADE}`, `Mac & cheese: ${K.CHOICE_NOT_MADE}`]);
  assert.equal(JSON.stringify(block).includes("Margherita"), false);
});

// ── 2. Switched off; changed back ──────────────────────────────────────────────

await check("switched off: the old set's lines go with the Save and the window says so; changed back to the first set menu: nothing goes, nothing is said", () => {
  const seed = opened([pizzaA, extra]);
  const off = { ...seed, setMenuOn: false, setMenuId: "" };
  assert.deepEqual(names(saved(off, seed)?.kids?.lines), ["ZZ TEST Pad Thai"]);
  assert.deepEqual(saved(off, seed)?.setMenu, { enabled: false, templateId: null });
  assert.equal(words(off, seed), "Changing the set menu removes the choices made for ZZ TEST Birthday set");
  // Changed to Set Central and back in the same window: the Birthday set's choice is all there, nothing is sent.
  const back = { ...seed, setMenuId: A_ID };
  assert.equal(saved(back, seed), null);
  assert.equal(words(back, seed), null);
  assert.equal(model.linesOfOtherSetMenus(back, seed, around(back, seed), new Map()).size, 0);
});

await check("a set menu chosen with none before, and a party whose set menu holds no line yet: nothing goes, nothing is said", () => {
  const none = model.foodDraftOf({ kitchenPlan: { setMenuEnabled: false, menus: { kids: [extra], adults: [] } }, partVersions: { food: "v1" } } as never);
  const chosen = { ...none, setMenuOn: true, setMenuId: B_ID };
  assert.deepEqual(names(saved(chosen, none)?.kids?.lines), [], "the kids' list is not sent: it did not change");
  assert.equal(model.setMenuChangeWordsOf(chosen, none, [], null), null);
  const empty = opened([extra]);
  assert.equal(words({ ...empty, setMenuId: B_ID }, empty), null, "no line of the old set menu: nothing to say");
});

// ── 3. What stays ──────────────────────────────────────────────────────────────

await check("what stays: the extra the team added, a dish they put in the set by hand that no group names, the adults' own dishes, the bar", () => {
  const seed = { ...opened([pizzaA, extra, byHand], [adultsOwn], "own"), bar: [{ id: "zz-bar-1", itemName: "ZZ TEST Juice", quantity: 6 } as FoodLine] };
  const body = saved({ ...seed, setMenuId: B_ID }, seed);
  assert.deepEqual(names(body?.kids?.lines), ["ZZ TEST Pad Thai", "ZZ TEST Birthday cupcakes"]);
  assert.equal(body?.adults, undefined, "the adults' own dishes are not touched, so not sent");
  assert.equal("bar" in (body ?? {}), false);
});

await check("an adults' line of the old set menu (a set dish kept in their own list) goes with it; their own dishes stay", () => {
  const adultsSet = { ...model.choiceLineOf(A[1]!, "Chicken schnitzel"), id: "zz-adults-set" };
  const seed = opened([pizzaA], [adultsOwn, adultsSet], "own");
  const body = saved({ ...seed, setMenuId: B_ID }, seed);
  assert.deepEqual(names(body?.adults?.lines), ["ZZ TEST Pad Thai"]);
  assert.equal(body?.adults?.mode, "own");
});

await check("a paid line is never taken: the paid-line rule decides (a set-menu dish is never held as paid; were one held, it stays)", () => {
  const seed = opened([pizzaA, extra]);
  const held = new Map([[pizzaA.id, 1], [extra.id, 3]]);
  assert.deepEqual(names(saved({ ...seed, setMenuId: B_ID }, seed, held)?.kids?.lines ?? seed.kids), ["Margherita", "ZZ TEST Pad Thai"]);
  // As the window reads the POS: only staff-approved extras are ever held.
  const reading = { status: "ok", billing: { beoLines: [{ lineId: pizzaA.id, billedQuantity: 1, paidQuantity: 1 }, { lineId: extra.id, billedQuantity: 3, paidQuantity: 3 }] } } as never;
  assert.deepEqual([...model.paidLinesHeldOf(seed, reading).keys()], [extra.id]);
});

// ── 4. A choice made in this window; the family's whole set ────────────────────

await check("a choice made in the window for Set Central, then the set menu changed back to the Birthday set: Set Central's choice goes, the Birthday set's lines are all there", () => {
  const seed = opened([pizzaA, extra]);
  const peperoni = model.choiceLineOf(B[0]!, "Peperoni");
  const draft = { ...seed, kids: [...seed.kids, peperoni] };
  // Without it the kids' list is as the part was opened: nothing is sent, the Birthday set's lines stay stored.
  assert.equal(saved(draft, seed), null);
  assert.deepEqual(model.withoutLines(draft, model.linesOfOtherSetMenus(draft, seed, around(draft, seed), new Map())).kids.map((l) => String(l.itemName)), ["Margherita", "ZZ TEST Pad Thai"]);
  // On Set Central it stays: it is that set menu's.
  const onB = { ...draft, setMenuId: B_ID };
  assert.deepEqual(names(saved(onB, seed)?.kids?.lines), ["ZZ TEST Pad Thai", "Peperoni"]);
});

await check("the family's link answered the Birthday set (every always-included dish and each choice): the set menu changed, all of it goes", () => {
  const link = resolveSetMenuLines(A, [{ groupId: "zz_a_pizza", chosenOptions: ["Hawaiian"] }, { groupId: "zz_a_hot", chosenOptions: ["Fish fingers"] }]) as unknown as FoodLine[];
  const seed = opened([...link, extra]);
  assert.deepEqual(names(saved({ ...seed, setMenuId: B_ID }, seed)?.kids?.lines), ["ZZ TEST Pad Thai"]);
  assert.deepEqual(names(saved({ ...seed, setMenuOn: false, setMenuId: "" }, seed)?.kids?.lines), ["ZZ TEST Pad Thai"]);
});

// ── 5. The shared rule (the server, the older editor, the Day-of view) ─────────

await check("the shared rule: a set menu changes only from one held; which lines are a set menu's (group id; a line of before by its slot note or dish name); the lists without them", () => {
  assert.equal(C.setMenuChanges({ enabled: true, templateId: A_ID }, { enabled: true, templateId: B_ID }), true);
  assert.equal(C.setMenuChanges({ enabled: true, templateId: A_ID }, { enabled: false, templateId: A_ID }), true);
  assert.equal(C.setMenuChanges({ enabled: true, templateId: A_ID }, { enabled: true, templateId: A_ID }), false);
  assert.equal(C.setMenuChanges({ enabled: false, templateId: A_ID }, { enabled: true, templateId: B_ID }), false, "none held: nothing of it to take");
  assert.equal(C.setMenuChanges({ enabled: true, templateId: null }, { enabled: true, templateId: B_ID }), false);
  assert.equal(C.isLineOfSetMenu(pizzaA, A), true);
  assert.equal(C.isLineOfSetMenu({ itemName: "Margherita", notes: "(Pizza)", source: "set_menu" }, A), true);
  assert.equal(C.isLineOfSetMenu({ itemName: "french  FRIES", notes: "", source: "set_menu" }, A), true);
  assert.equal(C.isLineOfSetMenu(byHand, A), false);
  assert.equal(C.isLineOfSetMenu({ ...extra, groupId: "zz_a_pizza" }, A), false, "an extra is never a set menu's");
  const lists = C.withoutSetMenuLines({ kids: [pizzaA, extra, byHand], adults: [adultsOwn] }, [A], B);
  assert.deepEqual(lists.kids.map((l) => l.id), [extra.id, byHand.id]);
  assert.deepEqual(lists.removed.map((l) => l.id), [pizzaA.id]);
  // Two set menus that share an item (one copied from the other): a line of the set menu kept stays.
  const shared = C.withoutSetMenuLines({ kids: [pizzaA], adults: [] }, [A], [A[0]]);
  assert.deepEqual(shared.kids.map((l) => l.id), [pizzaA.id]);
});

await check("a dish put 'In the set' by hand in this window, named as another set menu's always-included dish, stays: only a choice of a set menu left (its group id) goes", () => {
  const C_ID = "zz-set-c";
  const withC = [...TEMPLATES, { id: C_ID, name: "ZZ TEST Set Lagoon", items: [{ id: "zz_c_fries", type: "always_included", label: "French fries" }] as Items }];
  const aroundC = { seed: itemsOf(B_ID), current: itemsOf(B_ID), others: withC.filter((t) => t.id !== B_ID).map((t) => t.items as Items) };
  const seed = model.foodDraftOf({
    kitchenPlan: { setMenuEnabled: true, setMenuTemplateId: B_ID, setMenuTemplate: { id: B_ID, name: "ZZ TEST Set Central", items: B }, menus: { kids: [extra], adults: [], adultsMode: "none" } },
    partVersions: { food: "v1" },
  } as never);
  const fries: FoodLine = { id: "zz-by-hand-fries", itemName: "French fries", quantity: 2, notes: "", source: "set_menu", included: true, price: 0 };
  const draft = { ...seed, kids: [extra, fries] };
  assert.equal(model.linesOfOtherSetMenus(draft, seed, aroundC, new Map()).size, 0, "the dish the team put in the set by hand stays");
  // A choice made in the window for a set menu the party does not hold (its group id) still goes.
  const pizzaOfA = model.choiceLineOf(A[0]!, "Hawaiian");
  assert.deepEqual([...model.linesOfOtherSetMenus({ ...draft, kids: [...draft.kids, pizzaOfA] }, seed, aroundC, new Map())], [pizzaOfA.id]);
});

await check("a family's link made for a set menu the party no longer has (changed, or switched off) is stale; a plan of before that names none takes the link's", () => {
  assert.equal(C.setMenuLinkIsStale({ enabled: true, templateId: B_ID }, A_ID), true);
  assert.equal(C.setMenuLinkIsStale({ enabled: false, templateId: null }, A_ID), true);
  assert.equal(C.setMenuLinkIsStale({ enabled: true, templateId: A_ID }, A_ID), false);
  assert.equal(C.setMenuLinkIsStale({ enabled: true, templateId: null }, A_ID), false);
  assert.match(C.SET_MENU_LINK_STALE, /no longer has/);
});

if (failed.length > 0) {
  console.error(`\nbeo-set-menu-change.check: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-set-menu-change.check: ${checks} checks passed`);
