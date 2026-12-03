// seed: none — no database, no server, no browser. Not a Playwright file: the record's money
// models on their own.
//
// SCRUM-1167 (the BEO checked at Robinson Chalong the way the live app will run it, 4 December 2026:
// B1): A DEPOSIT THE PARTY HOLDS IS SHOWN WHETHER OR NOT THE POS QUOTES THE PARTY.
//
// On a party the platform cannot price (no package: `no_quote`) a manager typed a deposit; every
// home of the app showed it except the record, whose Deposit fact and Money row still read "No quote
// from the POS". The rule (PART_ROUTES.md 18.2, 24.2):
//
//   1. with no figures from the POS, the Deposit fact and the Money part's Deposit row show the
//      deposit the party holds in the words and tone they use with a quote: the amount, "paid", its
//      day and where it came from ("recorded in the BEO", "at the POS", by link, or the shares when
//      it came from two), green. The same party with a quote of that deposit reads word for word
//      the same;
//   2. Still to pay cannot be known without a quote: it keeps "No quote from the POS" with its
//      reason (whole in Money's note, in the steps' summary), never ฿0 and never "Paid";
//   3. the same in every state the platform answers with no figures (a park not linked, no POS set
//      up, an event it never settles), at every width (the upright and narrow lines), in the steps'
//      summary; "Reading the POS…" (a moment, before the POS answers) and a platform not reached
//      ("POS not reachable", D31: never a figure of the app's own in its place) are left as they were;
//   4. with no deposit and no quote nothing changes;
//   5. the deposit the party holds is the BEO's one deposit, or what was paid by link and at the POS
//      together when that is more (a write-back still on its way, as the platform reads it);
//   6. (W12) the Events page's month totals with every party quoted, none, some, and the platform
//      not reached: "POS not reachable" only for a platform not reached, "No quote from the POS"
//      when it answered so, the app's own figures marked "app estimate", never ฿0;
//   7. (W11) the Staff BEO's extras line: "no money on this sheet" alone where the park types its
//      deposits, today's words where the POS takes them; its route reads the party's park's setting.
//
// Run from apps/oto-app:
//   npx tsx tests/beo-typed-deposit.check.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beoAllergyOf } from "../shared/beoAllergy";
import type { PosMoneyReading, TillBillingReading } from "../shared/tillBilling";
import { monthMoneyOf, type EventMoneyRow } from "../client/src/lib/events-pos-money";
import type { PartyDepositReading, PartyDepositRequest } from "../shared/partyDeposit";
import { NO_QUOTE_WHY, heldDepositSatangOf, summaryOf, type RecordReads, type SummaryCell } from "../client/src/components/beo/record/recordModel";
import { RECORD_ASK_ANOTHER_BUTTON, RECORD_ASK_DEPOSIT_BUTTON, moneyPaneOf, type PaneRead } from "../client/src/components/beo/record/paneModel";
import { stepsSummaryOf } from "../client/src/components/beo/record/steps/stepsModel";
import { noQuoteAnswer, quoteAnswer } from "./fixtures/till-billing";

let checks = 0;
const check = (title: string, fn: () => void) => {
  fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

// ─── The invented party: Robinson Chalong's, no package ─────────────────────

const EVENT = "11111111-1111-4111-8111-000000001167";
const NOW = new Date("2026-12-04T08:45:00.000Z");
const REASON = noQuoteAnswer(EVENT).noQuote.message;
const party = (over: Partial<PaneRead> = {}): PaneRead => ({
  id: EVENT, title: "ZZ TEST 1167 party", eventType: "birthday", status: "upcoming", branchId: "park-chalong", eventDate: "2026-12-23", startTime: "14:00", endTime: "17:00",
  childName: "ZZ TEST Mila", kidTurningAge: 6, numChildren: 12, numAdults: 10, location: { name: "Party Room A" },
  branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" }, inboxConversationId: null, beoStepsDoneAt: "2026-12-03T00:00:00.000Z",
  createdAt: "2026-12-03T03:00:00.000Z", updatedAt: "2026-12-04T08:42:00.000Z",
  packageSnapshot: null, allergy: beoAllergyOf({}),
  oneDeposit: { amountThb: 2500, date: "2026-12-02" },
  ...over,
});
const ok = (billing: unknown): TillBillingReading => ({ status: "ok", billing: billing as never, readAt: "2026-12-04T08:42:00.000Z" });
const NO_QUOTE = ok(noQuoteAnswer(EVENT));
/** The same party with a quote whose deposit is `depositSatang` (the platform's figure). */
const quoted = (depositSatang: number): TillBillingReading => {
  const answer = quoteAnswer(EVENT);
  return ok({ ...answer, quote: { ...answer.quote, depositSatang, balanceSatang: answer.quote.totalSatang - depositSatang } });
};
const request = (over: Partial<PartyDepositRequest>): PartyDepositRequest => ({
  id: "req-1", eventId: EVENT, conversationId: "conv-1", amountSatang: 300_000, currency: "THB", state: "paid", paymentLink: null, linkExpiresAt: null,
  invoiceNo: "ZZ1167", requestedAt: "2026-11-22T05:00:00.000Z", remindedAt: null, handedOverAt: null, paidAt: "2026-11-23T05:00:00.000Z", closedAt: null,
  closeReason: null, depositBeforeSatang: 0, depositAfterSatang: 300_000, writeBack: null, ...over,
});
const posDeposit = (amountSatang: number) => ({
  id: `pos-${amountSatang}`, amountSatang, methodCode: "cash", kind: "deposit", takenAt: "2026-12-02T05:00:00.000Z", businessDate: "2026-12-02",
  writeBack: { editId: "e1", syncState: "synced" as const, syncError: null },
});
const depositReading = (requests: PartyDepositRequest[] = [], posDeposits: ReturnType<typeof posDeposit>[] = []): PartyDepositReading => ({
  status: "ok", readAt: "2026-12-04T08:42:00.000Z",
  answer: { eventId: EVENT, hasConversation: false, current: requests[0] ?? null, history: requests, posDeposits },
});
const reads = (beo: PaneRead, till: TillBillingReading | null, deposit: PartyDepositReading | null): RecordReads => ({ beo, till, deposit, statuses: null, activities: [], now: NOW });
const cellsOf = (r: RecordReads): { deposit: SummaryCell; still: SummaryCell } => {
  const cells = summaryOf(r);
  return { deposit: cells.find((c) => c.id === "deposit")!, still: cells.find((c) => c.id === "still")! };
};

/** The four ways a party comes to hold a deposit, as the record reads them. */
const HELD = [
  {
    how: "typed in the BEO (the setting off)",
    beo: party(),
    deposit: depositReading(),
    satang: 250_000,
    cell: ["฿2,500 paid", "2 Dec · recorded in the BEO", "2 Dec · in the BEO"],
    row: "Paid 2 Dec, recorded in the BEO",
  },
  {
    how: "taken at the POS (the setting on)",
    beo: party({ oneDeposit: { amountThb: 1000, date: "2026-12-02" } }),
    deposit: depositReading([], [posDeposit(100_000)]),
    satang: 100_000,
    cell: ["฿1,000 paid", "2 Dec · at the POS", "2 Dec · POS"],
    row: "Paid 2 Dec at the POS",
  },
  {
    how: "paid by link",
    beo: party({ oneDeposit: { amountThb: 3000, date: "2026-11-23" } }),
    deposit: depositReading([request({})]),
    satang: 300_000,
    cell: ["฿3,000 paid", "23 Nov · payment link", "23 Nov · link"],
    row: "Paid 23 Nov by payment link in the chat",
  },
  {
    how: "two shares: at the POS and typed in the BEO",
    beo: party({ oneDeposit: { amountThb: 4000, date: "2026-11-23" } }),
    deposit: depositReading([], [posDeposit(100_000)]),
    satang: 400_000,
    cell: ["฿4,000 paid", "23 Nov · at the POS", "23 Nov · POS"],
    row: "Paid 23 Nov: ฿1,000 at the POS, ฿3,000 recorded in the BEO",
  },
] as const;

// ─── 1, 2. The Deposit fact and the Money row show the deposit; Still to pay keeps its words ──

check("B1: with no quote, the Deposit fact shows the deposit the party holds (typed, at the POS, by link, two shares), green, word for word as with a quote", () => {
  for (const h of HELD) {
    const { deposit } = cellsOf(reads(h.beo, NO_QUOTE, h.deposit));
    assert.deepEqual([deposit.value, deposit.sub, deposit.upright?.value, deposit.upright?.sub], [h.cell[0], h.cell[1], h.cell[0], h.cell[2]], h.how);
    assert.equal(deposit.tone, "green", h.how);
    assert.equal(deposit.noFigure, undefined, `${h.how}: the cell holds a figure`);
    // No phone line of its own, as with a quote: a phone draws the wide words, or the upright short line where
    // the park types its deposits (PhoneRecord.tsx, held on screen by beo-typed-deposit-ui).
    assert.equal(deposit.phone, undefined, h.how);
    assert.equal(deposit.aria, `Deposit: ${h.cell[0]}, ${h.cell[1]}. Open Money`, h.how);
    // The same party with a quote of the same deposit: the same cell.
    const withQuote = cellsOf(reads(h.beo, quoted(h.satang), h.deposit)).deposit;
    assert.deepEqual(deposit, withQuote, `${h.how}: as with a quote`);
  }
});

check("B1: with no quote, Still to pay keeps 'No quote from the POS' and its reason, grey, short on a narrow cell, never ฿0 and never 'Paid' because a deposit exists", () => {
  for (const h of HELD) {
    const { still } = cellsOf(reads(h.beo, NO_QUOTE, h.deposit));
    assert.deepEqual([still.value, still.sub, still.tone, still.noFigure], ["No quote from the POS", NO_QUOTE_WHY, "grey", true], h.how);
    assert.deepEqual(still.upright, { value: "No POS quote", sub: NO_QUOTE_WHY }, h.how);
    assert.deepEqual(still.phone, { value: "No POS quote", sub: NO_QUOTE_WHY }, h.how);
    assert.equal(still.aria, `Still to pay: No quote from the POS. ${REASON}. Open Money`, h.how);
    assert.doesNotMatch(`${still.value} ${still.sub} ${still.aria}`, /฿|Paid/, h.how);
  }
});

check("B1: the Money part's Deposit row shows it as with a quote (the shares when it came from two); Still to pay and the note keep the reason whole; the button asks for another payment", () => {
  for (const h of HELD) {
    const pane = moneyPaneOf(h.beo, NO_QUOTE, h.deposit, NOW);
    const withQuote = moneyPaneOf(h.beo, quoted(h.satang), h.deposit, NOW);
    assert.deepEqual(pane.rows[0], withQuote.rows[0], `${h.how}: the row as with a quote`);
    assert.deepEqual([pane.rows[0].words, pane.rows[0].amount, pane.rows[0].tone, pane.rows[0].state], [h.row, h.cell[0].replace(" paid", ""), "green", null], h.how);
    assert.deepEqual(pane.rows[1], { id: "still", label: "Still to pay", words: "No quote from the POS", amount: null, tone: "grey", state: null }, h.how);
    assert.deepEqual(pane.problem, { headline: "No quote from the POS", detail: REASON }, `${h.how}: the reason whole in the note`);
    assert.equal(pane.breakdown, null, "no POS breakdown without a quote");
    assert.equal(pane.askLabel, RECORD_ASK_ANOTHER_BUTTON, `${h.how}: a deposit is paid, so another payment`);
  }
});

// ─── 3. Every state with no figures, every width, the steps' summary ──────────

check("the same in every state the platform answers with no figures (a park not linked, no POS set up, an event it never settles); a platform not reached and 'Reading the POS…' are left as they were", () => {
  const typed = HELD[0];
  for (const [till, still] of [
    [{ status: "not_linked", message: "ZZ TEST: not linked" }, "POS not reachable"],
    [{ status: "unconfigured", message: "ZZ TEST: no POS" }, "POS not reachable"],
    [{ status: "not_a_party", message: "ZZ TEST: not billed at the POS" }, "Not settled at the POS"],
  ] as const) {
    const r = reads(typed.beo, till as TillBillingReading, typed.deposit);
    const cells = cellsOf(r);
    assert.deepEqual([cells.deposit.value, cells.deposit.sub, cells.deposit.tone], [typed.cell[0], typed.cell[1], "green"], till.status);
    assert.deepEqual([cells.still.value, cells.still.tone, cells.still.noFigure], [still, "grey", true], till.status);
    const pane = moneyPaneOf(typed.beo, till as TillBillingReading, typed.deposit, NOW);
    assert.deepEqual([pane.rows[0].words, pane.rows[0].amount, pane.rows[0].tone], [typed.row, "฿2,500", "green"], till.status);
    assert.deepEqual([pane.rows[1].words, pane.rows[1].amount, pane.rows[1].tone], [still, null, "grey"], till.status);
  }
  // Before the POS answers: as before, a moment's words in both cells and both rows.
  const reading = cellsOf(reads(typed.beo, null, typed.deposit));
  assert.deepEqual([reading.deposit.value, reading.deposit.sub, reading.deposit.tone, reading.deposit.noFigure], ["Reading the POS…", "From the POS", "grey", true]);
  assert.deepEqual([reading.still.value, reading.still.sub, reading.still.tone], ["Reading the POS…", "From the POS", "grey"]);
  const readingPane = moneyPaneOf(typed.beo, null, typed.deposit, NOW);
  assert.deepEqual(readingPane.rows.map((row) => [row.words, row.amount, row.tone]), [["Reading the POS…", null, "grey"], ["Reading the POS…", null, "grey"]]);
  // A platform not reached says so, as before (D31, 2.6: never a figure of the app's own in its place): its
  // deposit reading is down with it as a rule, so where a deposit came from could not be said ("recorded in
  // the BEO" for one taken at the POS). Whatever the party holds, and whether or not its deposit reading answered.
  const down = { status: "not_reachable", message: "ZZ TEST: the POS did not answer" } as TillBillingReading;
  for (const h of HELD) {
    for (const deposit of [h.deposit, { status: "not_reachable", message: "ZZ TEST" } as const, null]) {
      const cells = cellsOf(reads(h.beo, down, deposit));
      for (const cell of [cells.deposit, cells.still]) {
        assert.deepEqual([cell.value, cell.sub, cell.tone, cell.noFigure], ["POS not reachable", "Try again from Money", "grey", true], `${h.how}: ${cell.id}`);
      }
      const pane = moneyPaneOf(h.beo, down, deposit, NOW);
      assert.deepEqual(pane.rows.map((row) => [row.words, row.amount, row.tone]), [["POS not reachable", null, "grey"], ["POS not reachable", null, "grey"]], h.how);
      assert.deepEqual(pane.problem, { headline: "POS not reachable", detail: "ZZ TEST: the POS did not answer" }, h.how);
    }
  }
});

check("the new party's steps: the summary's money shows the deposit, green, and Still to pay says the POS's reason itself", () => {
  const money = stepsSummaryOf(reads(HELD[0].beo, NO_QUOTE, HELD[0].deposit))[3]!;
  assert.deepEqual([money.label, money.valueLabel, money.value, money.sub, money.tone], ["Money · from the POS", "Deposit", "฿2,500 paid", "2 Dec · recorded in the BEO", "green"]);
  assert.deepEqual(money.second, { label: "Still to pay", value: "No quote from the POS", sub: REASON, tone: "grey" });
});

// ─── 4. No deposit and no quote: nothing changes ──────────────────────────────

check("no deposit and no quote: both facts and both rows read as before ('No quote from the POS', grey, no figure); the button asks for the deposit", () => {
  for (const [beo, deposit] of [
    [party({ oneDeposit: null }), depositReading()],
    [party({ oneDeposit: { amountThb: 0, date: null } }), depositReading([request({ state: "requested", paidAt: null })])],
    [party({ oneDeposit: undefined }), null],
    [party({ oneDeposit: { amountThb: 0, date: "2026-12-02" } }), { status: "not_reachable", message: "ZZ TEST" } as const],
  ] as const) {
    const cells = cellsOf(reads(beo, NO_QUOTE, deposit as PartyDepositReading | null));
    for (const cell of [cells.deposit, cells.still]) {
      assert.deepEqual([cell.value, cell.sub, cell.tone, cell.noFigure], ["No quote from the POS", NO_QUOTE_WHY, "grey", true]);
      assert.deepEqual(cell.upright, { value: "No POS quote", sub: NO_QUOTE_WHY });
      assert.deepEqual(cell.phone, { value: "No POS quote", sub: NO_QUOTE_WHY });
    }
    const pane = moneyPaneOf(beo, NO_QUOTE, deposit as PartyDepositReading | null, NOW);
    assert.deepEqual(pane.rows.map((row) => [row.words, row.amount, row.tone, row.state]), [["No quote from the POS", null, "grey", null], ["No quote from the POS", null, "grey", null]]);
    assert.equal(pane.askLabel, RECORD_ASK_DEPOSIT_BUTTON);
  }
  // A link asked and not paid is not a deposit held.
  assert.equal(heldDepositSatangOf(party({ oneDeposit: null }), depositReading([request({ state: "requested", paidAt: null })])), 0);
});

check("with a quote nothing changes: the deposit and Still to pay are the POS's own figures, whatever the BEO holds", () => {
  // The POS counts ฿3,000; the BEO's own deposit reads ฿2,500 (a write it has not taken yet): the POS's figure stands.
  const cells = cellsOf(reads(party(), quoted(300_000), depositReading()));
  assert.deepEqual([cells.deposit.value, cells.deposit.sub, cells.deposit.tone], ["฿3,000 paid", "2 Dec · recorded in the BEO", "green"]);
  assert.deepEqual([cells.still.value, cells.still.tone], ["฿14,025", "amber"]);
  const none = cellsOf(reads(party(), quoted(0), depositReading()));
  assert.deepEqual([none.deposit.value, none.deposit.sub, none.deposit.tone], ["No deposit", "None taken yet", "grey"]);
  const pane = moneyPaneOf(party(), quoted(0), depositReading(), NOW);
  assert.deepEqual([pane.rows[0].words, pane.rows[0].amount, pane.askLabel], ["No deposit yet", null, RECORD_ASK_DEPOSIT_BUTTON]);
});

// ─── 5. What the party holds ─────────────────────────────────────────────────

check("the deposit the party holds: the BEO's one deposit; what was paid by link and at the POS together when that is more (a write-back on its way); whole baht", () => {
  assert.equal(heldDepositSatangOf(party(), depositReading()), 250_000);
  assert.equal(heldDepositSatangOf(party(), null), 250_000, "the POS's reading not back: the BEO's own");
  assert.equal(heldDepositSatangOf(party(), { status: "not_reachable", message: "ZZ TEST" }), 250_000);
  assert.equal(heldDepositSatangOf(party({ oneDeposit: null }), depositReading([request({})], [posDeposit(100_000)])), 400_000, "a link and a POS deposit not written back yet");
  assert.equal(heldDepositSatangOf(party({ oneDeposit: { amountThb: 4000, date: null } }), depositReading([request({})])), 400_000, "the BEO's deposit already holds the link's");
  assert.equal(heldDepositSatangOf(party({ oneDeposit: { amountThb: -50, date: null } }), null), 0);
  assert.equal(heldDepositSatangOf(party({ oneDeposit: { amountThb: "2500" as unknown as number, date: null } }), null), 250_000, "a figure read as text");
  // A deposit on its way is shown with no day when the BEO names none, as with a quote.
  const waiting = cellsOf(reads(party({ oneDeposit: null }), NO_QUOTE, depositReading([], [posDeposit(100_000)]))).deposit;
  assert.deepEqual([waiting.value, waiting.sub, waiting.tone], ["฿1,000 paid", "at the POS", "green"]);
});

// ─── SCRUM-1167 fault 2 (W12): the Events page's month totals ─────────────────
//
// At Robinson Chalong the platform answered "no quote" for a party with no package, yet the
// month's Deposits Collected read "POS not reachable", as an outage. The totals follow PART_ROUTES
// 24.3: the POS's sums; a party it gave no figure for stands in with the app's own, marked "app
// estimate"; with nothing counted, words that say why (never ฿0): "POS not reachable" only when the
// platform could not be reached; "No quote from the POS" when it answered that it cannot price them.

const row = (n: number, over: Partial<EventMoneyRow> = {}): EventMoneyRow => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, eventType: "birthday", eventDate: "2026-12-23", billing: null, ...over,
});
const batch = (parties: PosMoneyReading["parties"]): PosMoneyReading => ({ readAt: "2026-12-04T08:42:00.000Z", parties });
const priced = (totalSatang: number, depositSatang: number) => ({ status: "ok", state: "quote", totalSatang, depositSatang, stillToPaySatang: totalSatang - depositSatang }) as const;
const noQuote = { status: "no_quote", message: REASON } as const;
const down = { status: "not_reachable", message: "The till did not answer." } as const;

check("fault 2: every party quoted: the POS's sums, unmarked", () => {
  const [a, b] = [row(1), row(2)];
  const month = monthMoneyOf([a, b], batch({ [a.id]: priced(1_400_000, 0), [b.id]: priced(2_000_000, 250_000) }), false);
  assert.deepEqual(month, { events: 2, revenue: { words: "฿34,000", estimate: false }, deposits: { words: "฿2,500", estimate: false }, confirmed: 1 });
});

check("fault 2: no party quoted and nothing of the app's: both totals say 'No quote from the POS', never 'POS not reachable', never ฿0", () => {
  const [a, b] = [row(1), row(2)];
  const month = monthMoneyOf([a, b], batch({ [a.id]: noQuote, [b.id]: noQuote }), false);
  assert.deepEqual([month.revenue, month.deposits], [{ words: "No quote from the POS", estimate: false }, { words: "No quote from the POS", estimate: false }]);
  // Commit 2f028c1d5's rule kept: a free camp's ฿0 beside them does not make the month ฿0.
  const camp = row(3, { eventType: "camp", billing: { totalCalculated: 0, depositPaid: false } });
  const withCamp = monthMoneyOf([camp, a, b], batch({ [a.id]: noQuote, [b.id]: noQuote }), false);
  assert.deepEqual([withCamp.revenue, withCamp.deposits], [{ words: "No quote from the POS", estimate: false }, { words: "No quote from the POS", estimate: false }]);
});

check("fault 2: no party quoted, a deposit typed on one: that deposit stands in, marked 'app estimate'; the revenue says why it has none", () => {
  const typed = row(1, { billing: { depositPaid: true, depositPaidAmount: 2_500, prepaymentReceived: 2_500, depositDate: "2026-12-02" } });
  const month = monthMoneyOf([typed, row(2)], batch({ [typed.id]: noQuote, [row(2).id]: noQuote }), false);
  assert.deepEqual([month.revenue, month.deposits, month.confirmed], [{ words: "No quote from the POS", estimate: false }, { words: "฿2,500", estimate: true }, 1]);
});

check("fault 2 (W12 as seen): some parties quoted: the quoted sum marked where a party stands in; Deposits Collected with no deposit anywhere says 'No quote from the POS'", () => {
  const [quotedParty, unpriced] = [row(1), row(2)];
  const month = monthMoneyOf([quotedParty, unpriced], batch({ [quotedParty.id]: priced(1_400_000, 0), [unpriced.id]: noQuote }), false);
  assert.deepEqual(month.revenue, { words: "฿14,000", estimate: true });
  assert.deepEqual(month.deposits, { words: "No quote from the POS", estimate: false });
  // With a deposit on the quoted party: the POS's figure, marked because the other party stands in.
  const paid = monthMoneyOf([quotedParty, unpriced], batch({ [quotedParty.id]: priced(1_400_000, 250_000), [unpriced.id]: noQuote }), false);
  assert.deepEqual(paid.deposits, { words: "฿2,500", estimate: true });
});

check("fault 2: the platform not reached: 'POS not reachable' (no answer, no entry for the party, a failed read); 'Reading the POS…' while it reads; an outage beside a no-quote party is said as the outage", () => {
  const [a, b] = [row(1), row(2)];
  for (const reading of [batch({ [a.id]: down, [b.id]: down }), batch({}), undefined]) {
    const month = monthMoneyOf([a, b], reading, false);
    assert.deepEqual([month.revenue, month.deposits], [{ words: "POS not reachable", estimate: false }, { words: "POS not reachable", estimate: false }]);
  }
  assert.deepEqual(monthMoneyOf([a, b], undefined, true).deposits, { words: "Reading the POS…", estimate: false });
  const mixed = monthMoneyOf([a, b], batch({ [a.id]: noQuote, [b.id]: down }), false);
  assert.deepEqual([mixed.revenue, mixed.deposits], [{ words: "POS not reachable", estimate: false }, { words: "POS not reachable", estimate: false }]);
  // The platform answered for a park not linked to it: the card's and the preview's words.
  const unlinked = monthMoneyOf([a], batch({ [a.id]: { status: "not_linked", message: "x" } }), false);
  assert.deepEqual(unlinked.deposits, { words: "Park not linked to the POS", estimate: false });
});

// ─── SCRUM-1167 fault 3 (W11): the Staff BEO's extras line ──────────────────────
//
// "· deposit and bill on the POS, no money on this sheet" is untrue where a manager types the deposit
// (the setting off, every park of the live app): there it says only that no money is on the sheet.
// Where the POS takes deposits it prints exactly what it prints today.

process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1167";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= "zz-test-1167-session-secret-zz-test-1167-session-secret";
// The PDF module reads the app's config, which wants a database address; nothing here connects to one.
process.env.DATABASE_URL ??= "postgres://zz-test-1167@127.0.0.1:1/none";
const { beoPdfHtml } = await import("../server/pdf");
const { milaParty, normalParty } = await import("./fixtures/beo-staff-print");

const textOf = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ").trim();
/** One block of the Staff BEO, by its `data-part`. */
const partOf = (html: string, name: string) => {
  const at = html.indexOf(`data-part="${name}"`);
  if (at < 0) return "";
  const end = html.indexOf("</section>", at);
  return html.slice(at, end < 0 ? undefined : end);
};
const TODAY_WORDS = "Extras on the bill: ZZ TEST Bubble Show · deposit and bill on the POS, no money on this sheet";

const papers: [string, () => Promise<void>][] = [
  ["fault 3 (W11): the setting off: the extras line says only that there is no money on this sheet", async () => {
    const party = textOf(partOf(await beoPdfHtml({ ...milaParty, posTakesDeposits: false }), "party"));
    assert.ok(party.includes("Extras on the bill: ZZ TEST Bubble Show · no money on this sheet"), party);
    assert.doesNotMatch(party, /deposit and bill on the POS|deposit/i);
  }],
  ["fault 3 (W11): the setting on, or a paper made without it: exactly today's words", async () => {
    for (const on of [true, undefined]) {
      const party = textOf(partOf(await beoPdfHtml({ ...milaParty, posTakesDeposits: on }), "party"));
      assert.ok(party.includes(TODAY_WORDS), `${on}: ${party}`);
    }
    // The whole paper is the same with the setting on as with no word of it, byte for byte.
    assert.equal(await beoPdfHtml({ ...milaParty, posTakesDeposits: true, printedAt: "2026-12-04T08:00:00.000Z" }), await beoPdfHtml({ ...milaParty, printedAt: "2026-12-04T08:00:00.000Z" }));
    // A party with no show on the POS bill prints no extras line in either state.
    for (const on of [true, false]) assert.equal(textOf(partOf(await beoPdfHtml({ ...normalParty, posTakesDeposits: on }), "party")).includes("Extras on the bill"), false);
  }],
  ["fault 3 (W11): the Staff BEO's route reads the party's own park's setting on the server, as the deposit's doors do", async () => {
    const routes = readFileSync(new URL("../server/beo-routes.ts", import.meta.url), "utf8");
    const at = routes.indexOf('app.get("/api/events/:eventId/beo/pdf"');
    assert.ok(at > 0, "the Staff BEO's route");
    const route = routes.slice(at, routes.indexOf("app.get(", at + 10));
    assert.match(route, /const pdfData = \{ \.\.\.\(await beoPrintDataOf\(event\)\), posTakesDeposits: await posTakesDepositsAt\(event\) \};/);
    assert.match(route, /const pdfBuffer = await generateBeoPdf\(pdfData\);/);
    // The Kitchen sheet carries no extras line: its route is unchanged.
    const kitchenAt = routes.indexOf('app.get("/api/events/:eventId/beo/kitchen-pdf"');
    assert.ok(kitchenAt > 0, "the Kitchen sheet's route");
    assert.doesNotMatch(routes.slice(kitchenAt, routes.indexOf("app.", kitchenAt + 10)), /posTakesDeposits/);
  }],
];
for (const [title, run] of papers) {
  await run();
  checks += 1;
  console.log(`  ok  ${title}`);
}

console.log(`beo-typed-deposit.check: ${checks} checks passed`);
process.exit(checks === 16 ? 0 : 1);
