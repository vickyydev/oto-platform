// The proof's own invented party, "ZZ TEST SCRUM-1136 times", at Central Floresta on Thursday 17
// December 2026 (days ahead: the slips job never runs for it), 14:00 to 17:00, 10 kids and 4 adults,
// with the park's birthday package (package route, as the earlier proofs). Through the Food part's
// route: the bar at 14:30 (so the window has a time to Clear) and the family's own cake with no time
// yet (so the window has an empty cake time to type). The kids' served time and the setup's ready-by
// are left as the package makes them. Its steps are left open (a new party opens in its steps). No
// phone, no message, no money.
const { A, st, save } = S;
st.phase = '02-make-party';
const fl = st.floresta;
const TITLE = 'ZZ TEST SCRUM-1136 times';
const existing = (await A.call('GET', `/admin/events?range=all&branchId=${fl.id}`)).body.filter((e) => e.title === TITLE);
S.assert.equal(existing.length, 0, 'no party of this proof is left from an earlier run');
const r = await A.call('POST', '/admin/events', {
  branchId: fl.id, eventType: 'birthday', title: TITLE, childName: 'ZZ TEST Pim', kidTurningAge: 6,
  eventDate: '2026-12-17', startTime: '14:00', endTime: '17:00', numChildren: 10, numAdults: 4,
  locationText: 'ZZ TEST Party Room T', bookingName: 'ZZ TEST Booking', status: 'upcoming',
});
S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
const party = r.body;
st.created = [...(st.created ?? []), { id: party.id, title: party.title, at: new Date().toISOString() }];
st.party = { id: party.id, title: TITLE, eventDate: '2026-12-17', branchId: fl.id, location: 'ZZ TEST Party Room T' };
save();
const snap = await A.call('POST', `/beo/events/${party.id}/package-snapshot`, { templateId: st.packageUsed.id });
S.assert.ok([200, 201].includes(snap.status), `package: ${snap.status} ${JSON.stringify(snap.body).slice(0, 300)}`);
const beo = await A.call('GET', `/events/${party.id}/beo`);
S.assert.equal(beo.status, 200);
const food = await A.call('PUT', `/events/${party.id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  foodRequired: true,
  bar: { serviceTime: '14:30' },
  cake: { mode: 'EXTERNAL', quantity: 1, notes: 'ZZ TEST own cake', included: true },
});
S.assert.equal(food.status, 200, `food: ${food.status} ${JSON.stringify(food.body).slice(0, 400)}`);
st.made = { at: new Date().toISOString(), packageSnapshot: snap.status, food: food.status, times: await S.timesOf(party.id), programme: await S.programmeOf(party.id) };
save();
return { party: st.party, made: st.made };
