// Story step 6 (POS, reception, "ZZ TEST SCRUM-718 path"): Settle party B in CASH, as reception
// does it: Settle party, the form (the counts as planned; socks handed out 0, because staging holds
// no Regular Socks at Central Floresta and a settlement that hands out socks is refused STOCK_SHORT:
// the socks are free in the package, so the money is the same and no stock is touched), Confirm,
// Cash, Confirm Payment Received, Settled. The sale is read back (its tenders and receipt number).
// Money recorded on staging: the balance in cash.
const { st, save, raw } = S;
st.phase = '14-settle-b';
const eodBefore = await S.eod('before settling party B');
const { till } = await S.posParty('rec', st.B);
await till.getByRole('button', { name: /Settle party/ }).first().click();
await till.getByRole('button', { name: /^Confirm/ }).first().waitFor({ timeout: 60000 });
for (let i = 0; i < 30; i++) { if (/฿/.test(await till.getByRole('button', { name: /^Confirm/ }).first().innerText().catch(() => ''))) break; await till.waitForTimeout(1000); }
const fewer = till.getByRole('button', { name: 'Fewer socks given' });
let socksDown = 0;
for (let i = 0; i < 40 && (await fewer.isEnabled().catch(() => false)); i++) { await fewer.click(); socksDown += 1; await till.waitForTimeout(150); }
for (let i = 0; i < 30; i++) { if (/฿/.test(await till.getByRole('button', { name: /^Confirm/ }).first().innerText().catch(() => ''))) break; await till.waitForTimeout(1000); }
await till.waitForTimeout(1500);
const form = { confirm: (await till.getByRole('button', { name: /^Confirm/ }).first().innerText()).replace(/\s+/g, ' ').trim(), depositRow: await S.rowText(till, 'Deposit paid'), socksDown, text: (await till.getByRole('dialog').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 1500) };
await raw(till, 'b-settle-form.png');
const sales = [];
const finals = [];
const onResponse = async (r) => {
  const u = new URL(r.url());
  const m = r.request().method();
  if (/\/api\/parties\/[^/]+\/settle$/.test(u.pathname) && m === 'POST') { let body = null; try { body = await r.json(); } catch {} sales.push({ status: r.status(), saleId: body?.saleId ?? body?.sale?.id ?? null, error: body?.error ?? null }); }
  if (/\/api\/sales\/[^/]+\/(finalise|tender|payments)/.test(u.pathname) && m === 'POST') { let body = null; try { body = await r.json(); } catch {} finals.push({ path: u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), status: r.status(), saleId: u.pathname.split('/')[3], error: body?.error ?? null }); }
};
till.on('response', onResponse);
await till.getByRole('button', { name: /^Confirm/ }).first().click();
for (let i = 0; i < 60 && sales.length === 0; i++) await till.waitForTimeout(500);
if (sales[0] && ![200, 201].includes(sales[0].status)) { till.off('response', onResponse); st.B.settle = { form, sales }; save(); return st.B.settle; }
await till.getByText('Select Payment Method', { exact: true }).waitFor({ timeout: 90000 });
await till.waitForTimeout(1500);
await till.getByRole('heading', { name: 'Cash', exact: true }).first().click();
await till.waitForTimeout(1500);
const pane = (await till.getByText('Select Payment Method', { exact: true }).locator('xpath=ancestor::div[2]').innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 900);
await raw(till, 'b-settle-pay-cash.png');
const submit = till.getByRole('button', { name: /Confirm Payment Received/ }).last();
await submit.waitFor({ timeout: 30000 });
S.assert.ok(await submit.isEnabled(), 'Confirm Payment Received is enabled');
await submit.click();
await till.getByText(/^Settled/).first().waitFor({ timeout: 120000 });
await till.waitForTimeout(1500);
const done = (await till.getByText(/^Settled/).first().innerText()).trim();
const receiptText = (await till.getByRole('dialog').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 1500);
await raw(till, 'b-settled.png');
till.off('response', onResponse);
const saleId = finals.find((f) => f.saleId)?.saleId ?? sales.find((s) => s.saleId)?.saleId ?? null;
let sale = null;
if (saleId) {
  const r = await S.pos.rec.api('GET', `/sales/${saleId}`);
  const s = r.body?.sale ?? r.body;
  const attempts = r.body?.attempts ?? s?.attempts ?? [];
  sale = { status: r.status, saleStatus: s?.status ?? null, receipt: s?.receiptNumber ?? null, gross: s?.totals?.grossSatang ?? null, lines: (s?.lines ?? []).map((l) => `${l.name ?? l.label}×${l.quantity ?? l.qty}=${l.totalSatang ?? l.lineTotalSatang ?? ''}`).slice(0, 30), tenders: attempts.map((a) => ({ method: a.methodCode ?? a.method ?? null, label: a.label ?? null, amountSatang: a.amountSatang, status: a.status })) };
}
await till.getByRole('button', { name: 'Done' }).first().click().catch(() => {});
const cash = (sale?.tenders ?? []).filter((t) => t.method === 'cash' && /approved|paid|settled|captured|succeeded|done/.test(String(t.status))).reduce((n, t) => n + t.amountSatang, 0);
st.money.push({ at: new Date().toISOString(), party: st.B.title, what: `settlement ${sale?.receipt ?? done}: the rest taken`, tender: 'cash', satang: cash, station: S.STATION, by: 'reception' });
const eodAfter = await S.eod('after settling party B');
st.B.settle = { form, sales, finals, saleId, sale, done, pane, receiptText: S.scrub(receiptText), eodBefore, eodAfter, eodDelta: { cash: eodAfter.cashSatang - eodBefore.cashSatang, partyPrepay: eodAfter.partyPrepaySatang - eodBefore.partyPrepaySatang } };
save();
return st.B.settle;
