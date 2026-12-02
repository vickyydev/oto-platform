// BEFORE the release, read-only: the older party's record (its typed deposit) and the counter
// deposit party's record, the Deposit and Still to pay cells and the POS's billing answer, kept in
// before.json for the comparison after the release. One picture of the older party (summary bar and
// Money part only, names masked).
const { st, save } = S;
st.phase = '01-before-record';
const older = { id: st.older.id, maskFacts: true };
// Every name the party holds, into memory for the masks (never written).
const ev = await S.A.call('GET', `/admin/events/${st.older.id}`);
for (const k of ['title', 'childName', 'bookingName', 'parentName', 'partyHostName']) S.addName(ev.body?.[k]);
for (const h of ev.body?.assignedHosts ?? []) { if (typeof h === 'string') S.addName(h); else S.walkNames(h); }
S.walkNames(ev.body);
st.older.before = await S.recordRead(older, 'b01-older-party-before-release.png', 'BEFORE the release: an older party of the park whose deposit was typed in the BEO (names masked): Deposit and Still to pay, the Money part');
const dep = st.zz.find((p) => p.title === 'ZZ TEST SCRUM-1100 deposit');
S.assert.ok(dep, 'the deposit party');
st.depositParty = { ...dep, before: await S.recordRead(dep, null) };
const mila = st.zz.find((p) => /^ZZ TEST Mila/i.test(p.title));
if (mila) st.mila = { ...mila, before: await S.recordRead(mila, null) };
S.fs.writeFileSync(`${S.OUT}/before.json`, S.scrub(JSON.stringify({ at: new Date().toISOString(), runtime: st.runtimeAtAuth, floresta: st.floresta, older: st.older, depositParty: st.depositParty, mila: st.mila ?? null, zz: st.zz }, null, 2)) + '\n');
save();
const brief = (r) => ({ deposit: r.deposit, still: r.still, fromTheTill: r.hasFromTheTill, familyChat: r.hasFamilyChat, inputs: r.depositInputs, changeDeposit: r.changeDeposit, tb: r.tillBilling, pane: r.moneyPane.slice(0, 700) });
return { older: brief(st.older.before), deposit: brief(st.depositParty.before), mila: st.mila ? brief(st.mila.before) : null };
