// The proof's one invented party at Robinson Chalong (record ON, deposits OFF), with no package, so
// the platform gives no quote: "ZZ TEST SCRUM-1167 no quote", Wednesday 2 December 2026 (in the past:
// nothing is scheduled to print for it), 14:00 to 17:00, 10 kids and 4 adults. One invented show on
// the POS bill ("ZZ TEST Bubble Show", so the Staff BEO prints its extras line). Its new-party steps
// finished so the record opens. No deposit yet, no phone, no message, no money.
const { A, st, save } = S;
st.phase = '01-make';
S.assert.equal(st.oursBefore.length, 0, 'no party of this proof is left from an earlier run');
const r = await A.call('POST', '/admin/events', {
  branchId: st.chalong.id, eventType: 'birthday', title: 'ZZ TEST SCRUM-1167 no quote', childName: 'ZZ TEST Nok', kidTurningAge: 6,
  eventDate: '2026-12-02', startTime: '14:00', endTime: '17:00', numChildren: 10, numAdults: 4,
  locationText: 'ZZ TEST Party Room D', bookingName: 'ZZ TEST Booking', status: 'upcoming',
});
S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
st.created.push({ id: r.body.id, title: r.body.title, kind: 'party', at: new Date().toISOString(), by: 'route' });
st.p = { id: r.body.id, title: r.body.title, eventDate: r.body.eventDate, createdAt: r.body.createdAt ?? new Date().toISOString() };
save();
const show = await A.call('POST', `/beo/events/${st.p.id}/entertainment-selections`, { name: 'ZZ TEST Bubble Show', durationMinutes: 30, billable: true });
S.assert.equal(show.status, 201, JSON.stringify(show.body).slice(0, 300));
st.p.show = { id: show.body.id, name: show.body.name, billable: show.body.billable };
const fin = await A.call('POST', `/events/${st.p.id}/beo/steps/finish`, {});
st.p.stepsFinish = fin.status;
save();
st.p.homesMade = await S.homes(st.p.id);
save();
return st.p;
