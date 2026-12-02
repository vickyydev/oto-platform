// The invented party of the plan ("ZZ TEST Mila turns 6", made for SCRUM-1092's proof), the
// park group's set menus and everything this proof will change, read before anything is done.
// Read only.
const { A, st, save, walkNames } = S;
st.phase = '01-find';
const id = '5745ae2d-031a-4465-bfa4-696e271f3ace';
const ev = await A.call('GET', `/admin/events/${id}`);
S.assert.equal(ev.status, 200, 'the party');
S.assert.match(ev.body.title, /^ZZ TEST Mila/);
const branches = await A.call('GET', '/branches');
const floresta = branches.body.find((b) => b.id === ev.body.branchId);
S.assert.ok(/Floresta/.test(floresta?.name ?? ''), 'the party is at Central Floresta');
const beo = await A.call('GET', `/events/${id}/beo`);
S.assert.equal(beo.status, 200, 'the BEO');
walkNames(beo.body);
const programme = await A.call('GET', `/events/${id}/beo/programme`);
const selection = await A.call('GET', `/beo/set-menu-selections/${id}`);
const templates = await A.call('GET', '/beo/set-menu-templates');
S.assert.equal(templates.status, 200, 'the set menus');
const view = await A.call('GET', '/beo/record-view');
st.party = { id, title: ev.body.title, eventDate: ev.body.eventDate, startTime: ev.body.startTime, endTime: ev.body.endTime, branchId: ev.body.branchId, status: ev.body.status };
st.floresta = { id: floresta.id, name: floresta.name };
const kp = beo.body.kitchenPlan ?? null;
st.before = {
  at: new Date().toISOString(),
  recordView: view.body,
  partVersions: beo.body.partVersions,
  allergy: beo.body.allergy,
  allergiesNotes: beo.body.allergiesNotes ?? null,
  kitchenPlan: kp,
  barPlan: beo.body.barPlan ?? null,
  programme: programme.status === 200 ? programme.body : { status: programme.status },
  selection: { status: selection.status, body: selection.body },
};
st.templates = templates.body.map((t) => ({ id: t.id, name: t.name, active: t.isActive ?? t.active ?? null, items: t.items }));
save();
return {
  party: st.party,
  floresta: st.floresta,
  beoKeys: Object.keys(beo.body),
  partVersions: beo.body.partVersions,
  allergy: beo.body.allergy,
  kitchenPlan: kp && { required: kp.required, setMenuEnabled: kp.setMenuEnabled, setMenuTemplateId: kp.setMenuTemplateId, menus: kp.menus, notes: kp.notes, cake: { mode: kp.cakeMode, qty: kp.cakeQuantity, time: kp.cakeTime, notes: kp.cakeNotes }, kidsFoodTime: kp.kidsFoodTime, adultsFoodTime: kp.adultsFoodTime },
  barPlan: beo.body.barPlan,
  programme: programme.status === 200 ? { rows: (programme.body.rows ?? []).map((r) => ({ key: r.key, time: r.time, moment: r.moment ?? r.title, kind: r.kind })), activities: programme.body.activities, version: programme.body.version } : programme.status,
  selection: { status: selection.status, body: selection.body },
  templates: st.templates.map((t) => ({ id: t.id, name: t.name, active: t.active, items: t.items })),
  recordView: view.body,
};
