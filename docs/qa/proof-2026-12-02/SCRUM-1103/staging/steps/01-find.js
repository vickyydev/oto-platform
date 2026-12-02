// What this proof starts from, read before anything is written: Central Floresta and its record
// switch, and whether a party of this proof's own names is there already. Read only.
const { A, st, save } = S;
st.phase = '01-find';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const floresta = branches.body.find((b) => /Floresta/.test(b.name ?? ''));
S.assert.ok(floresta, 'Central Floresta');
const view = await A.call('GET', '/beo/record-view');
S.assert.equal(view.status, 200);
S.assert.ok((view.body.parks ?? []).includes(floresta.id), 'the record is switched on at Central Floresta');
const list = await A.call('GET', `/admin/events?range=all&branchId=${floresta.id}`);
S.assert.equal(list.status, 200);
const ours = list.body.filter((e) => /^ZZ TEST SCRUM-1103/.test(e.title ?? ''));
st.floresta = { id: floresta.id, name: floresta.name };
st.recordViewBefore = view.body;
st.foundOurs = ours.map((e) => ({ id: e.id, title: e.title, eventDate: e.eventDate, archived: e.isArchived ?? e.archived ?? null }));
save();
return { floresta: st.floresta, recordView: view.body, ours: st.foundOurs };
