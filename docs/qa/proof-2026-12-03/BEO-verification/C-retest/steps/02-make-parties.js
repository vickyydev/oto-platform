// The re-test's own invented parties (HR app, administrator, Central Floresta), made through the HR
// app's own routes (the routes New Event, the Event window and the Food & Drinks window save with):
//   "ZZ TEST VERIFY C party 1": YESTERDAY on the park's calendar (it is settled in cash at the
//     invented till, so it must not be dated today, when the slip job would print it at the park;
//     a settled party needs a past date), the park's birthday package, its kids' set menu, the
//     allergy, kitchen notes, the bar time and the family's own cake. The dishes, the adults' own
//     menu, the typed dishes and the reminders are added in the windows as a person does it.
//   "ZZ TEST VERIFY C party 2": 19 December (future: never printed, no money), NO package; a kids'
//     dish so the kitchen has a plan; no allergy typed.
// No phone, no chat, no message, no money.
const { A, st, save } = S;
st.phase = '02-make-parties';
const fl = st.floresta;
const yesterday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date(Date.now() - 86400000));
const pk = (await A.call('GET', '/beo/birthday-packages')).body.find((p) => p.name === 'Birthday package, Central Floresta');
S.assert.ok(pk, 'the park birthday package');
const list = (await A.call('GET', `/admin/events?range=all&branchId=${fl.id}`)).body;
const make = async (title, child, date) => {
  S.assert.equal(list.filter((e) => e.title === title).length, 0, `no "${title}" yet`);
  const r = await A.call('POST', '/admin/events', {
    branchId: fl.id, eventType: 'birthday', title, childName: child, kidTurningAge: 7,
    eventDate: date, startTime: '14:00', endTime: '17:00', numChildren: 10, numAdults: pk.adultsIncluded ?? 4,
    locationText: 'ZZ TEST Party Room V', bookingName: 'ZZ TEST Booking', status: 'upcoming',
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  st.created.push({ id: r.body.id, title, date, at: new Date().toISOString() });
  save();
  return { id: r.body.id, title, eventDate: date, location: 'ZZ TEST Party Room V', branchId: fl.id };
};
st.P1 = await make('ZZ TEST VERIFY C party 1', 'ZZ TEST Kit', yesterday);
const snap = await A.call('POST', `/beo/events/${st.P1.id}/package-snapshot`, { templateId: pk.id });
S.assert.ok([200, 201].includes(snap.status), `package: ${snap.status}`);
let beo = await A.call('GET', `/events/${st.P1.id}/beo`);
const food = await A.call('PUT', `/events/${st.P1.id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  allergies: 'ZZ TEST peanuts (one child)',
  kitchenNotes: 'ZZ TEST cut the grapes in half',
  foodRequired: true,
  setMenu: { enabled: true, templateId: pk.setMenuTemplateId },
  kids: { foodTime: '14:45' },
  bar: { serviceTime: '14:30' },
  cake: { mode: 'EXTERNAL', quantity: 1, time: '16:00', notes: 'ZZ TEST own cake', included: true },
});
S.assert.equal(food.status, 200, `food: ${food.status} ${JSON.stringify(food.body).slice(0, 400)}`);
st.P2 = await make('ZZ TEST VERIFY C party 2', 'ZZ TEST Ren', '2026-12-19');
beo = await A.call('GET', `/events/${st.P2.id}/beo`);
const mac = S.tillMenu.find((i) => i.code === 'CF-48');
const foodC = await A.call('PUT', `/events/${st.P2.id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  foodRequired: true,
  kids: { foodTime: '14:45', lines: [{ id: S.randomUUID(), itemName: mac.name, quantity: 5, price: mac.priceSatang / 100, productCode: mac.code, source: 'till_menu', notes: '' }] },
});
S.assert.equal(foodC.status, 200, `food P2: ${foodC.status} ${JSON.stringify(foodC.body).slice(0, 300)}`);
for (const p of [st.P1, st.P2]) {
  const f = await A.call('POST', `/events/${p.id}/beo/steps/finish`, {});
  S.assert.ok([200, 204].includes(f.status), `steps/finish ${p.title}: ${f.status}`);
}
const kpOf = (b) => ({ adultsMode: b.kitchenPlan?.menus?.adultsMode ?? null, kids: (b.kitchenPlan?.menus?.kids ?? []).map((l) => `${l.itemName}×${l.quantity}${l.groupId ? ' (set)' : ''}`), adults: (b.kitchenPlan?.menus?.adults ?? []).map((l) => `${l.itemName}×${l.quantity}`), setMenu: b.kitchenPlan?.setMenuEnabled ?? null, allergy: b.allergy ?? b.allergies ?? null });
st.P1.made = kpOf((await A.call('GET', `/events/${st.P1.id}/beo`)).body);
st.P2.made = kpOf((await A.call('GET', `/events/${st.P2.id}/beo`)).body);
save();
return { P1: st.P1, P2: st.P2 };
