// The proof's own invented party, "ZZ TEST SCRUM-1097 adults", at Central Floresta on 12 Dec (a day
// ahead: the slips job never runs for it), 14:00 to 17:00, with the park's birthday package
// (package route, as the earlier proofs) and the park's kids' set menu "Birthday set menu, Central
// Floresta" switched on for the family to answer (part route, story A); kids' food 14:45, the bar at
// 14:30, the family's own cake at 16:00. The adults' food is not sent: a party made since the release
// starts "not chosen". No phone, no message, no money.
const { A, st, save } = S;
st.phase = '02-make-party';
const fl = st.floresta;
const TITLE = 'ZZ TEST SCRUM-1097 adults';
const existing = (await A.call('GET', `/admin/events?range=all&branchId=${fl.id}`)).body.filter((e) => e.title === TITLE);
let party = existing[0];
if (!party) {
  const r = await A.call('POST', '/admin/events', {
    branchId: fl.id, eventType: 'birthday', title: TITLE, childName: 'ZZ TEST Nora', kidTurningAge: 6,
    eventDate: '2026-12-12', startTime: '14:00', endTime: '17:00', numChildren: S.counts?.kids ?? 10, numAdults: S.counts?.adults ?? 4,
    locationText: 'ZZ TEST Party Room E', bookingName: 'ZZ TEST Booking', status: 'upcoming',
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  party = r.body;
  st.created = [...(st.created ?? []), { id: party.id, title: party.title, at: new Date().toISOString() }];
  save();
}
st.party = { id: party.id, title: TITLE, eventDate: '2026-12-12', branchId: fl.id, location: 'ZZ TEST Party Room E' };
const snap = await A.call('POST', `/beo/events/${party.id}/package-snapshot`, { templateId: st.packageUsed.id });
S.assert.ok([200, 201].includes(snap.status), `package: ${snap.status} ${JSON.stringify(snap.body).slice(0, 300)}`);
let beo = await A.call('GET', `/events/${party.id}/beo`);
S.assert.equal(beo.status, 200);
const food = await A.call('PUT', `/events/${party.id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  foodRequired: true,
  setMenu: { enabled: true, templateId: st.setMenuUsed.id },
  kids: { foodTime: '14:45' },
  bar: { serviceTime: '14:30' },
  cake: { mode: 'EXTERNAL', quantity: 1, time: '16:00', notes: 'ZZ TEST own cake', included: true },
});
S.assert.equal(food.status, 200, `food: ${food.status} ${JSON.stringify(food.body).slice(0, 400)}`);
beo = await A.call('GET', `/events/${party.id}/beo`);
const kp = beo.body.kitchenPlan ?? {};
st.made = {
  at: new Date().toISOString(),
  partVersions: beo.body.partVersions,
  beoStepsDoneAt: beo.body.beoStepsDoneAt ?? null,
  stored: { adultsMode: kp.menus?.adultsMode ?? null, adultsDiffer: kp.menus?.adultsDiffer ?? null, kids: (kp.menus?.kids ?? []).length, adults: (kp.menus?.adults ?? []).length },
  counts: { kids: beo.body.numChildren ?? null, adults: beo.body.numAdults ?? null },
  packageSnapshot: snap.status,
  foodChanged: food.body.changed ?? null,
};
save();
return { party: st.party, made: st.made };
