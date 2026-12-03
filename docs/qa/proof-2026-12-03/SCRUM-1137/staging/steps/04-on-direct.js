// ON, a page cannot type the deposit by sending the request itself. On "ZZ TEST SCRUM-1137 on"
// (Central Floresta, ON): the Billing write and the Events page's Save are sent straight to the HR app
// as a page would send them, each typing a deposit of 2,000 THB dated 1 Dec 2026. Each is answered
// with the figure kept and said in words; read back, every home still holds no deposit. One kept
// picture: the two answers' words beside the record's Money part read again.
const { A, st, save, raw, composite, APP, WORK } = S;
st.phase = '04-on-direct';
const id = st.on.id;
const before = await S.homes(id);
const billing = await A.call('PUT', `/events/${id}/beo/billing`, {
  depositPaid: true, depositPaidAmount: 2000, depositPaidAt: '2026-12-01T00:00:00.000Z',
  expectedDeposit: { amountThb: 0, date: null },
});
const patch = await A.call('PATCH', `/admin/events/${id}`, {
  prepaymentAmount: 2000, prepaymentDate: '2026-12-01',
  expectedPrepayment: { amountThb: 0, date: null },
});
const after = await S.homes(id);
const out = {
  billing: { status: billing.status, depositSave: billing.body?.depositSave ?? null },
  patch: { status: patch.status, depositSave: patch.body?.depositSave ?? null, moneyKept: patch.body?.moneyKept ?? null },
  before, after, unchanged: JSON.stringify(before) === JSON.stringify(after),
};
// The record's Money part read again.
const page = A.page;
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('beo-record-part-money').click();
const pane = page.getByTestId('beo-record-pane-money');
await pane.waitFor({ timeout: 30000 });
await S.sleep(4000);
out.moneyAfter = (await pane.innerText()).replace(/\s+/g, ' ').trim().slice(0, 700);
const p2 = await raw(page, 'on-record-money-after-direct.png', { locator: pane });
// A labelled card of the two answers (drawn on a local page, no network).
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#fff;font:14px/1.45 system-ui,sans-serif;color:#111827;width:640px}div{padding:14px 16px}h2{font-size:15px;margin:0 0 8px}p{margin:6px 0}code{background:#f3f4f6;padding:1px 4px;border-radius:4px}</style><div>
<h2>Requests sent straight to the HR app, each typing ฿2,000 dated 1 Dec 2026</h2>
<p><code>PUT /api/events/:id/beo/billing</code> answered <b>${out.billing.status}</b>:</p><p>${esc(out.billing.depositSave?.message ?? JSON.stringify(out.billing.depositSave))}</p>
<p><code>PATCH /api/admin/events/:id</code> (the Events page's Save) answered <b>${out.patch.status}</b>:</p><p>${esc(out.patch.depositSave?.message ?? JSON.stringify(out.patch.depositSave))}</p>
<p>Read back: event prepayment <b>${esc(after.event.prepaymentAmount ?? 'none')}</b>, Party Details <b>${esc(after.partyDetails?.prepaymentReceived ?? 'none')}</b>, billing deposit <b>${esc(after.billingRow?.depositPaidAmount ?? 'none')}</b>, POS deposit <b>${esc(after.pos.quote?.deposit ?? after.pos.sale?.deposit ?? 'none')}</b> satang. ${out.unchanged ? 'Every home as before.' : 'SOMETHING MOVED.'}</p></div>`;
const ctx = await S.browser.newContext({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 1, javaScriptEnabled: false });
const cp = await ctx.newPage();
await cp.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()));
await cp.setContent(html, { waitUntil: 'load' });
const p1 = `${WORK}/on-direct-answers.png`;
await cp.locator('div').first().screenshot({ path: p1 });
await ctx.close();
out.picture = await composite('p02-on-floresta-direct-request-kept.png', 'ZZ TEST SCRUM-1137 on, Central Floresta: a deposit typed by a request is kept and said', [
  { caption: 'The answers, and every home read back', path: p1 },
  { caption: "The record's Money part, read again after", path: p2 },
], 'ON: a direct request that types a deposit is kept and said; every home unchanged');
st.onDirect = out; save();
return out;
