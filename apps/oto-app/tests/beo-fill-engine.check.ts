// seed: none: no database, no server, no browser, no model, no key. Not a Playwright file.
//
// SCRUM-1170, AI FILL: ONE ENGINE, TWO FACES. What this file holds:
//
//   1. THE FIELD MAP generates the structure the model must answer in: every one-value field,
//      every kind of line and every notes box of the map is in it, nothing else is, every key is
//      required and none is "either this or that" (the API's limits), and what the model is told
//      names each of them.
//   2. WHICH FACE a pasted text is, told from the text: a composed confirmation (its labels are
//      never taken for speakers), or a chat with turns.
//   3. THE PARK'S LISTS as the model is handed them: every item with a short id, both day
//      prices of a package, the POS menu with its prices.
//   4. MATCHING IS THE MODEL'S PICK, CHECKED BY CODE: an id is the list's item only when the
//      list handed over holds it. An id it does not hold, an add-on of another package, a slot
//      of another set menu and a POS code of another park are no id: the item stays as a typed
//      line with its name, count and price. Nothing is dropped for not matching.
//   5. THE DEPOSIT, by the park's own way of taking deposits: typed where the park types them,
//      "take it at the POS" where the POS takes them; a family's own word that it paid is never
//      typed; a deposit with no amount cannot be.
//   6. THE READ: asked once more, and only once, when its answer was cut (with a longer limit),
//      declined or unreadable; an answer cut twice fills nothing.
//   7. THE THREE REAL CONFIRMATIONS (names replaced), each in Russian, English and Thai, fill
//      everything they give at the park each is for: the model's own answers, recorded, are
//      turned into the proposal as the app does and compared with the expected fill, a list
//      (tests/fixtures/ai-fill/expected). No line of any of them is left "not placed"; the
//      text's own totals agree with the lines filled; the package is picked at Central
//      Floresta and said plainly where the park does not offer it.
//   8. NOTHING IS LOST SILENTLY: a line no value came from is listed, unless the read called
//      it a heading, a greeting or a repeat of a line that was placed.
//
// Run from apps/oto-app: npx tsx tests/beo-fill-engine.check.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BEO_FILL_FIELDS,
  BEO_FILL_NOT_FILLED,
  BEO_FILL_NOTE_BOXES,
  BEO_FILL_SECTIONS,
  FILL_NOT_SAID,
  beoFillAnswerSchema,
  beoFillFieldsBrief,
  type BeoFillAnswer,
} from "../shared/beoFillFields";
import type { BeoAiCatalogueView, BeoAiReview } from "../shared/beoAiFill";
import { approveBodyOf, initialReviewState } from "../client/src/lib/beo-ai-review";
import { resolveCatalogueAnswer, type TranscriptRef } from "../server/lib/beoCatalogueFill";
import {
  engineFillReader,
  FILL_INSTRUCTION,
  FILL_MAX_TOKENS,
  confirmationLines,
  depositNoticeOf,
  fillListsOf,
  fillModeOf,
  fillUserMessage,
  proposalOfFill,
  rawOfFillAnswer,
  readFill,
  readFillAnswer,
  readLinesOf,
  renderConfirmation,
  type FillModel,
  type FillModelRequest,
} from "../server/lib/beoFillEngine";
import { catalogueOf, messageOf, proposalOfRecorded, recordedAnswerOf } from "./fixtures/ai-fill/fills";
import { fillSummaryOf } from "./fixtures/ai-fill/summary";

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL  ${title}\n${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  }
};

const here = path.dirname(fileURLToPath(import.meta.url));
const expected = (name: string): unknown => JSON.parse(fs.readFileSync(path.join(here, "fixtures/ai-fill/expected", `${name}.json`), "utf8"));

// A small park of the check's own: one package with an add-on and a set menu, a second package
// with its own add-on, a second set menu, a POS menu of three items, two shows.
const PARK: BeoAiCatalogueView = {
  packages: [
    {
      id: "pkg-zz-gold", name: "ZZ Gold party", kidsIncluded: 10, adultsIncluded: 4, hours: 3, priceWeekday: 1690000, priceWeekend: 2090000, basePrice: 1690000, setMenuTemplateId: "menu-zz-gold",
      lines: [
        { id: "line-zz-table", label: "Kids' table", category: "setup", included: true, qtyDefault: 1, unitLabel: null, unitPrice: 0, priceIsFrom: false },
        { id: "line-zz-arch", label: "Balloon arch", category: "other", included: false, qtyDefault: 0, unitLabel: null, unitPrice: 400000, priceIsFrom: false },
      ],
    },
    {
      id: "pkg-zz-silver", name: "ZZ Silver party", kidsIncluded: 10, adultsIncluded: 4, hours: 2, priceWeekday: null, priceWeekend: null, basePrice: 990000, setMenuTemplateId: null,
      lines: [{ id: "line-zz-zone", label: "Private zone", category: "setup", included: false, qtyDefault: 0, unitLabel: null, unitPrice: 300000, priceIsFrom: false }],
    },
  ],
  setMenus: [
    { id: "menu-zz-gold", name: "ZZ Gold menu", items: [{ id: "slot-zz-pizza", type: "choice_group", label: "Pizza", options: ["Margherita", "Hawaiian"], allowMultiple: false, productCode: null, optionProductCodes: { Margherita: null, Hawaiian: null }, qty: null }] },
    { id: "menu-zz-other", name: "ZZ Other menu", items: [{ id: "slot-zz-main", type: "choice_group", label: "Main", options: ["Schnitzel", "Fish"], allowMultiple: false, productCode: null, optionProductCodes: { Schnitzel: null, Fish: null }, qty: null }] },
  ],
  entertainment: [
    { id: "ent-zz-bubble", name: "Bubble show", category: "Shows", durationMinutes: 30, price: 550000, unit: "session", priceIsFrom: false },
    { id: "ent-zz-make", name: "Make & Take Workshop", category: "Workshops", durationMinutes: null, price: 10000, unit: "piece", priceIsFrom: true },
  ],
  food: [],
  till: [
    { code: "ZZ-1", name: "Margherita", category: "Pizza", station: "kitchen", priceSatang: 40000 },
    { code: "ZZ-2", name: "Waffle", category: "Kids", station: "kitchen", priceSatang: 18000 },
    { code: "ZZ-9", name: "Apple", category: "Kids juice", station: "bar", priceSatang: 5000 },
  ],
};
const AT = "2026-09-06T03:00:00.000Z";

/** An answer as the API gives it: every field "not said" but those named, the lists as given. */
function answerOf(given: {
  fields?: Record<string, string | number>;
  at?: Record<string, number>;
  lines?: Array<Partial<BeoFillAnswer["lines"][number]> & { section: string }>;
  notes?: BeoFillAnswer["notes"];
  totals?: BeoFillAnswer["totals"];
  rest?: BeoFillAnswer["rest"];
}): string {
  const fields: Record<string, string | number> = {};
  for (const f of BEO_FILL_FIELDS) fields[f.key] = f.kind === "count" || f.kind === "baht" ? -1 : f.kind === "choice" ? FILL_NOT_SAID : "";
  Object.assign(fields, given.fields ?? {});
  return JSON.stringify({
    fields,
    at: Object.entries(given.at ?? {}).map(([key, line]) => ({ key, line })),
    lines: (given.lines ?? []).map((l) => ({ id: "", name: "", qty: 1, price: -1, total: -1, time: "", option: "", note: "", line: 0, ...l })),
    notes: given.notes ?? [],
    totals: given.totals ?? [],
    rest: given.rest ?? [],
  });
}
const refsOf = (text: string): TranscriptRef[] => renderConfirmation(text, AT).refs;
const proposalFrom = (answerText: string, text: string, options: { posTakesDeposits?: boolean; refs?: TranscriptRef[] } = {}) => {
  const answer = readFillAnswer(answerText);
  assert.ok(answer, "the answer reads");
  const refs = options.refs ?? refsOf(text);
  const reading = rawOfFillAnswer(answer, fillListsOf(PARK), PARK);
  const proposal = proposalOfFill({ reading, catalogue: PARK, refs, posTakesDeposits: options.posTakesDeposits ?? false, resolve: (raw, c, r) => resolveCatalogueAnswer(raw, c, r) });
  return { proposal, reading, refs, lines: readLinesOf(refs, reading.beyond) };
};

// --- 1. The field map and the structure generated from it ----------------------------------------

await check("1. the enforced structure is generated from the field map: every field, section and box, and nothing else", () => {
  type Node = { type?: string; enum?: string[]; properties: Record<string, Node>; required: string[]; additionalProperties?: boolean; items: Node };
  const schema = beoFillAnswerSchema() as unknown as Node;
  assert.deepEqual(schema.required, ["fields", "at", "lines", "notes", "totals", "rest"]);
  assert.equal(schema.additionalProperties, false);
  const fields = schema.properties.fields;
  assert.deepEqual(Object.keys(fields.properties), BEO_FILL_FIELDS.map((f) => f.key), "one value for each one-value field of the map, in its order");
  assert.deepEqual(fields.required, BEO_FILL_FIELDS.map((f) => f.key), "every field is required: none may be left out");
  assert.equal(fields.additionalProperties, false);
  for (const f of BEO_FILL_FIELDS) {
    const value = fields.properties[f.key]!;
    assert.equal(value.type, f.kind === "count" ? "integer" : f.kind === "baht" ? "number" : "string", f.key);
    if (f.kind === "choice") assert.deepEqual(value.enum, [...f.values!, FILL_NOT_SAID], `${f.key}: its own values and "not said"`);
  }
  assert.deepEqual(schema.properties.at.items.properties.key.enum, BEO_FILL_FIELDS.map((f) => f.key));
  assert.deepEqual(schema.properties.lines.items.properties.section.enum, BEO_FILL_SECTIONS.map((s) => s.key));
  assert.deepEqual(schema.properties.notes.items.properties.box.enum, BEO_FILL_NOTE_BOXES.map((b) => b.key));
  assert.deepEqual(schema.properties.lines.items.required, ["section", "id", "name", "qty", "price", "total", "time", "option", "note", "billing", "line"]);
});

await check("walkthrough routes included portions, extras, pending prices and timed prep through the review", () => {
  const menu = PARK.setMenus[0]!;
  const catalogue: BeoAiCatalogueView = {
    ...PARK,
    setMenus: [{ ...menu, items: [...menu.items, { id: "fixed-waffle", type: "always_included", label: "Waffle", productCode: "ZZ-2", qty: 3 }] }],
    entertainment: PARK.entertainment.map((show) => ({ ...show, billableByDefault: false })),
  };
  const refs = refsOf([
    "Party at 16:30", "ZZ Gold party", "Kids: 2 Waffles included",
    "Adults: 1 Waffle included", "One more Waffle for adults — 180 THB",
    "Adults: cheese platter, price to confirm", "Apple juice included",
    "Prepare the room for Bubble show at 18:05; turn on the lights",
    "Bubble show at 18:15 — 5500 THB", "Park supplies Honey Cake at 19:00 — 2500 THB",
  ].join("\n"));
  const answer = readFillAnswer(answerOf({
    fields: { startTime: "16:30", cake: "park", cakeTime: "19:00" }, at: { startTime: 1, cake: 10, cakeTime: 10 },
    notes: [{ box: "cake", text: "Honey Cake", line: 10 }],
    lines: [
      { section: "package", id: "P1", name: "ZZ Gold party", line: 2 },
      { section: "kids_food", id: "ZZ-2", name: "Waffle", qty: 2, billing: "included", line: 3 },
      { section: "adults_food", id: "ZZ-2", name: "Waffle", billing: "included", line: 4 },
      { section: "adults_food", id: "ZZ-2", name: "Waffle", price: 180, line: 5 },
      { section: "adults_food", name: "Cheese platter", billing: "pending_price", line: 6 },
      { section: "drink", id: "ZZ-9", name: "Apple", billing: "included", line: 7 },
      { section: "setup_task", name: "Prepare the room for Bubble show", time: "18:05", note: "turn on the lights", line: 8 },
      { section: "show", id: "E1", name: "Bubble show", time: "18:15", price: 5500, line: 9 },
      { section: "charge", name: "Honey Cake", price: 2500, line: 10 },
    ],
  }));
  assert.ok(answer);
  const reading = rawOfFillAnswer(answer, fillListsOf(catalogue), catalogue);
  const proposal = proposalOfFill({ reading, catalogue, refs, posTakesDeposits: true, resolve: resolveCatalogueAnswer });
  assert.deepEqual(proposal.menuLines.find((line) => line.menu === "kids")?.fixedSetItem, { itemId: "fixed-waffle", defaultQuantity: 3 });
  const review: BeoAiReview = { catalogue, proposal, held: { activities: [], stepWords: {}, allergies: null, adultsMode: "unset" } };
  const state = initialReviewState(review, {});
  const body = approveBodyOf(review, state, { conversationId: null, messageId: null });
  assert.deepEqual(body.setMenu?.fixedQuantities, [{ itemId: "fixed-waffle", quantity: 2 }]);
  assert.deepEqual(body.menuLines.map((line) => [line.menu, line.itemName, line.billing, line.price ?? null]), [
    ["adults", "Waffle", "included", null], ["adults", "Waffle", undefined, 180],
    ["adults", "Cheese platter", "pending_price", null], ["bar", "Apple", "included", null],
  ]);
  assert.deepEqual(body.details?.programmeActivities, [{ name: "Prepare the room for Bubble show, turn on the lights", time: "18:05" }]);
  assert.equal(body.entertainment.find((entry) => entry.templateId === "ent-zz-bubble")?.time, "18:15");
  assert.equal(body.entertainment.find((entry) => entry.templateId === "ent-zz-bubble")?.billable, true);
  assert.equal(body.cake?.price, 2500);
  assert.deepEqual(body.extras, [{ name: "Park birthday cake", quantity: 1, unitPrice: 2500, total: 2500 }]);
  const kept = { ...state, menuLines: state.menuLines.map((line) => line.fixedSetItem ? { ...line, decision: "drop" as const } : line) };
  assert.equal(approveBodyOf(review, kept, { conversationId: null, messageId: null }).setMenu?.fixedQuantities, undefined);
});

await check("1. the structure keeps the API's limits: every key required, no optional key, no union type, no nested object per field", () => {
  const text = JSON.stringify(beoFillAnswerSchema());
  assert.ok(!text.includes('"anyOf"') && !text.includes('"oneOf"'), "no either-or type (the API allows 16 in one structure)");
  assert.ok(!/"type":\s*\[/.test(text), "no type given as a list");
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    const at = node as { type?: unknown; required?: unknown; properties?: Record<string, unknown>; additionalProperties?: unknown };
    if (at.type === "object") {
      assert.deepEqual(at.required, Object.keys(at.properties ?? {}), "an object requires every key it lists (the API allows 24 optional keys)");
      assert.equal(at.additionalProperties, false);
    }
    for (const value of Object.values(node)) walk(value);
  };
  walk(beoFillAnswerSchema());
  // The API refuses a structure that is too large ("the compiled grammar is too large"): a value
  // and its line per field (62 required values) was refused on 4 December 2026, the flat fields
  // (31) pass. A field added to the map is tried against the API once before it ships.
  assert.ok(BEO_FILL_FIELDS.length <= 31, `the map holds ${BEO_FILL_FIELDS.length} one-value fields: try the structure against the API before raising this number`);
});

await check("1. what the model is told names every field, section and box of the map, and the map accounts for the fields it does not fill", () => {
  const brief = beoFillFieldsBrief();
  for (const f of BEO_FILL_FIELDS) assert.ok(brief.includes(`- ${f.key} (${f.label})`), f.key);
  for (const s of BEO_FILL_SECTIONS) assert.ok(brief.includes(`- ${s.key} (${s.label}`), s.key);
  for (const b of BEO_FILL_NOTE_BOXES) assert.ok(brief.includes(`- ${b.key} (${b.label})`), b.key);
  assert.ok(FILL_INSTRUCTION.includes(brief), "the instruction carries the map's own list, never a copy of it");
  assert.equal(new Set(BEO_FILL_FIELDS.map((f) => f.key)).size, BEO_FILL_FIELDS.length, "no key twice");
  assert.ok(BEO_FILL_NOT_FILLED.length >= 10 && BEO_FILL_NOT_FILLED.every((f) => f.why.length > 10), "each field AI Fill does not fill says why");
  // What changes between two fills is the message only: the instruction holds no date and no text.
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(FILL_INSTRUCTION.replace("YYYY-MM-DD", "")), "no day in the instruction (the API caches it)");
  const user = fillUserMessage({ mode: "confirmation", text: "1| ZZ", today: "2026-09-06 (Sunday), 10:00 local time", park: "ZZ Park" });
  assert.ok(user.startsWith("Today is 2026-09-06 (Sunday), 10:00 local time at ZZ Park") && user.includes("CONFIRMATION\n1| ZZ"));
});

// --- 2. Which face a pasted text is -------------------------------------------------------------

await check("2. a composed message is a confirmation, a chat with turns a conversation: told from the text, nobody chooses", () => {
  for (const name of ["m1-ru", "m1-en", "m1-th", "m2-en", "m2-ru", "m2-th", "m3-en", "m3-ru", "m3-th"]) assert.equal(fillModeOf(messageOf(name)), "confirmation", name);
  // Labels are not speakers: each stands once, and a label the total says again is a few lines among many.
  assert.equal(fillModeOf("Date: 12 September\nStart time: 11:00\nChildren: 10\nAdults: 4"), "confirmation");
  assert.equal(fillModeOf("Tickets: 2,160\nTable reservation: 3,000\nPizza x2\nFries x3\nJuice x2\nCake at 16:00\nTotal\nTickets: 2,160\nTable reservation: 3,000"), "confirmation");
  assert.equal(fillModeOf("ZZ TEST confirmation for Mila's 6th birthday party on Saturday 12 December, 14:00 to 17:00. 15 kids and 10 adults."), "confirmation");
  // Turns with speakers (one turn is a turn), and a chat export's stamped lines.
  assert.equal(fillModeOf("Team: Would you like to add 2 extra adults? We can also put the socks on your bill?"), "conversation");
  assert.equal(fillModeOf("Team: Would you like the bubble show at 15:00?\nFamily: Yes please!\nTeam: Great. Shall we also serve drinks at 14:30?\nTeam: ZZ TEST summary: 10 kids, cake at 16:30."), "conversation");
  assert.equal(fillModeOf("[12/09/2026, 14:02] ZZ Mum: can we have 12 kids?\n[12/09/2026, 14:05] ZZ Park: yes, confirmed"), "conversation");
  assert.equal(fillModeOf("12/09/26, 14:02 - ZZ Mum: can we have 12 kids?\n12/09/26, 14:05 - ZZ Park: yes"), "conversation");
});

await check("2. a confirmation is read line by line: every line holding a letter or a digit is numbered, each the team's", () => {
  assert.deepEqual(confirmationLines("🎉 Party\n\n   \n• 17:00 start\n———\n🎂"), [{ n: 1, text: "🎉 Party" }, { n: 2, text: "• 17:00 start" }]);
  const rendered = renderConfirmation("Party for ZZ Mia\n\nKids: 10", AT);
  assert.equal(rendered.text, "1| Party for ZZ Mia\n2| Kids: 10");
  assert.deepEqual(rendered.refs.map((r) => [r.line, r.source, r.text]), [[1, "team", "Party for ZZ Mia"], [2, "team", "Kids: 10"]]);
});

// --- 3. The park's lists --------------------------------------------------------------------------

await check("3. the model is handed the park's own lists with short ids: both day prices of a package, its add-ons, the slots, the POS menu with prices", () => {
  const lists = fillListsOf(PARK);
  assert.ok(lists.text.includes("P1 | ZZ Gold party | 16900 | 20900 | 10 | 4 | 3 | M1"), lists.text);
  assert.ok(lists.text.includes("P2 | ZZ Silver party | 9900 | 9900"), "a package with one price is that price on both days");
  assert.ok(lists.text.includes("  includes: Kids' table") && lists.text.includes("  ADD-ON A1 | Balloon arch | 4000") && lists.text.includes("  ADD-ON A2 | Private zone | 3000"));
  assert.ok(lists.text.includes("M1 | ZZ Gold menu\n  S1 | Pizza | Margherita / Hawaiian"));
  assert.ok(lists.text.includes("ZZ-2 | Waffle | Kids | kitchen | 180") && lists.text.includes("ZZ-9 | Apple | Kids juice | bar | 50"), "the POS menu with its prices: the best clue between two near names");
  assert.ok(lists.text.includes("E2 | Make & Take Workshop | Workshops | 100 and up | piece |"));
  assert.equal(lists.packages.get("P1"), "pkg-zz-gold");
  assert.deepEqual(lists.addOns.get("A2"), { packageId: "pkg-zz-silver", lineId: "line-zz-zone" });
  assert.deepEqual(lists.slots.get("S2"), { setMenuId: "menu-zz-other", itemId: "slot-zz-main" });
  assert.equal(fillListsOf(PARK).text, lists.text, "the same catalogue gives the same text (so the API's cache holds)");
  const empty = fillListsOf({ packages: [], setMenus: [], entertainment: [], food: [] });
  assert.ok(empty.text.includes("(this park offers no package)") && empty.text.includes("(not read)"));
});

// --- 4. Matching is the model's pick, checked by code --------------------------------------------

await check("4. an id the lists hold is the park's item; one they do not hold is no id, and the item stays as a typed line", () => {
  const text = "Gold party 20,900\nBalloon arch x1\nPizza: Margherita\nMargherita pizza x2 at 400\nWaffle x1\nSushi x3 at 250\nBubble show 15:00\nDragon show 16:00";
  const { proposal } = proposalFrom(
    answerOf({
      lines: [
        { section: "package", id: "P1", name: "Gold party", price: 20900, line: 1 },
        { section: "add_on", id: "A1", name: "Balloon arch", line: 2 },
        { section: "set_choice", id: "S1", name: "Pizza: Margherita", option: "Margherita", line: 3 },
        { section: "kids_food", id: "ZZ-1", name: "Margherita pizza", qty: 2, price: 400, total: 800, line: 4 },
        // An id of no list at all, and a code of another park.
        { section: "kids_food", id: "CF-99", name: "Waffle", line: 5 },
        { section: "kids_food", id: "", name: "Sushi", qty: 3, price: 250, total: 750, line: 6 },
        { section: "show", id: "E1", name: "Bubble show", time: "15:00", line: 7 },
        { section: "show", id: "E77", name: "Dragon show", time: "16:00", line: 8 },
      ],
    }),
    text,
  );
  assert.equal(proposal.package?.templateId, "pkg-zz-gold");
  assert.equal(proposal.package?.chatPrice, 20900);
  assert.deepEqual(proposal.addOns.map((a) => a.lineId), ["line-zz-arch"]);
  assert.equal(proposal.setMenu?.templateId, "menu-zz-gold", "the package's own set menu");
  assert.deepEqual(proposal.setMenu?.choices.map((c) => [c.itemId, c.option]), [["slot-zz-pizza", "Margherita"]]);
  assert.deepEqual(
    proposal.menuLines.map((l) => [l.itemName, l.productCode, l.notInMenu, l.quantity, l.chatPrice]),
    [["Margherita pizza", "ZZ-1", false, 2, 400], ["Waffle", null, true, 1, null], ["Sushi", null, true, 3, 250]],
    "a code the park's POS menu lacks is no code; a dish not on the menu keeps its name, count and price",
  );
  assert.deepEqual(proposal.entertainment.map((e) => [e.name, e.templateId, e.notInCatalogue, e.time]), [["Bubble show", "ent-zz-bubble", false, "15:00"], ["Dragon show", null, true, "16:00"]]);
  assert.ok(!proposal.entertainment[1]!.outsideCompany, "a show the list lacks is not called an outside company's unless the text says so");
});

await check("4. an add-on of another package is a charge in the text's words; a slot of another set menu is a dish; an outside show is never the park's", () => {
  const text = "Gold party\nPrivate zone 3,000\nMain: Schnitzel\nBubble show by ZZ Magic Co at 15:00";
  const { proposal } = proposalFrom(
    answerOf({
      lines: [
        { section: "package", id: "P1", name: "Gold party", line: 1 },
        { section: "add_on", id: "A2", name: "Private zone", price: 3000, total: 3000, line: 2 },
        { section: "set_choice", id: "S2", name: "Main: Schnitzel", option: "Schnitzel", line: 3 },
        { section: "outside_show", id: "E1", name: "Bubble show", time: "15:00", note: "by ZZ Magic Co", line: 4 },
      ],
    }),
    text,
  );
  assert.deepEqual(proposal.addOns, [], "not the chosen package's add-on");
  assert.deepEqual(proposal.extras?.map((x) => [x.name, x.quantity, x.unitPrice, x.total, x.line]), [["Private zone", 1, 3000, 3000, 2]], "kept as a priced line, never dropped");
  assert.deepEqual(proposal.setMenu?.choices, [], "not a slot of the party's set menu");
  assert.deepEqual(proposal.menuLines.map((l) => [l.itemName, l.notInMenu]), [["Main: Schnitzel", true]], "the choice is kept as a dish in the text's words");
  assert.deepEqual(proposal.entertainment.map((e) => [e.templateId, e.outsideCompany, e.note]), [[null, true, "by ZZ Magic Co"]], "whatever id the read gave it");
});

await check("4. charges that are not dishes are priced lines; a drink keeps its table; the text's totals stand beside the lines filled", () => {
  const text = "Kids' table\nWaffle x2 at 180 = 360\nApple juice, decanter x1 at 302\nKids' table total: 662\nEntry for 11 adults: 2,750\nTable deposit: 3,000\nMake & Take for 14 children: 1,400\nWithout the menu: 7,000\n18:00 Make & Take";
  const { proposal, lines } = proposalFrom(
    answerOf({
      lines: [
        { section: "kids_food", id: "ZZ-2", name: "Waffle", qty: 2, price: 180, total: 360, line: 2 },
        { section: "kids_drink", id: "", name: "Apple juice, decanter", qty: 1, price: 302, total: 302, line: 3 },
        { section: "charge", name: "Entry for 11 adults", qty: 11, total: 2750, line: 5 },
        { section: "charge", name: "Table deposit", qty: 1, price: 3000, total: 3000, line: 6 },
        { section: "show", id: "E2", name: "Make & Take", qty: 14, total: 1400, time: "18:00", line: 7 },
      ],
      totals: [{ of: "kids_table", amount: 662, line: 4 }, { of: "charges", amount: 7000, line: 8 }],
      rest: [{ line: 1, kind: "heading", of: 0 }],
    }),
    text,
  );
  assert.deepEqual(proposal.extras?.map((x) => [x.name, x.quantity, x.unitPrice, x.total]), [["Entry for 11 adults", 11, null, 2750], ["Table deposit", 1, 3000, 3000]], "a total for several is never turned into a price each");
  const bar = proposal.menuLines.find((l) => l.menu === "bar")!;
  assert.deepEqual([bar.itemName, bar.productCode, bar.chatPrice, bar.audience], ["Apple juice, decanter", null, 302, "kids"], "the decanter at 302 is not the glass at 50: a typed drink, for the kids' table");
  const show = proposal.entertainment[0]!;
  assert.deepEqual([show.templateId, show.quantity, show.chatPrice, show.chatTotal, show.time], ["ent-zz-make", 14, null, { amount: 1400, quantity: 14 }, "18:00"], "a paid activity is one show: its time and the text's own total");
  assert.deepEqual(
    proposal.totals?.map((t) => [t.of, t.amount, t.filled, t.differs]),
    [["kids_table", 662, 662, false], ["charges", 7000, 7150, true]],
    "a total that differs from the lines filled is said, never corrected",
  );
  // The schedule's line that writes the show's time is the show's too: nothing is left unplaced.
  assert.deepEqual(lines.filter((l) => !l.placed && !l.rest).map((l) => l.n), []);
  assert.equal(lines.find((l) => l.n === 9)?.placed, true);
});

// --- 5. The deposit, by the park's own way of taking deposits --------------------------------------

await check("5. where the park types its deposits, a paid deposit with an amount is the party's typed deposit", () => {
  const text = "ZZ party\nThe table deposit of 3,000 THB was paid on 31.08";
  const { proposal } = proposalFrom(answerOf({ fields: { depositAmount: 3000, depositDate: "2026-08-31", depositState: "paid" }, at: { depositAmount: 2, depositDate: 2, depositState: 2 } }), text, { posTakesDeposits: false });
  assert.deepEqual(
    { ...proposal.depositRead, from: proposal.depositRead?.from.line },
    { amount: 3000, date: "2026-08-31", paid: true, at: "typed", typed: true, notice: null, from: 2 },
  );
  assert.deepEqual(proposal.details.requests, [], "typed: nothing more to remember");
});

await check("5. where the POS takes deposits nothing is typed: the review says to take it at the POS, and the text's words stay with the team", () => {
  const text = "ZZ party\nThe table deposit of 3,000 THB was paid on 31.08";
  const { proposal } = proposalFrom(answerOf({ fields: { depositAmount: 3000, depositDate: "2026-08-31", depositState: "paid" }, at: { depositAmount: 2 } }), text, { posTakesDeposits: true });
  assert.equal(proposal.depositRead?.at, "pos");
  assert.equal(proposal.depositRead?.typed, false);
  assert.equal(proposal.depositRead?.notice, "The message says a deposit of ฿3,000 was paid on 31 August 2026: take it at the POS");
  assert.deepEqual(proposal.details.requests.map((r) => [r.kind, r.text]), [["special_request", "The table deposit of 3,000 THB was paid on 31.08"]]);
});

await check("5. a deposit with no amount is never typed and never dropped; one only asked for is no receipt; a family's own word is a claim", () => {
  const noAmount = proposalFrom(answerOf({ fields: { depositDate: "2026-09-05", depositState: "paid" }, at: { depositDate: 1 } }), "Deposit: Received on 5 September", { posTakesDeposits: false }).proposal;
  assert.deepEqual([noAmount.depositRead?.amount, noAmount.depositRead?.typed], [null, false]);
  assert.equal(noAmount.depositRead?.notice, "The message says a deposit was paid on 5 September 2026 and names no amount: type the deposit in Money once the amount is known");
  assert.equal(noAmount.details.requests.length, 1, "the text's words are kept for the team");
  assert.equal(depositNoticeOf({ amount: null, date: null, paid: true }, "pos"), "The message says a deposit was paid: take it at the POS");
  const asked = proposalFrom(answerOf({ fields: { depositAmount: 2000, depositState: "asked" }, at: { depositAmount: 1 } }), "Please pay a 2,000 deposit", { posTakesDeposits: false }).proposal;
  assert.deepEqual([asked.depositRead?.paid, asked.depositRead?.typed, asked.depositRead?.notice], [false, false, null]);
  assert.deepEqual([asked.deposit?.amount, asked.deposit?.paid], [2000, false], "the amount asked, as before");
  // In a conversation the line's author decides: the family's "I paid" is not the park's record.
  const chat: TranscriptRef[] = [
    { line: 1, id: "l1", source: "team", at: AT, ruling: true, text: "Confirmed, 10 kids." },
    { line: 2, id: "l2", source: "family", at: AT, ruling: false, text: "I transferred the 3,000 deposit yesterday." },
  ];
  const claimed = proposalFrom(answerOf({ fields: { depositAmount: 3000, depositState: "paid" }, at: { depositAmount: 2 } }), "", { posTakesDeposits: false, refs: chat }).proposal;
  assert.deepEqual([claimed.depositRead?.from.source, claimed.depositRead?.typed], ["family", false]);
});

// --- 6. The read ----------------------------------------------------------------------------------

const lists = fillListsOf(PARK);
const readInput = { mode: "confirmation" as const, text: "1| ZZ party for 10 kids", inputChars: 20, today: "2026-09-06 (Sunday), 10:00 local time", park: "ZZ Park", lists };
const GOOD = answerOf({ fields: { kids: 10 }, at: { kids: 1 } });

await check("6. the one read: the instruction, then the park's lists, then the text; the answer held to the map's structure", async () => {
  const calls: FillModelRequest[] = [];
  const model: FillModel = async (request) => {
    calls.push(request);
    return { stopReason: "end_turn", text: GOOD, model: "zz-model" };
  };
  const read = await readFill(model, readInput);
  assert.ok(read.ok);
  assert.equal(calls.length, 1, "one model call for one fill");
  assert.equal(calls[0]!.system[0], FILL_INSTRUCTION);
  assert.equal(calls[0]!.system[1], `THE LISTS OF THIS PARK\n${lists.text}`);
  assert.deepEqual(calls[0]!.schema, beoFillAnswerSchema());
  assert.equal(calls[0]!.maxTokens, FILL_MAX_TOKENS[0]);
  assert.ok(calls[0]!.user.endsWith("CONFIRMATION\n1| ZZ party for 10 kids"));
  assert.deepEqual(read.answer.fields.kids, { v: 10, line: 1 });
  assert.deepEqual([read.facts.outcome, read.facts.attempts, read.facts.model, read.facts.mode], ["filled", 1, "zz-model", "confirmation"]);
});

await check("6. a confirmation keeps the complete birthday name, decanter serving and the credit on its charge", async () => {
  const numbered = renderConfirmation([
    "🎂 Birthday: ZZ TEST River’s 8th Birthday",
    "🥤 Apple juice — 1 decanter × 302 = 302 THB",
    "• Table reservation: 3,000 THB — fully credited toward food and drinks",
    "🎈 Balloons: seven red balloons",
    "• Entry for 11 adults — 2,750 THB",
  ].join("\n"), AT).text;
  const text = answerOf({
    fields: { childName: "River" }, at: { childName: 1 },
    lines: [
      { section: "kids_drink", name: "Apple juice — decanter", qty: 1, price: 302, total: 302, line: 2 },
      { section: "charge", name: "Table reservation", qty: 1, total: 3000, line: 3 },
      { section: "charge", name: "Entry for adults", qty: 11, total: 2750, line: 5 },
    ],
    notes: [
      { box: "team", text: "fully credited toward food and drinks", line: 3 },
      { box: "decoration", text: "seven red balloons", line: 4 },
      { box: "team", text: "keep the signed agreement", line: 3 },
    ],
  });
  const read = await readFill(async () => ({ stopReason: "end_turn", text, model: "zz" }), { ...readInput, text: numbered });
  assert.ok(read.ok);
  assert.equal(read.answer.fields.childName?.v, "ZZ TEST River");
  assert.equal(read.answer.lines[0]?.name, "Apple juice — 1 decanter");
  assert.equal(read.answer.lines[1]?.note, "fully credited toward food and drinks");
  assert.equal(read.answer.lines[2]?.name, "Entry for 11 adults");
  assert.deepEqual(read.answer.notes.map(n => n.text), ["Balloons: seven red balloons", "keep the signed agreement"]);
});

await check("6. a quoted native option goes in its own field when the read omits the ID", async () => {
  const message = [
    "ZZ Gold party", "Show: Bubble show — 5,500 THB", "Balloon arch: 4,000 THB",
    "Outside company: Bubble show — 5,500 THB", "Show: Bubble show — 500 THB",
    "Show: Bubble show — included in the package", "Pizza: Hawaiian", "Show: Bubble show — 5,500 THB",
    "Waffle: 180 THB", "Apple: 50 THB", "Margherita: 450 THB",
  ];
  const notes = [4, 5, 6, 8].map(n => ({ box: "team", line: n, text: message[n - 1]! }));
  const modelAnswer = answerOf({ lines: [
    { section: "package", id: "P1", name: message[0], line: 1 },
    { section: "show", name: "Bubble show", time: "15:30", total: 5500, line: 2 },
    { section: "add_on", name: "Balloon arch", qty: 1, total: 4000, line: 3 },
    { section: "set_choice", name: "Hawaiian", option: "Hawaiian", line: 7 },
    { section: "adults_food", name: "Waffle", price: 180, line: 9 },
    { section: "kids_drink", name: "Apple", price: 50, line: 10 },
    { section: "kids_food", name: "Margherita", price: 450, line: 11 },
  ], notes });
  const read = engineFillReader(async () => ({ stopReason: "end_turn", text: modelAnswer, model: "zz" }));
  const text = message.join("\n");
  for (const duplicate of [false, true]) {
    const catalogue = duplicate ? { ...PARK, entertainment: [...PARK.entertainment, { ...PARK.entertainment[0]!, id: "different-id" }] } : PARK;
    const result = await read({ ...readInput, text: renderConfirmation(text, AT).text, catalogue });
    assert.ok(result.ok);
    const { entertainment, addOns, setMenu, menuLines } = proposalOfFill({ reading: result, catalogue, refs: refsOf(text), posTakesDeposits: false, resolve: resolveCatalogueAnswer });
    assert.deepEqual(entertainment.map(e => [e.templateId, e.name, e.time, e.chatPrice, e.from.line]), [[duplicate ? null : "ent-zz-bubble", "Bubble show", "15:30", 5500, 2]], "one act, correct time, no second booking from a price note");
    assert.deepEqual(menuLines.map(l => [l.productCode, l.menu, l.chatPrice]), [["ZZ-2", "adults", 180], ["ZZ-9", "bar", 50], [null, "kids", 450]]);
    assert.deepEqual(addOns.map(a => [a.lineId, a.quantity]), [["line-zz-arch", 1]]);
    assert.deepEqual(setMenu?.choices.map(c => [c.itemId, c.option]), [["slot-zz-pizza", "Hawaiian"]]);
  }
});

await check("6. alternate citations keep the same custom show name and extra admission on replay", async () => {
  const text = renderConfirmation(["Entertainment: River character show, included in the package.", "12:30 — River show",
    "+1 child 550 THB", "Additional child: 550 THB"].join("\n"), AT).text;
  for (const swap of [false, true]) {
    const show = swap ? 2 : 1;
    const charge = swap ? 4 : 3;
    const result = await readFill(async () => ({ stopReason: "end_turn", model: "zz", text: answerOf({
      lines: [{ section: "show", name: swap ? "River show" : "River character show", time: "12:30", line: show },
        { section: "charge", name: swap ? "Additional child" : "+1 child", total: 550, line: charge }],
      rest: [{ line: 3 - show, kind: "repeat", of: show }, { line: 7 - charge, kind: "repeat", of: charge }],
    }) }), { ...readInput, text });
    assert.ok(result.ok);
    assert.deepEqual(result.answer.lines.map(l => l.name), ["River character show", "+1 child"]);
  }
});

await check("6. a quoted group workshop retains its group size and total on each read", async () => {
  const text = renderConfirmation("15:00 — ZZ craft workshop\nZZ craft for 8 children — 800 THB", AT).text;
  for (const [note, expectedNote] of [
    ["", "for 8 children"], ["for 8 children", "for 8 children"], ["8 children", "for 8 children"],
    ["ZZ craft for 8 children", "for 8 children"], ["ZZ craft for 8 children at the blue table", "ZZ craft for 8 children at the blue table"],
  ] as const) {
    const r = await readFill(async () => ({ stopReason: "end_turn", model: "zz", text: answerOf({ lines: [
      { section: "show", name: "ZZ craft workshop", id: "E1", time: "15:00", qty: 8, total: 800, line: 1, note },
    ], rest: [{ line: 2, kind: "repeat", of: 1 }] }) }), { ...readInput, text });
    assert.ok(r.ok);
    assert.deepEqual(r.answer.lines.map(l => [l.qty, l.total, l.note]), [[8, 800, expectedNote]]);
  }
});

await check("6. a named included activity keeps its real programme row across all three languages", async () => {
  const phrases = [
    ["Entertainment: River character entertainment, included in the package.", "River entertainment", "River character entertainment"],
    ["Анимация: шоу с персонажем River, входит в пакет.", "Шоу River", "Шоу с персонажем River"],
    ["กิจกรรมบันเทิง: โชว์ตัวการ์ตูน River รวมอยู่ในแพ็กเกจ", "โชว์ River", "โชว์ตัวการ์ตูน River"],
  ];
  for (const [header, short, full] of phrases) {
    const raw = header + "\n12:30 — " + short;
    for (const section of ["show", "outside_show", "only_note"]) {
      const model = answerOf(section === "only_note" ? { notes: [{ box: "team", line: 1, text: header! }] } : {
        lines: [{ section, id: "E1", name: "Bubble show", price: 5500, note: "invented outside supplier", time: "12:30", line: 2 }],
      });
      const result = await engineFillReader(async () => ({ stopReason: "end_turn", text: model, model: "zz" }))({
        ...readInput, text: renderConfirmation(raw, AT).text, catalogue: PARK,
      });
      assert.ok(result.ok);
      const { entertainment } = proposalOfFill({ reading: result, catalogue: PARK, refs: refsOf(raw), posTakesDeposits: false, resolve: resolveCatalogueAnswer });
      assert.ok(!JSON.stringify(entertainment).includes("invented outside supplier"));
      assert.deepEqual(entertainment.map(x => [x.name, x.time, x.templateId, !!x.outsideCompany, x.chatPrice]), [[full, "12:30", null, false, null]]);
    }
  }
  const header = "Entertainment: River character show, included in the package.";
  for (const schedule of ["12:30 — River show cancelled", "12:30 — River parade", "12:30 — River show?"]) {
    const text = header + "\n" + schedule;
    const r = await engineFillReader(async () => ({ stopReason: "end_turn", text: answerOf({}), model: "zz" }))({ ...readInput, text: renderConfirmation(text, AT).text, catalogue: PARK });
    assert.ok(r.ok);
    assert.equal(proposalOfFill({ reading: r, catalogue: PARK, refs: refsOf(text), posTakesDeposits: false, resolve: resolveCatalogueAnswer }).entertainment.length, 0);
  }
  const instruction = "River show uses the blue costume.";
  const withCostume = header + "\n12:30 — River show\n" + instruction;
  const costume = await engineFillReader(async () => ({ stopReason: "end_turn", text: answerOf({ lines: [
    { section: "outside_show", name: "River show", note: instruction, time: "12:30", line: 2 },
  ] }), model: "zz" }))({ ...readInput, text: renderConfirmation(withCostume, AT).text, catalogue: PARK });
  assert.ok(costume.ok);
  assert.ok(JSON.stringify(costume.raw.entertainment).includes(instruction), "the activity keeps the additional instruction from the confirmation");
  const two = header + "\n12:30 — River show\nCloud act runs at the same time.";
  const separate = await engineFillReader(async () => ({ stopReason: "end_turn", text: answerOf({ lines: [
    { section: "show", name: "Cloud act", time: "12:30", line: 3 },
  ] }), model: "zz" }))({ ...readInput, text: renderConfirmation(two, AT).text, catalogue: PARK });
  assert.ok(separate.ok);
  assert.deepEqual(proposalOfFill({ reading: separate, catalogue: PARK, refs: refsOf(two), posTakesDeposits: false, resolve: resolveCatalogueAnswer }).entertainment.map(x => x.name), ["Cloud act", "River character show"]);
  const raw = "Entertainment: River show, included in the package.\n12:30 — River show\nRiver show is supplied by an outside company.";
  const model = answerOf({ lines: [{ section: "outside_show", name: "River show", time: "12:30", line: 1 }] });
  const result = await engineFillReader(async () => ({ stopReason: "end_turn", text: model, model: "zz" }))({ ...readInput, text: renderConfirmation(raw, AT).text, catalogue: PARK });
  assert.ok(result.ok);
  assert.equal(proposalOfFill({ reading: result, catalogue: PARK, refs: refsOf(raw), posTakesDeposits: false, resolve: resolveCatalogueAnswer }).entertainment[0]?.outsideCompany, true);
});

await check("6. replay keeps a single ticket charge and measured drink when the model paraphrases them", async () => {
  const text = renderConfirmation(["432 THB per ticket, including one adult and one child", "5 × 432 THB = 2,160 THB",
    "Tickets: 2,160 THB", "Apple Juice — 2 decanters (1 liter each)"].join("\n"), AT).text;
  for (const second of [false, true]) {
    const result = await readFill(async () => ({ stopReason: "end_turn", model: "zz", text: answerOf({
      lines: [
        { section: "charge", name: second ? "Tickets (promotion)" : "ticket", qty: 5, price: 432, total: 2160, line: 2 },
        { section: "kids_drink", name: second ? "Apple Juice — decanter (1 liter each)" : "Apple Juice (1 liter)", qty: 2, line: 4 },
      ],
      rest: [{ line: 1, kind: "repeat", of: 2 }, { line: 3, kind: "repeat", of: 2 }],
    }) }), { ...readInput, text });
    assert.ok(result.ok);
    assert.deepEqual(result.answer.lines.map(l => [l.name, l.qty, l.note]), [
      ["Tickets", 5, "432 THB per ticket, including one adult and one child"], ["Apple Juice — decanters (1 liter each)", 2, ""],
    ]);
  }
});

await check("6. a cut answer is asked once more with a longer limit; cut twice, nothing is filled and the person is told why", async () => {
  const limits: number[] = [];
  const cutOnce: FillModel = async (request) => {
    limits.push(request.maxTokens);
    return limits.length === 1 ? { stopReason: "max_tokens", text: GOOD.slice(0, 200), model: "zz" } : { stopReason: "end_turn", text: GOOD, model: "zz" };
  };
  const second = await readFill(cutOnce, readInput);
  assert.ok(second.ok);
  assert.deepEqual(limits, [FILL_MAX_TOKENS[0], FILL_MAX_TOKENS[1]]);
  assert.equal(second.facts.attempts, 2);
  let asked = 0;
  const cutTwice: FillModel = async () => {
    asked += 1;
    // Even text that parses is not taken from a cut answer: never half a BEO.
    return { stopReason: "max_tokens", text: GOOD, model: "zz" };
  };
  const cut = await readFill(cutTwice, readInput);
  assert.equal(asked, 2, "asked twice, never a third time");
  assert.ok(!cut.ok);
  assert.deepEqual([cut.reason, cut.status], ["cut", 502]);
  assert.ok(cut.message.includes("too long") && cut.message.includes("nothing was filled in"));
});

await check("6. a declined, an unreadable and a failed read are each asked once more; no key is no read at all", async () => {
  for (const [first, reason] of [["refusal", "refused"], ["junk", "unreadable"], ["throw", "model_error"]] as const) {
    let asked = 0;
    const model: FillModel = async () => {
      asked += 1;
      if (first === "throw") throw Object.assign(new Error("ZZ overloaded"), { status: 529 });
      return first === "refusal" ? { stopReason: "refusal", text: "", model: "zz" } : { stopReason: "end_turn", text: "Sorry, I could not read that.", model: "zz" };
    };
    const read = await readFill(model, readInput);
    assert.equal(asked, 2, first);
    assert.ok(!read.ok && read.reason === reason, first);
    // And a second answer that reads is the fill.
    let turn = 0;
    const recovers: FillModel = async () => {
      turn += 1;
      if (turn === 1 && first === "throw") throw new Error("ZZ");
      return turn === 1 ? { stopReason: first === "refusal" ? "refusal" : "end_turn", text: "no", model: "zz" } : { stopReason: "end_turn", text: GOOD, model: "zz" };
    };
    assert.ok((await readFill(recovers, readInput)).ok, `${first}: the second answer fills`);
  }
  const none = await readFill(null, readInput);
  assert.ok(!none.ok);
  assert.deepEqual([none.reason, none.status, none.facts.attempts], ["not_configured", 503, 0]);
});

await check("6. the answer is read again by the map: an enum's capitals aside, an unknown section left out, a field off its type not said", () => {
  const answer = readFillAnswer(
    JSON.stringify({
      fields: { childName: " ZZ Mia ", kids: "ten", cake: "Family", adultsFood: "maybe", startTime: 1400 },
      at: [{ key: "childName", line: 3 }, { key: "nope", line: 1 }],
      lines: [{ section: "Kids_Food", id: "ZZ-1", name: "Pizza", qty: 0, price: "400", line: 2 }, { section: "sides", name: "Rice" }, { section: "moment", name: "" }],
      notes: [{ box: "Team", text: " hello ", line: 1 }, { box: "garden", text: "x" }, { box: "team", text: "  " }],
      totals: [{ of: "menu", amount: 100, line: 1 }, { of: "tips", amount: 5 }],
      rest: [{ line: 4, kind: "Heading", of: 0 }, { line: 0, kind: "heading" }],
    }),
  );
  assert.ok(answer);
  assert.deepEqual(answer.fields.childName, { v: "ZZ Mia", line: 3 });
  assert.deepEqual([answer.fields.kids?.v, answer.fields.cake?.v, answer.fields.adultsFood?.v, answer.fields.startTime?.v], [-1, "family", FILL_NOT_SAID, ""]);
  assert.deepEqual(answer.lines.map((l) => [l.section, l.id, l.qty, l.price]), [["kids_food", "ZZ-1", 1, -1]]);
  assert.deepEqual(answer.notes, [{ box: "team", text: "hello", line: 1 }]);
  assert.deepEqual(answer.totals, [{ of: "menu", amount: 100, line: 1 }]);
  assert.deepEqual(answer.rest, [{ line: 4, kind: "heading", of: 0 }]);
  assert.equal(readFillAnswer("not json"), null);
  assert.equal(readFillAnswer("[]"), null);
});

// --- 7. The three real confirmations, each in three languages ---------------------------------------

const M1 = expected("m1-chalong");
const M2_FLORESTA = expected("m2-floresta");
const M2_CHALONG = expected("m2-chalong");
const M3 = expected("m3-chalong");

for (const lang of ["ru", "en", "th"] as const) {
  await check(`7. m1 (${lang}), a party with no package at Robinson Chalong: every dish, drink, charge, time, note and total, and the typed deposit`, () => {
    const { proposal, lines, catalogue } = proposalOfRecorded(`m1-${lang}`, "chalong");
    assert.deepEqual(fillSummaryOf(proposal, lines, catalogue), M1);
  });
  await check(`7. m2 (${lang}), the Birthday Package at 20,900 on a Saturday: picked at Central Floresta by its weekend price, its set menu on`, () => {
    const { proposal, lines, catalogue } = proposalOfRecorded(`m2-${lang}`, "floresta");
    assert.deepEqual(fillSummaryOf(proposal, lines, catalogue), M2_FLORESTA);
    assert.deepEqual(proposal.entertainment.map(e => [e.time, /T-Rex/i.test(e.name), e.templateId, !!e.outsideCompany]), [["12:30", true, null, false]], "T-Rex is its own park-run programme activity");
  });
  await check(`7. m3 (${lang}), tickets, a table, a cake fee and a game with a children's menu at Robinson Chalong`, () => {
    const { proposal, lines, catalogue } = proposalOfRecorded(`m3-${lang}`, "chalong");
    assert.deepEqual(fillSummaryOf(proposal, lines, catalogue), M3);
  });
}

await check("7. what 'everything' means for m1: 17 dishes and drinks (11 the park's own by code and price, 6 typed), 4 charges, 1 paid workshop", () => {
  const { proposal, lines } = proposalOfRecorded("m1-ru", "chalong");
  assert.equal(proposal.menuLines.length, 17);
  assert.equal(proposal.menuLines.filter((l) => l.productCode).length, 11);
  assert.ok(proposal.menuLines.every((l) => l.chatPrice !== null), "every line carries the message's own price each");
  // The price tells two near names apart: mini waffles at 180 are the Kids' Waffle, not Waffles at 255.
  assert.deepEqual(proposal.menuLines.filter((l) => l.productCode === "RC-47").map((l) => [l.matchedName, l.chatPrice]), [["Waffle", 180]]);
  assert.deepEqual(proposal.menuLines.filter((l) => l.productCode === "RC-27").map((l) => [l.menu, l.matchedName, l.chatPrice]), [["adults", "Smoked salmon", 560]]);
  // A dish the menu lacks is on both tables, each a typed line with its price.
  assert.deepEqual(proposal.menuLines.filter((l) => l.itemName === "Фруктовые шашлычки").map((l) => [l.menu, l.notInMenu, l.quantity, l.chatPrice]), [["kids", true, 1, 280], ["adults", true, 1, 280]]);
  assert.equal(proposal.adultsMode?.value, "own");
  assert.equal(proposal.extras?.length, 4);
  assert.deepEqual(proposal.entertainment.map((e) => [e.name, e.quantity, e.chatTotal?.amount, e.time]), [["Make & Take Workshop", 14, 1400, "18:00"]]);
  assert.equal(proposal.package, null, "a party with no package is normal");
  assert.equal(lines.length, 43);
  assert.ok(lines.every((l) => l.placed || l.rest), "every line of the message is accounted for");
});

await check("7. m2 at a park that does not offer the package: said plainly, the line kept, the rest filled the same", () => {
  const { proposal, lines, catalogue } = proposalOfRecorded("m2-en", "chalong");
  assert.deepEqual(fillSummaryOf(proposal, lines, catalogue), M2_CHALONG);
  assert.equal(proposal.packageNotOffered?.words, "This branch does not offer Birthday Package 20,900");
  assert.deepEqual(proposal.otherLines.map((o) => [o.text, o.chatPrice]), [["Birthday Package — ฿20,900", 20900]]);
  assert.equal(proposal.package, null);
  // And at Central Floresta the same message picks the package by its Saturday price.
  const floresta = proposalOfRecorded("m2-en", "floresta");
  assert.equal(floresta.proposal.package?.chatPrice, 20900);
  assert.equal(floresta.catalogue.packages.find((p) => p.id === floresta.proposal.package?.templateId)?.priceWeekend, 2090000);
  assert.equal(floresta.proposal.setMenu?.choices.length, 0, "the set menu is on, each slot not chosen yet");
});

await check("7. the same message at a park whose POS takes deposits types nothing: m1's deposit is 'take it at the POS'", () => {
  const { proposal } = proposalOfRecorded("m1-ru", "chalong", { posTakesDeposits: true });
  assert.equal(proposal.depositRead?.typed, false);
  assert.equal(proposal.depositRead?.notice, "The message says a deposit of ฿3,000 was paid on 31 August 2026: take it at the POS");
  assert.ok(proposal.details.requests.some((r) => r.text.includes("31.08")), "kept in the team's note");
});

await check("7. the existing recordings keep their original fields and still read under the current schema", () => {
  const schema = beoFillAnswerSchema() as { properties: { fields: { required: string[] } } };
  for (const [name, park] of [["m1-ru", "chalong"], ["m1-en", "chalong"], ["m1-th", "chalong"], ["m2-en", "floresta"], ["m2-ru", "floresta"], ["m2-th", "floresta"], ["m2-en", "chalong"], ["m3-en", "chalong"], ["m3-ru", "chalong"], ["m3-th", "chalong"]] as const) {
    const raw = JSON.parse(fs.readFileSync(path.join(here, "fixtures/ai-fill/answers", `${name}-${park}.json`), "utf8")) as { fields: Record<string, unknown> };
    assert.deepEqual(Object.keys(raw.fields), schema.properties.fields.required.filter((key) => key !== "cakePrice"), `${name}-${park}: every recorded field answered`);
    assert.ok(recordedAnswerOf(name, park).lines.length > 0);
  }
  assert.ok(catalogueOf("chalong").till!.length > 100 && catalogueOf("floresta").packages.length === 3);
});

// --- 8. Nothing is lost silently --------------------------------------------------------------------

await check("8. a line no value came from is listed; a heading, a greeting and a repeat of a placed line are not", () => {
  const text = "Hello ZZ family!\nSchedule\nKids: 10\nA clown comes at 15:00 with balloons\nGuests: 10 kids\nBring socks for everyone\nSee you!";
  const { lines } = proposalFrom(
    answerOf({
      fields: { kids: 10 },
      at: { kids: 3 },
      rest: [
        { line: 1, kind: "greeting", of: 0 },
        { line: 2, kind: "heading", of: 0 },
        { line: 5, kind: "repeat", of: 3 },
        // A repeat of a line that was not placed does not stand.
        { line: 6, kind: "repeat", of: 4 },
        { line: 7, kind: "greeting", of: 0 },
      ],
    }),
    text,
  );
  assert.deepEqual(lines.map((l) => [l.n, l.placed, l.rest ?? null]), [[1, false, "greeting"], [2, false, "heading"], [3, true, null], [4, false, null], [5, false, "repeat"], [6, false, null], [7, false, "greeting"]]);
  assert.deepEqual(lines.filter((l) => !l.placed && !l.rest).map((l) => l.text), ["A clown comes at 15:00 with balloons", "Bring socks for everyone"], "the two lines the read skipped are the review's to show");
});

await check("independent totals and table orders survive a single source line", () => {
  const text = "Kids and adults both want apple juice. Two shows.";
  const { proposal } = proposalFrom(answerOf({lines: [
    {section:"kids_drink",id:"ZZ-9",name:"Apple",qty:3,line:1},
    {section:"adults_drink",id:"ZZ-9",name:"Apple",qty:4,line:1},
    {section:"show",id:"E1",name:"Bubble show",qty:1,total:5500,line:1},
    {section:"show",id:"E2",name:"Make & Take Workshop",qty:14,total:1400,line:1},
  ]}),text);
  assert.deepEqual(proposal.menuLines.map(l => [l.audience,l.quantity]), [["kids",3],["adults",4]]);
  assert.deepEqual(proposal.entertainment.map(e => e.chatTotal?.amount), [5500,1400]);
  assert.equal(fillModeOf("Kids: 8\nAdults: 6"), "confirmation");
});

await check("a deposit amount quoted by the team cannot confirm the family's transfer", () => {
  const refs: TranscriptRef[] = [
    {id:"a",line:1,source:"team",at:AT,ruling:false,text:"The deposit is 3,000."},
    {id:"b",line:2,source:"family",at:AT,ruling:false,text:"I already transferred it."},
  ];
  const { proposal } = proposalFrom(answerOf({fields:{depositAmount:3000,depositState:"paid"},at:{depositAmount:1,depositState:2}}),"",{refs});
  assert.equal(proposal.depositRead?.from.source,"family");
  assert.equal(proposal.depositRead?.typed,false);
});

await check("an impossible event date, clock or age stays unplaced", () => {
  const { lines, proposal } = proposalFrom(answerOf({
    fields: {eventDate: "2027-02-29", startTime: "25:90", childAge: 130},
    at: {eventDate: 1, startTime: 2, childAge: 3},
  }), "Invalid day\nInvalid start\nInvalid age");
  assert.deepEqual(lines.map(line => line.placed), [false, false, false]);
  assert.equal(proposal.event.eventDate, undefined);
});

if (failed.length > 0) {
  console.log(`\nbeo-fill-engine.check: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-fill-engine.check: ${checks} checks passed`);
