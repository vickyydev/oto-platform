// The stored timeline rows after the clean-up (what today's Day-of view ticks): only the row of
// "Guests arrive" is stored, as SCRUM-1092's proof left the party; no row of the test is left.
const { A, st, save } = S;
const id = st.party.id;
st.mark = 'stored-rows';
const t = await A.inPage('GET', `/events/${id}/beo/timeline`);
S.assert.equal(t.status, 200);
const items = await A.inPage('GET', `/events/${id}/beo/entertainment-items`);
st.storedRowsAfter = { at: new Date().toISOString(), rows: t.body.map((r) => ({ label: r.label, sourceKey: r.sourceKey ?? null, system: !!r.isSystemGenerated, offset: r.offsetFromStartMinutes, done: !!r.isCompleted })), activities: (items.body ?? []).length };
save();
S.assert.ok(!t.body.some((r) => /ZZ TEST Magician|Birthday cake/.test(r.label ?? '')), 'no test row stored');
return st.storedRowsAfter;
