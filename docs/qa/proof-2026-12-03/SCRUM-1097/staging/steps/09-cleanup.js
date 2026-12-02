// Clean-up: the invented parties of this proof deleted through the HR app's own route (no payment
// was taken on either, nothing was sent to the POS's sale), read back 404; the record switch read
// (Central Floresta on, as found).
const { A, st, save } = S;
st.phase = '09-cleanup';
const out = { at: new Date().toISOString(), deleted: [] };
const ids = [...new Set([...(st.created ?? []).map((c) => c.id), st.party?.id, st.noFood?.id].filter(Boolean))];
for (const id of ids) {
  const del = await A.call('DELETE', `/admin/events/${id}`);
  const back = await A.call('GET', `/admin/events/${id}`);
  out.deleted.push({ id, delete: del.status, readBack: back.status });
}
const list = await A.call('GET', `/admin/events?range=all&branchId=${st.floresta.id}`);
out.leftNamedForThisProof = list.body.filter((e) => /^ZZ TEST SCRUM-1097/.test(e.title ?? '')).map((e) => ({ id: e.id, title: e.title }));
const view = await A.call('GET', '/beo/record-view');
out.switch = { parks: view.body.parks, sameAsFound: JSON.stringify(view.body.parks) === JSON.stringify(st.recordViewBefore?.parks) };
out.writes = st.writes.map((w) => `${w.on ?? 'app'} ${w.method} ${w.path} ${w.status} (${w.step})`);
st.cleanup = out; save();
return out;
