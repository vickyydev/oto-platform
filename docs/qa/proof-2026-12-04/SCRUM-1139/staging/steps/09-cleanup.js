// The clean-up (HR app, administrator): every party this proof made has no payment of any kind and
// is DELETED, then read back; the invented parties of earlier proofs are left exactly as found.
const { A, st, save } = S;
st.phase = '09-cleanup';
S.readOnly = false;
const out = { at: new Date().toISOString(), deleted: [] };
for (const c of st.created) {
  const del = await A.call('DELETE', `/admin/events/${c.id}`);
  const back = await A.call('GET', `/admin/events/${c.id}`);
  out.deleted.push({ title: c.title, delete: del.status, readBack: back.status });
}
S.readOnly = true;
const list = (await A.call('GET', '/admin/events?range=all')).body;
out.leftNamed1139 = list.filter((e) => /^ZZ TEST SCRUM-1139/i.test(e.title ?? '')).map((e) => e.title);
st.cleanup = out; save();
return out;
