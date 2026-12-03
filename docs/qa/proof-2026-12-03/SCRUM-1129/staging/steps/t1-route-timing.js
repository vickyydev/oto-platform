// READ ONLY, before and after the release. The Events page's read of the POS's figures
// (GET /api/till-billing/parties, the HR app asking the platform in reads of at most 8 parties, one
// at a time) for Central Floresta's calendar window (30 Nov 2026 to 3 Jan 2027, the window the page
// asks for): three runs alone, then three runs of two at once (the page's two reads), then three
// single reads (the record's read). Each party's figures go to PROOF_PRIVATE_DIR (outside the
// repository); this step answers counts and timings only.
const { A, st, save } = S;
st.phase = 't1-route-timing';
const FLORESTA = '6427e84d-723f-4dbd-be58-8ef89cf7dc99';
const list = await A.call('GET', `/admin/events?range=all&branchId=${FLORESTA}`);
S.assert.equal(list.status, 200, 'the events list');
const party = (t) => ['birthday', 'private_event', 'school_group'].includes(t);
const ids = list.body
  .filter((e) => e.branchId === FLORESTA && party(e.eventType) && e.eventDate >= '2026-11-30' && e.eventDate <= '2027-01-03' && !e.isArchived)
  .map((e) => e.id);
const fig = (p) => (p?.status === 'ok' ? { status: 'ok', state: p.state, d: p.depositSatang, s: p.stillToPaySatang, t: p.totalSatang } : { status: p?.status ?? 'missing', message: p?.message ?? null });
const timed = async () => {
  const t = Date.now();
  const r = await A.call('GET', `/till-billing/parties?eventIds=${ids.join(',')}`);
  return { ms: Date.now() - t, status: r.status, body: r.body };
};
const counts = (body) => {
  const c = {};
  for (const p of Object.values(body?.parties ?? {})) c[p.status === 'ok' ? `ok:${p.state}` : p.status] = (c[p.status === 'ok' ? `ok:${p.state}` : p.status] ?? 0) + 1;
  return c;
};
const answers = [];
const runs = { alone: [], together: [], single: [] };
for (let i = 0; i < 3; i += 1) {
  const r = await timed();
  runs.alone.push({ ms: r.ms, status: r.status, answered: counts(r.body) });
  answers.push(r.body);
}
for (let i = 0; i < 3; i += 1) {
  const [a, b] = await Promise.all([timed(), timed()]);
  runs.together.push({ ms: [a.ms, b.ms], status: [a.status, b.status], answered: [counts(a.body), counts(b.body)] });
  answers.push(a.body, b.body);
}
for (const id of ids.slice(0, 3)) {
  const t = Date.now();
  const r = await A.call('GET', `/events/${id}/beo/till-billing`);
  runs.single.push({ ms: Date.now() - t, reading: r.body?.status ?? r.status });
}
const perParty = {};
for (const ans of answers) for (const [id, p] of Object.entries(ans?.parties ?? {})) (perParty[id] ??= []).push(JSON.stringify(fig(p)));
const everyRunAgrees = Object.values(perParty).every((v) => new Set(v).size === 1 && v.length === answers.length);
S.fs.writeFileSync(
  `${S.PRIVATE}/route-${S.ATTEMPT}.json`,
  JSON.stringify({ at: new Date().toISOString(), ids, figures: Object.fromEntries(Object.entries(perParty).map(([k, v]) => [k, v.map((x) => JSON.parse(x))])) }, null, 1),
);
st.timing = { at: new Date().toISOString(), parties: ids.length, runs, everyRunAgrees };
save();
return st.timing;
