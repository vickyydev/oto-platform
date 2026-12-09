// seed: none. Not a Playwright file: pure functions, no database, no server.
//
// SCRUM-1116 (part 2): LIGHT COLOUR ON THE IMPORTANT DETAILS of the BEO record. One meaning per
// colour, decided beside the words in the record's models (recordModel.ts, paneModel.ts) and
// drawn by recordTones.ts:
//
//   1. every pair of words and tint meets 4.5:1, measured here again (WCAG 2.1 relative
//      luminance), and the table the file states is what is measured;
//   2. every rule of the tones' style sheet is scoped to the record or the send windows, so no
//      other screen of the app changes, and no rule names a print;
//   3. the header's status: tentative amber, confirmed and upcoming green, cancelled red,
//      in progress neutral; the park's own name for a status is read too;
//   4. the five key facts: When and Guests neutral; Allergy red when recorded, amber when none is
//      (never green); Deposit green paid, amber asked and unpaid, its link expired or the BEO
//      asking one, grey with none taken or no figure; Still to pay amber owed, green nothing owed,
//      grey with no figure; with no quote the cells say "No quote from the POS" / "Why: see Money"
//      and a narrow cell "No POS quote", never the POS's long reason cut;
//   5. the list's markers: "1 open" amber, ✓ green;
//   6. inside the parts: a required value not set amber, the allergy line red or amber, the
//      family's set-menu choices in green or waiting amber, adults' food not chosen amber, the
//      Money rows and the payment link's state, an additional bill, the menu choices and RSVP;
//   7. SCRUM-1127, the programme (PART_ROUTES.md 18.4): each state's tone and the words drawn on
//      it (its own, ink, a text button's coral) at 4.5:1; the part's marks (an outside company
//      neutral, a show on the POS bill green, a likely repeat amber, an activity's "Not set" amber),
//      rows the BEO makes untinted, the party's end plain; the edit windows' banners in the send
//      windows' colours; the Food & Drinks window's set-menu banner; a chip inside a line keeps the
//      line's height.
//
// Run from apps/oto-app:
//   npx tsx tests/beo-record-tones.check.ts
import assert from "node:assert/strict";
import { beoAllergyOf } from "../shared/beoAllergy";
import type { TillBillingReading } from "../shared/tillBilling";
import type { PartyDepositReading, PartyDepositRequest } from "../shared/partyDeposit";
import { RECORD_TOKENS } from "../client/src/components/beo/record/recordStyles";
import {
  PART_BAND_FILL,
  RECORD_TONES,
  RECORD_TONES_CSS,
  RECORD_TONE_CONTRAST,
  RECORD_TONE_TOKENS,
  partBandStyle,
} from "../client/src/components/beo/record/recordTones";
import { SEND_WINDOW_CSS } from "../client/src/components/beo/record/sendWindowStyles";
import { buildBeoProgramme, type BeoProgrammeSource } from "../shared/beoProgramme";
import { PROGRAMME_NOT_SET, PROGRAMME_STATE_TONES, programmeReadOf } from "../client/src/components/beo/record/programmeRead";
import { WINDOW_QUESTION_TONE, windowBannerToneOf } from "../client/src/components/beo/record/windows/windowBanner";
import {
  NO_QUOTE_WHY,
  RECORD_PART_INFO,
  attentionOf,
  headerOf,
  markerToneOf,
  markersOf,
  partyStatusToneOf,
  summaryOf,
  type BeoRead,
  type RecordReads,
} from "../client/src/components/beo/record/recordModel";
import {
  allergyLineOf,
  depositLinkToneOf,
  eventPaneOf,
  foodPaneOf,
  menuChoicesToneOf,
  moneyPaneOf,
  rsvpToneOf,
  setMenuBannerToneOf,
  type PaneRead,
} from "../client/src/components/beo/record/paneModel";
import { noQuoteAnswer, quoteAnswer, saleAnswer } from "./fixtures/till-billing";

let checks = 0;
const check = (title: string, fn: () => void) => {
  fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

// ─── 1. Contrast ─────────────────────────────────────────────────────────────

const luminance = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

check("every pair of words and tint meets 4.5:1, and the table recordTones.ts states is what is measured", () => {
  const T = RECORD_TOKENS;
  for (const tone of RECORD_TONES) {
    const c = RECORD_TONE_TOKENS[tone];
    const measured = { text: contrast(c.text, c.fill), ink: contrast(T.ink, c.fill), ink2: contrast(T.ink2, c.fill), muted: contrast(T.muted, c.fill), accent: contrast(T.accentText, c.fill) };
    for (const [words, ratio] of Object.entries(measured)) {
      assert.ok(ratio >= 4.5, `${tone}: ${words} on its tint is ${ratio.toFixed(2)}:1`);
      assert.ok(Math.abs(ratio - RECORD_TONE_CONTRAST[tone][words as keyof typeof measured]) < 0.01, `${tone}: ${words} stated ${RECORD_TONE_CONTRAST[tone][words as keyof typeof measured]}, measured ${ratio.toFixed(2)}`);
    }
    // An icon is not words: 3:1 is its floor.
    assert.ok(contrast(c.icon, c.fill) >= 3, `${tone}: its icon`);
    // Light: every tint is near white (a calm page, not a dashboard).
    assert.ok(luminance(c.fill) > 0.85, `${tone}: a light tint`);
  }
  // The part bands: the record's ink on each, and each band light.
  for (const [dot, fill] of Object.entries(PART_BAND_FILL)) {
    assert.ok(contrast(T.ink, fill) >= 4.5, `the band of ${dot}`);
    assert.ok(luminance(fill) > 0.85, `the band of ${dot} is light`);
  }
  for (const info of Object.values(RECORD_PART_INFO)) {
    if (info.dot) assert.ok(PART_BAND_FILL[info.dot], `${info.label} has a band in its colour`);
    const band = partBandStyle(info.dot) as Record<string, string>;
    assert.equal(band["--br-band-edge"], info.dot ?? T.line, `${info.label}: its dot's colour as the edge, a quiet line without one`);
    assert.ok(contrast(T.ink, band["--br-band-fill"]!) >= 4.5, `${info.label}: its title on its band`);
  }
  // The allergy red is the record's own.
  assert.deepEqual([RECORD_TONE_TOKENS.red.fill, RECORD_TONE_TOKENS.red.text], [T.allergyFill, T.allergyText]);
});

// ─── 2. Scoped ───────────────────────────────────────────────────────────────

const selectorsOf = (css: string): string[] => {
  const rules = css.replace(/@font-face\{[^}]*\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{/g, "");
  return [...rules.matchAll(/(^|\})\s*([^{}@]+)\{/g)].flatMap((m) => m[2]!.split(",").map((s) => s.trim())).filter(Boolean);
};

check("every rule of the tones is under the record or the send windows; the send windows carry them; nothing reaches a print", () => {
  const selectors = selectorsOf(RECORD_TONES_CSS);
  assert.ok(selectors.length > 30, `${selectors.length} selectors`);
  assert.deepEqual(selectors.filter((s) => !/^\.beo-(rec|send)\b/.test(s)), []);
  for (const tone of RECORD_TONES) assert.ok(selectors.includes(`.beo-rec .br-tone-${tone}`) && selectors.includes(`.beo-send .br-tone-${tone}`), tone);
  assert.ok(SEND_WINDOW_CSS.includes(RECORD_TONES_CSS), "the windows hold the tones over today's editor too");
  assert.deepEqual(selectorsOf(SEND_WINDOW_CSS).filter((s) => !/^\.beo-send(-scrim)?\b|^\.beo-rec\b/.test(s)), []);
  assert.doesNotMatch(RECORD_TONES_CSS, /@media print|@page/);
});

// ─── The invented party ──────────────────────────────────────────────────────

const EVENT = "11111111-1111-4111-8111-000000001116";
const NOW = new Date("2026-12-02T08:45:00.000Z");
const mila = (over: Partial<PaneRead> = {}): PaneRead => ({
  id: EVENT, title: "ZZ TEST Mila turns 6", eventType: "birthday", status: "confirmed", eventDate: "2026-12-12", startTime: "14:00", endTime: "17:00",
  childName: "ZZ TEST Mila", kidTurningAge: 6, numChildren: 12, numAdults: 10, bookingName: "ZZ TEST Family", locationId: "loc-1", location: { name: "Party Room A" },
  branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" }, inboxConversationId: "conv-1", beoStepsDoneAt: "2026-12-01T00:00:00.000Z",
  createdAt: "2026-11-22T03:00:00.000Z", updatedAt: "2026-12-02T08:42:00.000Z",
  partyHost: { assignedEmployeeId: "emp-a" },
  kitchenPlan: { foodRequired: true, menus: { adultsMode: "own", adultsDiffer: true, kids: [], adults: [] }, setMenuEnabled: false },
  setupPlan: { setupRequired: true, setupResponsibleUserId: "user-a" },
  packageSnapshot: { packageName: "ZZ TEST Gold Birthday" },
  oneDeposit: { amountThb: 3000, date: "2026-11-23" },
  allergy: beoAllergyOf({ allergiesNotes: "One child is allergic to peanuts" }),
  ...over,
});
const ok = (billing: unknown): TillBillingReading => ({ status: "ok", billing: billing as never, readAt: "2026-12-02T08:42:00.000Z" });
const request = (over: Partial<PartyDepositRequest>): PartyDepositRequest => ({
  id: "req-1", eventId: EVENT, conversationId: "conv-1", amountSatang: 300_000, currency: "THB", state: "paid", paymentLink: null, linkExpiresAt: null,
  invoiceNo: "ZZ1116", requestedAt: "2026-11-22T05:00:00.000Z", remindedAt: null, handedOverAt: null, paidAt: "2026-11-23T05:00:00.000Z", closedAt: null,
  closeReason: null, depositBeforeSatang: 0, depositAfterSatang: 300_000, writeBack: null, ...over,
});
const depositReading = (...requests: PartyDepositRequest[]): PartyDepositReading => ({
  status: "ok", readAt: "2026-12-02T08:42:00.000Z", answer: { eventId: EVENT, hasConversation: true, current: requests[0] ?? null, history: requests },
});
const reads = (over: Partial<RecordReads> = {}, beo: Partial<PaneRead> = {}): RecordReads => ({
  beo: mila(beo) as BeoRead, till: ok(quoteAnswer(EVENT)), deposit: depositReading(request({})), statuses: null, activities: [], now: NOW, ...over,
});
const tones = (r: RecordReads) => Object.fromEntries(summaryOf(r).map((c) => [c.id, c.tone]));
const noDeposit = () => {
  const quote = quoteAnswer(EVENT);
  return ok({ ...quote, quote: { ...quote.quote, depositSatang: 0, balanceSatang: quote.quote.totalSatang } });
};

// ─── 3. The header ───────────────────────────────────────────────────────────

check("the header's status is a chip in its tone: tentative amber, confirmed and upcoming green, cancelled red, in progress neutral", () => {
  for (const [value, name, tone] of [
    ["tentative", "Tentative", "amber"],
    ["confirmed", "Confirmed", "green"],
    ["upcoming", "Upcoming", "green"],
    ["completed", "Completed", "green"],
    ["cancelled", "Cancelled", "red"],
    ["in_progress", "In Progress", "neutral"],
    ["status_7", "On hold", "amber"],
    ["status_8", "Not confirmed", "amber"],
  ] as const) {
    assert.equal(partyStatusToneOf(value, name), tone, `${value} / ${name}`);
  }
  // SCRUM-1200: a birthday reads its booking label instead (the next check); every other party
  // reads its stored status, as before.
  const header = headerOf(reads({ statuses: [{ value: "tentative", name: "Tentative" }] }, { status: "tentative", eventType: "private_event" }));
  assert.deepEqual([header.kind, header.state, header.rest], ["Private event", { words: "Tentative", tone: "amber" }, ["Booked from the inbox, 22 Nov"]]);
  assert.deepEqual(header.status, ["Private event", "Tentative", "Booked from the inbox, 22 Nov"], "the words as before, for every reader of them");
  assert.equal(headerOf(reads({}, { status: null, eventType: "private_event" })).state, null, "no status, no chip");
});

check("SCRUM-1200: a birthday's chip is its booking label from the deposit paid; the booking number and the host's answer follow", () => {
  const birthday = (status: string, amountThb: number, over: Partial<PaneRead> = {}) =>
    headerOf(reads({ statuses: null }, { status, oneDeposit: { amountThb, date: amountThb ? "2026-11-23" : null }, ...over }));
  assert.deepEqual(birthday("upcoming", 0).state, { words: "Pending deposit", tone: "amber" });
  assert.deepEqual(birthday("upcoming", 3000).state, { words: "Confirmed", tone: "green" });
  assert.deepEqual(birthday("tentative", 3000).state, { words: "Confirmed", tone: "green" }, "any stored status but the three");
  assert.deepEqual(birthday("cancelled", 3000).state, { words: "Cancelled", tone: "red" }, "a cancelled party keeps its status");
  assert.deepEqual(birthday("completed", 0).state, { words: "Completed", tone: "green" });
  assert.deepEqual(birthday("in_progress", 0).state, { words: "In progress", tone: "neutral" });
  const booked = birthday("upcoming", 0, { bookingNumber: "B-1001", guestOrdersPaidBy: "guests_pay", inboxConversationId: null });
  assert.deepEqual(booked.status, ["Birthday party", "Pending deposit", "Booking B-1001", "Who pays for what guests order during the party? Each guest pays their own order", "Added 22 Nov"]);
  assert.deepEqual(booked.rest, ["Booking B-1001", "Who pays for what guests order during the party? Each guest pays their own order", "Added 22 Nov"]);
  assert.deepEqual(
    birthday("upcoming", 3000, { bookingNumber: "B-1002", guestOrdersPaidBy: "host_pays" }).rest.slice(0, 2),
    ["Booking B-1002", "Who pays for what guests order during the party? The host (on the party bill)"],
  );
});

// ─── 4. The five key facts ───────────────────────────────────────────────────

check("When and Guests are calm; the allergy red when recorded and amber when none is, never green", () => {
  assert.deepEqual(tones(reads()), { when: "neutral", guests: "neutral", allergy: "red", deposit: "green", still: "amber" });
  for (const allergy of [beoAllergyOf({}), null, undefined]) {
    const cell = summaryOf(reads({}, { allergy })).find((c) => c.id === "allergy")!;
    assert.deepEqual([cell.value, cell.sub, cell.tone], ["Not recorded", "Ask the family", "amber"]);
  }
  for (const r of [reads(), reads({}, { allergy: null })]) for (const c of summaryOf(r)) if (c.id === "allergy") assert.notEqual(c.tone, "green");
});

check("Deposit: green paid; amber asked by a link and unpaid, its link expired, or the BEO asking one; grey with none taken", () => {
  assert.equal(tones(reads()).deposit, "green");
  const asked = summaryOf(reads({ till: noDeposit(), deposit: depositReading(request({ state: "requested", paidAt: null })) }, { oneDeposit: null })).find((c) => c.id === "deposit")!;
  assert.deepEqual([asked.value, asked.sub, asked.tone], ["No deposit", "Link sent 22 Nov, not paid yet", "amber"]);
  const expired = summaryOf(reads({ till: noDeposit(), deposit: depositReading(request({ state: "expired", paidAt: null })) }, { oneDeposit: null })).find((c) => c.id === "deposit")!;
  assert.deepEqual([expired.sub, expired.tone], ["Link expired, not paid", "amber"]);
  const beoAsks = summaryOf(reads({ till: noDeposit(), deposit: depositReading() }, { oneDeposit: null, billing: { depositRequired: true, depositAmount: 3000, depositPaid: false } })).find((c) => c.id === "deposit")!;
  assert.deepEqual([beoAsks.sub, beoAsks.tone], ["The BEO asks ฿3,000", "amber"]);
  const none = summaryOf(reads({ till: noDeposit(), deposit: depositReading() }, { oneDeposit: null })).find((c) => c.id === "deposit")!;
  assert.deepEqual([none.sub, none.tone], ["None taken yet", "grey"]);
});

check("Still to pay: amber while something is owed, green when nothing is ('Paid', or ฿0 under a larger deposit)", () => {
  assert.equal(tones(reads()).still, "amber");
  const settled = summaryOf(reads({ till: ok(saleAnswer(EVENT)) })).find((c) => c.id === "still")!;
  assert.deepEqual([settled.value, settled.tone], ["Paid", "green"]);
  const answer = quoteAnswer(EVENT);
  const over = ok({ ...answer, quote: { ...answer.quote, depositSatang: 2_000_000, balanceSatang: answer.quote.totalSatang - 2_000_000 } });
  const zero = summaryOf(reads({ till: over })).find((c) => c.id === "still")!;
  assert.deepEqual([zero.value, zero.tone], ["฿0", "green"]);
});

check("no quote from the POS: both money cells grey, 'No quote from the POS' with 'Why: see Money', shorter on a narrow cell, the reason whole only to a screen reader and in Money", () => {
  // SCRUM-1167: a party that holds no deposit; one that holds a deposit shows it with no quote too (beo-typed-deposit.check.ts).
  const r = reads({ till: ok(noQuoteAnswer(EVENT)), deposit: depositReading() }, { oneDeposit: null });
  const reason = noQuoteAnswer(EVENT).noQuote.message;
  for (const id of ["deposit", "still"]) {
    const cell = summaryOf(r).find((c) => c.id === id)!;
    assert.deepEqual([cell.value, cell.sub, cell.tone, cell.noFigure], ["No quote from the POS", NO_QUOTE_WHY, "grey", true]);
    assert.deepEqual(cell.upright, { value: "No POS quote", sub: NO_QUOTE_WHY });
    assert.deepEqual(cell.phone, { value: "No POS quote", sub: NO_QUOTE_WHY });
    assert.ok(cell.aria.includes(reason), "a screen reader hears the POS's reason");
    assert.ok(!`${cell.value}${cell.sub}`.includes(reason), "never the long reason in the cell");
  }
  const money = moneyPaneOf(mila({ oneDeposit: null }), ok(noQuoteAnswer(EVENT)), null, NOW);
  assert.equal(money.problem?.detail, reason, "Money says the reason whole (in its note)");
  assert.deepEqual(money.rows.map((row) => [row.tone, row.amount, row.state]), [["grey", null, null], ["grey", null, null]]);
  for (const till of [{ status: "not_reachable", message: "down" }, null] as const) {
    for (const c of summaryOf(reads({ till: till as TillBillingReading | null }))) if (c.id === "deposit" || c.id === "still") assert.equal(c.tone, "grey");
  }
});

// ─── 5. The list's markers ───────────────────────────────────────────────────

check("the list: '1 open' and '2 to check' amber, ✓ green, Changed and none untinted", () => {
  assert.equal(markerToneOf({ kind: "open", count: 1 }), "amber");
  assert.equal(markerToneOf({ kind: "to_check", count: 2 }), "amber");
  assert.equal(markerToneOf({ kind: "done" }), "green");
  assert.equal(markerToneOf({ kind: "changed" }), null);
  assert.equal(markerToneOf({ kind: "none" }), null);
  const markers = markersOf(reads({}, { allergy: null }));
  assert.deepEqual([markerToneOf(markers.event), markerToneOf(markers.food), markerToneOf(markers.money)], ["green", "amber", null]);
});

// ─── 6. Inside the parts ─────────────────────────────────────────────────────

check("Event: a required value not set is an amber 'Not set'; When and Guests in strong ink; a value that is there has no tint", () => {
  const bare = mila({ childName: null, kidTurningAge: null, partyHost: null, numChildren: 0, numAdults: 0 });
  const pane = eventPaneOf(bare, attentionOf(reads({}, bare)));
  const child = pane.facts.find((row) => row.id === "child")!;
  assert.deepEqual([child.value, child.tone, child.strong], ["Not set", "amber", false]);
  assert.equal(pane.people.find((row) => row.id === "host")!.tone, "amber");
  assert.equal(pane.people.find((row) => row.id === "host2")!.tone, null, "not required: no tint");
  const full = eventPaneOf(mila(), attentionOf(reads()));
  assert.deepEqual(full.facts.filter((row) => row.strong).map((row) => row.id), ["when", "guests"]);
  assert.deepEqual(full.facts.filter((row) => row.tone).map((row) => row.id), []);
});

check("Food & Drinks: the allergy line red or amber (never green); the family's set-menu choices green when in, amber while waiting; adults' food not chosen amber", () => {
  assert.equal(allergyLineOf(mila().allergy).tone, "red");
  assert.equal(allergyLineOf(null).tone, "amber");
  const set = { setMenuEnabled: true, setMenuTemplate: { name: "ZZ TEST Set", items: [] } };
  const waiting = foodPaneOf(mila({ kitchenPlan: { ...mila().kitchenPlan!, ...set, setMenuSelectionStatus: { isSubmitted: false } } }), [], NOW);
  assert.deepEqual(waiting.kids.setMenuParts, { name: "Set menu: ZZ TEST Set", state: "waiting for the family's choices", tone: "amber" });
  assert.equal(waiting.kids.setMenu, "Set menu: ZZ TEST Set · waiting for the family's choices", "the words as before");
  const inNow = foodPaneOf(mila({ kitchenPlan: { ...mila().kitchenPlan!, ...set, setMenuSelectionStatus: { isSubmitted: true, submittedAt: "2026-11-23T05:00:00.000Z" } } }), [], NOW);
  assert.deepEqual([inNow.kids.setMenuParts?.state, inNow.kids.setMenuParts?.tone], ["the family's choices are in, 23 Nov", "green"]);
  assert.equal(foodPaneOf(mila(), [], NOW).kids.setMenuParts, null);
  // A party made since the release (its steps not done) with nothing chosen for the adults.
  const fresh = { kitchenPlan: { foodRequired: true, menus: { kids: [], adults: [] } }, beoStepsDoneAt: null };
  const unset = foodPaneOf(mila(fresh), attentionOf(reads({}, fresh)), NOW);
  assert.deepEqual([unset.adults.mode, unset.adults.lineTone], ["unset", "amber"]);
  assert.equal(foodPaneOf(mila(), [], NOW).adults.lineTone, null);
});

check("Money: the rows as the cells (paid green, owed amber, asked by a link 'Asked ฿3,000' amber, its link expired amber); the link's state (an open additional bill's amber is held by beo-record-panes.check)", () => {
  const quote = moneyPaneOf(mila(), ok(quoteAnswer(EVENT)), depositReading(request({})), NOW);
  assert.deepEqual(quote.rows.map((row) => [row.id, row.tone, row.amount, row.state]), [["deposit", "green", "฿3,000", null], ["still", "amber", "฿14,025", null]]);
  const asked = moneyPaneOf(mila({ oneDeposit: null }), noDeposit(), depositReading(request({ state: "requested", paidAt: null })), NOW);
  assert.deepEqual([asked.rows[0].tone, asked.rows[0].amount, asked.rows[0].state, asked.rows[0].words], ["amber", null, "Asked ฿3,000", "No deposit yet"]);
  const expired = moneyPaneOf(mila({ oneDeposit: null }), noDeposit(), depositReading(request({ state: "expired", paidAt: null })), NOW);
  assert.deepEqual([expired.rows[0].tone, expired.rows[0].state, expired.link?.chipTone], ["amber", "Link expired", "amber"]);
  const none = moneyPaneOf(mila({ oneDeposit: null }), noDeposit(), depositReading(), NOW);
  assert.deepEqual([none.rows[0].tone, none.rows[0].state], ["grey", null]);
  const sale = moneyPaneOf(mila(), ok(saleAnswer(EVENT)), null, NOW);
  assert.deepEqual([sale.rows[1].amount, sale.rows[1].tone], ["Paid", "green"]);
  // The payment link's state beside today's words.
  assert.equal(depositLinkToneOf({ state: "paid", closeReason: null }), "green");
  assert.equal(depositLinkToneOf({ state: "requested", closeReason: null }), "amber");
  assert.equal(depositLinkToneOf({ state: "expired", closeReason: null }), "amber");
  assert.equal(depositLinkToneOf({ state: "closed", closeReason: "gateway_refused" }), "red");
  assert.equal(depositLinkToneOf({ state: "closed", closeReason: "party_removed" }), "grey");
  assert.equal(depositLinkToneOf({ state: "closed", closeReason: "cancelled" }), "grey");
  assert.equal(quote.link?.chipTone, "green");
});

check("Family links: the menu choices green when in, amber not in yet, no tint with no set menu; the RSVP amber with no replies, green with replies in", () => {
  assert.equal(menuChoicesToneOf(mila()), null);
  assert.equal(menuChoicesToneOf(mila({ kitchenPlan: { setMenuEnabled: true, setMenuSelectionStatus: { isSubmitted: false } } })), "amber");
  assert.equal(menuChoicesToneOf(mila({ kitchenPlan: { setMenuEnabled: true, setMenuSelectionStatus: { isSubmitted: true } } })), "green");
  assert.equal(rsvpToneOf(undefined), "amber");
  assert.equal(rsvpToneOf({ total: 0 }), "amber");
  assert.equal(rsvpToneOf({ total: 3, attending: 2 }), "green");
});

// ─── 7. SCRUM-1127: the programme, the windows' banners, the set-menu banner ───────────────

const PROG_EVENT = "11111111-1111-4111-8111-000000001127";
const programmeSource = (): BeoProgrammeSource => ({
  startTime: "14:00",
  endTime: "17:00",
  suppressedSources: [],
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30" } },
  kitchenPlan: { foodRequired: true, cakeMode: "EXTERNAL", cakeTime: "16:00", cakeNotes: "Candles", menus: { adultsMode: "same", kidsFoodTime: "14:45", kids: [{ id: "k1", itemName: "Margherita", quantity: 2 }], adults: [] } },
  barPlan: { serviceTime: "14:45", items: [{ id: "d1", itemName: "Lemonade", quantity: 6 }] },
  activities: [
    { id: "a1", customName: "ZZ TEST Magician", startTime: "15:00", notes: null, outsideCompany: true, people: [], peopleEntries: [] },
    { id: "a2", customName: "ZZ TEST Balloon artist", startTime: "15:20", notes: null, outsideCompany: true, person: "ZZ Nok", people: ["ZZ Nok"], peopleEntries: [{ type: "employee", id: "e-nok", targetId: "t-nok", label: "ZZ Nok", count: null }] },
    { id: "a3", customName: "ZZ TEST Bubble Show", startTime: "15:45", notes: null, outsideCompany: false, people: [], peopleEntries: [] },
    { id: "a4", customName: "ZZ TEST Face painting", startTime: null, notes: null, outsideCompany: false, people: [], peopleEntries: [] },
    { id: "a5", customName: "", startTime: "16:30", notes: null, outsideCompany: false, people: [], peopleEntries: [] },
  ],
  rows: [{ id: "t1", label: "Birthday cake", offsetFromStartMinutes: 120, isSystemGenerated: false, sortOrder: 1 }],
  stepWords: [],
  billedShows: [{ id: "sel-1", name: "ZZ TEST Bubble Show", billable: true }],
});
const showQuote = (): TillBillingReading => {
  const q = quoteAnswer(PROG_EVENT);
  q.quote.lines.push({ role: "entertainment", label: "ZZ TEST Bubble Show", quantity: 1, unitSatang: 150_000, totalSatang: 150_000 });
  return ok(q);
};

check("SCRUM-1127: each programme state's tone, each window banner's and the set-menu banner's, with the words drawn on them (its own, ink, a text button's coral), meets 4.5:1", () => {
  const T = RECORD_TOKENS;
  const tones = new Set([
    ...Object.values(PROGRAMME_STATE_TONES),
    ...(["refused", "error", "loaded"] as const).map((kind) => windowBannerToneOf({ kind })),
    windowBannerToneOf({ kind: "error", tone: "amber" }),
    WINDOW_QUESTION_TONE,
    setMenuBannerToneOf({ chosen: true, choicesIn: true }),
    setMenuBannerToneOf({ chosen: true, choicesIn: false }),
  ]);
  assert.deepEqual([...tones].sort(), ["amber", "green", "neutral", "red"]);
  for (const tone of tones) {
    const c = RECORD_TONE_TOKENS[tone];
    for (const [words, colour] of [["its own words", c.text], ["ink", T.ink], ["a text button", T.accentText]] as const) {
      assert.ok(contrast(colour, c.fill) >= 4.5, `${tone}: ${words} ${contrast(colour, c.fill).toFixed(2)}:1`);
    }
  }
  assert.deepEqual(PROGRAMME_STATE_TONES, { outsideCompany: "neutral", onPosBill: "green", repeat: "amber", sameMoment: "amber", notSet: "amber" });
});

check("SCRUM-1127: the Programme part: an outside company's mark neutral (never amber or red), a show on the POS bill green, a likely repeat amber, an activity's 'Not set' amber; rows the BEO makes untinted; the party's end plain", () => {
  const read = programmeReadOf({ beo: mila(), programme: buildBeoProgramme(programmeSource()), till: showQuote() });
  const by = (name: string) => read.rows.find((r) => r.name === name)!;
  assert.deepEqual([by("ZZ TEST Magician").mark, by("ZZ TEST Magician").markTone], ["Not on the POS bill", "neutral"]);
  assert.deepEqual([by("ZZ TEST Balloon artist").mark, by("ZZ TEST Balloon artist").markTone], ["Outside company · not on the POS bill", "neutral"]);
  assert.deepEqual([by("ZZ TEST Bubble Show").mark, by("ZZ TEST Bubble Show").markTone], ["On the POS bill ฿1,500", "green"]);
  assert.deepEqual([by("Birthday cake").mark, by("Birthday cake").markTone], ['Looks like a repeat of "Cake moment"', "amber"]);
  assert.deepEqual(by("ZZ TEST Face painting").notSet, [PROGRAMME_NOT_SET.time]);
  const nameless = read.rows.find((r) => r.key === "entertainment::a5")!;
  assert.deepEqual([nameless.notSet, nameless.time], [[PROGRAMME_NOT_SET.name], "16:30"]);
  for (const r of read.rows.filter((x) => x.made)) assert.deepEqual([r.mark, r.markTone, r.notSet], [null, null, []], `${r.name}: quiet`);
  for (const r of read.rows.filter((x) => x.outsideCompany)) assert.equal(r.markTone, "neutral", `${r.name}: a plain fact, never amber or red`);
  assert.deepEqual(read.rows.filter((r) => r.end).map((r) => r.name), ["Party ends"]);
});

check("SCRUM-1127: the edit windows' banners in the send windows' colours: 'Changed by … at …' amber, a refusal red, what Load the newest kept neutral, an answer that never came amber, the question before a Save amber", () => {
  assert.equal(windowBannerToneOf({ kind: "refused" }), "amber");
  assert.equal(windowBannerToneOf({ kind: "error" }), "red");
  assert.equal(windowBannerToneOf({ kind: "loaded" }), "neutral");
  assert.equal(windowBannerToneOf({ kind: "error", tone: "amber" }), "amber");
  assert.equal(WINDOW_QUESTION_TONE, "amber");
});

/** A rule of the tones' style sheet by its selector: its body. */
const toneRule = (selector: string) => new RegExp(`${selector.replace(/[.[\]]/g, (m) => `\\${m}`)}\\{([^}]*)\\}`).exec(RECORD_TONES_CSS)?.[1] ?? "";

check("SCRUM-1127: a chip inside a line of words keeps the line's height (no row grows, no window scrolls more); in a window row's one line it cuts its own words and keeps its edge", () => {
  const line = toneRule(".beo-rec .br-chip.br-chip-line,.beo-send .br-chip.br-chip-line");
  assert.match(line, /display:inline;min-height:0/);
  assert.match(line, /line-height:18px/);
  assert.match(line, /white-space:inherit/, "cut with its line where the line is cut, wrapped where it wraps");
  // 16 and its two edges: the line's 18.
  assert.match(toneRule(".beo-rec .br-pw-sub .br-chip.br-chip-line"), /display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:top;line-height:16px/);
});

check("SCRUM-1127: the Food & Drinks window's set-menu banner: green once the family's choices are in, amber while they wait or no set menu is chosen; its tint runs the row with its button inside, the row's height kept", () => {
  assert.equal(setMenuBannerToneOf({ chosen: true, choicesIn: true }), "green");
  assert.equal(setMenuBannerToneOf({ chosen: true, choicesIn: false }), "amber");
  assert.equal(setMenuBannerToneOf({ chosen: false, choicesIn: true }), "amber");
  const banner = toneRule(".beo-rec .br-fw-setrow[data-tone]");
  assert.match(banner, /background:var\(--br-t-fill\)/);
  assert.match(banner, /padding:0 0 0 16px/, "no padding above or below: the row keeps its height");
  assert.match(toneRule(".beo-rec .br-fw-setrow[data-tone] .br-tb"), /margin-right:0/, "the button inside the tint, not beside it on white");
});

console.log(`beo-record-tones.check: ${checks} checks passed`);
