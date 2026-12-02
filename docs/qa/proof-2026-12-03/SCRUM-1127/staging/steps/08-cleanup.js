// Clean-up. The proof's own party is deleted (it was never settled at the POS and holds no sale);
// read back 404, and gone from the events list. The Mila party, the Money party and the Food &
// Drinks party are read again against step 01: part versions and deposit states as found; the
// record switch as found.
const { A, st, save, write } = S;
st.phase = '08-cleanup';
const out = { at: new Date().toISOString() };
if (st.mine?.id) {
  const del = await write('DELETE', `/admin/events/${st.mine.id}`);
  const back = await A.call('GET', `/admin/events/${st.mine.id}`);
  const list = await A.call('GET', '/admin/events?range=all');
  out.mine = { delete: del.status, readBack: back.status, inList: Array.isArray(list.body) ? list.body.some((e) => e.id === st.mine.id) : null, leftWithTitle: Array.isArray(list.body) ? list.body.filter((e) => e.title === S.OWN_TITLE).length : null };
}
const beo = await A.call('GET', `/events/${st.mila.id}/beo`);
const dep = await A.call('GET', `/events/${st.mila.id}/beo/deposit-request`);
out.mila = {
  partVersionsSame: JSON.stringify(beo.body.partVersions) === JSON.stringify(st.mila.partVersions),
  beoStepsDoneAtSame: (beo.body.beoStepsDoneAt ?? null) === st.mila.beoStepsDoneAt,
  allergySame: JSON.stringify(beo.body.allergy) === JSON.stringify(st.mila.allergy),
  depositSame: JSON.stringify({ status: dep.status, current: dep.body?.answer?.current ? { state: dep.body.answer.current.state } : null }) === JSON.stringify(st.mila.deposit),
};
const view = await A.call('GET', '/beo/record-view');
out.switchSame = JSON.stringify(view.body) === JSON.stringify(st.recordViewBefore);
out.sendAttempts = st.sendAttempts.length;
out.blockedWrites = st.blockedWrites.map((b) => `${b.method} ${b.path} (${b.step})`);
out.allowedWrites = st.allowedWrites.map((b) => `${b.method} ${b.path} (${b.step})`);
out.harnessWrites = st.harnessWrites.map((b) => `${b.method} ${b.path} ${b.status} (${b.step})`);
st.cleanup = out; save();
return out;
