// Read only, before anything is written: the runtime the HR app answers, the parks, both BEO
// switches as stored ("BEO record" and "The POS takes deposits here"), the birthday packages and set
// menus Robinson Chalong can use (names only), whether a ZZ TEST PRERELEASE party stands already,
// and the invented Central Floresta parties that could serve the read-only look (item g). Real
// parties are counted, never listed. Also the helper the later steps share: every home of a party's
// deposit, as the app's own routes read it.
const { A, st, save, walkNames } = S;
st.phase = '00-find';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const parks = branches.body.map((b) => ({ id: b.id, name: b.name, archived: Boolean(b.archived ?? b.archivedAt ?? b.isArchived) }));
const floresta = parks.find((b) => /Floresta/.test(b.name));
const chalong = parks.find((b) => /Chalong/.test(b.name));
S.assert.ok(floresta && chalong, 'both parks');
st.floresta = floresta; st.chalong = chalong;
const view = await A.call('GET', '/beo/record-view');
const dep = await A.call('GET', '/beo/pos-deposits');
S.assert.equal(view.status, 200); S.assert.equal(dep.status, 200);
const on = (b, park) => (b.parks ?? []).includes(park.id);
st.settingsBefore = {
  recordView: { floresta: on(view.body, floresta), chalong: on(view.body, chalong), parks: (view.body.parks ?? []).length },
  posDeposits: { floresta: on(dep.body, floresta), chalong: on(dep.body, chalong), parks: (dep.body.parks ?? []).length },
};
st.recordViewParksBefore = view.body.parks;
st.posDepositsParksBefore = dep.body.parks;
const pk = await A.call('GET', '/beo/birthday-packages');
const sm = await A.call('GET', '/beo/set-menu-templates');
const forChalong = (p) => !p.branchId || p.branchId === chalong.id;
st.chalongPackages = (pk.body ?? []).filter(forChalong).map((p) => ({ id: p.id, name: p.name, branchId: p.branchId ?? null, active: p.isActive }));
st.allPackagesCount = (pk.body ?? []).length;
st.chalongSetMenus = (Array.isArray(sm.body) ? sm.body : []).filter(forChalong).map((m) => ({ id: m.id, name: m.name, branchId: m.branchId ?? null, active: m.isActive ?? null }));
const all = await A.call('GET', '/admin/events?range=all');
S.assert.equal(all.status, 200);
const parkOf = (id) => parks.find((b) => b.id === id)?.name ?? null;
const zz = all.body.filter((e) => /^ZZ TEST/i.test(e.title || ''));
st.oursBefore = zz.filter((e) => /^ZZ TEST PRERELEASE/i.test(e.title)).map((e) => ({ id: e.id, title: e.title, date: e.eventDate, park: parkOf(e.branchId) }));
st.florestaZz = zz.filter((e) => e.branchId === floresta.id && ['birthday', 'private_event'].includes(e.eventType)).map((e) => ({ id: e.id, title: e.title, date: e.eventDate, archived: Boolean(e.isArchived ?? e.archivedAt), status: e.status }));
st.counts = { all: all.body.length, zz: zz.length, chalongAll: all.body.filter((e) => e.branchId === chalong.id).length, chalongUpcomingBirthdays: all.body.filter((e) => e.branchId === chalong.id && e.eventType === 'birthday' && e.eventDate >= '2026-12-04').length };
for (const e of all.body) if (!/^ZZ TEST/i.test(e.title || '')) walkNames(e);

/** Every home of a party's deposit as the app's own routes read them. */
S.homes = async (id) => {
  const ev = await A.call('GET', `/admin/events/${id}`);
  const beo = await A.call('GET', `/events/${id}/beo`);
  const bill = await A.call('GET', `/events/${id}/beo/billing`);
  const tb = await A.call('GET', `/events/${id}/beo/till-billing`);
  const b = tb.body?.billing ?? null;
  const day = (v) => (typeof v === 'string' ? v.slice(0, 10) : v ?? null);
  return {
    event: { totalValue: ev.body?.totalValue ?? null, prepaymentAmount: ev.body?.prepaymentAmount ?? null, prepaymentDate: day(ev.body?.prepaymentDate), prepaymentMethod: ev.body?.prepaymentMethod ?? null, branchId: ev.body?.branchId === st.chalong.id ? 'chalong' : ev.body?.branchId === st.floresta.id ? 'floresta' : ev.body?.branchId ?? null },
    partyDetails: beo.body?.partyDetails ? { prepaymentReceived: beo.body.partyDetails.prepaymentReceived ?? null, depositDate: beo.body.partyDetails.depositDate ?? null } : null,
    oneDeposit: beo.body?.oneDeposit ?? null,
    billingRow: bill.status === 200 && bill.body ? { depositPaid: bill.body.depositPaid ?? null, depositPaidAmount: bill.body.depositPaidAmount ?? null, depositPaidAt: day(bill.body.depositPaidAt) } : { status: bill.status },
    pos: { status: tb.status, readStatus: tb.body?.status ?? null, state: b?.state ?? null, noQuote: b?.noQuote ? { code: b.noQuote.code ?? b.noQuote.reason ?? null, message: b.noQuote.message ?? null } : null, quote: b?.quote ? { total: b.quote.totalSatang, deposit: b.quote.depositSatang, still: b.quote.balanceSatang } : null, sale: b?.sale ? { total: b.sale.grossSatang, deposit: b.sale.depositSatang, still: b.sale.outstandingSatang } : null },
  };
};
st.runtimeAtFind = await S.runtime();
save();
return { runtime: st.runtimeAtFind, role: st.role, parks, settingsBefore: st.settingsBefore, chalongPackages: st.chalongPackages, allPackagesCount: st.allPackagesCount, chalongSetMenus: st.chalongSetMenus, oursBefore: st.oursBefore, florestaZz: st.florestaZz, counts: st.counts };
