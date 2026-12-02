// What this proof starts from, read before anything is written: Central Floresta and its record
// switch, the park's birthday package and set menu, the park's till menu as the HR app reads it from
// the platform (each item's station, and Pad Thai), and whether a party of this proof's names is
// there already. Read only.
const { A, st, save } = S;
st.phase = '01-find';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const floresta = branches.body.find((b) => /Floresta/.test(b.name ?? ''));
S.assert.ok(floresta, 'Central Floresta');
st.floresta = { id: floresta.id, name: floresta.name };
const view = await A.call('GET', '/beo/record-view');
S.assert.equal(view.status, 200);
S.assert.ok((view.body.parks ?? []).includes(floresta.id), 'the record is switched on at Central Floresta');
st.recordViewBefore = view.body;
const pk = await A.call('GET', '/beo/birthday-packages');
S.assert.equal(pk.status, 200);
const packages = pk.body.filter((p) => p.isActive !== false && (!p.branchId || p.branchId === floresta.id));
const pkg = packages.find((p) => /birthday/i.test(p.name) && /floresta/i.test(p.name)) ?? packages.find((p) => p.branchId === floresta.id);
S.assert.ok(pkg, 'the park birthday package');
const sm = await A.call('GET', '/beo/set-menu-templates');
S.assert.equal(sm.status, 200);
const set = sm.body.find((t) => t.name === 'Birthday set menu, Central Floresta');
S.assert.ok(set, 'the park birthday set menu');
const menu = await A.call('GET', `/beo/till-menu?parkId=${floresta.id}`);
S.assert.equal(menu.status, 200, `till menu ${menu.status}`);
const items = (menu.body.parks ?? []).flatMap((p) => p.items ?? (p.categories ?? []).flatMap((c) => c.items ?? []));
S.tillMenuStations = Object.fromEntries(items.filter((i) => i.code).map((i) => [i.code, i.station ?? null]));
const padThai = items.filter((i) => /pad\s*thai/i.test(i.name ?? ''));
const list = await A.call('GET', `/admin/events?range=all&branchId=${floresta.id}`);
S.assert.equal(list.status, 200);
const ours = list.body.filter((e) => /^ZZ TEST SCRUM-1097/.test(e.title ?? ''));
st.packageUsed = { id: pkg.id, name: pkg.name, keys: Object.keys(pkg), includes: { kids: pkg.includedKids ?? pkg.kidsIncluded ?? pkg.numChildren ?? null, adults: pkg.includedAdults ?? pkg.adultsIncluded ?? pkg.numAdults ?? null } };
st.setMenuUsed = { id: set.id, name: set.name, groups: (set.items ?? []).filter((i) => i.type === 'choice_group').map((i) => ({ id: i.id, label: i.label, options: i.options })), fixed: (set.items ?? []).filter((i) => i.type !== 'choice_group').map((i) => ({ id: i.id, type: i.type, label: i.label })) };
st.tillMenu = { items: items.length, padThai: padThai.map((i) => ({ code: i.code, name: i.name, priceSatang: i.priceSatang, station: i.station ?? null })) };
st.foundOurs = ours.map((e) => ({ id: e.id, title: e.title, eventDate: e.eventDate }));
save();
return { floresta: st.floresta, recordView: view.body.parks, package: st.packageUsed, setMenu: st.setMenuUsed, tillMenu: st.tillMenu, menuKeys: Object.keys(menu.body ?? {}), parkKeys: Object.keys(menu.body?.parks?.[0] ?? {}), ours: st.foundOurs };
