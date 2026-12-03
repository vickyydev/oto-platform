// Read only: the deposit read the record's Deposit cell takes (GET …/beo/deposit-request), for party B
// and for the earlier proof's settled invented party "ZZ TEST SCRUM-1100 deposit" (deposit taken at
// the POS on 2 Dec, settled the same day), and that party's record cells now.
const { A, st } = S;
const list = (await A.call('GET', `/admin/events?range=all&branchId=${st.floresta.id}`)).body;
const old = list.find((e) => e.title === 'ZZ TEST SCRUM-1100 deposit');
const read = async (id) => { const r = await A.call('GET', `/events/${id}/beo/deposit-request`); const a = r.body?.answer ?? r.body; return { status: r.status, reading: r.body?.status ?? null, keys: r.body ? Object.keys(r.body) : null, answerKeys: a ? Object.keys(a) : null, posDeposits: (a?.posDeposits ?? []).map((d) => ({ amountSatang: d.amountSatang, businessDate: d.businessDate, state: d.state ?? d.status ?? null, settled: d.settled ?? d.appliedToSale ?? null })), requests: (a?.requests ?? []).length }; };
const out = { B: await read(st.B.id) };
if (old) { out.old = await read(old.id); out.oldRecord = await S.recordMoney({ id: old.id, title: old.title }, null); out.oldRecord = { deposit: out.oldRecord.deposit, still: out.oldRecord.still, moneyRows: out.oldRecord.moneyRows }; }
return out;
