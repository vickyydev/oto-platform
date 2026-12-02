// A second invented party, "ZZ TEST SCRUM-1097 no food", at Central Floresta on 12 Dec with "Kitchen
// required" off and only the family's own cake (part route): the record asks nothing of the adults'
// food then, so the POS must not say it is not chosen (the review's finding 3). Made here and read by
// step 03 (S.stateParty); deleted in the clean-up. No phone, no message, no money.
const { A, st, save } = S;
st.phase = '07-no-food-party';
const fl = st.floresta;
const TITLE = 'ZZ TEST SCRUM-1097 no food';
const existing = (await A.call('GET', `/admin/events?range=all&branchId=${fl.id}`)).body.filter((e) => e.title === TITLE);
let party = existing[0];
if (!party) {
  const r = await A.call('POST', '/admin/events', {
    branchId: fl.id, eventType: 'birthday', title: TITLE, childName: 'ZZ TEST Omar', kidTurningAge: 5,
    eventDate: '2026-12-12', startTime: '10:00', endTime: '12:00', numChildren: 6, numAdults: 4,
    locationText: 'ZZ TEST Party Room F', bookingName: 'ZZ TEST Booking', status: 'upcoming',
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  party = r.body;
  st.created = [...(st.created ?? []), { id: party.id, title: party.title, at: new Date().toISOString() }];
  save();
}
st.noFood = { id: party.id, title: TITLE, eventDate: '2026-12-12', branchId: fl.id, location: 'ZZ TEST Party Room F' };
let beo = await A.call('GET', `/events/${party.id}/beo`);
const food = await A.call('PUT', `/events/${party.id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  foodRequired: false,
  cake: { mode: 'EXTERNAL', quantity: 1, time: '11:00', notes: 'ZZ TEST own cake', included: true },
});
S.assert.equal(food.status, 200, `food: ${food.status} ${JSON.stringify(food.body).slice(0, 400)}`);
beo = await A.call('GET', `/events/${party.id}/beo`);
const kp = beo.body.kitchenPlan ?? {};
st.noFood.made = { foodRequired: kp.foodRequired ?? kp.food_required ?? null, adultsMode: kp.menus?.adultsMode ?? null, beoStepsDoneAt: beo.body.beoStepsDoneAt ?? null, cake: kp.cakeTime ?? null };
save();
return st.noFood;
