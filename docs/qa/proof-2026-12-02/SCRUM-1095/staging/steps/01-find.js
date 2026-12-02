// What this proof starts from, read before anything is written: the ZZ TEST Mila party (left as
// found: its part versions are read again at the end), Central Floresta and its switch, the
// park's birthday packages, the set menus, and the parks. Read only.
const { A, st, save, walkNames } = S;
st.phase = '01-find';
const milaId = '5745ae2d-031a-4465-bfa4-696e271f3ace';
const mila = await A.call('GET', `/admin/events/${milaId}`);
S.assert.equal(mila.status, 200, 'the Mila party');
S.assert.match(mila.body.title, /^ZZ TEST Mila/);
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const floresta = branches.body.find((b) => b.id === mila.body.branchId);
S.assert.ok(/Floresta/.test(floresta?.name ?? ''), 'Mila is at Central Floresta');
const milaBeo = await A.call('GET', `/events/${milaId}/beo`);
walkNames(milaBeo.body);
const view = await A.call('GET', '/beo/record-view');
S.assert.equal(view.status, 200);
S.assert.ok((view.body.parks ?? []).includes(floresta.id), 'the record is switched on at Central Floresta');
const pk = await A.call('GET', '/beo/birthday-packages');
S.assert.equal(pk.status, 200);
const packages = pk.body.filter((p) => p.isActive !== false && (!p.branchId || p.branchId === floresta.id));
const sm = await A.call('GET', '/beo/set-menu-templates');
S.assert.equal(sm.status, 200);
st.mila = { id: milaId, title: mila.body.title, eventDate: mila.body.eventDate, partVersions: milaBeo.body.partVersions, allergy: milaBeo.body.allergy, beoStepsDoneAt: milaBeo.body.beoStepsDoneAt ?? null };
st.floresta = { id: floresta.id, name: floresta.name };
st.parks = branches.body.map((b) => ({ id: b.id, name: b.name }));
st.recordViewBefore = view.body;
st.packages = packages.map((p) => ({ id: p.id, name: p.name, branchId: p.branchId ?? null, lines: (p.items ?? p.lines ?? []).length }));
st.setMenus = sm.body.map((t) => ({ id: t.id, name: t.name, active: t.isActive ?? t.active ?? null, items: (t.items ?? []).map((i) => ({ id: i.id, type: i.type, label: i.label, options: i.options, qty: i.qty ?? null })) }));
save();
return {
  mila: st.mila,
  floresta: st.floresta,
  parks: st.parks,
  recordView: view.body,
  packages: st.packages,
  packageKeys: pk.body[0] ? Object.keys(pk.body[0]) : [],
  setMenus: st.setMenus.map((t) => ({ id: t.id, name: t.name, active: t.active, margherita: t.items.filter((i) => (i.options ?? []).some((o) => /marg/i.test(o)) || /marg/i.test(i.label ?? '')).map((i) => ({ id: i.id, type: i.type, label: i.label, options: i.options })) })),
};
