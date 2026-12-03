// What this proof starts from, read before anything is written: the two parks, the BEO record switch,
// the new switch "The POS takes deposits here" (Central Floresta on, Robinson Chalong off, as set right
// after the deploy), each park's birthday package, and whether a party of this proof is there already.
// Also the helper the later steps share: every home of a party's deposit, as the app's routes read it.
// Read only.
const { A, st, save } = S;
st.phase = '01-find';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const floresta = branches.body.find((b) => /Floresta/.test(b.name ?? ''));
const chalong = branches.body.find((b) => /Chalong/.test(b.name ?? ''));
S.assert.ok(floresta && chalong, 'both parks');
st.floresta = { id: floresta.id, name: floresta.name };
st.chalong = { id: chalong.id, name: chalong.name };
const view = await A.call('GET', '/beo/record-view');
S.assert.equal(view.status, 200);
st.recordView = { floresta: (view.body.parks ?? []).includes(floresta.id), chalong: (view.body.parks ?? []).includes(chalong.id) };
const dep = await A.call('GET', '/beo/pos-deposits');
S.assert.equal(dep.status, 200);
st.posDeposits = { floresta: (dep.body.parks ?? []).includes(floresta.id), chalong: (dep.body.parks ?? []).includes(chalong.id), parks: dep.body.parks.length };
const pk = await A.call('GET', '/beo/birthday-packages');
S.assert.equal(pk.status, 200);
const pick = (park, word) => {
  const list = pk.body.filter((p) => p.isActive !== false && (!p.branchId || p.branchId === park.id));
  return list.find((p) => /birthday/i.test(p.name) && new RegExp(word, 'i').test(p.name)) ?? list.find((p) => p.branchId === park.id) ?? null;
};
const pf = pick(floresta, 'floresta');
const pc = pick(chalong, 'chalong');
st.packages = { floresta: pf ? { id: pf.id, name: pf.name, branchId: pf.branchId ?? null } : null, chalong: pc ? { id: pc.id, name: pc.name, branchId: pc.branchId ?? null } : null };
const ours = [];
for (const park of [floresta, chalong]) {
  const list = await A.call('GET', `/admin/events?range=all&branchId=${park.id}`);
  S.assert.equal(list.status, 200);
  for (const e of list.body.filter((x) => /^ZZ TEST SCRUM-1137/.test(x.title ?? ''))) ours.push({ id: e.id, title: e.title, eventDate: e.eventDate, park: park.name });
}
st.foundOurs = ours;

/** Every home of a party's deposit as the app's routes read them (the BEO's read, its billing row, the event, the POS's billing read). */
S.homes = async (id) => {
  const ev = await A.call('GET', `/admin/events/${id}`);
  const beo = await A.call('GET', `/events/${id}/beo`);
  const bill = await A.call('GET', `/events/${id}/beo/billing`);
  const tb = await A.call('GET', `/events/${id}/beo/till-billing`);
  const b = tb.body?.billing ?? null;
  const day = (v) => (typeof v === 'string' ? v.slice(0, 10) : v ?? null);
  return {
    event: { totalValue: ev.body?.totalValue ?? null, prepaymentAmount: ev.body?.prepaymentAmount ?? null, prepaymentDate: day(ev.body?.prepaymentDate), prepaymentMethod: ev.body?.prepaymentMethod ?? null, branchId: ev.body?.branchId ?? null },
    partyDetails: beo.body?.partyDetails ? { prepaymentReceived: beo.body.partyDetails.prepaymentReceived ?? null, depositDate: beo.body.partyDetails.depositDate ?? null } : null,
    oneDeposit: beo.body?.oneDeposit ?? null,
    billingRow: bill.status === 200 && bill.body ? { depositPaid: bill.body.depositPaid ?? null, depositPaidAmount: bill.body.depositPaidAmount ?? null, depositPaidAt: day(bill.body.depositPaidAt) } : { status: bill.status },
    pos: { status: tb.status, state: tb.body?.status ?? tb.body?.state ?? null, quote: b?.quote ? { total: b.quote.totalSatang, deposit: b.quote.depositSatang, still: b.quote.balanceSatang } : null, sale: b?.sale ? { total: b.sale.grossSatang, deposit: b.sale.depositSatang, still: b.sale.outstandingSatang } : null, keys: tb.body ? Object.keys(tb.body) : null },
  };
};
save();
return { floresta: st.floresta, chalong: st.chalong, recordView: st.recordView, posDeposits: st.posDeposits, packages: st.packages, ours, role: st.role };
