// seed: none — no database, no server, no browser: the Events page's money rules on their own.
//
// SCRUM-1100 (story H, H5; BUILD_PLAN.md 3.4, 4.8, R5; DESIGN.md section 3; decision D31 A) — THE
// EVENTS PAGE SHOWS THE POS'S FIGURES, OR SAYS "app estimate".
//
// The app adds nothing up for a party: its card, the calendar's month totals and the calendar
// preview read the POS's figures through one batch read (`GET /api/till-billing/parties`, the
// platform's `GET /otoapp/parties/billing`). Where the POS cannot answer, the app's own figure
// stands in, marked "app estimate"; where there is no figure at all, the words say why — never ฿0
// for an unknown. An event the POS never settles (a camp, a workshop) shows the app's own figure as
// before, unmarked.
//
//   1. which parties are asked: the POS's parties of the window, by day, at most one read's worth;
//   2. a card: the POS's total, green with a deposit; else the app's, marked; else nothing;
//   3. the month totals: the POS's sums; marked when any party's figure is the app's or unknown;
//      words, never ฿0, when no party's figure is known at all; a month the POS answered with
//      nothing owed is ฿0, known;
//   4. the calendar preview: the deposit and Still to pay from the POS; with no answer the app's
//      deposit marked, Still to pay in words, never ฿0;
//   5. the card, the totals and the preview agree with the batch read, figure for figure;
//   6. the days asked: the calendar's whole grid, so a preview of a day beside the month reads the POS;
//   7. the words send a manager to the POS's own button, “Take a deposit”.
//
// Run from apps/oto-app:
//   npx tsx tests/events-pos-money.check.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP_ESTIMATE, BEO_DEPOSIT_AT_THE_POS, BEO_DEPOSIT_AT_THE_POS_SHORT, EVENT_MONEY_FROM_THE_POS } from "../shared/beoDepositManager";
import type { PosMoneyReading } from "../shared/tillBilling";
import { POS_MONEY_MAX, cardMoneyOf, monthMoneyOf, posMoneyIdsOf, posMoneyWindowOf, previewMoneyOf, type EventMoneyRow } from "../client/src/lib/events-pos-money";

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const party = (n: number, over: Partial<EventMoneyRow> = {}): EventMoneyRow => ({
  id: id(n),
  eventType: "birthday",
  eventDate: "2026-12-12",
  billing: { totalCalculated: 18_000, depositPaid: true, depositPaidAmount: 3_000, prepaymentReceived: 3_000, depositDate: "2026-12-01" },
  ...over,
});
const read = (parties: PosMoneyReading["parties"]): PosMoneyReading => ({ readAt: "2026-12-03T08:00:00.000Z", parties });
const ok = (totalSatang: number, depositSatang: number, stillToPaySatang: number, state: "quote" | "sale" = "quote") =>
  ({ status: "ok", state, totalSatang, depositSatang, stillToPaySatang }) as const;
const down = { status: "not_reachable", message: "The till did not answer." } as const;

await check("which parties are asked: the POS's parties in the window, first by day, at most one read's worth", () => {
  const events: EventMoneyRow[] = [
    party(1, { eventDate: "2026-12-20" }),
    party(2, { eventDate: "2026-12-02" }),
    party(3, { eventType: "private_event", eventDate: "2026-12-10" }),
    party(4, { eventType: "school_group", eventDate: "2026-12-11" }),
    party(5, { eventType: "camp", eventDate: "2026-12-05" }),
    party(6, { eventType: "workshop", eventDate: "2026-12-05" }),
    party(7, { eventDate: "2026-11-30" }),
    party(8, { eventDate: "2027-01-01" }),
  ];
  assert.deepEqual(posMoneyIdsOf(events, { from: "2026-12-01", to: "2026-12-31" }), [id(2), id(3), id(4), id(1)]);
  const many = Array.from({ length: POS_MONEY_MAX + 20 }, (_, i) => party(100 + i, { eventDate: `2026-12-${String(1 + (i % 28)).padStart(2, "0")}` }));
  const asked = posMoneyIdsOf(many, { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(asked.length, POS_MONEY_MAX);
  assert.equal(new Set(asked).size, asked.length, "each once");
  assert.equal(POS_MONEY_MAX, 200);
});

await check("a card: the POS's total (green with a deposit); without an answer the app's, marked 'app estimate'; with neither, nothing — never ฿0", () => {
  const p = party(1);
  assert.deepEqual(cardMoneyOf(p, read({ [p.id]: ok(2_090_000, 300_000, 1_790_000) })), { words: "฿20,900", estimate: false, depositPaid: true });
  assert.deepEqual(cardMoneyOf(p, read({ [p.id]: ok(2_090_000, 0, 2_090_000) })), { words: "฿20,900", estimate: false, depositPaid: false });
  for (const reading of [undefined, read({}), read({ [p.id]: down }), read({ [p.id]: { status: "no_quote", message: "No package" } })]) {
    assert.deepEqual(cardMoneyOf(p, reading), { words: "฿18,000", estimate: true, depositPaid: true });
  }
  // An answer of another shape (a server before the route, a stand-in) is no answer: the app's own, marked.
  for (const odd of [[], {}, { parties: [] }] as unknown as PosMoneyReading[]) {
    assert.deepEqual(cardMoneyOf(p, odd), { words: "฿18,000", estimate: true, depositPaid: true });
  }
  const bare = party(2, { billing: null });
  assert.equal(cardMoneyOf(bare, read({ [bare.id]: down })), null, "no POS figure, no app figure: nothing on the card");
  assert.equal(cardMoneyOf(party(3, { billing: { totalCalculated: 0 } }), undefined), null);
  // A known ฿0 from the POS is a figure; it is shown.
  assert.deepEqual(cardMoneyOf(bare, read({ [bare.id]: ok(0, 0, 0, "sale") })), { words: "฿0", estimate: false, depositPaid: false });
  // An event the POS never settles: the app's own figure, as before, unmarked.
  const camp = party(4, { eventType: "camp" });
  assert.deepEqual(cardMoneyOf(camp, read({ [camp.id]: down })), { words: "฿18,000", estimate: false, depositPaid: true });
  assert.equal(APP_ESTIMATE, "app estimate");
});

await check("the month totals: the POS's sums; marked when a party's figure is the app's; words, never ฿0, when none is known; a known ฿0 is ฿0", () => {
  const a = party(1);
  const b = party(2, { eventType: "private_event", billing: { totalCalculated: 9_000, depositPaid: false } });
  const camp = party(3, { eventType: "camp", billing: { totalCalculated: 5_000, depositPaid: true, depositPaidAmount: 1_000 } });
  // Every party answered: the POS's figures, the camp's own beside them.
  const all = monthMoneyOf([a, b, camp], read({ [a.id]: ok(2_090_000, 300_000, 1_790_000), [b.id]: ok(1_000_000, 0, 1_000_000) }), false);
  assert.deepEqual(all, {
    events: 3,
    revenue: { words: "฿35,900", estimate: false },
    deposits: { words: "฿4,000", estimate: false },
    confirmed: 2,
  });
  // One party not answered: its app figure stands in, and the totals say so.
  const one = monthMoneyOf([a, b, camp], read({ [a.id]: ok(2_090_000, 300_000, 1_790_000), [b.id]: down }), false);
  assert.deepEqual(one.revenue, { words: "฿34,900", estimate: true });
  assert.deepEqual(one.deposits, { words: "฿4,000", estimate: true });
  // A party with no figure anywhere: the sum of what is known, marked.
  const bare = party(4, { billing: null });
  const someUnknown = monthMoneyOf([a, bare], read({ [a.id]: ok(2_090_000, 300_000, 1_790_000), [bare.id]: down }), false);
  assert.deepEqual(someUnknown.revenue, { words: "฿20,900", estimate: true });
  // No party's figure known, none estimated: words, never ฿0.
  const none = monthMoneyOf([bare, party(5, { billing: null })], read({}), false);
  assert.deepEqual(none.revenue, { words: "POS not reachable", estimate: false });
  assert.deepEqual(none.deposits, { words: "POS not reachable", estimate: false });
  assert.deepEqual(monthMoneyOf([bare], undefined, true).revenue, { words: "Reading the POS…", estimate: false });
  // The POS answered every party and nothing is owed or paid: a known ฿0.
  const zero = monthMoneyOf([bare], read({ [bare.id]: ok(0, 0, 0) }), false);
  assert.deepEqual([zero.revenue, zero.deposits], [{ words: "฿0", estimate: false }, { words: "฿0", estimate: false }]);
  // A month with no events at all is a known nothing.
  assert.deepEqual(monthMoneyOf([], undefined, false).revenue, { words: "฿0", estimate: false });
  // Review of H5: a month whose only known figure is another event's ฿0 (a camp priced at nothing)
  // and whose parties the POS could not answer is not "฿0": nothing of the parties is known.
  const freeCamp = party(6, { eventType: "camp", billing: { totalCalculated: 0, depositPaid: false } });
  const unknownBeside = monthMoneyOf([freeCamp, bare], read({ [bare.id]: down }), false);
  assert.deepEqual(unknownBeside.revenue, { words: "POS not reachable", estimate: false });
  assert.deepEqual(unknownBeside.deposits, { words: "POS not reachable", estimate: false });
  assert.deepEqual(monthMoneyOf([freeCamp, bare], undefined, true).deposits, { words: "Reading the POS…", estimate: false });
  // A party the POS could not answer whose app figure is known: that figure stands in, marked, beside the ฿0.
  const unknownDeposit = monthMoneyOf([freeCamp, party(7, { billing: { totalCalculated: 9_000, depositPaid: false } })], read({}), false);
  assert.deepEqual(unknownDeposit.revenue, { words: "฿9,000", estimate: true });
  assert.deepEqual(unknownDeposit.deposits, { words: "POS not reachable", estimate: false });
});

await check("which days are asked: the calendar's whole grid (the days of the months beside it a preview opens too); the board and the list this month and the next weeks", () => {
  // December 2026 starts on a Tuesday and ends on a Thursday: the grid runs Monday 30 Nov to Sunday 3 Jan.
  const december = new Date(2026, 11, 15, 12, 0, 0);
  const today = new Date(2026, 11, 3, 9, 0, 0);
  assert.deepEqual(posMoneyWindowOf("calendar", december, today), { from: "2026-11-30", to: "2027-01-03" });
  assert.deepEqual(posMoneyWindowOf("list", december, today), { from: "2026-12-01", to: "2027-02-03" });
  assert.deepEqual(posMoneyWindowOf("kanban", december, today), { from: "2026-12-01", to: "2027-02-03" });
  // A party on the grid's leading day is asked, so its preview reads the POS, never "POS not reachable".
  const leading = party(1, { eventDate: "2026-11-30" });
  assert.deepEqual(posMoneyIdsOf([leading], posMoneyWindowOf("calendar", december, today)), [leading.id]);
});

await check("the words point at the POS's own button: a deposit already paid in cash or by transfer is taken with “Take a deposit” on the party's page", () => {
  const posPage = readFileSync(new URL("../../pos/src/components/parties/PartyDetail.tsx", import.meta.url), "utf8");
  assert.match(posPage, /<PiggyBank[^>]*\/>\s*Take a deposit\s*<\/Button>/, "the POS's party page names its button “Take a deposit”");
  for (const words of [BEO_DEPOSIT_AT_THE_POS, BEO_DEPOSIT_AT_THE_POS_SHORT, EVENT_MONEY_FROM_THE_POS]) {
    assert.match(words, /“Take a deposit”/, words);
    assert.doesNotMatch(words, /as a party payment/, "no button of the POS is called a party payment");
  }
});

await check("the calendar preview: the deposit and Still to pay from the POS; with no answer the app's deposit marked and Still to pay in words, never ฿0", () => {
  const p = party(1);
  assert.deepEqual(previewMoneyOf(p, read({ [p.id]: ok(2_090_000, 300_000, 1_790_000) }), false), {
    deposit: { words: "฿3,000", estimate: false },
    still: { words: "฿17,900", estimate: false },
  });
  assert.deepEqual(previewMoneyOf(p, read({ [p.id]: ok(2_090_000, 0, 2_090_000) }), false).deposit, { words: "No deposit yet", estimate: false });
  assert.deepEqual(previewMoneyOf(p, read({ [p.id]: ok(2_090_000, 300_000, 0, "sale") }), false).still, { words: "Paid", estimate: false });
  const noAnswer = previewMoneyOf(p, read({ [p.id]: down }), false);
  assert.deepEqual(noAnswer, { deposit: { words: "฿3,000", estimate: true }, still: { words: "POS not reachable", estimate: false } });
  const bare = party(2, { billing: null });
  assert.deepEqual(previewMoneyOf(bare, read({ [bare.id]: down }), false), {
    deposit: { words: "POS not reachable", estimate: false },
    still: { words: "POS not reachable", estimate: false },
  });
  assert.deepEqual(previewMoneyOf(bare, read({ [bare.id]: { status: "no_quote", message: "x" } }), false).still, { words: "No quote from the POS", estimate: false });
  assert.deepEqual(previewMoneyOf(bare, undefined, true).still, { words: "Reading the POS…", estimate: false });
  // An event the POS never settles: its own deposit, no Still to pay line.
  const camp = party(3, { eventType: "camp" });
  assert.deepEqual(previewMoneyOf(camp, undefined, false), { deposit: { words: "฿3,000", estimate: false }, still: null });
  // Nothing in any answer reads ฿0 for an unknown.
  for (const r of [noAnswer, previewMoneyOf(bare, read({}), false)]) {
    for (const cell of [r.deposit, r.still]) assert.notEqual(cell?.words, "฿0");
  }
});

await check("one figure everywhere: the card, the totals and the preview read the batch read's own figures", () => {
  const events = [party(1), party(2, { eventDate: "2026-12-13" }), party(3, { eventDate: "2026-12-14" })];
  const answer = read({
    [id(1)]: ok(2_090_000, 300_000, 1_790_000),
    [id(2)]: ok(1_690_000, 500_000, 1_190_000),
    [id(3)]: ok(1_702_500, 0, 1_702_500, "sale"),
  });
  const cards = events.map((e) => cardMoneyOf(e, answer)!.words);
  assert.deepEqual(cards, ["฿20,900", "฿16,900", "฿17,025"]);
  const month = monthMoneyOf(events, answer, false);
  assert.equal(month.revenue.words, "฿54,825");
  assert.equal(month.deposits.words, "฿8,000");
  assert.equal(month.confirmed, 2);
  assert.deepEqual(events.map((e) => previewMoneyOf(e, answer, false).still!.words), ["฿17,900", "฿11,900", "฿17,025"]);
});

console.log(`events-pos-money.check: ${checks} checks passed`);
process.exit(checks === 7 ? 0 : 1);
