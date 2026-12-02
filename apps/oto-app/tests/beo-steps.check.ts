// seed: none. Not a Playwright file: pure functions, no database, no server.
//
// SCRUM-1101 (BEO redesign story I, I1 and I2; BUILD_PLAN.md 4.7, R2, D37; boards/B-NewParty):
// what the new party's steps say and decide, read from the server's answers.
//
//   - who opens in Steps: a party whose steps are open (beoStepsDoneAt read and empty), a birthday
//     or a private event, for a person who changes BEOs; an older party, a party finished before, a
//     read with no word of the steps, another kind of event and a person who does not change BEOs
//     open the record;
//   - the order: Event, Food & Drinks in its five parts, Programme, Notes, Review; Back and Next
//     name the step they go to; from Review's Change link the primary action is "Back to Review";
//     Review's is Finish;
//   - coming back: the first step neither passed on this device nor saved on the server (a part's
//     Save counts every step of that part), Review when every step is;
//   - the stepper: each part's line, its ✓ or "1 open" (the record's own marks), Food & Drinks'
//     five parts with their own marks while it is shown, the progress over the four parts;
//   - the right-hand summary: When, Guests, Allergy and the money from the POS, the record's own
//     figures (never ฿0, the allergy never "all clear");
//   - what the device keeps: the steps passed, per person and party, and nothing that breaks when
//     the browser's storage throws;
//   - New Event (D37): no preset start and no preset 10 children and 5 adults where the park opens
//     the record, exactly as before elsewhere; the start asked in the server's own words;
//   - the review of the lane: a part whose typing this device kept unsaved is where a person comes
//     back (its step offers it back); New Event with no park chosen asks as a park that opens the
//     record does when any park does; the summary names the deposit, as the board does.
//
// Run from apps/oto-app:
//   npx tsx tests/beo-steps.check.ts
import assert from "node:assert/strict";
import { beoAllergyOf } from "../shared/beoAllergy";
import { PARTY_NEEDS_START_TIME, START_TIME_NOT_A_TIME } from "../shared/eventStartTime";
import {
  FOOD_SUBS,
  STEP_SEQUENCE,
  foodSubOf,
  opensInSteps,
  partOfStep,
  resumeStepOf,
  stepsDoneOf,
  stepAfter,
  stepBefore,
  stepsSavedPartsOf,
  type StepKey,
} from "../shared/beoSteps";
import { attentionOf, type BeoRead, type RecordReads } from "../client/src/components/beo/record/recordModel";
import {
  foodSubOfAttention,
  newEventRecordOn,
  newEventStartOf,
  newEventStartRefusal,
  progressOf,
  readStepsPassed,
  stepFooterOf,
  stepHeadingOf,
  stepperOf,
  stepsProgressKey,
  stepsSummaryOf,
  writeStepsPassed,
  forgetStepsPassed,
} from "../client/src/components/beo/record/steps/stepsModel";
import { noQuoteAnswer, quoteAnswer } from "./fixtures/till-billing";

let checks = 0;
const check = (title: string, fn: () => void) => {
  fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

const EVENT = "11111111-1111-4111-8111-000000001101";
const NOW = new Date("2026-12-02T08:45:00.000Z");

/** A party New Event made a moment ago: date, start and guests typed, nothing else yet. */
const fresh = (over: Partial<BeoRead> & Record<string, unknown> = {}): BeoRead & Record<string, unknown> => ({
  id: EVENT,
  title: "ZZ TEST Mila turns 6",
  eventType: "birthday",
  status: "upcoming",
  branchId: "park",
  eventDate: "2026-12-12",
  startTime: "14:00",
  endTime: "17:00",
  childName: "ZZ TEST Mila",
  kidTurningAge: 6,
  numChildren: 12,
  numAdults: 10,
  bookingName: null,
  locationId: null,
  locationText: null,
  branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" },
  inboxConversationId: null,
  beoStepsDoneAt: null,
  createdAt: "2026-12-02T08:40:00.000Z",
  updatedAt: "2026-12-02T08:40:00.000Z",
  partyHost: null,
  kitchenPlan: null,
  setupPlan: null,
  allergy: beoAllergyOf({}),
  ...over,
});
const readsOf = (beo: BeoRead, over: Partial<RecordReads> = {}): RecordReads => ({ beo, till: null, deposit: null, statuses: null, activities: [], now: NOW, ...over });

// ─── Who opens in Steps ──────────────────────────────────────────────────────

check("a party whose steps are open opens in Steps for a manager; older and finished parties, other events and other people open the record", () => {
  assert.equal(opensInSteps(fresh(), true), true, "made by New Event or the inbox, steps open");
  assert.equal(opensInSteps(fresh({ eventType: "private_event" }), true), true, "a private event has a BEO too");
  assert.equal(opensInSteps(fresh({ beoStepsDoneAt: "2026-12-01T00:00:00.000Z" }), true), false, "an older party (stamped by 0064 or 0066)");
  assert.equal(opensInSteps(fresh({ beoStepsDoneAt: "2026-12-02T09:00:00.000Z" }), true), false, "finished before");
  const oldServer = fresh();
  delete (oldServer as Partial<BeoRead>).beoStepsDoneAt;
  assert.equal(opensInSteps(oldServer, true), false, "a read with no word of the steps reads as an older party");
  assert.equal(opensInSteps(fresh(), false), false, "a person who does not change BEOs reads the record");
  for (const type of ["studio_event", "workshop", "camp"]) assert.equal(opensInSteps(fresh({ eventType: type }), true), false, type);
  assert.equal(opensInSteps(null, true), false);
});

// ─── The order, Back and Next ────────────────────────────────────────────────

check("the order: Event, Food & Drinks in five parts, Programme, Notes, Review; each step saves its own part", () => {
  assert.deepEqual(STEP_SEQUENCE, ["event", "food.allergy", "food.kids", "food.adults", "food.barcake", "food.setup", "programme", "notes", "review"]);
  assert.deepEqual(FOOD_SUBS.map((sub) => stepHeadingOf(`food.${sub}`).title), ["Allergy and kitchen notes", "Kids' set menu", "Adults' food", "Bar and cake", "Setup & table"]);
  assert.deepEqual(STEP_SEQUENCE.map(partOfStep), ["event", "food", "food", "food", "food", "food", "programme", "notes", null]);
  assert.equal(foodSubOf("food.barcake"), "barcake");
  assert.equal(foodSubOf("notes"), null);
  assert.equal(stepBefore("event"), null);
  assert.equal(stepAfter("review"), null);
  assert.deepEqual(stepHeadingOf("event"), { kicker: "Step 1 of 4", dot: "#C23E82", title: "Event", intro: "Who the party is for, when and where, and who is coming. Each fact is typed once; the later steps and the programme use it." });
  assert.equal(stepHeadingOf("food.adults").kicker, "Step 2 of 4 · Food & Drinks, part 3 of 5");
  assert.equal(stepHeadingOf("food.adults").intro, "Its own menu. Nothing is copied from the kids' menu. Priced at the POS.");
  assert.equal(stepHeadingOf("programme").kicker, "Step 3 of 4");
  assert.equal(stepHeadingOf("notes").kicker, "Step 4 of 4");
  assert.equal(stepHeadingOf("review").kicker, "Last step");
});

check("the footer: Back and \"Next: <the next step>\"; from Review's Change link \"Back to Review\"; Review's action is Finish", () => {
  assert.deepEqual(stepFooterOf("event", false), { back: null, primary: "Next: Food & Drinks", to: "food.allergy", hint: "" });
  assert.deepEqual(
    STEP_SEQUENCE.slice(1, -1).map((step) => stepFooterOf(step, false).primary),
    ["Next: Kids' set menu", "Next: Adults' food", "Next: Bar and cake", "Next: Setup & table", "Next: Programme", "Next: Notes", "Next: Review"],
  );
  assert.equal(stepFooterOf("food.allergy", false).back, "event");
  assert.deepEqual(stepFooterOf("programme", true), { back: "food.setup", primary: "Back to Review", to: "review", hint: "" });
  assert.deepEqual(stepFooterOf("review", false), { back: "notes", primary: "Finish", to: null, hint: "Each step is saved. Finish opens the record." });
});

// ─── Coming back ─────────────────────────────────────────────────────────────

check("coming back: the first step neither passed on this device nor saved on the server; Review when every step is", () => {
  assert.equal(resumeStepOf([]), "event");
  assert.equal(resumeStepOf(["event", "food.allergy", "food.kids"]), "food.adults", "left half way through Food & Drinks");
  assert.equal(resumeStepOf([], ["event"]), "food.allergy", "another device: Event saved");
  assert.equal(resumeStepOf([], ["event", "food"]), "programme", "a Food & Drinks Save counts its five parts");
  assert.equal(resumeStepOf(["programme"], ["event", "food", "notes"]), "review");
  assert.equal(resumeStepOf(["event", "notes"], []), "food.allergy", "a step left behind is the one to come back to");
  // The server says only that Food & Drinks was saved, not which of its parts: this device's own steps of it win.
  assert.equal(resumeStepOf(["event", "food.allergy"], ["food"]), "food.kids", "saved its allergy and left: back at its kids' menu, not past it");
  assert.deepEqual([...stepsDoneOf(["event", "food.allergy"], ["food", "notes"])], ["event", "food.allergy", "notes"]);
  // The server's records: a part's Save, the Programme's, the editor's (parts), another party's never.
  assert.deepEqual(
    stepsSavedPartsOf([
      { eventId: EVENT, part: "notes" },
      { eventId: EVENT, part: "beo", parts: ["event", "food"] },
      { eventId: EVENT, part: "programme" },
      { eventId: "another", part: "notes" },
      { eventId: EVENT, part: "nonsense" },
    ], EVENT),
    ["event", "food", "programme", "notes"],
  );
  assert.deepEqual(stepsSavedPartsOf([{ eventId: "another", part: "event" }], EVENT), []);
});

// ─── The stepper ─────────────────────────────────────────────────────────────

check("the stepper: each part's line and mark from the record's own marks; Food & Drinks' five parts while it is shown; the progress over four parts", () => {
  const beo = fresh();
  const reads = readsOf(beo);
  const attention = attentionOf(reads);
  // A new party from New Event: no room, no booking name, no host; no allergy asked; no kitchen plan; no setup.
  assert.deepEqual(attention.filter((a) => a.part === "event").map((a) => a.key), ["room", "bookingName", "partyHost"]);
  const start = stepperOf({ reads, attention, current: "event", passed: new Set(), programme: null });
  assert.deepEqual(start.map((i) => [i.label, i.sub, i.current, i.done, i.openWords]), [
    ["Event", "Sat 12 Dec · 12 kids + 10 adults", true, false, "3 open"],
    ["Food & Drinks", "Allergy not asked yet", false, false, "3 open"],
    ["Programme", "Not started", false, false, null],
    ["Notes", "Not started", false, false, null],
    ["Review", "Check, then finish", false, false, null],
  ]);
  assert.deepEqual(start.map((i) => i.subs.length), [0, 0, 0, 0, 0], "Food & Drinks' parts show only while it is the step");
  assert.equal(start[1]!.step, "food.allergy", "the Food & Drinks item goes to its first part with a mark");
  // In Food & Drinks: its five parts, each with its own mark (the allergy; the adults' food not chosen; who sets up).
  const food = stepperOf({ reads, attention, current: "food.kids", passed: new Set<StepKey>(["event", "food.allergy"]), programme: null });
  assert.deepEqual(food[1]!.subs.map((s) => [s.label, s.current, s.done, s.openWords]), [
    ["Allergy and kitchen notes", false, false, "1 open"],
    ["Kids' set menu", true, false, null],
    ["Adults' food", false, false, "1 open"],
    ["Bar and cake", false, false, null],
    ["Setup & table", false, false, "1 open"],
  ]);
  assert.deepEqual([foodSubOfAttention("choice:Pizza 1"), foodSubOfAttention("adultsMode"), foodSubOfAttention("partyHost")], ["kids", "adults", null]);
  // Done: passed with nothing open. Event filled in, everything passed.
  const filled = fresh({
    bookingName: "ZZ TEST Family", locationText: "Party Room A", partyHost: { assignedEmployeeId: "emp-a" },
    allergy: beoAllergyOf({ allergiesNotes: "One child, peanuts" }),
    kitchenPlan: { foodRequired: true, menus: { adultsMode: "own", adultsDiffer: true, kids: [], adults: [], kidsFoodTime: "14:45" } },
    setupPlan: { setupRequired: true, setupResponsibleUserId: "user-a" },
    specialRequests: "ZZ TEST photo with the magician",
  });
  const all = new Set<StepKey>(STEP_SEQUENCE.filter((s) => s !== "review"));
  const done = stepperOf({ reads: readsOf(filled), attention: attentionOf(readsOf(filled)), current: "review", passed: all, programme: { count: 7, first: "13:30", last: "17:00" } });
  assert.deepEqual(done.map((i) => [i.sub, i.done, i.openWords]), [
    ["Sat 12 Dec · 12 kids + 10 adults", true, null],
    ["Kids' menu at 14:45", true, null],
    ["7 moments, 13:30 to 17:00", true, null],
    ["A note for the team", true, null],
    ["Check, then finish", false, null],
  ]);
  assert.deepEqual(progressOf(done, all), { done: 4, words: "4 of 4 parts done" });
  // Passed with something still open is not done (a mark is never a block).
  assert.deepEqual(progressOf(start, all), { done: 2, words: "2 of 4 parts done" }, "Programme and Notes passed with nothing open; Event and Food & Drinks still open");
  // The part shown is never marked done.
  assert.equal(stepperOf({ reads: readsOf(filled), attention: attentionOf(readsOf(filled)), current: "event", passed: all, programme: null })[0]!.done, false);
});

// ─── The summary on the right ────────────────────────────────────────────────

check("the summary: When, Guests, Allergy and the money from the POS, the record's own figures, never ฿0, never \"all clear\"", () => {
  const none = stepsSummaryOf(readsOf(fresh()));
  assert.deepEqual(none.map((f) => [f.label, f.value, f.sub, f.tone]), [
    ["When", "Sat 12 Dec 2026", "14:00–17:00 · Room not set", "neutral"],
    ["Guests", "12 kids · 10 adults", "No package", "neutral"],
    ["Allergy", "Not recorded", "Ask the family", "amber"],
    ["Money · from the POS", "Reading the POS…", "From the POS", "grey"],
  ]);
  assert.deepEqual(none[3]!.second, { label: "Still to pay", value: "Reading the POS…", sub: "From the POS", tone: "grey" });
  const noQuote = stepsSummaryOf(readsOf(fresh(), { till: { status: "ok", billing: noQuoteAnswer(EVENT) as never, readAt: NOW.toISOString() } }));
  assert.equal(noQuote[3]!.value, "No quote from the POS", "a new party with no package: the POS cannot price it yet, said, never ฿0");
  assert.equal(noQuote[3]!.sub, "This party has no package in the OTO App, so it cannot be settled here", "the POS's reason itself: the steps have no Money part to point to");
  assert.equal(noQuote[3]!.second!.sub, noQuote[3]!.sub);
  // The review of the lane: the summary names the deposit (boards/B-NewParty: "Deposit: none yet"), so "No quote
  // from the POS" is never read alone.
  assert.deepEqual([noQuote[3]!.valueLabel, noQuote[3]!.second!.label], ["Deposit", "Still to pay"]);
  const priced = stepsSummaryOf(readsOf(fresh({ allergy: beoAllergyOf({ allergiesNotes: "One child, peanuts\nNo nuts at the table" }), locationText: "Party Room A" }), { till: { status: "ok", billing: quoteAnswer(EVENT) as never, readAt: NOW.toISOString() } }));
  assert.deepEqual([priced[0]!.sub, priced[2]!.value, priced[2]!.sub, priced[2]!.tone], ["14:00–17:00 · Party Room A", "One child, peanuts", "No nuts at the table", "red"]);
  assert.match(priced[3]!.second!.value, /^฿[\d,]+$/, "the POS's balance");
  assert.doesNotMatch(JSON.stringify([none, noQuote, priced]), /all clear/i);
});

// ─── What the device keeps ───────────────────────────────────────────────────

check("the device keeps the steps passed per person and party; a storage that throws keeps nothing and breaks nothing", () => {
  const store = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  g.window = { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } };
  const key = stepsProgressKey("user-1", EVENT);
  assert.equal(key, `beo-steps:v1:user-1:${EVENT}`);
  assert.notEqual(stepsProgressKey("user-2", EVENT), key, "per person");
  assert.deepEqual(readStepsPassed(key), []);
  writeStepsPassed(key, ["food.kids", "event", "food.allergy"]);
  assert.deepEqual(readStepsPassed(key), ["event", "food.allergy", "food.kids"], "in the steps' order");
  store.set(key, JSON.stringify({ v: 1, passed: ["event", "nonsense", 3] }));
  assert.deepEqual(readStepsPassed(key), ["event"], "only steps");
  store.set(key, "not json");
  assert.deepEqual(readStepsPassed(key), []);
  forgetStepsPassed(key);
  assert.equal(store.has(key), false);
  g.window = { get localStorage(): never { throw new Error("blocked"); } };
  assert.deepEqual(readStepsPassed(key), []);
  writeStepsPassed(key, ["event"]);
  forgetStepsPassed(key);
  delete g.window;
});

// ─── New Event (D37) ─────────────────────────────────────────────────────────

check("New Event: where the park opens the record, no preset start and no preset guests, the start asked; elsewhere exactly as before", () => {
  assert.deepEqual(newEventStartOf(true), { startTime: "", numChildren: null, numAdults: null });
  assert.deepEqual(newEventStartOf(false), { startTime: "14:00", numChildren: 10, numAdults: 5 }, "today's presets");
  assert.equal(newEventStartRefusal(true, ""), PARTY_NEEDS_START_TIME);
  assert.equal(newEventStartRefusal(true, "  "), PARTY_NEEDS_START_TIME);
  assert.equal(newEventStartRefusal(true, "25:00"), START_TIME_NOT_A_TIME);
  assert.equal(newEventStartRefusal(true, "15:30"), null);
  assert.equal(newEventStartRefusal(false, ""), null, "where the record is off, today's dialog asks nothing more");
});

// ─── The review of the lane (one pass) ───────────────────────────────────────

check("review: a part whose typing this device kept unsaved is where a person comes back, before any step left to do", () => {
  const all = STEP_SEQUENCE.filter((step) => step !== "review");
  assert.equal(resumeStepOf(all, [], ["notes"]), "notes", "every step passed, the notes typed and not saved: back at Notes, never Review");
  assert.equal(resumeStepOf(["event"], [], ["programme"]), "programme", "the typing kept wins over the first step left to do");
  assert.equal(resumeStepOf(["event", "food.allergy"], [], ["food"]), "food.kids", "Food & Drinks: its first part not passed");
  assert.equal(resumeStepOf(all, [], ["food"]), "food.allergy", "Food & Drinks all passed: its first part");
  assert.equal(resumeStepOf(all, [], ["event", "notes"]), "event", "the first part in the steps' order");
  assert.equal(resumeStepOf(["event"], [], []), "food.allergy", "nothing kept: as before");
});

check("review: New Event with no park chosen asks the start where any park opens the record; a chosen park decides for itself", () => {
  const reading = (parks: string[]) => ({ on: (park: string | null | undefined) => !!park && parks.includes(park), anyOn: parks.length > 0 });
  assert.equal(newEventRecordOn(null, reading(["park-a"])), true, "all parks, one opens the record: the start asked, no presets");
  assert.equal(newEventRecordOn(null, reading([])), false, "no park opens the record: exactly as before");
  assert.equal(newEventRecordOn("park-b", reading(["park-a"])), false);
  assert.equal(newEventRecordOn("park-a", reading(["park-a"])), true);
});

console.log(`beo-steps.check: ${checks} checks passed`);
process.exit(checks === 10 ? 0 : 1);
