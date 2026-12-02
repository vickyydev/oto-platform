// The end: both invented parties read once more from the HR app and the POS, End of Day read once
// more (never closed), every write the pages made listed. Nothing is deleted: a settled party and a
// party holding a deposit stay on staging with their money records (deleting the HR app's event
// would leave the platform's money without its party).
const { A, st, save } = S;
st.phase = '13-final';
const out = { at: new Date().toISOString(), eod: await S.eod('final read') };
for (const key of ['p1', 'p2']) {
  const p = st[key];
  const ev = await A.call('GET', `/admin/events/${p.id}`);
  const tb = await A.call('GET', `/events/${p.id}/beo/till-billing`);
  const q = tb.body?.billing?.quote;
  await S.openParty('rec', p);
  out[key] = { title: p.title, status: ev.body?.status ?? null, eventDate: ev.body?.eventDate ?? null, tillBilling: { reading: tb.body?.status ?? null, state: tb.body?.billing?.state ?? null, quote: q ? { totalSatang: q.totalSatang, depositSatang: q.depositSatang, balanceSatang: q.balanceSatang } : null }, pos: await S.partyRows('rec') };
}
out.money = st.money;
out.writes = st.writes.map((w) => `${w.on ?? 'app'} ${w.method} ${w.path} ${w.status} (${w.step})`);
st.final = out; save();
return out;
