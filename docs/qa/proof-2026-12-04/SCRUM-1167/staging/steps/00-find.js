// Read only, before anything is written: the commit the HR app answers, the parks, both BEO
// switches as stored ("BEO record" and "The POS takes deposits here"), whether a ZZ TEST SCRUM-1167
// party stands already, and the invented Central Floresta parties that could serve the read-only
// look of part (b), with whether each has a show on the POS bill (the Staff BEO's extras line prints
// only then). Real parties are counted, never listed. Also the helper the later steps share.
const { A, st, save, walkNames } = S;
st.phase = '00-find';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const parks = branches.body.map((b) => ({ id: b.id, name: b.name }));
const floresta = parks.find((b) => /Floresta/.test(b.name));
const chalong = parks.find((b) => /Chalong/.test(b.name));
S.assert.ok(floresta && chalong, 'both parks');
st.floresta = floresta; st.chalong = chalong;
const view = await A.call('GET', '/beo/record-view');
const dep = await A.call('GET', '/beo/pos-deposits');
S.assert.equal(view.status, 200); S.assert.equal(dep.status, 200);
const on = (b, park) => (b.parks ?? []).includes(park.id);
st.settingsBefore = {
  recordView: { floresta: on(view.body, floresta), chalong: on(view.body, chalong) },
  posDeposits: { floresta: on(dep.body, floresta), chalong: on(dep.body, chalong) },
};
const all = await A.call('GET', '/admin/events?range=all');
S.assert.equal(all.status, 200);
for (const e of all.body) if (!/^ZZ TEST/i.test(e.title || '')) walkNames(e);
st.oursBefore = all.body.filter((e) => /^ZZ TEST SCRUM-1167/i.test(e.title || '')).map((e) => ({ id: e.id, title: e.title }));
const fz = all.body.filter((e) => /^ZZ TEST/i.test(e.title || '') && e.branchId === floresta.id && ['birthday', 'private_event'].includes(e.eventType) && !(e.isArchived ?? e.archivedAt));
st.florestaZz = [];
for (const e of fz.slice(0, 40)) {
  const shows = await A.call('GET', `/beo/events/${e.id}/entertainment-selections`);
  const billed = Array.isArray(shows.body) ? shows.body.filter((s) => s.billable !== false).map((s) => s.name) : [];
  st.florestaZz.push({ id: e.id, title: e.title, date: e.eventDate, status: e.status, billedShows: billed, prepayment: e.prepaymentAmount ?? null });
}
st.counts = {
  all: all.body.length,
  chalongDecember: all.body.filter((e) => e.branchId === chalong.id && String(e.eventDate).startsWith('2026-12')).length,
  chalongDecemberWithPrepayment: all.body.filter((e) => e.branchId === chalong.id && String(e.eventDate).startsWith('2026-12') && Number(e.prepaymentAmount) > 0).length,
};

/** Every home of a party's deposit as the app's own routes read them. */
S.homes = async (id) => {
  const ev = await A.call('GET', `/admin/events/${id}`);
  const beo = await A.call('GET', `/events/${id}/beo`);
  const tb = await A.call('GET', `/events/${id}/beo/till-billing`);
  const b = tb.body?.billing ?? null;
  const day = (v) => (typeof v === 'string' ? v.slice(0, 10) : v ?? null);
  return {
    event: { status: ev.status, totalValue: ev.body?.totalValue ?? null, prepaymentAmount: ev.body?.prepaymentAmount ?? null, prepaymentDate: day(ev.body?.prepaymentDate), park: ev.body?.branchId === st.chalong.id ? 'chalong' : ev.body?.branchId === st.floresta.id ? 'floresta' : ev.body?.branchId ?? null },
    oneDeposit: beo.body?.oneDeposit ?? null,
    pos: { status: tb.status, readStatus: tb.body?.status ?? null, state: b?.state ?? null, noQuote: b?.noQuote ? { code: b.noQuote.code ?? b.noQuote.reason ?? null, message: b.noQuote.message ?? null } : null, quote: b?.quote ? { total: b.quote.totalSatang, deposit: b.quote.depositSatang } : null },
  };
};
st.runtimeAtFind = await S.runtime();
save();
return { runtime: st.runtimeAtFind, role: st.role, settingsBefore: st.settingsBefore, oursBefore: st.oursBefore, florestaZz: st.florestaZz, counts: st.counts };
