// The invented party of the plan (made for SCRUM-1092's proof): found by both sessions, and
// its state before anything is done.
const { A, B, st, save, redact } = S;
const id = '5745ae2d-031a-4465-bfa4-696e271f3ace';
const ev = await A.call('GET', `/admin/events/${id}`);
S.assert.equal(ev.status, 200, 'the party');
S.assert.match(ev.body.title, /^ZZ TEST Mila/);
st.party = { id, title: ev.body.title, eventDate: ev.body.eventDate, startTime: ev.body.startTime, endTime: ev.body.endTime, branchId: ev.body.branchId };
const a = await A.inPage('GET', `/events/${id}/beo`);
const b = await B.inPage('GET', `/events/${id}/beo`);
S.assert.equal(a.status, 200, 'A reads the BEO');
S.assert.equal(b.status, 200, `B reads the BEO: ${b.status}`);
S.assert.ok(a.body.partVersions && /^[0-9a-f]{64}$/.test(a.body.partVersions.food), 'the read answers partVersions');
st.before = {
  allergiesNotes: a.body.allergiesNotes ?? null,
  allergy: a.body.allergy,
  partVersions: a.body.partVersions,
  beoStepsDoneAt: a.body.beoStepsDoneAt ?? null,
  kitchenPlan: a.body.kitchenPlan ? { exists: true, dietaryNotes: a.body.kitchenPlan.dietaryNotes ?? null } : { exists: false },
  specialRequests: a.body.specialRequests ?? null,
  readAt: new Date().toISOString(),
};
st.sessionsRead = { A: { status: a.status, food: a.body.partVersions.food }, B: { status: b.status, food: b.body.partVersions.food }, sameFoodVersion: a.body.partVersions.food === b.body.partVersions.food };
save();
return redact({ party: st.party, before: st.before, sessionsRead: st.sessionsRead, roles: st.sessions });
