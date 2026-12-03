// The kept pictures: each raw picture was looked at before this step; composites are drawn on a local
// page with no network. Every name met was masked on the raw pictures (none of the record pictures
// shows a real name: only the invented parties).
const { st, save, WORK } = S;
st.phase = '08-compose';
const w = (n) => `${WORK}/${n}`;
const P1137 = 'C:/oto-lanes/beo-typed-deposit-1167-20261204/docs/qa/proof-2026-12-03/SCRUM-1137/staging/attempt-01/p01-on-floresta-nothing-to-type.png';
const kept = [];
const c1 = await S.composite('c01.png', 'Robinson Chalong (record on, deposits typed): the invented party with no package, before any deposit; the December totals say why they have no figure', [
  { path: w('r-before-record-1440.png'), caption: 'The record at 1440: no deposit and no quote, as before. The Money part: "price from the POS" and its two lines' },
  { path: w('r-chalong-before-totals.png'), caption: 'Events calendar, December at Robinson Chalong: "No quote from the POS" (it read "POS not reachable" before this change)' },
], 760);
kept.push(S.keep(c1, 'p01-chalong-before-no-deposit-no-quote.png', 'before: no deposit, no quote; month totals No quote from the POS'));
kept.push(S.keep(w('r-typed-2000-record-1440.png'), 'p02-chalong-typed-2000-record-1440.png', '฿2,000 typed in the record: Deposit fact and Money row green, Still to pay keeps No quote'));
kept.push(S.keep(w('r-typed-2000-record-820.png'), 'p03-chalong-typed-2000-tablet-820.png', 'upright tablet 820: 3 Dec · in the BEO, No POS quote, nothing cut'));
const c4 = await S.composite('c04.png', 'Phone (390): the overview and the Money page, ฿2,000 typed', [
  { path: w('r-typed-2000-phone-home.png'), caption: 'Overview: Deposit "฿2,000 paid / 3 Dec · in the BEO" (green), Still to pay "No POS quote"' },
  { path: w('r-typed-2000-phone-money.png'), caption: 'Money page: "Price from the POS"; Paid 3 Dec, recorded in the BEO ฿2,000; Still to pay No quote with its reason' },
], 400);
kept.push(S.keep(c4, 'p04-chalong-typed-2000-phone-390.png', 'phone overview and Money page'));
const c5 = await S.composite('c05.png', 'Changed to ฿2,500 on the Events page\'s Edit Event; the record reads it', [
  { path: w('r-edit-event-2500.png'), caption: 'Edit Event: Prepayment Amount 2500 (was 2000), 3 Dec; Update answered 200' },
  { path: w('r-edited-2500-summary-1440.png'), caption: 'The record\'s facts after: "฿2,500 paid · 3 Dec · recorded in the BEO", Still to pay "No quote from the POS"' },
  { path: w('r-edited-2500-pane-1440.png'), caption: 'The Money part after: Paid 3 Dec, recorded in the BEO ฿2,500' },
], 700);
kept.push(S.keep(c5, 'p05-chalong-edit-event-2500-record.png', 'Edit Event 2500 then the record'));
const c6 = await S.composite('c06.png', 'Events calendar, December 2026 at Robinson Chalong: the month totals', [
  { path: w('r-chalong-before-totals.png'), caption: 'Before any deposit: "No quote from the POS" for both totals' },
  { path: w('r-chalong-2000-totals.png'), caption: 'After ฿2,000 typed: Deposits Collected "฿2,000 app estimate"' },
  { path: w('r-chalong-2500-totals.png'), caption: 'After ฿2,500 on Edit Event: "฿2,500 app estimate"' },
], 1400);
kept.push(S.keep(c6, 'p06-chalong-december-totals.png', 'month totals before, 2000, 2500'));
const c7 = await S.composite('c07.png', 'Staff BEO, read as a PDF (nothing printed): the extras line', [
  { path: w('crop-paper-chalong.png'), caption: 'Robinson Chalong (deposits typed): "Extras on the bill: ZZ TEST Bubble Show · no money on this sheet"' },
  { path: w('crop-paper-floresta-on.png'), caption: 'Central Floresta (the POS takes deposits): "· deposit and bill on the POS, no money on this sheet", as before' },
], 760);
kept.push(S.keep(c7, 'p07-staff-beo-extras-line-both-parks.png', 'paper extras line both parks'));
const c8 = await S.composite('c08.png', 'Central Floresta (record on, the POS takes deposits): the Money part as on 3 December', [
  { path: w('r-floresta-record-1440.png'), caption: 'Today, "ZZ TEST 1028 Staff BEO", read only: "from the POS · read-only", "The POS holds the bill…", Deposit fact as before, "Take it at the POS with “Take a deposit”…"' },
  { path: P1137, caption: '3 December (SCRUM-1137 proof, before this change), for comparison' },
], 760);
kept.push(S.keep(c8, 'p08-floresta-on-money-words-unchanged.png', 'Floresta ON unchanged'));
save();
return kept;
