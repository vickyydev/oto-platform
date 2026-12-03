// The proof's own invented party with NO package (HR app, administrator, Central Floresta, the
// invented till's park), made through the HR app's own routes as the BEO verification's party 2
// was: "ZZ TEST SCRUM-1139 no package", 18 December (future: never printed), a kids' dish so the
// kitchen has a plan, no package, no money, no phone, no chat, no message. Deleted at the end.
const { A, st, save } = S;
st.phase = '03a-make-no-package';
S.readOnly = false;
const fl = st.floresta;
const title = 'ZZ TEST SCRUM-1139 no package';
const date = '2026-12-18';
const list = (await A.call('GET', `/admin/events?range=all&branchId=${fl.id}`)).body;
S.assert.equal(list.filter((e) => e.title === title).length, 0, `no "${title}" yet`);
const menu = await A.call('GET', `/beo/till-menu?parkId=${fl.id}`);
S.assert.equal(menu.status, 200, `till menu ${menu.status}`);
const items = (menu.body.parks ?? []).flatMap((p) => p.items ?? (p.categories ?? []).flatMap((c) => c.items ?? []));
const mac = items.find((i) => i.code === 'CF-48') ?? items.find((i) => /Mac/i.test(i.name ?? ''));
S.assert.ok(mac, 'a kids dish on the till menu');
const r = await A.call('POST', '/admin/events', {
  branchId: fl.id, eventType: 'birthday', title, childName: 'ZZ TEST Kid', kidTurningAge: 7,
  eventDate: date, startTime: '14:00', endTime: '17:00', numChildren: 10, numAdults: 4,
  locationText: 'ZZ TEST Party Room V', bookingName: 'ZZ TEST Booking', status: 'upcoming',
});
S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
st.created.push({ id: r.body.id, title, date, at: new Date().toISOString() });
st.NP = { id: r.body.id, title, date };
save();
const beo = await A.call('GET', `/events/${st.NP.id}/beo`);
const food = await A.call('PUT', `/events/${st.NP.id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  foodRequired: true,
  kids: { foodTime: '14:45', lines: [{ id: S.randomUUID(), itemName: mac.name, quantity: 5, price: mac.priceSatang / 100, productCode: mac.code, source: 'till_menu', notes: '' }] },
});
S.assert.equal(food.status, 200, `food: ${food.status} ${JSON.stringify(food.body).slice(0, 300)}`);
const f = await A.call('POST', `/events/${st.NP.id}/beo/steps/finish`, {});
S.assert.ok([200, 204].includes(f.status), `steps/finish: ${f.status}`);
S.readOnly = true;
const rec = await S.posSession('rec');
const tr = await rec.api('GET', `/parties/${st.NP.id}`);
st.NP.till = { status: tr.status, planStatus: tr.body?.planStatus ?? null, basePrice: tr.body?.party?.basePrice ?? null, settlement: tr.body?.party?.settlement ?? null };
save();
return st.NP;
