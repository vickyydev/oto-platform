// Party 1 (POS, reception, "ZZ TEST SCRUM-718 path"): Settle party in CASH, as reception does it:
// Settle party, the form (the counts as planned; socks handed out 0, because staging holds no
// Regular Socks at Central Floresta and a settlement that hands out socks is refused STOCK_SHORT:
// the socks are free in the package, so the money is the same and no stock is touched), Confirm,
// Cash, Confirm Payment Received, Settled. It stops before Confirm unless the form's figure is the
// planned balance (฿19,910). The sale is read back. Money recorded on staging: the balance in cash.
const { st, save, raw } = S;
st.phase = '12-settle';
const eodBefore = await S.eod('before settling party 1');
const { till } = await S.posParty('rec', st.P1);
await till.getByRole('button', { name: /Settle party/ }).first().click();
const confirmBtn = till.getByRole('button', { name: /^Confirm/ }).first();
await confirmBtn.waitFor({ timeout: 60000 });
for (let i = 0; i < 30; i++) { if (/฿/.test(await confirmBtn.innerText().catch(() => ''))) break; await till.waitForTimeout(1000); }
const fewer = till.getByRole('button', { name: 'Fewer socks given' });
let socksDown = 0;
for (let i = 0; i < 40 && (await fewer.isEnabled().catch(() => false)); i++) { await fewer.click(); socksDown += 1; await till.waitForTimeout(150); }
for (let i = 0; i < 30; i++) { if (/฿/.test(await confirmBtn.innerText().catch(() => ''))) break; await till.waitForTimeout(1000); }
await till.waitForTimeout(1500);
const form = { confirm: (await confirmBtn.innerText()).replace(/\s+/g, ' ').trim(), socksDown, text: (await till.getByRole('dialog').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 1500) };
await raw(till, 'p1-settle-form.png');
if (S.baht(form.confirm) !== 19910) { await till.getByRole('button', { name: 'Close' }).first().click().catch(() => {}); st.P1.settle = { stopped: `the form says "${form.confirm}", not ฿19,910`, form }; save(); return st.P1.settle; }
const sales = [];
const finals = [];
const onResponse = async (r) => {
  const u = new URL(r.url());
  const m = r.request().method();
  if (/\/api\/parties\/[^/]+\/settle$/.test(u.pathname) && m === 'POST') { let body = null; try { body = await r.json(); } catch {} sales.push({ status: r.status(), saleId: body?.saleId ?? body?.sale?.id ?? null, error: body?.error ?? null }); }
  if (/\/api\/sales\/[^/]+\/(finalise|tender|payments)/.test(u.pathname) && m === 'POST') { let body = null; try { body = await r.json(); } catch {} finals.push({ path: S.idless(u.pathname), status: r.status(), saleId: u.pathname.split('/')[3], error: body?.error ?? null }); }
};
till.on('response', onResponse);
await confirmBtn.click();
for (let i = 0; i < 60 && sales.length === 0; i++) await till.waitForTimeout(500);
if (sales[0] && ![200, 201].includes(sales[0].status)) { till.off('response', onResponse); st.P1.settle = { form, sales }; save(); return st.P1.settle; }
await till.getByText('Select Payment Method', { exact: true }).waitFor({ timeout: 90000 });
await till.waitForTimeout(1500);
await till.getByRole('heading', { name: 'Cash', exact: true }).first().click();
await till.waitForTimeout(1500);
await raw(till, 'p1-settle-pay-cash.png');
const submit = till.getByRole('button', { name: /Confirm Payment Received/ }).last();
await submit.waitFor({ timeout: 30000 });
S.assert.ok(await submit.isEnabled(), 'Confirm Payment Received is enabled');
await submit.click();
await till.getByText(/^Settled/).first().waitFor({ timeout: 120000 });
await till.waitForTimeout(1500);
const done = (await till.getByText(/^Settled/).first().innerText()).trim();
await raw(till, 'p1-settled.png');
till.off('response', onResponse);
const saleId = finals.find((f) => f.saleId)?.saleId ?? sales.find((s) => s.saleId)?.saleId ?? null;
let sale = null;
if (saleId) {
  const r = await S.pos.rec.api('GET', `/sales/${saleId}`);
  const s = r.body?.sale ?? r.body;
  const attempts = r.body?.attempts ?? s?.attempts ?? [];
  sale = { status: r.status, saleStatus: s?.status ?? null, receipt: s?.receiptNumber ?? null, gross: s?.totals?.grossSatang ?? null, lines: (s?.lines ?? []).map((l) => `${l.name ?? l.label}×${l.quantity ?? l.qty}=${l.totalSatang ?? l.lineTotalSatang ?? ''}`).slice(0, 30), tenders: attempts.map((a) => ({ method: a.methodCode ?? a.method ?? null, amountSatang: a.amountSatang, status: a.status })) };
}
await till.getByRole('button', { name: 'Done' }).first().click().catch(() => {});
const cash = (sale?.tenders ?? []).filter((t) => t.method === 'cash' && /approved|paid|settled|captured|succeeded|done/.test(String(t.status))).reduce((n, t) => n + t.amountSatang, 0);
st.money.push({ at: new Date().toISOString(), party: st.P1.title, what: `settlement ${sale?.receipt ?? done}: the rest taken`, tender: 'cash', satang: cash, station: S.STATION, by: 'reception' });
const eodAfter = await S.eod('after settling party 1');
st.P1.settle = { form, sales, finals, saleId, sale, done, eodBefore, eodAfter, eodDelta: { cash: eodAfter.cashSatang - eodBefore.cashSatang, partyPrepay: eodAfter.partyPrepaySatang - eodBefore.partyPrepaySatang } };
save();
return st.P1.settle;
