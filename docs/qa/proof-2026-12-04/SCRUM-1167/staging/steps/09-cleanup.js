// Clean-up: the proof's invented party deleted through the HR app's own route (no sale was made on
// it, nothing sent, nothing printed), read back 404, with its invented show. Both switches read last
// at both parks: they must be as found.
const { A, st, save } = S;
st.phase = '09-cleanup';
const out = { at: new Date().toISOString(), deleted: [] };
const ids = [...new Set((st.created ?? []).map((c) => c.id))];
for (const id of ids) {
  const del = await A.call('DELETE', `/admin/events/${id}`);
  const back = await A.call('GET', `/admin/events/${id}`);
  const shows = await A.call('GET', `/beo/events/${id}/entertainment-selections`);
  out.deleted.push({ id, delete: del.status, readBack: back.status, showsReadBack: shows.status, showsLeft: Array.isArray(shows.body) ? shows.body.length : null, said: del.status >= 300 ? JSON.stringify(del.body).slice(0, 200) : null });
}
const list = await A.call('GET', '/admin/events?range=all');
out.left = list.body.filter((e) => /^ZZ TEST SCRUM-1167/.test(e.title ?? '')).map((e) => ({ id: e.id, title: e.title }));
const view = await A.call('GET', '/beo/record-view');
const dep = await A.call('GET', '/beo/pos-deposits');
const on = (b, park) => (b.parks ?? []).includes(park.id);
out.settingsAfter = {
  recordView: { floresta: on(view.body, st.floresta), chalong: on(view.body, st.chalong) },
  posDeposits: { floresta: on(dep.body, st.floresta), chalong: on(dep.body, st.chalong) },
};
out.asFound = JSON.stringify(out.settingsAfter) === JSON.stringify(st.settingsBefore);
out.writes = st.writes.map((w) => `${w.on ?? 'app'} ${w.method} ${w.path} ${w.status} (${w.step})`);
out.blocked = st.blocked.length;
st.cleanup = out; save();
return out;
