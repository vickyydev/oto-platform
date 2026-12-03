// Read only. What the verification starts from: Central Floresta and Robinson Chalong, the record
// switch, the park's birthday packages and their lines (a paid show?), the park's set menus, the
// park's till menu as the HR app reads it from the platform (each item's station), and whether a
// party of this verification's names is there already.
const { A, st, save } = S;
st.phase = '01-find';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const floresta = branches.body.find((b) => /Floresta/.test(b.name ?? ''));
const chalong = branches.body.find((b) => /Chalong/.test(b.name ?? ''));
S.assert.ok(floresta, 'Central Floresta');
st.floresta = { id: floresta.id, name: floresta.name };
st.chalong = chalong ? { id: chalong.id, name: chalong.name } : null;
const view = await A.call('GET', '/beo/record-view');
S.assert.equal(view.status, 200);
st.recordViewBefore = view.body;
const pk = await A.call('GET', '/beo/birthday-packages');
S.assert.equal(pk.status, 200);
const packages = pk.body.filter((p) => p.isActive !== false && (!p.branchId || p.branchId === floresta.id));
const sm = await A.call('GET', '/beo/set-menu-templates');
const menu = await A.call('GET', `/beo/till-menu?parkId=${floresta.id}`);
S.assert.equal(menu.status, 200, `till menu ${menu.status}`);
const items = (menu.body.parks ?? []).flatMap((p) => p.items ?? (p.categories ?? []).flatMap((c) => (c.items ?? []).map((i) => ({ ...i, category: c.name ?? c.label ?? null }))));
S.tillMenuStations = Object.fromEntries(items.filter((i) => i.code).map((i) => [i.code, i.station ?? null]));
S.tillMenu = items;
const list = await A.call('GET', `/admin/events?range=all&branchId=${floresta.id}`);
S.assert.equal(list.status, 200);
const ours = list.body.filter((e) => /^ZZ TEST VERIFY/i.test(e.title ?? ''));
st.found = {
  recordViewParks: view.body.parks,
  flor: view.body.parks?.includes(floresta.id), chal: chalong ? view.body.parks?.includes(chalong.id) : null,
  packages: packages.map((p) => ({ id: p.id, name: p.name, branchId: p.branchId === floresta.id ? 'floresta' : p.branchId ? 'other' : null, keys: Object.keys(p).slice(0, 40), lines: (p.lineItems ?? p.items ?? p.lines ?? []).map((l) => ({ id: l.id, name: l.name ?? l.label ?? l.itemName, kind: l.kind ?? l.type ?? l.category ?? null, price: l.unitPrice ?? l.price ?? null, billing: l.billing ?? l.billingMode ?? null })) })),
  setMenus: (sm.body ?? []).filter((t) => !t.branchId || t.branchId === floresta.id).map((t) => ({ id: t.id, name: t.name, groups: (t.items ?? []).filter((i) => i.type === 'choice_group').map((i) => ({ id: i.id, label: i.label, options: i.options })) })),
  tillMenu: { count: items.length, sample: items.slice(0, 80).map((i) => `${i.code}|${i.name}|${i.priceSatang}|${i.station ?? ''}|${i.category ?? ''}`) },
  ours: ours.map((e) => ({ id: e.id, title: e.title, eventDate: e.eventDate, archived: e.isArchived ?? null })),
};
save();
return st.found;
