// The proof's own invented party, "ZZ TEST SCRUM-1095 windows", at Central Floresta on 12 Dec,
// 14:00 to 17:00, with the park's birthday package (applied through the package route, as
// SCRUM-1094's proof did) and the park's set menu "Birthday set menu, Central Floresta", whose
// Pizza choice holds Margherita, chosen and counted 2. The plan is given times to move later
// (setup 13:30, bar 14:30, kids' food 14:45, cake 16:00) and one activity, Magician at 15:00 by an
// outside company. Written through the part routes the windows save with (story A) and the
// programme's route (story D): setting the stage, not the proof. No phone, no message, no money.
const { A, st, save, randomUUID } = S;
st.phase = '02-make-party';
const fl = st.floresta;
const pkg = st.packages.find((p) => /birthday/i.test(p.name) && /floresta/i.test(p.name)) ?? st.packages.find((p) => p.branchId === fl.id);
S.assert.ok(pkg, 'the park birthday package');
const set = st.setMenus.find((t) => t.name === 'Birthday set menu, Central Floresta');
S.assert.ok(set, 'the park birthday set menu');
const pizza1 = set.items.find((i) => i.type === 'choice_group' && i.label === 'Pizza');
S.assert.ok(pizza1 && pizza1.options.includes('Margherita'), 'the Pizza choice holds Margherita');
const TITLE = 'ZZ TEST SCRUM-1095 windows';
const existing = (await A.call('GET', `/admin/events?range=all&branchId=${fl.id}`)).body.filter((e) => e.title === TITLE);
let party = existing[0];
if (!party) {
  const r = await A.call('POST', '/admin/events', {
    branchId: fl.id, eventType: 'birthday', title: TITLE, childName: 'ZZ TEST Ava', kidTurningAge: 6,
    eventDate: '2026-12-12', startTime: '14:00', endTime: '17:00', numChildren: 10, numAdults: 6,
    locationText: 'ZZ TEST Party Room C', bookingName: 'ZZ TEST Booking', status: 'upcoming',
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  party = r.body;
  st.created = { id: party.id, title: party.title, at: new Date().toISOString() };
  save();
}
st.party = { id: party.id, title: TITLE, eventDate: '2026-12-12', branchId: fl.id };
const snap = await A.call('POST', `/beo/events/${party.id}/package-snapshot`, { templateId: pkg.id });
S.assert.ok([200, 201].includes(snap.status), `package: ${snap.status} ${JSON.stringify(snap.body).slice(0, 300)}`);
let beo = await A.call('GET', `/events/${party.id}/beo`);
S.assert.equal(beo.status, 200);
const marg = { id: `menu_${randomUUID()}`, itemName: 'Margherita', quantity: 2, notes: '(Pizza)', included: true, price: 0, source: 'set_menu', groupId: pizza1.id };
const food = await A.call('PUT', `/events/${party.id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  foodRequired: true,
  setMenu: { enabled: true, templateId: set.id },
  kids: { foodTime: '14:45', lines: [marg] },
  adults: { mode: 'same' },
  bar: { serviceTime: '14:30' },
  setup: { readyBy: '13:30' },
  cake: { mode: 'EXTERNAL', quantity: 1, time: '16:00', notes: 'ZZ TEST own cake', included: true },
});
S.assert.equal(food.status, 200, `food: ${food.status} ${JSON.stringify(food.body).slice(0, 400)}`);
beo = await A.call('GET', `/events/${party.id}/beo`);
const prog = await A.call('PUT', `/events/${party.id}/beo/programme`, {
  version: beo.body.partVersions.programme,
  activities: [{ id: randomUUID(), name: 'Magician', time: '15:00', outsideCompany: true }],
});
S.assert.equal(prog.status, 200, `programme: ${prog.status} ${JSON.stringify(prog.body).slice(0, 400)}`);
beo = await A.call('GET', `/events/${party.id}/beo`);
const kp = beo.body.kitchenPlan ?? {};
st.margLineId = marg.id;
st.packageUsed = { id: pkg.id, name: pkg.name };
st.setMenuUsed = { id: set.id, name: set.name, pizza1: pizza1.id };
st.made = {
  at: new Date().toISOString(),
  partVersions: beo.body.partVersions,
  kids: (kp.menus?.kids ?? []).map((l) => ({ id: l.id, itemName: l.itemName, quantity: l.quantity, source: l.source })),
  times: { start: beo.body.startTime, end: beo.body.endTime, kids: kp.kidsFoodTime ?? null, cake: kp.cakeTime ?? null, bar: beo.body.barPlan?.serviceTime ?? null },
  programme: (prog.body.programme?.rows ?? []).map((r) => `${r.time ?? '--:--'} ${r.label}`),
  packageSnapshot: snap.status,
};
save();
return { party: st.party, package: st.packageUsed, setMenu: st.setMenuUsed, made: st.made, foodChanged: food.body.changed };
