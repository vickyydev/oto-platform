// The invented party of the plan ("ZZ TEST Mila turns 6", made for SCRUM-1092's proof) and
// the state of everything this proof reads, before anything is done. Read only.
const { A, st, save, walkNames } = S;
st.phase = '01-find';
const id = '5745ae2d-031a-4465-bfa4-696e271f3ace';
const ev = await A.call('GET', `/admin/events/${id}`);
S.assert.equal(ev.status, 200, 'the party');
S.assert.match(ev.body.title, /^ZZ TEST Mila/);
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const parks = branches.body.map((b) => ({ id: b.id, name: b.name }));
const floresta = parks.find((b) => b.id === ev.body.branchId);
S.assert.ok(/Floresta/.test(floresta?.name ?? ''), 'the party is at Central Floresta');
const beo = await A.call('GET', `/events/${id}/beo`);
S.assert.equal(beo.status, 200, 'the BEO');
walkNames(beo.body);
const till = await A.call('GET', `/events/${id}/beo/till-billing`);
const deposit = await A.call('GET', `/events/${id}/beo/deposit-request`);
const view = await A.call('GET', '/beo/record-view');
S.assert.equal(view.status, 200, 'the switch read');
st.party = { id, title: ev.body.title, eventDate: ev.body.eventDate, startTime: ev.body.startTime, endTime: ev.body.endTime, branchId: ev.body.branchId, eventType: ev.body.eventType, status: ev.body.status };
st.parks = parks;
st.floresta = floresta;
st.before = {
  at: new Date().toISOString(),
  recordView: view.body,
  partVersions: beo.body.partVersions,
  beoStepsDoneAt: beo.body.beoStepsDoneAt ?? null,
  allergy: beo.body.allergy,
  updatedAt: ev.body.updatedAt ?? null,
  tillBilling: { status: till.status, body: till.body },
  depositRequest: { status: deposit.status, body: deposit.body },
};
save();
return { party: st.party, parks, before: { ...st.before, tillBilling: { status: till.status, keys: till.body ? Object.keys(till.body) : null, body: JSON.stringify(till.body).slice(0, 1500) } } };
