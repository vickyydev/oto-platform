// Clean-up. The proof's own party is deleted (never settled, no sale); read back 404 and gone from
// the events list.
const { A, st, save, write } = S;
st.phase = '06-cleanup';
const out = { at: new Date().toISOString() };
if (st.mine?.id) {
  const del = await write('DELETE', `/admin/events/${st.mine.id}`);
  const back = await A.call('GET', `/admin/events/${st.mine.id}`);
  const list = await A.call('GET', '/admin/events?range=all');
  out.mine = { delete: del.status, readBack: back.status, inList: Array.isArray(list.body) ? list.body.some((e) => e.id === st.mine.id) : null, leftWithTitle: Array.isArray(list.body) ? list.body.filter((e) => e.title === S.OWN_TITLE).length : null };
}
out.sendAttempts = st.sendAttempts.length;
out.payslipFileAttempts = st.payslipFileAttempts.length;
out.blockedWrites = st.blockedWrites.map((b) => `${b.method} ${b.path} (${b.step})`);
out.allowedWrites = st.allowedWrites.map((b) => `${b.method} ${b.path} (${b.step})`);
out.harnessWrites = st.harnessWrites.map((b) => `${b.method} ${b.path} ${b.status} (${b.step})`);
st.cleanup = out; save();
return out;
