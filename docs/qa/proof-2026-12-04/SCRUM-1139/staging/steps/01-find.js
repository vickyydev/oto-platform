// Read only. Where the proof starts from: the parks, the invented parties that stand already
// ("ZZ TEST SCRUM-1100 …", "ZZ TEST VERIFY …", any "ZZ TEST SCRUM-1139 …" left over), and, at the
// invented till, the till's own read of each (GET /api/parties/:id): its settlement, its tab's base
// price and the plan's status. The administrator's till session reads the till's name; the
// reception session (a fresh context: the release now live) is checked against that id.
const { A, st, save } = S;
st.phase = '01-find';
// The till sessions first: signing in picks the till (PUT /api/me/session/station), a session
// write. Every read after that is read-only.
S.readOnly = false;
const adm = await S.posSession('adm');
const rec = await S.posSession('rec');
S.readOnly = true;
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const floresta = branches.body.find((b) => /Floresta/.test(b.name ?? ''));
st.floresta = { id: floresta.id, name: floresta.name };
const all = await A.call('GET', '/admin/events?range=all&includeArchived=true');
S.assert.equal(all.status, 200);
for (const e of all.body) if (!/^ZZ/i.test(e.title || '')) S.walkNames(e);
const zz = all.body.filter((e) => /^ZZ TEST (SCRUM-1100|VERIFY|SCRUM-1139)/i.test(e.title ?? ''));
const parkOf = (id) => branches.body.find((b) => b.id === id)?.name ?? null;
st.tillBranch = { adm: adm.branchId, rec: rec.branchId };
const found = [];
for (const e of zz) {
  // The till's own read, as the party page reads it (GET /parties/:id?branchId=<the till's park>).
  const r = await rec.api('GET', `/parties/${e.id}?branchId=${rec.branchId}`);
  const p = r.body?.event ?? null;
  if (r.body) S.walkNames(r.body);
  found.push({
    id: e.id, title: e.title, date: e.eventDate, park: parkOf(e.branchId), archived: Boolean(e.archivedAt ?? e.isArchived), status: e.status ?? null,
    till: { status: r.status, error: r.body?.error?.code ?? null, planStatus: r.body?.planStatus ?? null, package: r.body?.plan?.package?.name ?? null, basePrice: p?.basePrice ?? null, deposit: p?.deposit ?? null, depositPaid: p?.depositPaid ?? null,
      settlement: p?.settlement ? { state: p.settlement.state, receipt: p.settlement.receiptNumber, gross: p.settlement.grossSatang, paid: p.settlement.paidSatang, deposit: p.settlement.depositSatang, outstanding: p.settlement.outstandingSatang } : null },
  });
}
st.found = { floresta: st.floresta, tillBranch: st.tillBranch, parties: found };
save();
return st.found;
