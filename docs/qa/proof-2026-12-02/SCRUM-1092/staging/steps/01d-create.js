// The invented party of the redesign plan (DESIGN.md appendix) did not exist on staging: made here,
// invented data only, no money, no phone, no message.
const { call, st, save } = S;
const again = (await call('GET', `/admin/events?range=all&branchId=${st.branch.id}`)).body.filter((e) => /^ZZ TEST Mila/.test(e.title || ''));
S.assert.equal(again.length, 0, 'no ZZ TEST Mila party yet');
const r = await call('POST', '/admin/events', {
  branchId: st.branch.id, eventType: 'birthday', title: 'ZZ TEST Mila turns 6', childName: 'ZZ TEST Mila', kidTurningAge: 6,
  eventDate: '2026-12-12', startTime: '14:00', endTime: '17:00', numChildren: 12, numAdults: 10,
  locationText: 'ZZ TEST Party Room A', bookingName: 'ZZ TEST Booking', status: 'upcoming',
});
S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 200));
st.party = { id: r.body.id, title: r.body.title, eventDate: r.body.eventDate, startTime: r.body.startTime, endTime: r.body.endTime, createdForThisProof: true };
save();
return st.party;
