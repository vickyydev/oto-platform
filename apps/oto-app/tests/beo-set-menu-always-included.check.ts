// seed: none — no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1138 (fault 1, the verification of 3 December 2026: A44, C-U3): THE SET
// MENU'S ALWAYS-INCLUDED DISHES, WHOEVER MADE THE CHOICES. On ZZ TEST parties
// only, with a set menu shaped as the park's birthday set (five choice groups,
// three dishes every set includes, no counts of its own):
//
//   1. the failing case as the verification saw it: the choices made in the
//      record's Food & Drinks window (`choiceLineOf` stores only the choice),
//      then the Kitchen sheet, the Staff BEO's Kitchen and the record's Food
//      part: French fries, Veggie sticks and Fruit skewers listed once each,
//      with the set's portions rule;
//   2. before any choice is made: the same three, beside the open choices;
//   3. the window's "Always included" and the Day-of view's "Included" list
//      them too;
//   4. a party answered through the family's link or AI Fill, a party with no
//      set menu and a set menu switched off read exactly as they are stored
//      (nothing is added: the papers print what they printed before);
//   5. the neighbours: a set with no always-included dish, two of the writers
//      on one party, "Same as kids", an adults' own menu holding one of the
//      dishes (two lines, SCRUM-1132), a line of before (no group id, or a
//      group id the set menu no longer has), kitchen names and portions.
//
// Run from apps/oto-app: npx tsx tests/beo-set-menu-always-included.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1138";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
// The PDF module reads the app's config, which wants a database address; nothing here connects to one.
process.env.DATABASE_URL ??= "postgres://zz-test-1138@127.0.0.1:1/none";

const K = await import("../server/lib/beoKitchenLines");
const { beoKitchenSheetHtml, beoPdfHtml } = await import("../server/pdf");
const { resolveSetMenuLines } = await import("../server/lib/setMenuResolve");
const A = await import("../shared/setMenuAlwaysIncluded");
const { adultsModeOf } = await import("../shared/kitchenAdults");
const model = await import("../client/src/components/beo/record/windows/foodWindowModel");
const { foodPaneOf } = await import("../client/src/components/beo/record/paneModel");
const { normalParty } = await import("./fixtures/beo-staff-print");
type PdfData = import("../server/pdf").BeoPdfData;
type Source = import("../server/lib/beoKitchenLines").BeoKitchenSource;
type List = import("../server/lib/beoKitchenLines").KitchenList;
type PaneRead = import("../client/src/components/beo/record/paneModel").PaneRead;
type Line = Record<string, unknown>;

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

// ── The ZZ TEST birthday set, shaped as the park's ─────────────────────────────

const choice = (id: string, label: string, options: string[]) => ({ id, type: "choice_group", label, options, allowMultiple: false });
const always = (id: string, label: string, more: Record<string, unknown> = {}) => ({ id, type: "always_included", label, ...more });
const SET = [
  choice("zz_g_pizza", "Pizza", ["Margherita", "Hawaiian"]),
  choice("zz_g_hot", "Hot dish", ["Chicken schnitzel", "Fish fingers"]),
  always("zz_a_fries", "French fries"),
  choice("zz_g_waffles", "Waffles or pancakes", ["Waffles", "Pancakes"]),
  choice("zz_g_rice", "Fried rice", ["Chicken", "Veggie"]),
  always("zz_a_sticks", "Veggie sticks"),
  choice("zz_g_drinks", "Drinks pitcher", ["Juice", "Water"]),
  always("zz_a_skewers", "Fruit skewers"),
];
const ALWAYS = ["French fries", "Veggie sticks", "Fruit skewers"];
const PICKS: Record<string, string> = { zz_g_pizza: "Margherita", zz_g_hot: "Chicken schnitzel", zz_g_waffles: "Waffles", zz_g_rice: "Chicken", zz_g_drinks: "Juice" };
const groups = SET.filter((i) => i.type === "choice_group") as Array<ReturnType<typeof choice>>;

/** The kids' lines as the record's window stores them: each choice only (`choiceLineOf`). */
const byWindow = (): Line[] => groups.map((g) => model.choiceLineOf(g, PICKS[g.id]!) as Line);
/** The kids' lines as the family's link stores them (`resolveSetMenuLines`): every item always included and each choice. */
const byLink = (): Line[] => resolveSetMenuLines(SET, groups.map((g) => ({ groupId: g.id, chosenOptions: [PICKS[g.id]!] }))) as unknown as Line[];
/** As AI Fill's approval stores them: the link's lines, a note the chat gave on a dish riding on it (beoAiApprove.ts). */
const byAiFill = (): Line[] => byLink().map((l) => (l.itemName === "Margherita" ? { ...l, notes: `${l.notes} · ZZ TEST no olives` } : l));
const extra = (itemName: string, quantity: number, more: Line = {}): Line => ({ id: `zz_x_${itemName.replace(/\s+/g, "_")}_${quantity}`, itemName, quantity, notes: "", source: "additional", included: false, price: 180, ...more });

/** A party's kitchen as both papers read it, with its kids' (and adults') lists and its set menu. */
const party = (kids: Line[], over: { adults?: Line[]; mode?: string | null; setMenuEnabled?: boolean; items?: unknown[] | null; menus?: Record<string, unknown> } = {}): PdfData => ({
  ...normalParty,
  numChildren: 10,
  numAdults: 4,
  kitchenPlan: {
    ...normalParty.kitchenPlan!,
    required: true,
    setMenuEnabled: over.setMenuEnabled ?? true,
    menus: {
      kids,
      adults: over.adults ?? [],
      ...(over.mode === null ? {} : { adultsMode: over.mode ?? "none", adultsDiffer: (over.mode ?? "none") === "own" }),
      kidsFoodTime: "14:45",
      adultsFoodTime: "15:30",
      ...(over.menus ?? {}),
    } as never,
  },
  setMenuItems: over.items === undefined ? SET : over.items,
});

/** A list as the kitchen reads it: "Margherita (Pizza) × 1", each choice not made "! Pizza: …". */
const read = (list: List | null | undefined): string[] => {
  if (!list) return [];
  const out: string[] = [];
  for (const t of list.times) {
    const at = K.kitchenTimeWords(t);
    if (at && t.lines.length) out.push(at);
    for (const line of t.lines) out.push(`${line.name} ${K.kitchenCountWords(line.count)}`);
  }
  return [...out, ...list.openChoices.map((c) => `! ${c}`)];
};
const kidsOf = (data: Source) => read(K.beoKitchenBlockOf(data).kids);
const count = (lines: readonly string[], dish: string) => lines.filter((l) => l.startsWith(`${dish} ×`) || l.startsWith(`${dish} (`)).length;

const noIcon = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, "");
const textOf = (html: string) => noIcon(html).replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
/** The dishes a paper prints, in its order ("French fries × 1"). */
const paperLines = (html: string) =>
  [...noIcon(html.includes("<body>") ? html.slice(html.indexOf("<body>")) : html).matchAll(/<tr data-(kitchen-line|open-choice)>([\s\S]*?)<\/tr>/g)].map(([, kind, row]) => `${kind === "open-choice" ? "! " : ""}${textOf(row!.replace(/<div class="dish-note"[\s\S]*?<\/div>/g, ""))}`);
const staffKitchen = (html: string) => {
  const at = html.indexOf('data-part="kitchen"');
  return at < 0 ? "" : html.slice(at, html.indexOf("data-part=", at + 10));
};

/** The record's read of the same party, as `GET /beo` answers it (its set menu's items under `setMenuTemplate`). */
const paneRead = (kids: Line[], over: { adults?: Line[]; mode?: string; setMenuEnabled?: boolean; items?: unknown[] } = {}): PaneRead =>
  ({
    eventDate: "2027-01-16",
    beoStepsDoneAt: "2026-12-01T00:00:00.000Z",
    allergy: null,
    kitchenPlan: {
      foodRequired: true,
      setMenuEnabled: over.setMenuEnabled ?? true,
      setMenuTemplateId: "zz-set-template",
      setMenuTemplate: { id: "zz-set-template", name: "ZZ TEST Birthday set", items: over.items ?? SET },
      menus: { kids, adults: over.adults ?? [], adultsMode: over.mode ?? "none", adultsDiffer: over.mode === "own", kidsFoodTime: "14:45" },
    },
  }) as unknown as PaneRead;
const paneOf = (read: PaneRead) => foodPaneOf(read, [], new Date("2026-12-03T06:00:00.000Z"), null);

// ── 1. The failing case: choices made in the window ────────────────────────────

await check("choices made in the record's window: the Kitchen sheet and the Staff BEO's Kitchen list French fries, Veggie sticks and Fruit skewers once each, × 1 (the set's portions rule), after the choices", async () => {
  const data = party(byWindow());
  const kids = kidsOf(data);
  assert.deepEqual(kids, [
    "Margherita (Pizza) × 1", "Chicken schnitzel (Hot dish) × 1", "Waffles (Waffles or pancakes) × 1", "Chicken (Fried rice) × 1", "Juice (Drinks pitcher) × 1",
    "French fries × 1", "Veggie sticks × 1", "Fruit skewers × 1",
  ]);
  const sheet = paperLines(await beoKitchenSheetHtml(data));
  const staff = paperLines(staffKitchen(await beoPdfHtml(data)));
  for (const dish of ALWAYS) {
    assert.equal(count(sheet, dish), 1, `the Kitchen sheet lists ${dish} once`);
    assert.equal(count(staff, dish), 1, `the Staff BEO lists ${dish} once`);
    assert.ok(sheet.includes(`${dish} × 1`) && staff.includes(`${dish} × 1`), dish);
  }
  // The two papers print the same lines, line for line (one builder).
  assert.deepEqual(sheet, staff);
});

await check("choices made in the window: the record's Food & Drinks part (and the phone, which shows the same pane) lists the three under 'Always included', once each, never charged", () => {
  const pane = paneOf(paneRead(byWindow()));
  assert.deepEqual(pane.kids.included.map((r) => `${r.name} ${r.count}`), ALWAYS.map((d) => `${d} × 1`));
  assert.equal(pane.kids.included.some((r) => r.notCharged || /extra|฿/.test(r.note ?? "")), false);
  assert.deepEqual(pane.kids.rows.map((r) => r.name), ["Margherita", "Chicken schnitzel", "Waffles", "Chicken", "Juice"]);
});

// ── 2. Before any choice is made ───────────────────────────────────────────────

await check("before any choice is made: the three are listed beside the five choices not made, on both papers and the record", async () => {
  const data = party([]);
  assert.deepEqual(kidsOf(data), [
    "French fries × 1", "Veggie sticks × 1", "Fruit skewers × 1",
    `! Pizza: ${K.CHOICE_NOT_MADE}`, `! Hot dish: ${K.CHOICE_NOT_MADE}`, `! Waffles or pancakes: ${K.CHOICE_NOT_MADE}`, `! Fried rice: ${K.CHOICE_NOT_MADE}`, `! Drinks pitcher: ${K.CHOICE_NOT_MADE}`,
  ]);
  const sheet = paperLines(await beoKitchenSheetHtml(data));
  for (const dish of ALWAYS) assert.equal(count(sheet, dish), 1, dish);
  assert.deepEqual(paneOf(paneRead([])).kids.included.map((r) => r.name), ALWAYS);
});

// ── 3. The window and the Day-of view ──────────────────────────────────────────

await check("the window's 'Always included' lists the set's three whether stored or not, once each, and nothing of them is sent by its Save", () => {
  const items = SET as never;
  assert.deepEqual(model.alwaysIncludedOf([], items).map((l) => `${model.nameOf(l)} × ${l.quantity}`), ALWAYS.map((d) => `${d} × 1`));
  assert.deepEqual(model.alwaysIncludedOf(byWindow() as never, items).map((l) => model.nameOf(l)), ALWAYS);
  // Stored by the family's link: the stored lines themselves, never a second one.
  const link = byLink() as never as import("../client/src/components/beo/record/windows/foodWindowModel").FoodLine[];
  assert.deepEqual(model.alwaysIncludedOf(link, items).map((l) => l.id), ["set_zz_a_fries", "set_zz_a_sticks", "set_zz_a_skewers"]);
  assert.equal(model.alwaysIncludedOf(link, items).every((l) => link.includes(l)), true);
  // The Save sends what the person changed: a choice made sends the kids' lines as held, without the dishes the window only lists.
  const read = { kitchenPlan: { setMenuEnabled: true, setMenuTemplateId: "zz-set-template", menus: { kids: [], adults: [], adultsMode: "none" } }, partVersions: { food: "v1" } } as never;
  const seed = model.foodDraftOf(read);
  const draft = { ...seed, kids: byWindow() as never };
  const body = model.foodBodyOf({ draft, seed, versions: { food: "v1" } }) as { kids?: { lines: Line[] } };
  assert.deepEqual(body.kids?.lines.map((l) => l.itemName), ["Margherita", "Chicken schnitzel", "Waffles", "Chicken", "Juice"]);
});

await check("the Day-of view's 'Included' reads each item always included once: the stored line when there is one, else the set's own", () => {
  assert.deepEqual(A.alwaysIncludedListedOf(SET, byWindow()).map((l) => l.itemName), ALWAYS);
  const link = byLink();
  assert.deepEqual(A.alwaysIncludedListedOf(SET, link), link.filter((l) => String(l.groupId).startsWith("zz_a_")));
  assert.deepEqual(A.alwaysIncludedListedOf(SET.filter((i) => i.type === "choice_group"), byWindow()), []);
});

// ── 4. What must read exactly as before ────────────────────────────────────────

await check("a party answered through the family's link, or by AI Fill, holds every dish already: nothing is added, the lists read as stored, the papers print what they printed", async () => {
  for (const [who, kids] of [["the family's link", byLink()], ["AI Fill", byAiFill()]] as const) {
    const lists = A.menusWithAlwaysIncluded({ kids, adults: [] }, SET, true);
    assert.deepEqual(lists.kids, kids, who);
    const lines = kidsOf(party(kids));
    for (const dish of ALWAYS) assert.equal(count(lines, dish), 1, `${who}: ${dish}`);
    // The family's link writes the set in the set menu's own order: it prints so.
    assert.deepEqual(lines.slice(0, 3), ["Margherita (Pizza) × 1", "Chicken schnitzel (Hot dish) × 1", "French fries × 1"], who);
  }
});

await check("a party with no set menu, and one whose set menu is switched off, read exactly as stored: no dish of a set menu is added", () => {
  // Switched off with the window's choices still stored: printed as stored, no dish of the set added.
  const stored = [extra("Pad Thai", 3), ...byWindow()];
  assert.deepEqual(A.menusWithAlwaysIncluded({ kids: stored, adults: [] }, SET, false).kids, stored);
  const lines = kidsOf(party(stored, { setMenuEnabled: false }));
  for (const dish of ALWAYS) assert.equal(count(lines, dish), 0, dish);
  const noSet = [extra("Pad Thai", 3), extra("French fries", 2)];
  assert.deepEqual(kidsOf(party(noSet, { setMenuEnabled: false, items: null })), ["Pad Thai × 3", "French fries × 2"]);
  assert.deepEqual(paneOf(paneRead(stored, { setMenuEnabled: false })).kids.included, []);
});

await check("a set menu with no always-included dish adds nothing", () => {
  const onlyChoices = SET.filter((i) => i.type === "choice_group");
  const kids = byWindow();
  assert.deepEqual(A.menusWithAlwaysIncluded({ kids, adults: [] }, onlyChoices, true).kids, kids);
  assert.deepEqual(kidsOf(party(kids, { items: onlyChoices })).length, 5);
});

// ── 5. The neighbours ──────────────────────────────────────────────────────────

await check("two writers on one party: the family's link answered, then a choice changed in the window: each dish once, never twice", () => {
  const link = byLink();
  const changed = [...link.filter((l) => l.groupId !== "zz_g_pizza"), model.choiceLineOf(groups[0]!, "Hawaiian") as Line];
  const lines = kidsOf(party(changed));
  for (const dish of ALWAYS) assert.equal(count(lines, dish), 1, dish);
  assert.equal(lines.includes("Hawaiian (Pizza) × 1"), true);
  // And the window after AI Fill, the window first then the family's link (which writes the whole set again).
  for (const kids of [[...byAiFill(), extra("Pad Thai", 2)], byLink()]) {
    for (const dish of ALWAYS) assert.equal(count(kidsOf(party(kids)), dish), 1, dish);
  }
});

await check("'Same as kids': the kids' menu lists each dish once and the adults read 'Adults eat the kids' menu'; the adults' food is read from the stored lists, never from the dishes listed", () => {
  const data = party(byWindow(), { mode: "same" });
  const block = K.beoKitchenBlockOf(data);
  for (const dish of ALWAYS) assert.equal(count(read(block.kids), dish), 1, dish);
  assert.equal(block.adults?.mode, "same");
  // An older party with no mode stored, its adults' list the kids' said again: still "same", the dishes listed not changing it.
  const older = byWindow();
  const olderData = party(older, { mode: null, adults: older.map((l) => ({ ...l })) });
  assert.equal(adultsModeOf({ kids: older, adults: older }), "same");
  assert.equal(K.beoKitchenBlockOf(olderData).adults?.mode, "same");
  assert.equal(paneOf(paneRead(older, { mode: "same" })).adults.mode, "same");
});

await check("an adults' own menu holding French fries: two lines, the kids' set dish and the adults' own, each its own count (SCRUM-1132)", () => {
  const block = K.beoKitchenBlockOf(party(byWindow(), { mode: "own", adults: [extra("French fries", 4), extra("Pad Thai", 4)] }));
  assert.equal(count(read(block.kids), "French fries"), 1);
  assert.equal(read(block.kids).includes("French fries × 1"), true);
  assert.equal(block.adults?.mode, "own");
  assert.deepEqual(block.adults?.mode === "own" ? read(block.adults.menu) : [], ["French fries × 4", "Pad Thai × 4"]);
});

await check("a line of before answers its dish: no group id but the dish's name, or a group id the set menu no longer has: never a second line", () => {
  const before = [...byWindow(), { id: "old1", itemName: "French fries", quantity: 1, notes: "", source: "set_menu", included: true, price: 0 }, { id: "old2", itemName: "veggie  STICKS", quantity: 1, notes: "", source: "set_menu", groupId: "zz_a_gone", included: true, price: 0 }];
  const lines = kidsOf(party(before));
  assert.equal(count(lines, "French fries"), 1);
  assert.equal(lines.filter((l) => /^veggie sticks/i.test(l)).length, 1);
  assert.equal(count(lines, "Fruit skewers"), 1);
  // A kids' extra of the same name is not the set's: the set's dish is listed, and the kitchen adds them up (D17).
  const withExtra = kidsOf(party([...byWindow(), extra("French fries", 2)]));
  assert.equal(withExtra.includes("French fries × 3"), true);
});

await check("the set's portions rule and its kitchen names apply to the dishes listed as to any line: qty 3 is × 3; Settings' kitchen name and portions once every choice has one", () => {
  const withQty = SET.map((i) => (i.id === "zz_a_fries" ? { ...i, qty: 3 } : i));
  assert.equal(kidsOf(party(byWindow(), { items: withQty })).includes("French fries × 3"), true);
  const named = SET.map((i) =>
    i.type === "always_included"
      ? { ...i, kitchenName: `${i.label} (kitchen)`, portions: 2 }
      : { ...i, optionKitchenNames: Object.fromEntries((i as { options: string[] }).options.map((o) => [o, `${o} (kitchen)`])) },
  );
  const lines = kidsOf(party(byWindow(), { items: named }));
  assert.deepEqual(lines.slice(-3), ["French fries (kitchen) × 2", "Veggie sticks (kitchen) × 2", "Fruit skewers (kitchen) × 2"]);
  assert.equal(lines.includes("Margherita (kitchen) × 1"), true);
});

await check("a plan of before that keeps the set menu in the adults' list: the dishes go where its set lines are, never into the kids' list beside them", () => {
  const adultsSet = byLink().filter((l) => !String(l.groupId).startsWith("zz_a_fries"));
  const lists = A.menusWithAlwaysIncluded({ kids: [], adults: adultsSet }, SET, true);
  assert.deepEqual(lists.kids, []);
  assert.equal(lists.adults.filter((l) => (l as Line).itemName === "French fries").length, 1);
  assert.equal(A.setMenuListOf([extra("Pad Thai", 1)], adultsSet, SET), "adults");
  assert.equal(A.setMenuListOf([], [], SET), "kids");
});

// ── 6. The review's neighbours ─────────────────────────────────────────────────

/** A dish the team put "In the set" by hand (the window's toggle): a set-menu line no group of the set names. */
const byHand = (itemName: string, quantity: number): Line => ({ id: `zz_h_${itemName.replace(/\s+/g, "_")}`, itemName, quantity, notes: "", source: "set_menu", included: true, price: 0 });

await check("a choice of another group that bears the name of a dish the set always includes is that group's choice, never the dish: both are listed, as the POS lists them", () => {
  const sides = choice("zz_g_sides", "Sides", ["French fries", "Rice"]);
  const withSides = [...SET, sides];
  const kids = [...byWindow(), model.choiceLineOf(sides, "French fries") as Line];
  assert.deepEqual(A.missingAlwaysIncludedOf(withSides, kids).map((l) => l.groupId), ["zz_a_fries", "zz_a_sticks", "zz_a_skewers"]);
  const listed = A.menusWithAlwaysIncluded({ kids, adults: [] }, withSides, true).kids;
  assert.deepEqual(listed.filter((l) => (l as Line).itemName === "French fries").map((l) => (l as Line).groupId), ["zz_g_sides", "zz_a_fries"]);
  assert.equal(A.alwaysIncludedListedOf(withSides, kids)[0]!.groupId, "zz_a_fries");
  // A line of before with no group id, its note the slot of a choice ("(Sides)"), is that choice too.
  const before = [...byWindow(), { id: "old_side", itemName: "French fries", quantity: 1, notes: "(Sides)", source: "set_menu", included: true, price: 0 }];
  assert.deepEqual(A.missingAlwaysIncludedOf(withSides, before).map((l) => l.groupId), ["zz_a_fries", "zz_a_sticks", "zz_a_skewers"]);
});

await check("a dish put 'In the set' by hand in the adults' own menu before any kids' choice: the set's dishes are the kids', never listed among the adults'", () => {
  const adults = [byHand("Pasta", 4)];
  assert.equal(A.setMenuListOf([], adults, SET), "kids");
  const block = K.beoKitchenBlockOf(party([], { mode: "own", adults }));
  assert.deepEqual(read(block.kids).filter((l) => !l.startsWith("!")), ALWAYS.map((d) => `${d} × 1`));
  assert.deepEqual(block.adults?.mode === "own" ? read(block.adults.menu) : [], ["Pasta × 4"]);
  // The record's part and the window list them with the kids' too.
  const pane = paneOf(paneRead([], { mode: "own", adults }));
  assert.deepEqual(pane.kids.included.map((r) => r.name), ALWAYS);
  assert.deepEqual(model.alwaysIncludedOf([], SET as never, adults as never).map((l) => model.nameOf(l)), ALWAYS);
  // A plan of before that keeps the set in the adults' list: the window lists each dish once, never a second time under the kids'.
  const adultsSet = byLink();
  assert.deepEqual(model.alwaysIncludedOf([], SET as never, adultsSet as never), []);
  assert.deepEqual(model.alwaysIncludedOf([], SET as never, adultsSet.filter((l) => l.groupId !== "zz_a_fries") as never).map((l) => model.nameOf(l)), ["French fries"]);
});

if (failed.length > 0) {
  console.error(`\nbeo-set-menu-always-included.check: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-set-menu-always-included.check: ${checks} checks passed`);
