// (d) Settle, third half: the balance taken in CASH ("Confirm Payment Received"), the party settled.
// The settlement's sale is read back: its tenders show "Deposit (paid in advance)" for the deposit
// and the cash for the rest.
const { st, save } = S;
st.phase = '09c-settle-pay';
const party = S.settleTarget ?? st.p1;
const till = S.pos.rec.page;
const finals = [];
const onResponse = async (r) => {
  const u = new URL(r.url());
  if (/\/api\/sales\/[^/]+\/(finalise|tender|payments)/.test(u.pathname) && r.request().method() === 'POST') {
    let body = null; try { body = await r.json(); } catch {}
    finals.push({ path: u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), status: r.status(), saleId: u.pathname.split('/')[3], receipt: body?.sale?.receiptNumber ?? body?.receiptNumber ?? null, error: body?.error ?? null });
  }
};
till.on('response', onResponse);
const submit = till.getByRole('button', { name: /Confirm Payment Received/ }).last();
await submit.waitFor({ timeout: 30000 });
S.assert.ok(await submit.isEnabled(), 'Confirm Payment Received is enabled');
await submit.click();
await till.getByText(/^Settled/).first().waitFor({ timeout: 120000 });
await till.waitForTimeout(1500);
const done = (await till.getByText(/^Settled/).first().innerText()).trim();
await S.shot(till, S.settlePictures?.done ?? 'p07c-settled.png', { what: `${party.title}: settled` });
till.off('response', onResponse);
const saleId = finals.find((f) => f.saleId)?.saleId ?? party.settleSale?.find((s) => s.saleId)?.saleId ?? null;
let sale = null;
if (saleId) {
  const r = await S.pos.adm.api('GET', `/sales/${saleId}`);
  const s = r.body?.sale ?? r.body;
  sale = { status: r.status, saleStatus: s?.status ?? null, totalSatang: s?.totalSatang ?? null, receipt: s?.receiptNumber ?? null, payments: (s?.payments ?? s?.attempts ?? []).map((p) => ({ method: p.methodCode ?? p.method ?? null, label: p.label ?? p.methodLabel ?? null, amountSatang: p.amountSatang, status: p.status, stationId: p.stationId ? 'a station' : null })) };
}
await till.getByRole('button', { name: 'Done' }).first().click().catch(() => {});
party.settled = { done, finals, saleId, sale, at: new Date().toISOString() };
save();
return party.settled;
