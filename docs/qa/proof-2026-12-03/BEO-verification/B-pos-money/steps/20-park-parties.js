// Story step 8, READ ONLY, counts only (the park's own parties' figures stay in the scratch folder
// outside the repository and are deleted after the comparison):
//   (a) every upcoming party (today or later, not archived, birthdays and private events) at both
//       parks: the record's Money read (GET /events/:id/beo/till-billing, the POS's single read the
//       record shows) against the Events page's read (GET /till-billing/parties, the batch read):
//       state, deposit, still to pay, total;
//   (b) the Events page's route for Central Floresta's calendar window of this month (Monday
//       30 Nov to Sunday 3 Jan, as the page asks), three runs alone: under 3 s each;
//   (c) five of the park's upcoming parties with a POS quote: the POS party page (reception) and the
//       record's Money cells, each opened afresh, the seconds until the figures show (SCRUM-1130),
//       and the two pages' figures compared.
const { st, save, A } = S;
st.phase = '20-park-parties';
const todayBkk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
const parks = [st.floresta, st.chalong].filter(Boolean);
const party = (t) => ['birthday', 'private_event'].includes(t);
const upcoming = [];
for (const p of parks) {
  const list = (await A.call('GET', `/admin/events?range=all&branchId=${p.id}`)).body;
  for (const e of list) if (e.branchId === p.id && party(e.eventType) && e.eventDate >= todayBkk && !e.isArchived && e.status !== 'cancelled' && !/^ZZ TEST/i.test(e.title ?? '')) upcoming.push({ id: e.id, park: p.name, eventDate: e.eventDate, title: e.title });
}
const fig = (b) => (b?.status === 'ok' ? `${b.state}|${b.depositSatang}|${b.stillToPaySatang}|${b.totalSatang}` : `refused:${b?.status ?? 'missing'}`);
const single = {};
for (const u of upcoming) {
  const r = await A.call('GET', `/events/${u.id}/beo/till-billing`);
  const bl = r.body?.billing;
  let f;
  if (r.body?.status !== 'ok') f = `refused:${r.body?.status ?? r.status}`;
  else if (bl?.state === 'quote' && bl.quote) f = `quote|${bl.quote.depositSatang}|${Math.max(0, bl.quote.balanceSatang)}|${bl.quote.totalSatang}`;
  else if (bl?.state === 'no_quote') f = 'no_quote';
  else f = `${bl?.state ?? 'none'}`;
  single[u.id] = f;
}
const batch = {};
const ids = upcoming.map((u) => u.id);
for (let i = 0; i < ids.length; i += 150) {
  const r = await A.call('GET', `/till-billing/parties?eventIds=${ids.slice(i, i + 150).join(',')}`);
  for (const [id, b] of Object.entries(r.body?.parties ?? {})) batch[id] = b;
}
let compared = 0; let same = 0; const differ = []; const states = {};
for (const u of upcoming) {
  const s = single[u.id]; const b = batch[u.id];
  states[s.split('|')[0]] = (states[s.split('|')[0]] ?? 0) + 1;
  compared += 1;
  const bf = b?.status === 'ok' ? (b.state === 'quote' ? `quote|${b.depositSatang}|${b.stillToPaySatang}|${b.totalSatang}` : b.state) : (b?.status === 'no_quote' ? 'no_quote' : `refused:${b?.status ?? 'missing'}`);
  if (bf === s) same += 1; else differ.push({ k: u.id.slice(0, 8), single: s.split('|')[0], batch: bf.split('|')[0] });
}
S.fs.writeFileSync(`${S.WORK}/park-parties-figures.json`, JSON.stringify({ at: new Date().toISOString(), upcoming, single, batch }, null, 1));
// (b) the Events page's route, Central Floresta's window, three runs.
const fl = (await A.call('GET', `/admin/events?range=all&branchId=${st.floresta.id}`)).body.filter((e) => e.branchId === st.floresta.id && ['birthday', 'private_event', 'school_group'].includes(e.eventType) && e.eventDate >= '2026-11-30' && e.eventDate <= '2027-01-03' && !e.isArchived).map((e) => e.id);
const runs = [];
for (let i = 0; i < 3; i++) { const t = Date.now(); const r = await A.call('GET', `/till-billing/parties?eventIds=${fl.join(',')}`); runs.push({ ms: Date.now() - t, status: r.status, answered: Object.keys(r.body?.parties ?? {}).length }); }
st.parkParties = { today: todayBkk, upcoming: upcoming.length, byPark: parks.map((p) => ({ park: p.name, n: upcoming.filter((u) => u.park === p.name).length })), states, compared, same, differ, eventsRoute: { parties: fl.length, runs } };
S.parkQuoted = upcoming.filter((u) => u.park === st.floresta.name && /^quote\|/.test(single[u.id]));
save();
return { ...st.parkParties, quotedAtFloresta: S.parkQuoted.length };
