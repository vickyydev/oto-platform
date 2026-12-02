// Clean-up: every invented party this proof made is deleted through the app's own route and read
// back 404; the ZZ TEST Mila party is read back against step 01; the record switch is as found.
const { A, st, save } = S;
st.phase = '10-cleanup';
const out = { at: new Date().toISOString(), deleted: [] };
for (const c of st.created) {
  const del = await A.call('DELETE', `/admin/events/${c.id}`);
  const back = await A.call('GET', `/admin/events/${c.id}`);
  out.deleted.push({ title: c.title, delete: del.status, readBack: back.status });
}
const left = (await A.call('GET', '/admin/events?range=all')).body.filter((e) => /^ZZ TEST SCRUM-1101/.test(e.title || '')).map((e) => e.title);
out.leftAfter = left;
const mila = st.before.mila;
const beo = await A.call('GET', `/events/${mila.id}/beo`);
out.mila = {
  partVersionsSame: JSON.stringify(beo.body.partVersions) === JSON.stringify(mila.partVersions),
  beoStepsDoneAtSame: (beo.body.beoStepsDoneAt ?? null) === mila.beoStepsDoneAt,
  allergySame: JSON.stringify(beo.body.allergy) === JSON.stringify(mila.allergy),
};
const view = await A.call('GET', '/beo/record-view');
out.switch = { same: JSON.stringify(view.body.parks) === JSON.stringify(st.before.recordView.parks), parks: view.body.parks };
out.writes = st.writes.map((w) => `${w.method} ${w.path} ${w.status} (${w.step})`);
st.cleanup = out; save();
return out;
