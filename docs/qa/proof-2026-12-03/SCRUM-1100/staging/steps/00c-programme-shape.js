// BEFORE the release, read-only: the invented parties' programme as the HR app answers it (row
// count, kinds, the Programme version), to choose the party for step (d) and to compare after.
const { st, save, A } = S;
st.phase = '00c-programme-shape';
const out = [];
for (const p of st.zz.filter((x) => ['birthday', 'private_event'].includes(x.eventType))) {
  const r = await A.call('GET', `/events/${p.id}/beo/programme`);
  const prog = r.body?.programme;
  const rows = Array.isArray(prog) ? prog : Array.isArray(prog?.rows) ? prog.rows : [];
  out.push({ title: p.title, day: p.eventDate, status: r.status, topKeys: Object.keys(r.body ?? {}), progKeys: prog && !Array.isArray(prog) ? Object.keys(prog) : 'array', rows: rows.length, sample: rows.slice(0, 3).map((x) => ({ keys: Object.keys(x ?? {}), kind: x?.kind ?? x?.source ?? null, time: x?.time ?? null, name: x?.name ?? x?.label ?? null })), version: r.body?.version ?? null });
}
st.programmeBefore = out; save();
return out;
