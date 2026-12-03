// Story step 1 (HR app, administrator, Central Floresta): the two invented parties, made through
// the HR app's own routes (the routes New Event, the Event window, the Food & Drinks window and the
// Programme window save with), dated YESTERDAY on the park's calendar so that no slip job prints
// them (the platform's party-slip job prints a party's slips at the park's printers on the party's
// own day). No phone, no chat, no message, no money.
//   "ZZ TEST VERIFY party B": the park's birthday package, its kids' set menu (the family's choices
//     are made in step 02b on the family's own page), the allergy and kitchen notes, the bar time,
//     the family's own cake, and the programme's outside-company show. The kids' extra, the adults'
//     own menu and the bar item are added in the Food & Drinks window as a person does (step 03).
//   "ZZ TEST VERIFY party C": no package; a kids' dish so the kitchen has a plan; the adults' food
//     never chosen.
const { A, st, save } = S;
st.phase = '02-make-parties';
const fl = st.floresta;
const yesterday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date(Date.now() - 86400000));
st.partyDate = yesterday;
const pk = (await A.call('GET', '/beo/birthday-packages')).body.find((p) => p.name === 'Birthday package, Central Floresta');
S.assert.ok(pk, 'the park birthday package');
st.packageUsed = { id: pk.id, name: pk.name, kidsIncluded: pk.kidsIncluded, adultsIncluded: pk.adultsIncluded, socksIncluded: pk.socksIncluded, priceWeekday: pk.priceWeekday, priceWeekend: pk.priceWeekend, extraChildWeekday: pk.extraChildWeekday, extraAdultWeekday: pk.extraAdultWeekday, setMenuTemplateId: pk.setMenuTemplateId, slipsTime: pk.slipsTime, includedSummary: pk.includedSummary ?? null };
const list = (await A.call('GET', `/admin/events?range=all&branchId=${fl.id}`)).body;
const make = async (title, child, extra) => {
  S.assert.equal(list.filter((e) => e.title === title).length, 0, `no "${title}" yet`);
  const r = await A.call('POST', '/admin/events', {
    branchId: fl.id, eventType: 'birthday', title, childName: child, kidTurningAge: 7,
    eventDate: yesterday, startTime: '14:00', endTime: '17:00', numChildren: 10, numAdults: pk.adultsIncluded ?? 4,
    locationText: 'ZZ TEST Party Room V', bookingName: 'ZZ TEST Booking', status: 'upcoming', ...extra,
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  st.created = [...(st.created ?? []), { id: r.body.id, title, at: new Date().toISOString() }];
  save();
  return { id: r.body.id, title, eventDate: yesterday, location: 'ZZ TEST Party Room V', branchId: fl.id };
};
// Party B
st.B = await make('ZZ TEST VERIFY party B', 'ZZ TEST Pip');
const snap = await A.call('POST', `/beo/events/${st.B.id}/package-snapshot`, { templateId: pk.id });
S.assert.ok([200, 201].includes(snap.status), `package: ${snap.status} ${JSON.stringify(snap.body).slice(0, 300)}`);
st.B.snapshotItems = (snap.body?.items ?? snap.body?.snapshot?.items ?? []).map((i) => ({ id: i.id, label: i.label ?? i.name ?? i.itemLabel, kind: i.kind ?? i.type ?? i.category ?? null, price: i.unitPrice ?? i.price ?? null, billable: i.billable ?? null }));
let beo = await A.call('GET', `/events/${st.B.id}/beo`);
const food = await A.call('PUT', `/events/${st.B.id}/beo/parts/food`, {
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
const prog0 = await A.call('GET', `/events/${st.B.id}/beo/programme`);
S.assert.equal(prog0.status, 200, `programme read ${prog0.status}`);
const magicianId = S.randomUUID();
const prog = await A.call('PUT', `/events/${st.B.id}/beo/programme`, {
  version: prog0.body.version,
  activities: [{ id: magicianId, name: 'ZZ TEST Magician', time: '15:00', note: 'ZZ TEST outside company show', outsideCompany: true, people: [] }],
});
S.assert.equal(prog.status, 200, `programme: ${prog.status} ${JSON.stringify(prog.body).slice(0, 400)}`);
st.B.magicianId = magicianId;
save();
// Party C: no package.
st.C = await make('ZZ TEST VERIFY party C', 'ZZ TEST Rue');
beo = await A.call('GET', `/events/${st.C.id}/beo`);
const macCheese = S.tillMenu.find((i) => i.code === 'CF-48');
S.assert.ok(macCheese, 'Mac & cheese on the park menu');
const foodC = await A.call('PUT', `/events/${st.C.id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  foodRequired: true,
  kids: { foodTime: '14:45', lines: [{ id: S.randomUUID(), itemName: macCheese.name, quantity: 5, price: macCheese.priceSatang / 100, productCode: macCheese.code, source: 'till_menu', notes: '' }] },
});
st.C.food = { status: foodC.status, body: foodC.status === 200 ? null : JSON.stringify(foodC.body).slice(0, 300) };
// Both parties' new-party steps finished through the app's own route (as the More menu's "Open as
// a record" does), so each opens as the record; the adults' food stays not chosen where it was.
for (const p of [st.B, st.C]) {
  const f = await A.call('POST', `/events/${p.id}/beo/steps/finish`, {});
  S.assert.ok([200, 204].includes(f.status), `steps/finish ${p.title}: ${f.status} ${JSON.stringify(f.body).slice(0, 200)}`);
}
const readB = await A.call('GET', `/events/${st.B.id}/beo`);
const readC = await A.call('GET', `/events/${st.C.id}/beo`);
const kpOf = (b) => ({ adultsMode: b.kitchenPlan?.menus?.adultsMode ?? null, kids: (b.kitchenPlan?.menus?.kids ?? []).map((l) => `${l.itemName}×${l.quantity}${l.groupId ? ' (set)' : ''}`), adults: (b.kitchenPlan?.menus?.adults ?? []).map((l) => `${l.itemName}×${l.quantity}`), setMenu: b.kitchenPlan?.setMenuEnabled ?? null, steps: b.beoStepsDoneAt ? 'finished' : 'open' });
st.B.made = kpOf(readB.body); st.C.made = kpOf(readC.body);
save();
return { date: yesterday, package: st.packageUsed, B: st.B, C: st.C };
