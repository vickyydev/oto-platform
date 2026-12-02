// AFTER the release, (a) and (b), read-only. The record of the counter deposit party
// ("ZZ TEST SCRUM-1100 deposit", ฿3,000 taken at the POS on 2 Dec): its Deposit cell still says
// "at the POS"; its Money part reads as BUILD_PLAN 2.6 says, with no "From the till" or "Deposit
// from the family chat" card and nothing to type a deposit into (words naming "Take a deposit").
// The older party of the park's own (found before the release, names masked): its typed deposit is
// still shown, "recorded in the BEO", and its Still to pay is the same as before the release.
const { st, save } = S;
st.phase = '02-record-after';
const before = JSON.parse(S.fs.readFileSync(`${S.OUT}/../before/before.json`, 'utf8'));
st.before = { at: before.at, runtime: before.runtime };
const dep = before.depositParty;
const older = before.older;
// The older party's names, read again into memory for the masks (never written).
const ev = await S.A.call('GET', `/admin/events/${older.id}`);
for (const k of ['title', 'childName', 'bookingName', 'parentName', 'partyHostName']) S.addName(ev.body?.[k]);
for (const h of ev.body?.assignedHosts ?? []) { if (typeof h === 'string') S.addName(h); else S.walkNames(h); }
S.walkNames(ev.body);
const d = await S.recordRead(dep, 'p01-deposit-party-record-money.png', 'after the release: the counter deposit party: Deposit "at the POS", the Money part with no deposit to type, the words naming Take a deposit, no From the till or family chat cards');
const o = await S.recordRead({ id: older.id, maskFacts: true },'p02-older-party-record-after.png', 'after the release: the older party with a typed deposit (names masked): still shown, recorded in the BEO, Still to pay as before the release');
const typed = before.typedParty;
const t = await S.recordRead(typed, 'p02b-typed-party-record-after.png', 'after the release: the invented party whose ฿2,000 deposit was typed in the BEO before the release: still shown, recorded in the BEO, the same Still to pay, nothing to type');
st.typedParty = { id: typed.id, title: typed.title, eventDate: typed.eventDate, after: t, before: typed.before };
st.depositParty = { id: dep.id, title: dep.title, after: d, before: dep.before };
st.older = { id: older.id, eventDate: older.eventDate, typedThb: older.typedThb, after: o, before: older.before };
const cmp = {
  depositCellBefore: dep.before.deposit, depositCellAfter: d.deposit, depositSaysAtThePos: /at the POS/i.test(d.deposit),
  depositStillBefore: dep.before.still, depositStillAfter: d.still,
  olderDepositBefore: older.before.deposit, olderDepositAfter: o.deposit, olderSaysRecordedInBeo: /recorded in the BEO/i.test(o.deposit),
  olderStillBefore: older.before.still, olderStillAfter: o.still, olderStillSame: S.baht(older.before.still) === S.baht(o.still),
  olderQuoteBefore: older.before.tillBilling?.quote ?? null, olderQuoteAfter: o.tillBilling?.quote ?? null,
  typedDepositBefore: typed.before.deposit, typedDepositAfter: t.deposit, typedSaysRecordedInBeo: /recorded in the BEO/i.test(t.deposit),
  typedStillBefore: typed.before.still, typedStillAfter: t.still, typedStillSame: S.baht(typed.before.still) === S.baht(t.still),
  typedQuoteBefore: typed.before.tillBilling?.quote ?? null, typedQuoteAfter: t.tillBilling?.quote ?? null,
  noFromTheTill: !d.hasFromTheTill && !o.hasFromTheTill && !t.hasFromTheTill, noFamilyChat: !d.hasFamilyChat && !o.hasFamilyChat && !t.hasFamilyChat,
  noInputs: d.depositInputs === 0 && o.depositInputs === 0 && t.depositInputs === 0, noChangeDeposit: d.changeDeposit === 0 && o.changeDeposit === 0 && t.changeDeposit === 0,
  namesTakeADeposit: /Take a deposit/.test(d.moneyPane),
};
st.recordCompare = cmp; save();
return { cmp, depositPane: d.moneyPane.slice(0, 900), olderPane: o.moneyPane.slice(0, 900), typedPane: t.moneyPane.slice(0, 900) };
