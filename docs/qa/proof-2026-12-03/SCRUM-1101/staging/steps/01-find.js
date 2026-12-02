// What stands before anything is done: the parks and the record switch, the ZZ TEST Mila party
// (made before the release, so app migration 0065 or 0064 stamped its steps done and it opens as
// the record), and what the steps' own route answers for it. Read only.
const { A, st, save, walkNames } = S;
st.phase = '01-find';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const parks = branches.body.map((b) => ({ id: b.id, name: b.name }));
const floresta = parks.find((b) => /Floresta/.test(b.name));
const chalong = parks.find((b) => /Chalong/.test(b.name));
S.assert.ok(floresta && chalong, 'Central Floresta and Robinson Chalong');
const view = await A.call('GET', '/beo/record-view');
S.assert.equal(view.status, 200, 'the switch read');
const mila = '5745ae2d-031a-4465-bfa4-696e271f3ace';
const ev = await A.call('GET', `/admin/events/${mila}`);
S.assert.equal(ev.status, 200, 'the Mila party');
S.assert.match(ev.body.title, /^ZZ TEST Mila/);
const beo = await A.call('GET', `/events/${mila}/beo`);
S.assert.equal(beo.status, 200);
walkNames(beo.body);
const steps = await A.call('GET', `/events/${mila}/beo/steps`);
const leftovers = (await A.call('GET', '/admin/events?range=all')).body.filter((e) => /^ZZ TEST SCRUM-1101/.test(e.title || '')).map((e) => ({ id: e.id, title: e.title }));
st.parks = parks; st.floresta = floresta; st.chalong = chalong;
st.before = {
  at: new Date().toISOString(),
  recordView: view.body,
  mila: { id: mila, title: ev.body.title, eventDate: ev.body.eventDate, branchId: ev.body.branchId, partVersions: beo.body.partVersions, beoStepsDoneAt: beo.body.beoStepsDoneAt ?? null, allergy: beo.body.allergy },
  milaSteps: { status: steps.status, body: steps.body },
  leftovers,
};
save();
return { role: st.role, parks, switchParks: view.body.parks, before: st.before };
