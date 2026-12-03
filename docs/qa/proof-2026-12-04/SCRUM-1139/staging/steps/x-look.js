// Read only: the shape of the till's own read of one party (keys and the money fields), to read
// each invented party's settlement state before choosing (b), (c) and (d).
S.readOnly = true;
const rec = await S.posSession('rec');
const out = {};
for (const p of S.st.found.parties) {
  const r = await rec.api('GET', `/parties/${p.id}?branchId=${rec.branchId}`);
  const e = r.body?.event ?? {};
  if (!out.keys) out.keys = Object.keys(e);
  const s = e.settlement ?? e.party?.settlement ?? null;
  out[p.title] = {
    archived: p.archived,
    settlement: s ? { state: s.state, receipt: s.receiptNumber, gross: s.grossSatang, paid: s.paidSatang, deposit: s.depositSatang, outstanding: s.outstandingSatang, settledAt: s.settledAt } : null,
    money: Object.fromEntries(Object.entries(e).filter(([k, v]) => /price|deposit|paid|payment|charge|bill|total|balance/i.test(k) && (typeof v !== 'object' || v === null || Array.isArray(v))).map(([k, v]) => [k, Array.isArray(v) ? `[${v.length}]` : v])),
  };
}
return out;
