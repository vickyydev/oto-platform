// Read only: the deposit party's page opened afresh, and the platform's own reads of the party
// (the day's events read the page lists from, the party read, the billing answer).
const { st, save } = S;
st.phase = '05b-reread';
await S.openParty('rec', st.p1);
await S.pos.rec.page.waitForTimeout(4000);
const rows = await S.partyRows('rec');
const rec = S.pos.rec;
const detail = await rec.api('GET', `/parties/${st.p1.id}?branchId=${S.platformBranchId}`);
const p = detail.body?.party ?? detail.body?.event?.party ?? detail.body;
const day = await rec.api('GET', `/branches/${S.platformBranchId}/events?date=${st.p1.eventDate}`);
const dayList = Array.isArray(day.body) ? day.body : (day.body?.events ?? []);
const inDay = dayList.find((e) => e.id === st.p1.id);
const quote = await rec.api('POST', `/parties/${st.p1.id}/settle/preview`, { branchId: S.platformBranchId });
st.p1.reread = { rows, detailStatus: detail.status, dayStatus: day.status };
save();
return {
  rows,
  detail: { status: detail.status, keys: detail.body ? Object.keys(detail.body) : null, depositSatang: p?.party?.depositSatang ?? p?.depositSatang ?? null, deposits: JSON.stringify(p?.party?.deposits ?? p?.deposits ?? null).slice(0, 300) },
  day: { status: day.status, found: !!inDay, depositSatang: inDay?.party?.depositSatang ?? null, bill: JSON.stringify(inDay?.party?.bill ?? null).slice(0, 400) },
  quote: { status: quote.status, total: quote.body?.totalSatang ?? quote.body?.quote?.totalSatang ?? null, deposit: quote.body?.depositSatang ?? quote.body?.quote?.depositSatang ?? null, balance: quote.body?.balanceSatang ?? quote.body?.quote?.balanceSatang ?? null, error: quote.body?.error ?? null },
};
