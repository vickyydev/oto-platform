// Clean-up. The invented parties deleted through the HR app's own route (no sale, nothing sent,
// nothing printed) and each read back; the invented package archived through its own route (the
// app's delete sets it inactive) and read back. Both switches read last: Robinson Chalong's record
// stays ON (as the live app will run it) and its "The POS takes deposits here" OFF; Central
// Floresta's two as found. The runtime the HR app answers at the end.
const { A, st, save } = S;
st.phase = '19-cleanup';
const out = { at: new Date().toISOString(), parties: [], packages: [] };
for (const c of st.created.filter((x) => x.kind === 'party')) {
  const del = await A.call('DELETE', `/admin/events/${c.id}`);
  const back = await A.call('GET', `/admin/events/${c.id}`);
  out.parties.push({ title: c.title, delete: del.status, readBack: back.status, said: del.status >= 300 ? S.scrub(JSON.stringify(del.body).slice(0, 200)) : null });
}
for (const c of st.created.filter((x) => x.kind === 'package')) {
  const del = await A.call('DELETE', `/beo/birthday-packages/${c.id}`);
  const back = await A.call('GET', `/beo/birthday-packages/${c.id}`);
  out.packages.push({ name: c.title, delete: del.status, readBack: back.status, isActive: back.body?.isActive ?? null });
}
const all = await A.call('GET', '/admin/events?range=all');
out.left = all.body.filter((e) => /^ZZ TEST PRERELEASE/i.test(e.title || '')).map((e) => e.title);
const pk = await A.call('GET', '/beo/birthday-packages');
out.activeTestPackages = (pk.body ?? []).filter((p) => /PRERELEASE/.test(p.name) && p.isActive).map((p) => p.name);
out.packagesTotal = (pk.body ?? []).length;
const view = await A.call('GET', '/beo/record-view');
const dep = await A.call('GET', '/beo/pos-deposits');
out.settings = {
  recordView: { chalong: view.body.parks.includes(st.chalong.id), floresta: view.body.parks.includes(st.floresta.id), parks: view.body.parks.length },
  posDeposits: { chalong: dep.body.parks.includes(st.chalong.id), floresta: dep.body.parks.includes(st.floresta.id), parks: dep.body.parks.length },
};
out.posDepositsUnchanged = JSON.stringify([...dep.body.parks].sort()) === JSON.stringify([...st.posDepositsParksBefore].sort());
out.runtimeAtEnd = await S.runtime();
out.blockedTotal = st.blocked.length;
out.writes = st.writes.map((w) => `${w.on} ${w.method} ${w.path} ${w.status} (${w.step})`);
st.cleanup = out; save();
return out;
