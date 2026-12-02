// Read only: the settlement's sale as the platform holds it (its tenders: the deposit paid in
// advance and the cash), read through reception's session; the money recorded is noted.
const { st, save } = S;
const party = S.settleTarget ?? st.p1;
const r = await S.pos.rec.api('GET', `/sales/${party.settled.saleId}`);
const s = r.body?.sale ?? r.body;
const attempts = r.body?.attempts ?? s?.attempts ?? [];
party.settled.sale = { status: r.status, saleStatus: s?.status ?? null, receipt: s?.receiptNumber ?? s?.receipt ?? null, gross: s?.totals?.grossSatang ?? null,
  tenders: attempts.map((a) => ({ method: a.methodCode ?? a.method ?? null, label: a.label ?? null, amountSatang: a.amountSatang, status: a.status, atCounter: a.stationId ? true : false })) };
const cash = attempts.filter((a) => (a.methodCode ?? a.method) === 'cash' && /approved|paid|settled|captured|succeeded|done/.test(String(a.status))).reduce((n, a) => n + a.amountSatang, 0);
st.money.push({ at: party.settled.at, party: party.title, what: `settlement ${party.settled.done.replace('Settled, ', '')}: the rest taken`, tender: 'cash', satang: cash, station: S.STATION });
save();
return { sale: party.settled.sale, keys: r.body ? Object.keys(r.body) : null };
