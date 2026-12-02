// AFTER the release, (d) set-up: the invented "ZZ TEST SCRUM-1100 cards" party (step 04b, dated
// yesterday, never printed) gets one programme activity through the HR app's own Programme Save, as
// a manager adds it in the record: "ZZ TEST Magician" at 11:00, run by an outside company (so never
// on the POS bill: no money). Then the POS's party page can list it (H3, R7).
const { A, st, save } = S;
st.phase = '05b-programme';
const party = st.cardsParty;
S.assert.ok(party, 'the cards party');
const read = await A.call('GET', `/events/${party.id}/beo/programme`);
S.assert.equal(read.status, 200);
const already = (read.body?.programme?.rows ?? []).some((r) => r.kind === 'activity' && /ZZ TEST Magician/.test(r.label ?? r.name ?? r.activity?.name ?? ''));
let saved = null;
if (!already) {
  const r = await A.call('PUT', `/events/${party.id}/beo/programme`, {
    version: read.body.version,
    activities: [{ id: S.randomUUID(), name: 'ZZ TEST Magician', time: '11:00', outsideCompany: true }],
  });
  S.assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body).slice(0, 300));
  saved = r.status;
}
const after = await A.call('GET', `/events/${party.id}/beo/programme`);
st.editParty = { id: party.id, title: party.title, eventDate: party.eventDate };
save();
return { saved, rows: (after.body?.programme?.rows ?? []).map((x) => [x.kind, x.time, x.label ?? null, x.outsideCompany]), writes: st.writes.filter((w) => w.step === '05b-programme') };
