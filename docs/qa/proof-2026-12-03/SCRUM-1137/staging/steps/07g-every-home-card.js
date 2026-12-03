// p05 drawn again: the first one's third part was the invented till's lock screen (its session had
// locked; it is unlocked now). The till's Parties page lists the park of its station (Central
// Floresta), so the Chalong party has no page there: its third part is a labelled card of every read
// instead, the till's own party read among them (read again here). Read only.
const { st, save, WORK } = S;
st.phase = '07g-every-home-card';
const homes = await S.homes(st.off.id);
const { page } = await S.tillSession();
const read = await page.evaluate(async ({ party, branch }) => { const r = await fetch(`/api/parties/${party}?branchId=${branch}`, { credentials: 'include' }); return { status: r.status, body: await r.json().catch(() => null) }; }, { party: st.off.id, branch: st.tillPark.chalongLinkedTo });
const tp = read.body?.event?.party ?? {};
const tb = await S.A.call('GET', `/events/${st.off.id}/beo/till-billing`);
const out = { homes, till: { status: read.status, depositSatang: tp.depositSatang ?? null, depositDate: tp.depositDate ?? null, planStatus: read.body?.planStatus ?? null }, platformQuote: { state: tb.body?.billing?.state ?? null, noQuote: tb.body?.billing?.noQuote?.message ?? null } };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const baht = (n) => (n == null ? 'none' : `฿${Number(n).toLocaleString('en-US')}`);
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#fff;font:14px/1.45 system-ui,sans-serif;color:#111827;width:600px}div{padding:14px 16px}h2{font-size:15px;margin:0 0 8px}table{border-collapse:collapse;width:100%}td{border-top:1px solid #e5e7eb;padding:5px 4px;vertical-align:top}td:last-child{font-weight:600;white-space:nowrap}p{margin:8px 0 0;color:#374151}</style><div>
<h2>Every home of the deposit, read ${esc(new Date().toISOString().slice(0, 16).replace('T', ' '))} UTC</h2><table>
<tr><td>The event's Prepayment (Events page)</td><td>${baht(homes.event.prepaymentAmount)} · ${esc(homes.event.prepaymentDate)}</td></tr>
<tr><td>Party Details (the BEO)</td><td>${baht(homes.partyDetails?.prepaymentReceived)} · ${esc(homes.partyDetails?.depositDate)}</td></tr>
<tr><td>The billing row (Deposit Paid)</td><td>${baht(homes.billingRow?.depositPaidAmount)} · ${esc(homes.billingRow?.depositPaidAt)}</td></tr>
<tr><td>The BEO's read (the party's one deposit)</td><td>${baht(homes.oneDeposit?.amountThb)} · ${esc(homes.oneDeposit?.date)}</td></tr>
<tr><td>The till's own party read (GET /api/parties/:id at Robinson Chalong's park)</td><td>${baht(out.till.depositSatang == null ? null : out.till.depositSatang / 100)} · ${esc(out.till.depositDate)}</td></tr>
</table>
<p>The invented till "ZZ TEST SCRUM-718 path" is at Central Floresta's park, so its Parties page does not list a Robinson Chalong party. The platform gives this party no quote: "${esc(out.platformQuote.noQuote)}" (Robinson Chalong has no birthday package in the HR app on staging).</p></div>`;
const ctx = await S.browser.newContext({ viewport: { width: 600, height: 400 }, deviceScaleFactor: 1, javaScriptEnabled: false });
const cp = await ctx.newPage();
await cp.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()));
await cp.setContent(html, { waitUntil: 'load' });
const card = `${WORK}/off-every-home-card.png`;
await cp.locator('div').first().screenshot({ path: card });
await ctx.close();
out.picture = await S.composite('p05-off-chalong-every-home-2500.png', 'ZZ TEST SCRUM-1137 off: one deposit, ฿2,500, in every home', [
  { caption: 'Older form, Billing, read again: 2,500', path: `${WORK}/off-older-form-billing-2500.png` },
  { caption: 'Party Details, read again: 2,500', path: `${WORK}/off-older-form-party-details-2500.png` },
  { caption: 'Every home, the till\'s own read among them', path: card },
], 'OFF: after the Events page\'s 2,500, the older form, Party Details, every stored home and the till\'s read hold one figure');
st.everyHome = out; save();
return out;
