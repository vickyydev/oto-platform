// Clean-up: the two invented parties are archived (as the earlier proofs leave a ZZ TEST party), read
// back, and the record switch read (Central Floresta on, as found).
const { A, st, save } = S;
st.phase = '08-cleanup';
const out = { at: new Date().toISOString() };
for (const key of ['p1', 'p2']) {
  const id = st[key].id;
  const arch = await A.call('POST', `/admin/events/${id}/archive`, { archived: true });
  const back = await A.call('GET', `/admin/events/${id}`);
  out[key] = { archive: arch.status, readBack: { status: back.status, archived: back.body?.isArchived ?? back.body?.archived ?? null, title: back.body?.title ?? null } };
}
const view = await A.call('GET', '/beo/record-view');
out.switch = { parks: view.body.parks, sameAsFound: JSON.stringify(view.body.parks) === JSON.stringify(st.recordViewBefore.parks) };
out.writes = st.writes.map((w) => `${w.on ?? 'page'} ${w.method} ${w.path} ${w.status} (${w.step})`);
st.cleanup = out; save();
return out;
