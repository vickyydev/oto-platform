// The pictures kept (each raw picture looked at first): the phone pages side by side, then each kept
// picture copied into the proof folder under its own name.
const { st, save, composite, keep } = S;
st.phase = '07-keep';
await composite('e-phone-pages.png', 'The phone till (390 wide, reception, invented till): (a) the party with no package, (b) the settled party', [
  { path: `${S.WORK}/e-phone-a-bill.png`, caption: '(a) ZZ TEST SCRUM-1139 no package' },
  { path: `${S.WORK}/e-phone-b-bill.png`, caption: '(b) ZZ TEST SCRUM-1100 deposit, settled' },
]);
const kept = [
  keep('a-no-package-pos-beside-record.png', 'p01-no-package-pos-beside-record.png', '(a) no package: POS page at 1440 (No price yet, a dash, the reason, Cannot be settled yet) beside the BEO record (No quote from the POS, the same reason)'),
  keep('a-pos-1024.png', 'p02-no-package-pos-1024.png', '(a) no package: POS page at 1024 wide, the reason under the wrapped action row and in the bill'),
  keep('b-pos-beside-breakdown.png', 'p03-settled-pos-beside-breakdown.png', '(b) settled: POS page (Receipt Z718-000009, Total ฿17600, Deposit paid −฿3000, Cash −฿14600) beside the record POS breakdown'),
  keep('c-pos-beside-breakdown.png', 'p04-refunded-pos-beside-breakdown.png', '(c) settled then refunded the same day: POS page (Settlement refunded, refund note, the ฿500 deposit stays) beside the record POS breakdown'),
  keep('d-pos-1440.png', 'p05-priced-not-settled-pos.png', '(d) priced, not settled: POS page as before (Total ฿17600, Deposit paid −฿2000, Outstanding ฿15600, Take balance)'),
  keep('e-phone-pages.png', 'p06-phone-no-package-and-settled.png', '(e) the phone till party page for (a) and (b)'),
];
return kept;
