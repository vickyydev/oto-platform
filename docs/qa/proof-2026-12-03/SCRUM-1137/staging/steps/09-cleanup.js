// Clean-up: the proof's invented parties deleted through the HR app's own route (no sale was made on
// them, nothing sent, nothing printed), each read back 404. The switch read last: Central Floresta on,
// Robinson Chalong off, as staging is to stay.
const { A, st, save } = S;
st.phase = '09-cleanup';
const out = { at: new Date().toISOString(), deleted: [] };
const ids = [...new Set((st.created ?? []).map((c) => c.id))];
for (const id of ids) {
  const del = await A.call('DELETE', `/admin/events/${id}`);
  const back = await A.call('GET', `/admin/events/${id}`);
  out.deleted.push({ id, delete: del.status, readBack: back.status, said: del.status >= 300 ? JSON.stringify(del.body).slice(0, 200) : null });
}
out.left = [];
for (const park of [st.floresta, st.chalong]) {
  const list = await A.call('GET', `/admin/events?range=all&branchId=${park.id}`);
  out.left.push(...list.body.filter((e) => /^ZZ TEST SCRUM-1137/.test(e.title ?? '')).map((e) => ({ id: e.id, title: e.title })));
}
const dep = await A.call('GET', '/beo/pos-deposits');
out.switch = { floresta: (dep.body.parks ?? []).includes(st.floresta.id), chalong: (dep.body.parks ?? []).includes(st.chalong.id) };
out.writes = st.writes.map((w) => `${w.on ?? 'app'} ${w.method} ${w.path} ${w.status} (${w.step})`);
st.cleanup = out; save();
return out;
