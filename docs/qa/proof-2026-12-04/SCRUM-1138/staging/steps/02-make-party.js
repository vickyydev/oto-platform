// The proof's own invented party, "ZZ TEST SCRUM-1138 papers", at Central Floresta on 13 Dec (days
// ahead: the slips job never runs for it), 14:00 to 17:00, 10 kids and 4 adults, with the park's
// birthday package (package route, as the earlier proofs); the kids' food at 14:45. The set menu is
// chosen in the record's Food & Drinks window (step 04). No phone, no message, no money.
const { A, st, save } = S;
st.phase = '02-make-party';
const fl = st.floresta;
const TITLE = 'ZZ TEST SCRUM-1138 papers';
const DATE = '2026-12-13';
const existing = (await A.call('GET', `/admin/events?range=all&branchId=${fl.id}`)).body.filter((e) => e.title === TITLE);
let party = existing[0];
if (!party) {
  const r = await A.call('POST', '/admin/events', {
    branchId: fl.id, eventType: 'birthday', title: TITLE, childName: 'ZZ TEST Mira', kidTurningAge: 7,
    eventDate: DATE, startTime: '14:00', endTime: '17:00', numChildren: 10, numAdults: 4,
    locationText: 'ZZ TEST Party Room F', bookingName: 'ZZ TEST Booking', status: 'upcoming',
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  party = r.body;
  st.created = [...(st.created ?? []), { id: party.id, title: party.title, at: new Date().toISOString() }];
  save();
}
st.party = { id: party.id, title: TITLE, eventDate: DATE, branchId: fl.id, location: 'ZZ TEST Party Room F' };
const snap = await A.call('POST', `/beo/events/${party.id}/package-snapshot`, { templateId: st.packageUsed.id });
S.assert.ok([200, 201].includes(snap.status), `package: ${snap.status} ${JSON.stringify(snap.body).slice(0, 300)}`);
let beo = await A.call('GET', `/events/${party.id}/beo`);
S.assert.equal(beo.status, 200);
const food = await A.call('PUT', `/events/${party.id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  foodRequired: true,
  kids: { foodTime: '14:45' },
});
S.assert.equal(food.status, 200, `food: ${food.status} ${JSON.stringify(food.body).slice(0, 400)}`);
beo = await A.call('GET', `/events/${party.id}/beo`);
const kp = beo.body.kitchenPlan ?? {};
st.made = {
  at: new Date().toISOString(),
  partVersions: beo.body.partVersions,
  stored: { kids: (kp.menus?.kids ?? []).length, adults: (kp.menus?.adults ?? []).length, setMenu: kp.setMenuEnabled ?? null, setMenuTemplateId: kp.setMenuTemplateId ?? null },
  counts: { kids: beo.body.numChildren ?? null, adults: beo.body.numAdults ?? null },
  packageSnapshot: snap.status,
};
save();
return { party: st.party, made: st.made };
