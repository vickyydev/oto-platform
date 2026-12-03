// seed: none. Not a Playwright file: pure functions, no database, no server.
//
// SCRUM-1094 (BEO redesign story B; BUILD_PLAN.md 4.1, 4.2, 4.6, 2.6, R8, R9): the BEO
// record's switch, its address and what its frame says, read from the server's answers.
//
//   - B7, the switch `beo_record_view`: no row, an empty list or an unreadable value is off
//     everywhere; a park is on only when the stored list names it; switching one park keeps
//     the others; a party with no park never opens the record;
//   - B1, the address: `?beo=<id>` is set (other parameters kept, an older `beo` and the
//     one-time `fill` gone) and `fill` alone is taken off;
//   - B2, the header: "ZZ TEST Mila turns 6" and "Sat 12 Dec 2026, 14:00–17:00"; then "Birthday
//     party · Confirmed · Booked from the inbox, 22 Nov · Saved 15:42", on the park's clock;
//   - B3, the five key facts: When, Guests, Allergy (red when recorded, amber since SCRUM-1116 "Not
//     recorded · Ask the family" when not, never "all clear"), Deposit and Still to pay as the POS says them
//     (the quote's deposit and balance, the sale's outstanding plus open additional bills), "POS
//     not reachable" when it does not answer, never ฿0;
//   - B3, the markers: Event's required values, Food & Drinks' allergy not asked, adults' food
//     not chosen (only on a party made since the release), a menu choice not made, who sets up
//     not set (R8); an activity with no time; Money and Family links carry none; the record
//     opens on the first part with a mark, else Event.
//
// Run from apps/oto-app:
//   npx tsx tests/beo-record-view.check.ts
import assert from "node:assert/strict";
import { BEO_RECORD_VIEW_KEY, recordViewOn, recordViewParksOf, recordViewValueWith } from "../shared/beoRecordView";
import { beoAllergyOf } from "../shared/beoAllergy";
import type { TillBillingReading } from "../shared/tillBilling";
import type { PartyDepositReading, PartyDepositRequest } from "../shared/partyDeposit";
import { beoEventIdFrom, beoFillFrom, withBeoParam, withoutBeoParam, withoutFillParam } from "../client/src/lib/beo-deep-link";
import {
  attentionOf,
  firstPartOf,
  headerOf,
  lengthOf,
  markersOf,
  markerSpoken,
  markerWords,
  openMenuChoicesOf,
  partyDayOf,
  summaryOf,
  timesOf,
  type BeoRead,
  type RecordReads,
} from "../client/src/components/beo/record/recordModel";
import { noQuoteAnswer, quoteAnswer, saleAnswer } from "./fixtures/till-billing";

let checks = 0;
const check = (title: string, fn: () => void) => {
  fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

const PARK = "44444444-4444-4444-8444-000000001094";
const OTHER_PARK = "55555555-5555-4555-8555-000000001094";
const EVENT = "11111111-1111-4111-8111-000000001094";

// ─── B7: the switch ──────────────────────────────────────────────────────────

check("the switch is off everywhere with no row, an empty list or a value that cannot be read", () => {
  assert.equal(BEO_RECORD_VIEW_KEY, "beo_record_view");
  for (const stored of [null, undefined, "", "  ", "not json", "[]", "{}", '{"parks":"x"}', '{"parks":[1,null,{}]}', "42", 7]) {
    assert.deepEqual(recordViewParksOf(stored), [], String(stored));
    assert.equal(recordViewOn(recordViewParksOf(stored), PARK), false, String(stored));
  }
});

check("a park is on only when the stored list names it; a party with no park never opens the record", () => {
  const parks = recordViewParksOf(JSON.stringify({ parks: [PARK, ` ${PARK} `, ""] }));
  assert.deepEqual(parks, [PARK], "each park once, trimmed");
  assert.equal(recordViewOn(parks, PARK), true);
  assert.equal(recordViewOn(parks, OTHER_PARK), false);
  assert.equal(recordViewOn(parks, null), false);
  assert.equal(recordViewOn(parks, undefined), false);
  assert.equal(recordViewOn(null, PARK), false);
});

check("switching one park on or off keeps every other park as it was", () => {
  const one = recordViewValueWith(null, PARK, true);
  assert.deepEqual(recordViewParksOf(one), [PARK]);
  const two = recordViewValueWith(one, OTHER_PARK, true);
  assert.deepEqual(recordViewParksOf(two), [PARK, OTHER_PARK]);
  assert.deepEqual(recordViewParksOf(recordViewValueWith(two, PARK, true)), [OTHER_PARK, PARK], "on again: still once");
  assert.deepEqual(recordViewParksOf(recordViewValueWith(two, PARK, false)), [OTHER_PARK]);
  assert.deepEqual(recordViewParksOf(recordViewValueWith("garbage", PARK, false)), []);
});

// ─── B1: the address ─────────────────────────────────────────────────────────

check("the record's address keeps ?beo=<id> and every other parameter; fill is asked once", () => {
  assert.equal(withBeoParam("/studio/events/kanban", "", EVENT), `/studio/events/kanban?beo=${EVENT}`);
  assert.equal(withBeoParam("/studio/events/kanban", "?view=x&beo=old&fill=inbox", EVENT), `/studio/events/kanban?view=x&beo=${EVENT}`);
  assert.equal(beoEventIdFrom(new URL(`http://x${withBeoParam("/events", "?q=1", EVENT)}`).search), EVENT);
  assert.equal(withoutFillParam("/studio/events/kanban", `?beo=${EVENT}&fill=inbox`), `/studio/events/kanban?beo=${EVENT}`);
  assert.equal(beoFillFrom(new URL(`http://x${withoutFillParam("/e", `?beo=${EVENT}&fill=inbox`)}`).search), null);
  assert.equal(withoutFillParam("/e", "?fill=inbox"), "/e");
  // Closing takes both off, as today's editor always did (SCRUM-775).
  assert.equal(withoutBeoParam("/studio/events/kanban", `?beo=${EVENT}&q=1`), "/studio/events/kanban?q=1");
});

// ─── The invented party ──────────────────────────────────────────────────────

const NOW = new Date("2026-12-02T08:45:00.000Z"); // 15:45 in Bangkok
const mila = (over: Partial<BeoRead> = {}): BeoRead => ({
  id: EVENT,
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
  locationId: "loc-1",
  locationText: null,
  location: { name: "Party Room A" },
  branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" },
  inboxConversationId: "conv-1",
  beoStepsDoneAt: "2026-12-01T00:00:00.000Z",
  createdAt: "2026-11-22T03:00:00.000Z",
  updatedAt: "2026-12-02T08:42:00.000Z", // 15:42 in Bangkok
  partyHost: { assignedEmployeeId: "emp-a", updatedAt: "2026-11-30T01:00:00.000Z" },
  kitchenPlan: { foodRequired: true, menus: { adultsMode: "own", adultsDiffer: true, kids: [], adults: [] }, setMenuEnabled: false, updatedAt: "2026-12-01T02:00:00.000Z" },
  setupPlan: { setupRequired: true, setupResponsibleUserId: "user-a" },
  packageSnapshot: { packageName: "ZZ TEST Gold Birthday" },
  oneDeposit: { amountThb: 3000, date: "2026-11-23" },
  allergy: beoAllergyOf({ allergiesNotes: "One child is allergic to peanuts\nNo nuts at the kids' table" }),
  ...over,
});
const ok = (billing: unknown, readAt = "2026-12-02T08:42:00.000Z"): TillBillingReading => ({ status: "ok", billing: billing as never, readAt });
const request = (over: Partial<PartyDepositRequest>): PartyDepositRequest => ({
  id: "req-1", eventId: EVENT, conversationId: "conv-1", amountSatang: 300_000, currency: "THB", state: "paid", paymentLink: null, linkExpiresAt: null,
  invoiceNo: "ZZ1094", requestedAt: "2026-11-22T05:00:00.000Z", remindedAt: null, handedOverAt: null, paidAt: "2026-11-23T05:00:00.000Z", closedAt: null,
  closeReason: null, depositBeforeSatang: 0, depositAfterSatang: 300_000, writeBack: null, ...over,
});
const depositReading = (...requests: PartyDepositRequest[]): PartyDepositReading => ({
  status: "ok", readAt: "2026-12-02T08:42:00.000Z", answer: { eventId: EVENT, hasConversation: true, current: requests[0] ?? null, history: requests },
});
const reads = (over: Partial<RecordReads> = {}, beo: Partial<BeoRead> = {}): RecordReads => ({
  beo: mila(beo),
  till: ok(quoteAnswer(EVENT)),
  deposit: depositReading(request({})),
  statuses: [{ value: "confirmed", name: "Confirmed" }],
  activities: [],
  now: NOW,
  ...over,
});
const cell = (r: RecordReads, id: string) => summaryOf(r).find((c) => c.id === id)!;

// ─── B2: the header ──────────────────────────────────────────────────────────

check("the header: the party's name and day, then its type, status, where it was booked and when it was saved, on the park's clock", () => {
  assert.equal(partyDayOf("2026-12-12"), "Sat 12 Dec 2026");
  assert.equal(partyDayOf("2026-12-12", false), "Sat 12 Dec");
  assert.equal(partyDayOf("2026-02-30"), null, "not a day");
  assert.equal(timesOf("14:00", "17:00"), "14:00–17:00");
  assert.equal(timesOf("14:00:00", ""), "14:00");
  assert.equal(lengthOf("14:00", "17:00"), "3 h");
  assert.equal(lengthOf("14:00", "16:30"), "2 h 30 min");
  assert.equal(lengthOf("14:00", "13:00"), null);
  const header = headerOf(reads());
  assert.deepEqual(header, {
    title: "ZZ TEST Mila turns 6",
    when: "Sat 12 Dec 2026, 14:00–17:00",
    status: ["Birthday party", "Confirmed", "Booked from the inbox, 22 Nov"],
    kind: "Birthday party",
    // SCRUM-1116: the status apart, with its tone, for its chip beside the kind.
    state: { words: "Confirmed", tone: "green" },
    rest: ["Booked from the inbox, 22 Nov"],
    saved: "Saved 15:42",
    dialogLabel: "BEO for ZZ TEST Mila turns 6",
  });
});

check("the header's save is the newest save of any part; another day reads with its day; a party made in the app says Added", () => {
  const later = headerOf(reads({}, { kitchenPlan: { ...mila().kitchenPlan!, updatedAt: "2026-12-02T08:44:00.000Z" } }));
  assert.equal(later.saved, "Saved 15:44", "the kitchen plan's save, after the party's own");
  const earlier = headerOf(reads({ now: new Date("2026-12-03T03:00:00.000Z") }));
  assert.equal(earlier.saved, "Saved 2 Dec, 15:42");
  const made = headerOf(reads({ statuses: [{ value: "in_progress", name: "In Progress" }] }, { inboxConversationId: null, status: "in_progress" }));
  assert.deepEqual(made.status, ["Birthday party", "In progress", "Added 22 Nov"], "the park's own status name, in sentence case");
  const priv = headerOf(reads({ statuses: null }, { eventType: "private_event", status: "upcoming" }));
  assert.deepEqual(priv.status.slice(0, 2), ["Private event", "Upcoming"], "a status the park has not named reads in plain words");
});

// ─── B3: the summary bar ─────────────────────────────────────────────────────

check("When and Guests: the day and times, the room and the party's length; kids and adults with the package", () => {
  assert.deepEqual(
    summaryOf(reads()).slice(0, 2).map((c) => [c.label, c.value, c.sub, c.part]),
    [
      ["When", "Sat 12 Dec, 14:00–17:00", "Party Room A · 3 h", "event"],
      ["Guests", "12 kids · 10 adults", "ZZ TEST Gold Birthday", "event"],
    ],
  );
  const bare = summaryOf(reads({}, { location: null, locationText: null, packageSnapshot: null, numChildren: 1, numAdults: 1, endTime: null }));
  assert.deepEqual(bare.slice(0, 2).map((c) => [c.value, c.sub]), [["Sat 12 Dec, 14:00", "Room not set"], ["1 kid · 1 adult", "No package"]]);
});

check("Allergy: the recorded words in red; nothing recorded reads 'Not recorded · Ask the family', never 'all clear'", () => {
  const recorded = cell(reads(), "allergy");
  assert.deepEqual([recorded.value, recorded.sub, recorded.allergyState, recorded.part], ["One child is allergic to peanuts", "No nuts at the kids' table", "recorded", "food"]);
  const one = cell(reads({}, { allergy: beoAllergyOf({ allergiesNotes: "Sesame" }) }), "allergy");
  assert.deepEqual([one.value, one.sub], ["Sesame", "See Food & Drinks"]);
  for (const allergy of [beoAllergyOf({}), null, undefined]) {
    const none = cell(reads({}, { allergy }), "allergy");
    assert.deepEqual([none.value, none.sub, none.allergyState], ["Not recorded", "Ask the family", "none_recorded"]);
    assert.doesNotMatch(`${none.value} ${none.sub} ${none.aria}`, /all clear|no allergies/i);
  }
  // An allergy only in Special Requests' "Allergy:" lines (AI Fill's) is read too: one value for every reader.
  assert.equal(cell(reads({}, { allergy: beoAllergyOf({ specialRequests: "Allergy: shellfish" }) }), "allergy").value, "shellfish");
});

check("Deposit and Still to pay before settlement are the POS's quote: the deposit paid by link, the balance, the time read", () => {
  const r = reads();
  assert.deepEqual([cell(r, "deposit").value, cell(r, "deposit").sub], ["฿3,000 paid", "23 Nov · payment link"]);
  assert.deepEqual([cell(r, "still").value, cell(r, "still").sub], ["฿14,025", "From the POS at 15:42"], "the quote's balance (the fixture's ฿17,025 less ฿3,000)");
  assert.equal(cell(r, "deposit").part, "money");
  // An older deposit typed in the BEO (SCRUM-1034): no paid link.
  const typed = reads({ deposit: depositReading() });
  assert.equal(cell(typed, "deposit").sub, "23 Nov · recorded in the BEO");
});

check("no deposit yet: 'No deposit', with a link sent and not paid said; after settlement the sale's outstanding, 'Paid' at nothing left", () => {
  const quote = quoteAnswer(EVENT);
  const none = reads({ till: ok({ ...quote, quote: { ...quote.quote, depositSatang: 0, balanceSatang: 1_702_500 } }), deposit: depositReading(request({ state: "requested", paidAt: null })) }, { oneDeposit: { amountThb: 0, date: null } });
  assert.deepEqual([cell(none, "deposit").value, cell(none, "deposit").sub], ["No deposit", "Link sent 22 Nov, not paid yet"]);
  assert.equal(cell(none, "still").value, "฿17,025");
  const nothing = reads({ till: ok({ ...quote, quote: { ...quote.quote, depositSatang: 0 } }), deposit: depositReading() });
  assert.equal(cell(nothing, "deposit").sub, "None taken yet");
  const settled = reads({ till: ok(saleAnswer(EVENT)) });
  assert.deepEqual([cell(settled, "deposit").value, cell(settled, "still").value], ["฿3,000 paid", "Paid"]);
  const sale = saleAnswer(EVENT);
  const additional = {
    ...sale,
    additionalBills: [{ id: "ab1", eventId: EVENT, mainSettlementId: "s", state: "open", totalSatang: 25_000, paidSatang: 0, outstandingSatang: 25_000, createdAt: "2026-12-02T08:00:00.000Z", paidAt: null, charges: [], payments: [] }],
  };
  const open = reads({ till: ok(additional) });
  assert.deepEqual([cell(open, "still").value, cell(open, "still").sub], ["฿250", "Additional bill open · from the POS at 15:42"]);
});

check("the money cells never invent a figure: POS not reachable, a party the POS cannot price, an event it does not settle, still reading", () => {
  for (const [till, words] of [
    [{ status: "not_reachable", message: "down" }, "POS not reachable"],
    [{ status: "not_linked", message: "x" }, "POS not reachable"],
    [ok(noQuoteAnswer(EVENT)), "No quote from the POS"],
    [{ status: "not_a_party", message: "x" }, "Not settled at the POS"],
    [null, "Reading the POS…"],
  ] as const) {
    // SCRUM-1167: a party that holds no deposit; one that holds a deposit shows it when the platform answered with
    // no figures (beo-typed-deposit.check.ts). Not reached, or still reading: the party holding one reads the same.
    const holding = till === null || till.status === "not_reachable";
    for (const r of [reads({ till: till as TillBillingReading | null, deposit: depositReading() }, { oneDeposit: null }), ...(holding ? [reads({ till: till as TillBillingReading | null })] : [])]) {
      for (const id of ["deposit", "still"]) {
        const c = cell(r, id);
        assert.equal(c.value, words, `${id}: ${JSON.stringify(till)}`);
        assert.equal(c.noFigure, true);
        assert.doesNotMatch(c.value, /฿/, "never ฿0");
      }
    }
  }
});

// ─── B6: the key facts on an upright tablet and a phone ─────────────────────────

check("an upright tablet writes each key fact on two short lines; a phone's When leads with the time (C-TabletUpright, C-Phone)", () => {
  const r = reads();
  const short = (id: string) => [cell(r, id).upright?.value, cell(r, id).upright?.sub];
  assert.deepEqual(short("when"), ["Sat 12 Dec", "14:00–17:00 · 3 h"]);
  assert.deepEqual(short("guests"), ["12 kids", "10 adults"]);
  assert.deepEqual(short("deposit"), ["฿3,000 paid", "23 Nov · link"]);
  assert.deepEqual(short("still"), ["฿14,025", "POS at 15:42"], "the same POS figure, its time shorter");
  assert.equal(cell(r, "allergy").upright, undefined, "the allergy cell reads the same at every width");
  assert.deepEqual([cell(r, "when").phone?.value, cell(r, "when").phone?.sub], ["14:00–17:00", "Sat 12 Dec · Party Room A"]);
  assert.equal(cell(reads({ deposit: depositReading() }), "deposit").upright?.sub, "23 Nov · in the BEO");
  // No figure from the POS: the short form is the wide one (never a figure of the app's own).
  const down = reads({ till: { status: "not_reachable", message: "down" } as TillBillingReading });
  assert.equal(cell(down, "deposit").upright, undefined);
  assert.deepEqual([cell(down, "still").upright?.value ?? cell(down, "still").value], ["POS not reachable"]);
  const bare = summaryOf(reads({}, { eventDate: null, startTime: null, location: null, locationText: null }));
  assert.deepEqual([bare[0]!.upright, bare[0]!.phone], [{ value: "Not set", sub: "No time set" }, { value: "No time set", sub: "No date set" }]);
  // A phone's line 2 leaves out the kind of party (C-Phone: "Confirmed · Booked from …").
  const header = headerOf(r);
  assert.deepEqual(header.status.filter((s) => s !== header.kind), ["Confirmed", "Booked from the inbox, 22 Nov"]);
});

// ─── B3: the markers ─────────────────────────────────────────────────────────

check("the invented party with everything in reads ✓ on the four parts, none on Money and Family links, and opens on Event", () => {
  const markers = markersOf(reads());
  assert.deepEqual(markers, { event: { kind: "done" }, food: { kind: "done" }, programme: { kind: "done" }, notes: { kind: "done" }, money: { kind: "none" }, family: { kind: "none" } });
  assert.equal(firstPartOf(markers), "event");
  assert.equal(markerSpoken("event", markers.event), "Event, complete");
  assert.equal(markerWords(markers.event), null);
});

check("Event's required values each mark it: date, start, child, age, room, guests, booking name, party host", () => {
  const empty = reads({}, { eventDate: "", startTime: "", childName: "", kidTurningAge: null, locationId: null, locationText: "", numChildren: 0, bookingName: " ", partyHost: null });
  assert.deepEqual(attentionOf(empty).filter((i) => i.part === "event").map((i) => i.key), ["eventDate", "startTime", "childName", "kidTurningAge", "room", "numChildren", "bookingName", "partyHost"]);
  const markers = markersOf(empty);
  assert.deepEqual(markers.event, { kind: "open", count: 8 });
  assert.equal(markerWords(markers.event), "8 open");
  assert.equal(markerSpoken("event", markers.event), "Event, 8 open items");
  // A private event has no birthday child; a room typed by hand is a room; a host by role is a host.
  const priv = reads({}, { eventType: "private_event", childName: null, kidTurningAge: null, locationId: null, locationText: "Garden", partyHost: { assignedRoleId: "role-host" } });
  assert.deepEqual(markersOf(priv).event, { kind: "done" });
});

check("Food & Drinks marks: allergy not asked, a menu choice not made, who sets up not set (R8); the record opens there", () => {
  const plan = {
    foodRequired: true,
    setMenuEnabled: true,
    setMenuTemplate: { items: [
      { id: "g-pizza", type: "choice_group", label: "Pizza" },
      { id: "g-hot", type: "choice_group", label: "Hot dish" },
      { id: "fries", type: "always_included", label: "French fries" },
    ] },
    menus: { adultsMode: "same", adultsDiffer: false, kids: [
      { itemName: "Margherita", quantity: 2, source: "set_menu", groupId: "g-pizza" },
      { itemName: "French fries", quantity: 3, source: "set_menu", groupId: "fries" },
    ], adults: [] },
  };
  const r = reads({}, { allergy: beoAllergyOf({}), kitchenPlan: plan, setupPlan: { setupRequired: true } });
  assert.deepEqual(openMenuChoicesOf(plan), ["Hot dish"]);
  assert.deepEqual(attentionOf(r).filter((i) => i.part === "food").map((i) => i.words), ["Allergy not asked yet", "Hot dish: not chosen yet", "Who sets up: not set"]);
  const markers = markersOf(r);
  assert.deepEqual(markers.food, { kind: "open", count: 3 });
  assert.equal(markerSpoken("food", markers.food), "Food & Drinks, 3 open items");
  assert.equal(firstPartOf(markers), "food");
  // A choice saved before groupId is matched by its note "(Pizza)"; nothing chosen at all marks every group.
  assert.deepEqual(openMenuChoicesOf({ ...plan, menus: { kids: [{ itemName: "Fish fingers", source: "set_menu", notes: "(Hot dish)" }, { itemName: "Hawaiian", source: "set_menu", groupId: "g-pizza" }] } }), []);
  assert.deepEqual(openMenuChoicesOf({ ...plan, menus: {} }), ["Pizza", "Hot dish"]);
  // No food for the party, or no set menu: no menu marks. No setup needed: no setup mark.
  assert.deepEqual(openMenuChoicesOf({ ...plan, foodRequired: false }), []);
  assert.deepEqual(openMenuChoicesOf({ ...plan, setMenuEnabled: false }), []);
  assert.equal(attentionOf(reads({}, { setupPlan: { setupRequired: false } })).some((i) => i.key === "setupResponsible"), false);
  assert.equal(attentionOf(reads({}, { setupPlan: { setupRequired: true, setupResponsibleRoleId: "role-floor" } })).some((i) => i.key === "setupResponsible"), false);
});

check("adults' food not chosen marks only a party made since the release; an older party never reads 'not chosen'", () => {
  const fresh = reads({}, { beoStepsDoneAt: null, kitchenPlan: null });
  assert.equal(attentionOf(fresh).some((i) => i.key === "adultsMode"), true, "a new party, nothing chosen");
  const chosen = reads({}, { beoStepsDoneAt: null, kitchenPlan: { foodRequired: true, menus: { adultsMode: "none", adultsDiffer: false } } });
  assert.equal(attentionOf(chosen).some((i) => i.key === "adultsMode"), false, "No adults' food is a choice");
  const older = reads({}, { kitchenPlan: { foodRequired: true, menus: { adultsDiffer: false, kids: [], adults: [] } } });
  assert.equal(attentionOf(older).some((i) => i.key === "adultsMode"), false, "an older party reads Same as kids");
  const oldServer = mila({ kitchenPlan: null });
  delete (oldServer as Partial<BeoRead>).beoStepsDoneAt;
  assert.equal(attentionOf(reads({ beo: oldServer })).some((i) => i.key === "adultsMode"), false, "a read with no word of the steps reads as an older party");
  assert.equal(attentionOf(reads({}, { beoStepsDoneAt: null, kitchenPlan: { foodRequired: false, menus: {} } })).some((i) => i.key === "adultsMode"), false, "no food for the party");
});

check("Programme marks an activity with no time; markers follow the data, and a window's draft reads 'Changed'", () => {
  const r = reads({ activities: [{ id: "a1", startTime: "15:00" }, { id: "a2", startTime: null }] });
  assert.deepEqual(markersOf(r).programme, { kind: "open", count: 1 });
  assert.equal(firstPartOf(markersOf(r)), "programme");
  const changed = markersOf(r, new Set(["notes", "programme"]));
  assert.deepEqual([changed.programme, changed.notes, changed.money], [{ kind: "changed" }, { kind: "changed" }, { kind: "none" }]);
  assert.equal(markerWords(changed.notes), "Changed");
});

console.log(`beo-record-view.check: ${checks} checks passed`);
