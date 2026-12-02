// The rest of the party's kitchen, as the boards draw the ZZ TEST Mila party: "ZZ TEST peanuts"
// in the one Allergies box, the kitchen notes, the adults' own menu, the bar and our cake, saved
// through the Food & Drinks part route (story A); and one outside company's show, saved through
// the Programme's route (story D's server part). The windows for both are story C and D4; these
// are the routes they save with. The kids' set menu lines the family chose are not sent, so they
// are kept as stored.
const { A, st, save } = S;
st.phase = '05-party-food-programme';
const id = st.party.id;
const beo = await A.call('GET', `/events/${id}/beo`);
const line = (itemName, quantity) => ({ id: S.randomUUID(), itemName, quantity, price: 0, notes: '', included: true });
const food = await A.call('PUT', `/events/${id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  allergies: 'ZZ TEST peanuts',
  kitchenNotes: 'Cut the grapes in half. No chilli in the kids\' food.',
  adults: { mode: 'own', foodTime: '15:30', lines: [line('Pad Thai', 4), line('Spring Rolls', 2), line('Fruit Platter', 1)] },
  bar: { serviceTime: '14:30', items: [line('Lemonade', 6), line('Orange Juice', 4)] },
  cake: { mode: 'EXTERNAL', quantity: 1, time: '16:00', notes: 'candles', included: true },
});
S.assert.equal(food.status, 200, `food: ${food.status} ${JSON.stringify(food.body).slice(0, 400)}`);
const prog = await A.call('GET', `/events/${id}/beo/programme`);
S.assert.equal(prog.status, 200, 'programme read');
const magicianId = S.randomUUID();
const put = await A.call('PUT', `/events/${id}/beo/programme`, {
  version: prog.body.version,
  activities: [{ id: magicianId, name: 'ZZ TEST Magician', time: '15:00', outsideCompany: true }],
});
S.assert.equal(put.status, 200, `programme: ${put.status} ${JSON.stringify(put.body).slice(0, 400)}`);
st.magicianId = magicianId;
const after = await A.call('GET', `/events/${id}/beo`);
st.partyFilled = { at: new Date().toISOString(), allergy: after.body.allergy, adultsMode: after.body.kitchenPlan?.menus?.adultsMode ?? null, changedFood: food.body.changed, changedProgramme: put.body.changed };
save();
return { food: { changed: food.body.changed }, programme: { changed: put.body.changed, rows: (put.body.programme?.rows ?? []).map((r) => `${r.time ?? '--:--'} ${r.label ?? r.moment ?? r.title ?? r.key}`) }, allergy: after.body.allergy, kp: { kidsFoodTime: after.body.kitchenPlan?.kidsFoodTime, adultsFoodTime: after.body.kitchenPlan?.adultsFoodTime, cake: [after.body.kitchenPlan?.cakeMode, after.body.kitchenPlan?.cakeQuantity, after.body.kitchenPlan?.cakeTime], adults: after.body.kitchenPlan?.menus?.adults?.map((l) => `${l.itemName} x${l.quantity}`) } };
