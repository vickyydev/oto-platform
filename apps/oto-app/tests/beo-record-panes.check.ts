// seed: none. Not a Playwright file: pure functions, no database, no server.
//
// SCRUM-1094 (BEO redesign story B, B4 and B5; BUILD_PLAN.md 4.3, 4.6, 2.6, 1.2, D31, D33, R4):
// what each read-only part of the BEO record says, read from the server's answers, for three
// parties: one FULL (the invented ZZ TEST Mila party), one EMPTY (made since the release, nothing
// filled), and one STORED THE OLD WAY (the older food lists, the adults' own list with no mode,
// the older boxes, a typed timeline row, the app's own invoice rows, allergies in the Day-of
// notes and Special Requests).
//
//   - Event: when, where, guests beyond the package, the package and what it includes, add-ons
//     charged at the POS, hosts, the family contact, on arrival; "Not set" and the attention dot
//     for a required value; an older party's POS name under "From older boxes";
//   - Food & Drinks: the slips line; the allergy line (none recorded, recorded, several sources),
//     never "all clear"; the kids' set menu with a choice made twice read once and no slot labels,
//     a choice not made, "Always included"; the adults' own menu with its preorder line and no
//     money, "same as kids", "not chosen yet" only on a party made since the release; the bar,
//     setup and table (who sets up from the editor's own field), the cake with no price;
//   - Programme: the one reader of the ONE list (SCRUM-1096 D4, `GET …/beo/programme`): rows the BEO
//     makes grey with their source, Party ends, words on a row, food and drinks at one minute as one
//     row, an outside company's activity, a show on the POS bill with the POS's amount, an activity
//     with no time last with its attention key, a typed row and its likely repeat, hidden moments,
//     the older Activities box;
//   - Notes: the three boxes and who reads each; the older POS notes and cake notes;
//   - Money: the Deposit and Still to pay rows equal the summary bar's cells for a quote, a sale
//     with an additional bill open, and the POS not answering (never ฿0); a deposit larger than
//     the bill leaves ฿0 to pay, as the POS's party page says, never a figure below nothing; the POS's breakdown;
//     the payment link's state; the managers' typed deposit's rule (never lowered below what was
//     paid by link); the older invoice rows "not the bill"; SCRUM-1127: an expired, failed or
//     cancelled link says to press the record's own button, by the name the button shows;
//   - Family links: the menu choices and the RSVP replies in words.
//
// Run from apps/oto-app:
//   npx tsx tests/beo-record-panes.check.ts
import assert from "node:assert/strict";
import { beoAllergyOf, NO_ALLERGY_RECORDED } from "../shared/beoAllergy";
import { buildBeoProgramme, type BeoProgramme, type BeoProgrammeSource } from "../shared/beoProgramme";
import type { TillBillingReading } from "../shared/tillBilling";
import { depositStateWordsOf, REQUEST_DEPOSIT_BUTTON, type PartyDepositReading, type PartyDepositRequest } from "../shared/partyDeposit";
import { attentionOf, summaryOf, type ActivityRead, type RecordReads } from "../client/src/components/beo/record/recordModel";
import {
  allergyLineOf,
  eventPaneOf,
  foodPaneOf,
  menuChoicesWordsOf,
  moneyPaneOf,
  RECORD_ASK_ANOTHER_BUTTON,
  RECORD_ASK_DEPOSIT_BUTTON,
  notesPaneOf,
  rsvpWordsOf,
  linkFloorSatangOf,
  typedDepositProblem,
  type PaneRead,
  type ReadRow,
} from "../client/src/components/beo/record/paneModel";
import { madeRowSourceOf, programmeReadOf } from "../client/src/components/beo/record/programmeRead";
import { quoteAnswer, saleAnswer } from "./fixtures/till-billing";

let checks = 0;
const check = (title: string, fn: () => void) => {
  fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

const NOW = new Date("2026-12-02T08:45:00.000Z"); // 15:45 in Bangkok
const PARK = "44444444-4444-4444-8444-000000001094";
const MILA = "11111111-1111-4111-8111-000000001094";
const BARE = "77777777-7777-4777-8777-000000001094";
const OLD = "88888888-8888-4888-8888-000000001094";

// ─── The three parties ──────────────────────────────────────────────────────

const SET_MENU = {
  id: "set-1",
  name: "ZZ TEST Floresta Set",
  items: [
    { id: "g-pizza-1", type: "choice_group", label: "Pizza 1", options: ["Margherita", "Hawaiian"] },
    { id: "g-pizza-2", type: "choice_group", label: "Pizza 2", options: ["Margherita", "Hawaiian"] },
    { id: "g-main", type: "choice_group", label: "Mains", options: ["Chicken Fried Rice", "Fish Fingers"] },
    { id: "g-sweet", type: "choice_group", label: "Sweets", options: ["Mini Pancakes"] },
    { id: "a-fries", type: "always_included", label: "French Fries", qty: 3 },
  ],
};

/** The invented party, everything filled. */
const mila: PaneRead = {
  id: MILA,
  title: "ZZ TEST Mila turns 6",
  eventType: "birthday",
  status: "confirmed",
  branchId: PARK,
  eventDate: "2026-12-12",
  startTime: "14:00",
  endTime: "17:00",
  childName: "ZZ TEST Mila",
  kidTurningAge: 6,
  numChildren: 12,
  numAdults: 10,
  bookingName: "ZZ TEST Family",
  whatsappPhoneRaw: "+66 00 000 0000",
  expectedExtraKids: 2,
  expectedExtraAdults: 3,
  socksArrangement: "guests",
  decoration: "20 blue and silver balloons",
  locationId: "loc-1",
  location: { name: "Party Room A" },
  branch: { name: "OTO Central Floresta", timezone: "Asia/Bangkok" },
  inboxConversationId: "conv-1",
  beoStepsDoneAt: "2026-12-01T00:00:00.000Z",
  specialRequests: "The family asks for a photo with the magician.",
  internalStaffNotes: "",
  partyHost: { assignedEmployeeId: "emp-a", assignedEmployeeName: "ZZ TEST Host A", backupEmployeeName: "ZZ TEST Host B" },
  kitchenPlan: {
    foodRequired: true,
    kitchenNotes: "Cut the grapes in half. No chilli in the kids' food.",
    setMenuEnabled: true,
    setMenuTemplate: SET_MENU,
    setMenuSelectionStatus: { isSubmitted: true, submittedAt: "2026-11-23T05:00:00.000Z" },
    cakeMode: "EXTERNAL",
    cakeTime: "16:00",
    cakeNotes: "Candles",
    cakeQuantity: 1,
    menus: {
      adultsMode: "own",
      adultsDiffer: true,
      kidsFoodTime: "14:45",
      adultsFoodTime: "15:30",
      kids: [
        { id: "k1", itemName: "Margherita", quantity: 1, notes: "(Pizza 1)", source: "set_menu", groupId: "g-pizza-1", price: 0 },
        { id: "k2", itemName: "Margherita", quantity: 1, notes: "(Pizza 2)", source: "set_menu", groupId: "g-pizza-2", price: 0 },
        { id: "k3", itemName: "Chicken Fried Rice", quantity: 3, notes: "(Mains)", source: "set_menu", groupId: "g-main", price: 0 },
        { id: "k4", itemName: "French Fries", quantity: 3, notes: "", source: "set_menu", groupId: "a-fries", price: 0 },
        { id: "k5", itemName: "Sweet Potato Fries", quantity: 2, notes: "No salt", source: "extra", price: 0 },
      ],
      adults: [
        { id: "a1", itemName: "Pad Thai", quantity: 4, notes: "", source: "extra", price: 180, productCode: "FB-PADTHAI" },
        { id: "a2", itemName: "Spring Rolls", quantity: 2, notes: "", source: "extra", price: 120, serviceTime: "16:00" },
        { id: "a3", itemName: "Fruit Platter", quantity: 1, notes: "", source: "extra", price: 230 },
      ],
    },
  },
  barPlan: { serviceTime: "14:30", items: [{ id: "d1", itemName: "Lemonade", quantity: 6, source: "set_menu" }, { id: "d2", itemName: "Orange Juice", quantity: 4, source: "set_menu" }] },
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A", responsibleId: "emp-a", responsibleType: "employee", simplifiedTasks: [{ id: "t1", itemLabel: "Balloon arch" }, { id: "t2", itemLabel: "Table cloths" }] } },
  packageSnapshot: {
    packageName: "ZZ TEST Gold Birthday",
    kidsIncluded: 12,
    adultsIncluded: 4,
    includedSummary: "play, programme, cake",
    slipsTime: "11:00:00",
    items: [
      { label: "Play area", included: true, billable: true, qty: 1, unitPrice: 0 },
      { label: "ZZ TEST Balloon bundle", included: false, billable: true, qty: 2, unitPrice: 15_000 },
      { label: "ZZ TEST Not taken", included: false, billable: true, qty: 0, unitPrice: 50_000 },
    ],
  },
  partyDetails: { items: [{ id: "r1", description: "Photo frame", notes: "" }] },
  oneDeposit: { amountThb: 3000, date: "2026-11-23" },
  entertainmentSelections: [{ id: "sel-1", name: "ZZ TEST Bubble Show", price: 150_000, billable: true }],
  lineItems: [],
  suppressedTimelineSources: ["setup_task::1"],
  allergy: beoAllergyOf({ allergiesNotes: "One child is allergic to peanuts.\nNo nuts at the kids' table." }),
};

/** A party made since the release, nothing filled (its steps not finished: `beoStepsDoneAt` empty). */
const bare: PaneRead = {
  id: BARE,
  title: "ZZ TEST Bare party",
  eventType: "birthday",
  branchId: PARK,
  eventDate: "2026-12-20",
  startTime: "10:00",
  endTime: null,
  childName: null,
  kidTurningAge: null,
  numChildren: null,
  numAdults: null,
  bookingName: null,
  branch: { name: "OTO Central Floresta", timezone: "Asia/Bangkok" },
  inboxConversationId: null,
  beoStepsDoneAt: null,
  partyHost: null,
  kitchenPlan: null,
  barPlan: null,
  setupPlan: null,
  packageSnapshot: null,
  partyDetails: null,
  oneDeposit: { amountThb: 0, date: null },
  allergy: beoAllergyOf({}),
};

/** A party stored the old way: before the adults' mode, the record and the one allergy box. */
const older: PaneRead = {
  id: OLD,
  title: "ZZ TEST Older party",
  eventType: "birthday",
  branchId: PARK,
  eventDate: "2026-12-05",
  startTime: "13:00",
  endTime: "16:00",
  childName: "ZZ TEST Noa",
  kidTurningAge: 5,
  numChildren: 10,
  numAdults: 4,
  bookingName: null,
  parentName: "ZZ TEST Parent",
  locationText: "Party Room B",
  branch: { name: "OTO Central Floresta", timezone: "Asia/Bangkok" },
  beoStepsDoneAt: "2026-12-02T00:00:00.000Z",
  activities: "Magic show 15:00\nFace painting",
  cakeNotes: "Chocolate, from the family",
  specialRequests: "Allergy: sesame\nBalloons in blue",
  partyHost: { assignedRoleId: "role-host", assignedRoleName: "Party hosts" },
  kitchenPlan: {
    foodRequired: true,
    menus: null,
    simplifiedMenus: {
      kids: [{ id: "o1", itemName: "Mini Waffles", quantity: 10, source: "set_menu", groupId: "g-sweet" }],
      adults: [{ id: "o2", itemName: "Green Curry", quantity: 4, source: "extra" }],
    },
    cakeMode: "INTERNAL",
    cakeQuantity: 2,
    cakeTime: null,
    setMenuEnabled: false,
  },
  setupPlan: { setupRequired: true, setupResponsibleRoleId: "role-floor", setupTasks: [] },
  packageSnapshot: { packageName: "ZZ TEST Weekend Birthday", kidsIncluded: 10, adultsIncluded: 4, items: [] },
  partyDetails: { packageName: "ZZ TEST POS name", notes: "Bring the high chair", items: [] },
  oneDeposit: { amountThb: 2000, date: "2026-11-20" },
  lineItems: [
    { id: "li1", name: "Birthday package", qty: 1, unitPriceIncVat: 16900, isIncluded: false },
    { id: "li2", name: "Cake", qty: 1, unitPriceIncVat: 0, isIncluded: true },
  ],
  allergy: beoAllergyOf({ dietaryNotes: "No pork", specialRequests: "Allergy: sesame\nBalloons in blue" }),
};

const readsOf = (beo: PaneRead, over: Partial<RecordReads> = {}): RecordReads => ({ beo, now: NOW, ...over });
const ok = (billing: unknown, readAt = "2026-12-02T08:42:00.000Z"): TillBillingReading => ({ status: "ok", billing: billing as never, readAt });
const request = (over: Partial<PartyDepositRequest>): PartyDepositRequest => ({
  id: "req-1", eventId: MILA, conversationId: "conv-1", amountSatang: 300_000, currency: "THB", state: "paid", paymentLink: null, linkExpiresAt: null,
  invoiceNo: "ZZ1094", requestedAt: "2026-11-22T05:00:00.000Z", remindedAt: null, handedOverAt: null, paidAt: "2026-11-23T05:00:00.000Z", closedAt: null,
  closeReason: null, depositBeforeSatang: 0, depositAfterSatang: 300_000, writeBack: null, ...over,
});
const depositReading = (current: PartyDepositRequest | null, history: PartyDepositRequest[] = [], hasConversation = true): PartyDepositReading => ({
  status: "ok",
  readAt: "2026-12-02T08:42:00.000Z",
  answer: { eventId: MILA, hasConversation, current, history },
});
const words = (rows: readonly ReadRow[]) => rows.map((r) => [r.label, r.value, r.extra ?? null, r.sub ?? null, r.attention]);

// ─── Event ───────────────────────────────────────────────────────────────────

check("Event, a full party: when, where, guests beyond the package, the package and what it includes, the add-ons bought, hosts, contact, on arrival", () => {
  const pane = eventPaneOf(mila, attentionOf(readsOf(mila)));
  assert.deepEqual(words(pane.facts), [
    ["Birthday child", "ZZ TEST Mila, turns 6", null, null, false],
    ["When", "Sat 12 Dec 2026, 14:00–17:00 (3 h)", null, null, false],
    ["Where", "Party Room A, OTO Central Floresta", null, null, false],
    ["Guests", "12 kids, 10 adults", "6 adults beyond the package", null, false],
    ["Package", "ZZ TEST Gold Birthday · 12 kids + 4 adults included", null, "Included: play, programme, cake", false],
    ["Add-ons and extras", "ZZ TEST Balloon bundle × 2 · ฿150 each", null, "Charged at the POS at these prices", false],
  ]);
  assert.deepEqual(words(pane.people), [
    ["Birthday hosts", "ZZ TEST Host A", null, null, false],
    ["Program hosts", "ZZ TEST Host B", null, null, false],
    ["Activity hosts", "Not set", null, null, false],
    ["Family contact", "ZZ TEST Family · +66 00 000 0000", null, null, false],
    ["On arrival at the POS", "+2 children · +3 adults expected · socks: Guests Pay Individually", null, "Printed, not sent to the POS", false],
  ]);
  assert.deepEqual(pane.older, []);
});

check("Event, an empty party: 'Not set' in muted and the attention dot after each required value; no package, no add-ons", () => {
  const pane = eventPaneOf(bare, attentionOf(readsOf(bare)));
  const byId = Object.fromEntries([...pane.facts, ...pane.people].map((r) => [r.id, r]));
  assert.deepEqual([byId.child!.value, byId.child!.empty, byId.child!.attention], ["Not set", true, true]);
  assert.deepEqual([byId.when!.value, byId.when!.attention], ["Sun 20 Dec 2026, 10:00", false], "a start and no end is a time, not 'not set'");
  assert.deepEqual([byId.where!.value, byId.where!.attention, byId.where!.sub], ["Not set", true, "OTO Central Floresta"]);
  assert.deepEqual([byId.guests!.value, byId.guests!.attention], ["Not set", true]);
  assert.deepEqual([byId.package!.value, byId.addons!.value], ["No package", "None"]);
  assert.deepEqual([byId.host!.value, byId.host!.attention, byId.host2!.attention], ["Not set", true, false]);
  assert.deepEqual([byId.contact!.value, byId.contact!.attention], ["Not set", true]);
  assert.deepEqual([byId.arrival!.value, byId.arrival!.sub], ["Nothing expected", null]);
});

check("Event, an older party: the parent's name for the contact, a role as host, the room typed by hand, its POS name under 'From older boxes'", () => {
  const pane = eventPaneOf(older, attentionOf(readsOf(older)));
  const byId = Object.fromEntries([...pane.facts, ...pane.people].map((r) => [r.id, r]));
  assert.equal(byId.where!.value, "Party Room B, OTO Central Floresta");
  assert.equal(byId.host!.value, "Party hosts (a role)");
  assert.equal(byId.contact!.value, "ZZ TEST Parent");
  assert.equal(byId.contact!.attention, true, "the booking name itself is still not set (the marker's rule)");
  assert.equal(byId.addons!.value, "None in this package");
  assert.deepEqual(words(pane.older), [["POS name", "ZZ TEST POS name", null, "Still printed", false]]);
});

// ─── 4.6: the allergy line ──────────────────────────────────────────────────

check("the allergy line: none recorded reads amber 'No allergy recorded. Ask the family.' (SCRUM-1116); recorded reads red 'Allergy · …' line by line; never 'all clear'", () => {
  assert.deepEqual(allergyLineOf(beoAllergyOf({})), { state: "none_recorded", lines: [NO_ALLERGY_RECORDED], alsoFrom: null, tone: "amber" });
  assert.deepEqual(allergyLineOf(null), { state: "none_recorded", lines: [NO_ALLERGY_RECORDED], alsoFrom: null, tone: "amber" }, "an answer with no allergy is none recorded");
  assert.deepEqual(allergyLineOf(mila.allergy), { state: "recorded", lines: ["Allergy · One child is allergic to peanuts.", "No nuts at the kids' table."], alsoFrom: null, tone: "red" });
  for (const a of [beoAllergyOf({}), mila.allergy, older.allergy]) assert.doesNotMatch(JSON.stringify(allergyLineOf(a)), /all clear|no allerg(y|ies)$/i);
});

check("the allergy line, several sources: every line once, and where else it was read from until story K moves it into the box", () => {
  assert.deepEqual(allergyLineOf(older.allergy), {
    state: "recorded",
    lines: ["Allergy · No pork", "sesame"],
    alsoFrom: "Also read from the Day-of view's Dietary Notes and Requests and notes for the team",
    tone: "red",
  });
  const three = beoAllergyOf({ allergiesNotes: "Peanuts", dietaryNotes: "peanuts\nNo pork", specialRequests: "Allergy: Peanuts" });
  assert.deepEqual(allergyLineOf(three).lines, ["Allergy · Peanuts", "No pork"], "the same allergy written in two places reads once");
});

// ─── Food & Drinks ──────────────────────────────────────────────────────────

check("Food & Drinks, a full party: slips, the kids' set menu with a choice made twice read once and no slot labels, Always included, an extra the POS does not charge", () => {
  const pane = foodPaneOf(mila, attentionOf(readsOf(mila)), NOW);
  assert.equal(pane.slips, "Kitchen slips print at 11:00");
  assert.equal(pane.allergy.state, "recorded");
  assert.equal(pane.allergyAttention, false);
  assert.deepEqual([pane.kids.title, pane.kids.served, pane.kids.setMenu], ["Kids' set menu", "14:45", "Set menu: ZZ TEST Floresta Set · the family's choices are in, 23 Nov"]);
  assert.deepEqual(pane.kids.rows.map((d) => [d.name, d.note, d.count, d.notCharged]), [
    ["Margherita", null, "× 2", false],
    ["Chicken Fried Rice", null, "× 3", false],
    ["Sweet Potato Fries", "extra · No salt", "× 2", true],
  ]);
  assert.deepEqual(pane.kids.included.map((d) => [d.name, d.count]), [["French Fries", "× 3"]]);
  assert.deepEqual(pane.kids.open, [{ key: "choice:Sweets", words: "Sweets: not chosen yet" }], "the group with no choice made, in its words");
  assert.equal(pane.kitchenNotes, "Cut the grapes in half. No chilli in the kids' food.");
});

check("Food & Drinks, a full party: the adults' own menu (no 'extra' on its dishes, as the boards draw it), a dish at its own time, the preorder line priced at the POS (no money here); bar, setup, cake", () => {
  const pane = foodPaneOf(mila, attentionOf(readsOf(mila)), NOW);
  assert.deepEqual([pane.adults.mode, pane.adults.served, pane.adults.line, pane.adults.attention], ["own", "15:30", null, false]);
  // The adults' own menu is its own list (D6): every dish on it is the adults' preorder, so none is
  // marked "extra" (boards/C-*: `kind !== "adults"`); the kids' list and the bar keep the mark.
  assert.deepEqual(pane.adults.rows.map((d) => [d.name, d.note, d.count, d.notCharged]), [
    ["Pad Thai", null, "× 4", false],
    ["Spring Rolls", "at 16:00", "× 2", false],
    ["Fruit Platter", null, "× 1", false],
  ]);
  assert.equal(pane.adults.preorder, "Adults' preorder · 3 dishes, 7 portions · priced at the POS");
  assert.doesNotMatch(pane.adults.preorder!, /฿/, "no figure of the app's own (the POS's total comes with story H4)");
  assert.deepEqual([pane.bar.shown, pane.bar.served, pane.bar.rows.map((d) => `${d.name} ${d.count}`)], [true, "14:30", ["Lemonade × 6", "Orange Juice × 4"]]);
  assert.deepEqual([pane.setup.required, pane.setup.readyBy], [true, "13:30"]);
  assert.deepEqual(words(pane.setup.rows), [
    ["Who sets up", "ZZ TEST Host A", null, null, false],
    ["Decoration", "20 blue and silver balloons", null, null, false],
    ["Tasks", "Balloon arch, Table cloths", null, null, false],
  ]);
  assert.deepEqual(pane.cake, { at: "16:00", line: "Own cake · Candles", empty: false });
  assert.equal(attentionOf(readsOf(mila)).some((i) => i.key === "setupResponsible"), false, "who sets up, from the editor's own field, is no mark");
});

check("SCRUM-1097 (E4, D7): the adults' preorder carries the POS's own total once the POS answers it; with no figure it is priced at the POS, never ฿0 of the app's own", () => {
  const priced = (adultsPreorder: unknown) => ok({ ...quoteAnswer(MILA), adultsPreorder });
  // The record's own count of the adults' dishes; the money is the POS's, added up by the POS.
  const pane = foodPaneOf(mila, attentionOf(readsOf(mila)), NOW, priced({ lines: 3, portions: 7, totalSatang: 119_000 }));
  assert.equal(pane.adults.preorder, "Adults' preorder · 3 dishes, 7 portions · ฿1,190 (POS prices)");
  // The POS charges the dishes it prices at ฿0: said as the POS says it.
  assert.equal(foodPaneOf(mila, [], NOW, priced({ lines: 1, portions: 2, totalSatang: 0 })).adults.preorder, "Adults' preorder · 3 dishes, 7 portions · ฿0 (POS prices)");
  // No figure from the POS: none charged for the adults (null), a platform from before (absent), the POS away, no read yet.
  for (const till of [priced(null), ok(quoteAnswer(MILA)), { status: "not_reachable", message: "POS not reachable" } as TillBillingReading, null, undefined]) {
    assert.equal(foodPaneOf(mila, [], NOW, till).adults.preorder, "Adults' preorder · 3 dishes, 7 portions · priced at the POS");
  }
  // After settlement the sale's figure is the POS's answer as well.
  assert.equal(foodPaneOf(mila, [], NOW, ok({ ...saleAnswer(MILA), adultsPreorder: { lines: 3, portions: 7, totalSatang: 125_050 } })).adults.preorder, "Adults' preorder · 3 dishes, 7 portions · ฿1,250.50 (POS prices)");
  // Same as kids, none, not chosen: no preorder line, whatever the POS says.
  const same: PaneRead = { ...mila, kitchenPlan: { ...mila.kitchenPlan!, menus: { ...(mila.kitchenPlan!.menus as object), adults: [], adultsDiffer: false, adultsMode: "same" } } };
  assert.equal(foodPaneOf(same, [], NOW, priced({ lines: 3, portions: 7, totalSatang: 119_000 })).adults.preorder, null);
});

check("SCRUM-1097 (D6): no adults' food says the POS and the print say so, now that the POS reads the mode (PART_ROUTES 14.7, point 10)", () => {
  const none: PaneRead = { ...mila, kitchenPlan: { ...mila.kitchenPlan!, menus: { ...(mila.kitchenPlan!.menus as object), adults: [], adultsDiffer: false, adultsMode: "none" } } };
  const pane = foodPaneOf(none, [], NOW);
  assert.deepEqual([pane.adults.mode, pane.adults.line, pane.adults.served, pane.adults.preorder], ["none", "No food for the adults. The POS and the print say so.", null, null]);
});

check("Food & Drinks, an empty party made since the release: no allergy (grey, with the dot), adults' food not chosen yet (with the dot), who sets up not set, no cake", () => {
  const pane = foodPaneOf(bare, attentionOf(readsOf(bare)), NOW);
  assert.equal(pane.slips, null);
  assert.deepEqual([pane.allergy.state, pane.allergy.lines, pane.allergyAttention], ["none_recorded", [NO_ALLERGY_RECORDED], true]);
  assert.deepEqual([pane.food, pane.kids.title, pane.kids.rows, pane.kids.open, pane.kids.included, pane.kitchenNotes], [true, "Kids' menu", [], [], [], null]);
  assert.deepEqual([pane.adults.mode, pane.adults.line, pane.adults.attention, pane.adults.preorder], ["unset", "Adults' food not chosen yet: own menu, same as kids, or none.", true, null]);
  assert.deepEqual([pane.bar.shown, pane.bar.rows], [true, []]);
  const who = pane.setup.rows.find((r) => r.id === "who")!;
  assert.deepEqual([who.value, who.empty, who.attention], ["Not set", true, true]);
  assert.deepEqual(pane.cake, { at: null, line: "No cake", empty: true });
});

check("Food & Drinks, a party stored the old way: the older food lists read, the adults' own list is 'own' (never 'not chosen'), Adult Waffles, an older setup plan's person", () => {
  const pane = foodPaneOf(older, attentionOf(readsOf(older)), NOW);
  assert.deepEqual(pane.kids.rows.map((d) => [d.name, d.count]), [["Adult Waffles", "× 10"]], "the package's waffles read 'Adult Waffles' on the BEO (D20)");
  assert.equal(pane.adults.mode, "own");
  assert.deepEqual(pane.adults.rows.map((d) => [d.name, d.notCharged]), [["Green Curry", true]], "a dish with neither a price nor a POS code is not charged, and says so");
  assert.equal(pane.allergy.alsoFrom, "Also read from the Day-of view's Dietary Notes and Requests and notes for the team");
  assert.equal(pane.setup.rows.find((r) => r.id === "who")!.value, "Named in the older setup plan");
  assert.equal(attentionOf(readsOf(older)).some((i) => i.key === "setupResponsible"), false);
  assert.deepEqual(pane.cake, { at: null, line: "Our cake × 2", empty: false });
  // The same older party with no adults' list and no mode: Same as kids, never "not chosen".
  const same = foodPaneOf({ ...older, kitchenPlan: { foodRequired: true, menus: { kids: [] } } }, [], NOW);
  assert.deepEqual([same.adults.mode, same.adults.line], ["same", "Adults eat the kids' menu. Nothing is copied into a second list."]);
});

check("Food & Drinks with no food for the party: says so, no kitchen slips; a bar with drinks still shows", () => {
  const party: PaneRead = { ...mila, kitchenPlan: { ...mila.kitchenPlan!, foodRequired: false } };
  const pane = foodPaneOf(party, attentionOf(readsOf(party)), NOW);
  assert.deepEqual([pane.food, pane.slips, pane.bar.shown], [false, "No food for this party · no kitchen slips", true]);
  assert.equal(attentionOf(readsOf(party)).some((i) => i.key.startsWith("choice:")), false);
});

// ─── Programme ──────────────────────────────────────────────────────────────

const ACTS: ActivityRead[] = [
  { id: "act-magic", customName: "Magician", startTime: "15:00", notes: "", outsideCompany: true },
  { id: "act-bubble", customName: "ZZ TEST Bubble Show", startTime: "15:45", notes: "Near the stage", outsideCompany: false },
  { id: "act-paint", customName: "Face painting", startTime: null, notes: "", outsideCompany: false },
];
/** SCRUM-1096 (D4): the one list as `GET …/beo/programme` answers it, built by the server's own builder. */
const listOf = (beo: PaneRead, acts: ActivityRead[], rows: BeoProgrammeSource["rows"] = [], stepWords: BeoProgrammeSource["stepWords"] = []): BeoProgramme =>
  buildBeoProgramme({
    startTime: beo.startTime,
    endTime: beo.endTime,
    suppressedSources: beo.suppressedTimelineSources ?? [],
    setupPlan: beo.setupPlan as never,
    kitchenPlan: beo.kitchenPlan as never,
    barPlan: beo.barPlan as never,
    activities: acts.map((a) => ({ id: a.id!, customName: a.customName ?? null, startTime: a.startTime ?? null, notes: a.notes ?? null, outsideCompany: !!a.outsideCompany, people: a.id === "act-bubble" ? ["ZZ TEST Host B"] : [] })),
    rows,
    stepWords,
    billedShows: (beo.entertainmentSelections ?? []).map((s, i) => ({ id: String(s.id ?? `sel-${i}`), name: String(s.name ?? ""), billable: s.billable !== false })),
  });

const quoteWithShow = () => {
  const quote = quoteAnswer(MILA);
  quote.quote.lines.push({ role: "entertainment", label: "ZZ TEST Bubble Show", quantity: 1, unitSatang: 150_000, totalSatang: 150_000 });
  return quote;
};

check("Programme, a full party (SCRUM-1096 D4, the one list): in time order; rows the BEO makes grey with their source; Party ends; an outside company's; a show on the POS bill with the POS's amount; an activity with no time last", () => {
  const read = programmeReadOf({ beo: mila, programme: listOf(mila, ACTS, [], [{ sourceKey: "guests_arrive", words: "photo zone, free play" }]), till: ok(quoteWithShow()) });
  assert.deepEqual(read.rows.map((r) => [r.time, r.name, r.made, r.who, r.mark]), [
    ["13:30", "Setup ready", true, null, null],
    ["14:00", "Guests arrive", true, null, null],
    ["14:30", "Drinks", true, null, null],
    ["14:45", "Kids' menu served", true, null, null],
    ["15:00", "Magician", false, "Outside company", "Not on the POS bill"],
    ["15:30", "Adults' menu served", true, null, null],
    ["15:45", "ZZ TEST Bubble Show", false, "ZZ TEST Host B", "On the POS bill ฿1,500"],
    ["16:00", "Adults' menu served", true, null, null],
    ["16:00", "Cake moment", true, null, null],
    ["17:00", "Party ends", true, null, null],
    [null, "Face painting", false, null, null],
  ]);
  const byKey = Object.fromEntries(read.rows.map((r) => [r.key, r]));
  // A dish's own serving time is keyed by its group or its line since SCRUM-1096 ("adults_food::line:<id>"), never by its time.
  const ownTime = read.rows.find((r) => r.key.startsWith("adults_food::"))!;
  assert.match(ownTime.key, /^adults_food::(grp|line):/);
  assert.equal(ownTime.time, "16:00");
  assert.deepEqual(
    ["setup_ready", "guests_arrive", "bar_service", "kids_food", "adults_food", ownTime.key, "cake", "party_end"].map((k) => byKey[k]!.source),
    ["Ready-by time, in Food & Drinks", "The party's start, in Event", "Bar time, in Food & Drinks", "Kids' menu time, in Food & Drinks", "Adults' menu time, in Food & Drinks", "A dish's own time, in Food & Drinks", "Cake time, in Food & Drinks", "The party's end, in Event"],
  );
  assert.equal(byKey.cake!.words, "Own cake: Candles", "what the BEO says of the cake");
  assert.equal(byKey.guests_arrive!.words, "photo zone, free play", "the words a manager put on a row the BEO makes (D23)");
  assert.equal(byKey["entertainment::act-bubble"]!.words, "Near the stage");
  assert.deepEqual([byKey["entertainment::act-magic"]!.outsideCompany, byKey["entertainment::act-magic"]!.onPosBill], [true, null], "an outside company's show is never on the POS bill");
  assert.equal(byKey["entertainment::act-paint"]!.attentionKey, "activity:act-paint", "the marker's key, so the dot sits on the row");
  assert.ok(attentionOf(readsOf(mila, { activities: ACTS })).some((i) => i.key === "activity:act-paint"));
  assert.equal(read.summary, "11 moments, 13:30 to 17:00 · in time order. Grey rows come from the BEO's own times.");
  assert.equal(read.hidden, 1, "the setup task staff hid from the print");
  assert.equal(read.olderActivities, null);
  // The setup tasks with no time stay in Food & Drinks; they are not moments of the programme.
  assert.equal(read.rows.some((r) => r.key.startsWith("setup_task::")), false);
});

check("Programme, one row per moment (D22): food and drinks at one minute are one row with every source named; the cake stays its own moment", () => {
  const sameMinute: PaneRead = { ...mila, barPlan: { ...mila.barPlan!, serviceTime: "14:45" } };
  const read = programmeReadOf({ beo: sameMinute, programme: listOf(sameMinute, []), till: null });
  assert.deepEqual(read.rows.filter((r) => r.time === "14:45").map((r) => [r.name, r.source]), [["Food and drinks: kids' menu, bar", "Kids' menu time and bar time, in Food & Drinks"]]);
  assert.deepEqual(read.rows.filter((r) => r.time === "16:00").map((r) => r.name), ["Adults' menu served", "Cake moment"]);
});

check("Programme: a show on the POS bill says so without a figure when the POS does not name the line (never one of the app's own)", () => {
  const read = programmeReadOf({ beo: mila, programme: listOf(mila, ACTS), till: { status: "not_reachable", message: "ZZ TEST: the POS is off" } });
  const bubble = read.rows.find((r) => r.key === "entertainment::act-bubble")!;
  assert.deepEqual([bubble.onPosBill, bubble.mark], [{ amount: null }, "On the POS bill"]);
  assert.doesNotMatch(JSON.stringify(read), /฿/);
  // A show billed before shows became activities: still on the POS bill, a row of its own with no time.
  const alone = programmeReadOf({ beo: mila, programme: listOf(mila, []), till: ok(quoteWithShow()) });
  assert.deepEqual(alone.rows.filter((r) => r.key.startsWith("show:")).map((r) => [r.time, r.name, r.mark]), [[null, "ZZ TEST Bubble Show", "On the POS bill ฿1,500"]]);
});

check("Programme, an older party and an empty one: a row typed on the timeline as it is, marked when it looks like a repeat (D24); the older Activities box; one moment at its time; nothing yet", () => {
  const read = programmeReadOf({ beo: older, programme: listOf(older, [], [{ id: "row-1", label: "Magic show", offsetFromStartMinutes: 150, isSystemGenerated: false, sortOrder: 1 }]), till: null });
  assert.deepEqual(read.rows.map((r) => [r.time, r.name, r.made, r.source, r.mark]), [
    ["13:00", "Guests arrive", true, "The party's start, in Event", null],
    ["15:30", "Magic show", false, "Typed on the timeline", null],
    ["16:00", "Party ends", true, "The party's end, in Event", null],
  ]);
  assert.equal(read.olderActivities, "Magic show 15:00\nFace painting");
  const repeat = programmeReadOf({ beo: mila, programme: listOf(mila, [], [{ id: "row-2", label: "Birthday cake", offsetFromStartMinutes: 120, isSystemGenerated: false, sortOrder: 1 }]), till: null });
  assert.deepEqual(repeat.rows.filter((r) => r.key === "row:row-2").map((r) => [r.time, r.mark]), [["16:00", "Looks like a repeat of \"Cake moment\""]]);
  assert.equal(programmeReadOf({ beo: bare, programme: listOf(bare, []), till: null }).summary, "1 moment, at 10:00 · in time order. Grey rows come from the BEO's own times.");
  assert.deepEqual(programmeReadOf({ beo: bare, programme: null, till: null }), { rows: [], summary: "Nothing in the programme yet.", hidden: 0, olderActivities: null });
  assert.equal(madeRowSourceOf("party_end"), "The party's end, in Event", "story D's Party ends row has its words");
  assert.equal(madeRowSourceOf("row:abc"), null);
});

// ─── Notes ───────────────────────────────────────────────────────────────────

check("Notes: the three boxes with who reads each; 'None' and 'Not written yet' in muted; an older party's POS notes and cake notes under 'From older boxes'", () => {
  assert.deepEqual(words(notesPaneOf(mila).rows), [
    ["Requests and notes for the team", "The family asks for a photo with the magician.", null, "Printed on the Staff BEO", false],
    ["Reminders (not billed)", "Photo frame", null, "For the team. Nothing here goes on the POS bill", false],
    ["Final message to the family", "Not written yet", null, "Not printed", false],
  ]);
  assert.deepEqual(notesPaneOf(mila).older, []);
  assert.deepEqual(notesPaneOf(bare).rows.map((r) => [r.value, r.empty]), [["None", true], ["None", true], ["Not written yet", true]]);
  assert.deepEqual(words(notesPaneOf(older).older), [
    ["POS notes", "Bring the high chair", null, "Still printed", false],
    ["Cake notes", "Chocolate, from the family", null, null, false],
  ]);
});

// ─── Money ───────────────────────────────────────────────────────────────────

const cellsOf = (beo: PaneRead, till: TillBillingReading | null, deposit: PartyDepositReading | null = null) => {
  const cells = summaryOf(readsOf(beo, { till, deposit }));
  return { deposit: cells.find((c) => c.id === "deposit")!, still: cells.find((c) => c.id === "still")! };
};

check("Money, a quote: the Deposit and Still to pay rows are the summary bar's two cells; the POS's breakdown line by line; the Quote PDF", () => {
  const till = ok(quoteAnswer(MILA));
  const pane = moneyPaneOf(mila, till, null, NOW);
  const cells = cellsOf(mila, till);
  assert.deepEqual(pane.rows.map((r) => [r.label, r.words, r.amount]), [
    ["Deposit", "Paid 23 Nov, recorded in the BEO", "฿3,000"],
    ["Still to pay", "POS figure at 15:42", "฿14,025"],
  ]);
  assert.equal(cells.deposit.value, `${pane.rows[0].amount} paid`, "the deposit row is the cell's figure");
  assert.equal(cells.still.value, pane.rows[1].amount, "the still-to-pay row is the cell's figure");
  assert.deepEqual(pane.breakdown!.map((r) => [r.label, r.amount, r.strong, r.rule]), [
    ["ZZ TEST Floresta Birthday", "฿16,900", false, false],
    ["Kids' table reserved for 3 hours", "Included", false, false],
    ["Ice-cream cake with candles", "Included", false, false],
    ["Children (in the package) × 10", "Included", false, false],
    ["Adults (in the package) × 4", "Included", false, false],
    ["Regular Socks (free) × 10", "Included", false, false],
    ["ZZ TEST bubble tea", "฿125", false, false],
    ["On the POS bill", "฿17,025", true, true],
    ["Deposit, paid 23 Nov", "−฿3,000", false, false],
    ["Still to pay", "฿14,025", true, true],
  ]);
  assert.deepEqual([pane.quotePdf, pane.receipt, pane.additional, pane.problem], [true, null, [], null]);
  // Paid through the chat: the words say so, the figure is the same.
  const paid = moneyPaneOf(mila, till, depositReading(request({})), NOW);
  assert.deepEqual(paid.rows[0], { id: "deposit", label: "Deposit", words: "Paid 23 Nov by payment link in the chat", amount: "฿3,000", tone: "green", state: null });
  assert.equal(paid.paidByLinkSatang, 300_000);
  assert.equal(paid.askLabel, "Ask for another payment by link", "D33: a second payment by link once the deposit is paid");
});

check("Money, a settled sale with an additional bill open: Still to pay is the sale's outstanding plus the open bill, as the cell says; the receipt, the payments, the bill apart", () => {
  const sale = saleAnswer(MILA) as ReturnType<typeof saleAnswer> & { additionalBills?: unknown[] };
  sale.additionalBills = [{
    id: "ab-1", eventId: MILA, mainSettlementId: "0197a000-0000-7000-8000-000000000823", state: "open", totalSatang: 42_000, paidSatang: 0, outstandingSatang: 42_000,
    createdAt: "2026-11-18T10:00:00.000Z", paidAt: null, charges: [{ id: "c1", items: [{ name: "ZZ TEST Juice", qty: 2, lineTotalSatang: 42_000 }], totalSatang: 42_000 }], payments: [],
  }];
  const till = ok(sale);
  const pane = moneyPaneOf(mila, till, null, NOW);
  const cells = cellsOf(mila, till);
  assert.deepEqual(pane.rows[1], { id: "still", label: "Still to pay", words: "Additional bill open · POS figure at 15:42", amount: "฿420", tone: "amber", state: null });
  assert.equal(cells.still.value, pane.rows[1].amount);
  assert.equal(cells.deposit.value, `${pane.rows[0].amount} paid`);
  assert.equal(pane.receipt, "Settled at the POS · receipt T1-000822 · ZZ TEST Till 1 · 18 Nov, 16:05");
  assert.deepEqual(pane.breakdown!.slice(-4).map((r) => [r.label, r.note, r.amount]), [
    ["On the POS bill", null, "฿17,025"],
    ["Deposit paid in advance", "deposit", "−฿3,000"],
    ["Cash", null, "−฿14,025"],
    ["Still to pay on the main bill", "POS figure at 15:42", "฿0"],
  ]);
  assert.deepEqual(pane.additional, [{ id: "ab-1", title: "Additional bill 1", state: "open", items: "ZZ TEST Juice × 2", amount: "฿420", words: "Open · ฿420 left to pay", chipTone: "amber" }]);
  assert.equal(pane.quotePdf, false);
  // Settled with nothing left: "Paid", in the row and the cell alike.
  const settled = moneyPaneOf(mila, ok(saleAnswer(MILA)), null, NOW);
  assert.deepEqual([settled.rows[1].amount, cellsOf(mila, ok(saleAnswer(MILA))).still.value], ["Paid", "Paid"]);
});

check("Money, a quote whose deposit is more than the bill: Still to pay is ฿0, as the POS's party page shows it, in the row, the cell and the breakdown; never a figure below nothing", () => {
  const answer = quoteAnswer(MILA);
  // A ฿20,000 deposit on a ฿17,025 bill: the POS's quote answers a balance of -฿2,975.
  const quote = { ...answer.quote, depositSatang: 2_000_000, balanceSatang: answer.quote.totalSatang - 2_000_000 };
  const till = ok({ ...answer, quote });
  const pane = moneyPaneOf(mila, till, null, NOW);
  const cells = cellsOf(mila, till);
  assert.deepEqual([pane.rows[0].amount, cells.deposit.value], ["฿20,000", "฿20,000 paid"], "the deposit is the POS's figure");
  assert.deepEqual([pane.rows[1].amount, cells.still.value], ["฿0", "฿0"], "the POS's party page shows Outstanding ฿0 (apps/pos partyBillShown clamps it)");
  assert.equal(pane.breakdown!.at(-1)!.amount, "฿0");
  assert.doesNotMatch(JSON.stringify([pane.rows, cells, pane.breakdown]), /-฿/);
});

check("Money with no figures from the POS: the words say why, in the rows and the cells alike, never ฿0", () => {
  const cases: [TillBillingReading | null, string][] = [
    [null, "Reading the POS…"],
    [{ status: "not_reachable", message: "ZZ TEST: the POS did not answer" }, "POS not reachable"],
    [ok({ ...quoteAnswer(MILA), state: "no_quote", quote: null, noQuote: { code: "PARTY_NO_PACKAGE", message: "ZZ TEST: no package" } }), "No quote from the POS"],
    [{ status: "not_a_party", message: "ZZ TEST: a camp is not settled at the POS" }, "Not settled at the POS"],
  ];
  // SCRUM-1167: a party that holds no deposit; one that holds a deposit shows it when the platform answered with
  // no figures (beo-typed-deposit.check.ts). Not reached, or still reading: the party holding one reads the same.
  const noDeposit: PaneRead = { ...mila, oneDeposit: null };
  for (const [till, said] of cases) {
    const pane = moneyPaneOf(till === null || till.status === "not_reachable" ? mila : noDeposit, till, null, NOW);
    assert.deepEqual(pane.rows.map((r) => [r.words, r.amount]), [[said, null], [said, null]], said);
    assert.equal(cellsOf(mila, till).still.value, said, `the cell says the same: ${said}`);
    assert.equal(pane.breakdown, null);
    assert.doesNotMatch(JSON.stringify(pane.rows), /฿0/);
  }
});

check("Money: the payment link's state in today's words; an open one is resendable; a party with no chat says so; a reading that failed says the POS is not reachable", () => {
  const open = moneyPaneOf(mila, ok(quoteAnswer(MILA)), depositReading(request({ state: "requested", paidAt: null, linkExpiresAt: "2026-12-05T05:00:00.000Z", requestLineStatus: "sent" })), NOW);
  assert.deepEqual([open.link!.open, open.link!.headline, open.link!.tone], [true, "Deposit requested · ฿3,000", "open"]);
  assert.equal(open.paidByLinkSatang, 0, "nothing paid by link yet");
  assert.equal(moneyPaneOf(mila, ok(quoteAnswer(MILA)), depositReading(null, [], false), NOW).noChat, true);
  const unread = moneyPaneOf(mila, ok(quoteAnswer(MILA)), { status: "not_reachable", message: "ZZ TEST: no answer" }, NOW);
  assert.deepEqual([unread.link, unread.linkProblem, unread.paidByLinkSatang], [null, { headline: "POS not reachable", detail: "ZZ TEST: no answer" }, null]);
  assert.equal(moneyPaneOf(bare, ok({ ...quoteAnswer(BARE), quote: { ...quoteAnswer(BARE).quote, depositSatang: 0 } }), null, NOW).askLabel, "Ask for the deposit by link");
});

check("Money, a party stored the old way: its own invoice rows read-only, 'not the bill', with no total; a party with none shows none", () => {
  const pane = moneyPaneOf(older, ok(quoteAnswer(OLD)), null, NOW);
  assert.deepEqual(pane.olderRows.map((r) => [r.name, r.count, r.price]), [["Birthday package", "× 1", "฿16,900 each"], ["Cake", "× 1", "included"]]);
  assert.deepEqual(moneyPaneOf(mila, ok(quoteAnswer(MILA)), null, NOW).olderRows, []);
});

check("H5: a deposit typed before (R4) still reads, marked 'recorded in the BEO', and still counts in Still to pay exactly as before; beside a POS deposit each names its share", () => {
  // The typed deposit is the party's one deposit; the POS reads it as paid in advance.
  const till = ok(quoteAnswer(MILA));
  const typed = moneyPaneOf(mila, till, depositReading(null), NOW);
  assert.deepEqual(typed.rows.map((r) => [r.label, r.words, r.amount, r.tone]), [
    ["Deposit", "Paid 23 Nov, recorded in the BEO", "฿3,000", "green"],
    ["Still to pay", "POS figure at 15:42", "฿14,025", "amber"],
  ]);
  assert.deepEqual(typed.breakdown!.slice(-2).map((r) => [r.label, r.amount]), [["Deposit, paid 23 Nov", "−฿3,000"], ["Still to pay", "฿14,025"]]);
  // ฿1,000 more taken at the POS since: the POS counts both, and each is named with its amount; nothing is lost.
  const answer = quoteAnswer(MILA);
  const withPos = ok({ ...answer, quote: { ...answer.quote, depositSatang: 400_000, balanceSatang: 1_302_500 } });
  const reading: PartyDepositReading = {
    status: "ok",
    readAt: "2026-12-02T08:42:00.000Z",
    answer: {
      eventId: MILA,
      hasConversation: true,
      current: null,
      history: [],
      posDeposits: [{ id: "zz-pos-1", amountSatang: 100_000, methodCode: "cash", kind: "cash", takenAt: "2026-12-02T08:00:00.000Z", businessDate: "2026-12-02", writeBack: null }],
    },
  };
  const both = moneyPaneOf(mila, withPos, reading, NOW);
  assert.deepEqual(both.rows.map((r) => [r.words, r.amount]), [
    ["Paid 23 Nov: ฿1,000 at the POS, ฿3,000 recorded in the BEO", "฿4,000"],
    ["POS figure at 15:42", "฿13,025"],
  ]);
  assert.equal(both.paidAtPosSatang, 100_000);
});

check("SCRUM-1137, OFF: the managers' typed deposit (R4) where the POS takes none: whole baht and its day; raised freely; never lowered below what was paid by link and at the POS together, nor lowered while that cannot be read", () => {
  const base = { day: "2026-12-02", storedBaht: 3000, paidByLinkSatang: 300_000 };
  assert.equal(typedDepositProblem({ ...base, amountBaht: 5000 }), null, "a cash deposit on top of the link's: the whole deposit raised");
  assert.equal(typedDepositProblem({ ...base, amountBaht: 3000 }), null, "the same figure, its day changed");
  assert.equal(typedDepositProblem({ ...base, amountBaht: 2000 }), "฿3,000 was paid by payment link, so the deposit cannot be lower than that.");
  assert.equal(typedDepositProblem({ ...base, amountBaht: 2000, paidByLinkSatang: null }), "The deposit cannot be lowered now: the POS could not be asked what was paid by payment link. Try again in a moment.");
  assert.equal(typedDepositProblem({ ...base, amountBaht: 2000, paidByLinkSatang: 0 }), null, "a typed figure corrected down, nothing paid by link");
  assert.equal(typedDepositProblem({ ...base, amountBaht: null }), "Type the deposit paid, in baht.");
  assert.equal(typedDepositProblem({ ...base, amountBaht: 12.5 }), "The deposit is whole baht, 0 or more.");
  assert.equal(typedDepositProblem({ ...base, amountBaht: Number.NaN }), "The deposit is whole baht, 0 or more.");
  assert.equal(typedDepositProblem({ ...base, amountBaht: 4000, day: "" }), "Choose the day it was paid.");
  // SCRUM-1100 (H1): a deposit taken at the POS counts with the link's.
  assert.equal(typedDepositProblem({ ...base, storedBaht: 4000, paidByLinkSatang: 0, paidAtPosSatang: 200_000, amountBaht: 1500 }), "฿2,000 was paid at the POS, so the deposit cannot be lower than that.");
  assert.equal(typedDepositProblem({ ...base, storedBaht: 4000, paidAtPosSatang: 50_000, amountBaht: 3200 }), "฿3,500 was paid by payment link and at the POS, so the deposit cannot be lower than that.");
  assert.equal(typedDepositProblem({ ...base, storedBaht: 4000, paidAtPosSatang: 50_000, amountBaht: 3500 }), null, "down to both together");
  // The link's floor as the server reads it: a park the POS is not linked to, a deployment without it or an event the
  // POS never settles has taken no link payment, so a typed deposit there is lowered or cleared; only a POS that did not
  // answer (or a read not back yet) leaves it unknown.
  for (const status of ["not_linked", "unconfigured", "not_a_party"] as const) {
    const floor = linkFloorSatangOf({ status, message: "ZZ TEST" }, null);
    assert.equal(floor, 0, status);
    assert.equal(typedDepositProblem({ ...base, paidByLinkSatang: floor, amountBaht: 0 }), null, `${status}: cleared`);
  }
  assert.equal(linkFloorSatangOf({ status: "not_reachable", message: "ZZ TEST" }, null), null);
  assert.equal(linkFloorSatangOf(null, null), null);
  assert.equal(linkFloorSatangOf(undefined, null), null);
  assert.equal(linkFloorSatangOf(null, 300_000), 300_000, "what the POS answered was paid by link stands");
});

// ─── Family links ────────────────────────────────────────────────────────────

check("SCRUM-1127: an expired, failed or cancelled link tells the person to press the record's own button, by the one name the button shows (before a deposit is paid and once one is); the older editor keeps its own", () => {
  const unpaid = ok({ ...quoteAnswer(MILA), quote: { ...quoteAnswer(MILA).quote, depositSatang: 0 } });
  const closed = (over: Partial<PartyDepositRequest>) => request({ paidAt: null, depositAfterSatang: null, ...over });
  const expired = moneyPaneOf({ ...mila, oneDeposit: null }, unpaid, depositReading(closed({ state: "expired" })), NOW);
  assert.equal(expired.askLabel, RECORD_ASK_DEPOSIT_BUTTON);
  assert.equal(expired.link!.detail, `The payment link ran out unpaid. Press “${RECORD_ASK_DEPOSIT_BUTTON}” to send a fresh one.`);
  const refused = moneyPaneOf({ ...mila, oneDeposit: null }, unpaid, depositReading(closed({ state: "cancelled", closeReason: "gateway_refused" })), NOW);
  assert.equal(refused.link!.detail, `The payment page could not be opened, so nothing was sent to the family. Press “${RECORD_ASK_DEPOSIT_BUTTON}” to try again.`);
  const cancelled = moneyPaneOf({ ...mila, oneDeposit: null }, unpaid, depositReading(closed({ state: "cancelled", closeReason: "cancelled" })), NOW);
  assert.equal(cancelled.link!.detail, `Withdrawn from the BEO. Press “${RECORD_ASK_DEPOSIT_BUTTON}” to ask again.`);
  // Once a deposit is paid the button asks for another payment, and the hint says the same name.
  const another = moneyPaneOf(mila, ok(quoteAnswer(MILA)), depositReading(closed({ id: "req-2", state: "expired" }), [request({})]), NOW);
  assert.equal(another.askLabel, RECORD_ASK_ANOTHER_BUTTON);
  assert.equal(another.link!.detail, `The payment link ran out unpaid. Press “${RECORD_ASK_ANOTHER_BUTTON}” to send a fresh one.`);
  for (const pane of [expired, refused, cancelled, another]) {
    assert.ok(pane.link!.detail.includes(`“${pane.askLabel}”`), "the hint names the button the part shows");
    assert.doesNotMatch(pane.link!.detail, /Request deposit/, "never the older editor's button on the record");
  }
  // The older editor keeps its words, and its button reads the same name.
  assert.equal(REQUEST_DEPOSIT_BUTTON, "Request deposit");
  assert.equal(depositStateWordsOf(closed({ state: "expired" })).detail, "The payment link ran out unpaid. Press Request deposit to send a fresh one.");
  assert.equal(depositStateWordsOf(closed({ state: "cancelled", closeReason: "cancelled" })).detail, "Withdrawn from the BEO. Press Request deposit to ask again.");
});

check("Family links: the family's menu choices and the RSVP replies in words", () => {
  assert.equal(menuChoicesWordsOf(mila, NOW), "In, 23 Nov");
  assert.equal(menuChoicesWordsOf(bare, NOW), "No set menu");
  assert.equal(menuChoicesWordsOf({ ...mila, kitchenPlan: { ...mila.kitchenPlan!, setMenuSelectionStatus: { isSubmitted: false } } }, NOW), "Not in yet");
  assert.equal(rsvpWordsOf(undefined), "No replies yet");
  assert.equal(rsvpWordsOf({ total: 0 }), "No replies yet");
  assert.equal(rsvpWordsOf({ total: 4, attending: 3, totalKids: 5, totalAdults: 4, maybe: 1, declined: 0 }), "3 coming (5 kids, 4 adults) · 1 maybe · 0 not coming");
});

console.log(`beo-record-panes.check: ${checks} checks passed`);
process.exit(checks === 27 ? 0 : 1);
