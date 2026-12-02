// Money: the record's two money cells (Deposit, Still to pay) beside the POS party page's own
// figures (Deposit paid, Outstanding) for the same party, read the same minute. The till is
// signed in with the staging admin at an existing ZZ TEST till ("ZZ TEST SCRUM-718 path", every
// staff member may use it); nothing is charged, paid or changed: the party page is only read.
const { A, st, save, APP, POS, shot, browser, need, randomUUID, walkNames } = S;
st.phase = '05-money';
const target = S.moneyTarget ?? { id: st.party.id, eventDate: st.party.eventDate, tag: 'mila' };
const id = target.id;
const STATION = 'ZZ TEST SCRUM-718 path';
// 1. The record's cells and the Money part, at 1440.
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
const cell = async (c) => (await page.getByTestId(`beo-record-cell-${c}`).innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
for (let i = 0; i < 40; i++) { if (!/Reading the POS/.test(await cell('still'))) break; await S.sleep(1000); }
await page.getByTestId('beo-record-part-money').click();
await S.sleep(2000);
const record = { at: new Date().toISOString(), deposit: await cell('deposit'), still: await cell('still') };
record.moneyRows = (await page.getByTestId('beo-record-money-rows').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const tb = await A.call('GET', `/events/${id}/beo/till-billing`);
record.tillBilling = { status: tb.status, readingStatus: tb.body?.status ?? null, state: tb.body?.billing?.state ?? null, quote: tb.body?.billing?.quote ? { totalSatang: tb.body.billing.quote.totalSatang, depositSatang: tb.body.billing.quote.depositSatang, balanceSatang: tb.body.billing.quote.balanceSatang } : null, noQuote: tb.body?.billing?.noQuote ?? null };
await shot(page, `p06-record-money-${target.tag}.png`, { fullPage: true, what: 'the record at 1440 on its Money part: the two cells and the rows' });
st.money = st.money ?? {}; st.money[target.tag] = { record }; save();

// 2. The POS party page for the same party.
if (!S.pos) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(30000);
  const p = await ctx.newPage();
  p.on('response', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.request().method() !== 'GET') st.writes.push({ at: new Date().toISOString(), on: 'till', method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), status: r.status(), step: st.phase }); });
  await p.goto(POS, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.locator('input[inputmode="tel"],input[type="tel"]').first().fill(need('STAGING_ADMIN_PHONE').replace(/^\+66/, '0'));
  await p.locator('input[type="password"]').first().fill(need('STAGING_ADMIN_PASSWORD'));
  await p.getByRole('button', { name: 'Sign in', exact: true }).click();
  const picker = p.getByRole('heading', { name: 'Which station are you on?' });
  const deadline = Date.now() + 90000;
  let picked = false;
  while (Date.now() < deadline) {
    if (await picker.isVisible().catch(() => false)) {
      const b = p.getByRole('button', { name: STATION, exact: false }).first();
      if (await b.isVisible().catch(() => false)) { await b.click(); picked = true; break; }
    } else if (await p.locator('a[href="/parties"]').first().isVisible().catch(() => false)) break;
    await p.waitForTimeout(500);
  }
  await p.locator('a[href="/parties"]').first().waitFor({ timeout: 60000 });
  const me = await p.evaluate(async () => (await (await fetch('/api/me', { credentials: 'include' })).json()));
  walkNames(me);
  S.pos = { ctx, page: p, picked };
}
const till = S.pos.page;
await till.goto(`${POS}/parties?party=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await till.getByRole('button', { name: 'Next day' }).waitFor({ timeout: 60000 });
const day = target.eventDate; // 2026-12-12
const todayBkk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
const days = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${todayBkk}T00:00:00Z`)) / 86400000);
S.assert.ok(days >= 0 && days < 60, `days ahead ${days}`);
for (let i = 0; i < days; i++) { await till.getByRole('button', { name: 'Next day' }).click(); await till.waitForTimeout(250); }
await till.getByText('Deposit paid', { exact: true }).first().waitFor({ timeout: 90000 });
// The planned quote settles ("—" while it is being read).
for (let i = 0; i < 40; i++) {
  const t = await till.getByText('Outstanding', { exact: true }).first().locator('..').innerText().catch(() => '');
  if (/฿/.test(t)) break;
  await till.waitForTimeout(1000);
}
await till.waitForTimeout(1500);
const rowText = async (label) => (await till.getByText(label, { exact: true }).first().locator('..').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const pos = { at: new Date().toISOString(), daysAhead: days, depositPaid: await rowText('Deposit paid'), outstanding: await rowText('Outstanding'), total: await rowText('Total') };
const billCard = till.getByText('Deposit paid', { exact: true }).first().locator('xpath=ancestor::div[contains(@class,"rounded")][last()]');
await till.getByText('Deposit paid', { exact: true }).first().scrollIntoViewIfNeeded();
await shot(till, `p07-pos-party-page-${target.tag}.png`, { what: 'the POS party page for the same party: Total, Deposit paid, Outstanding' });
st.money[target.tag].pos = pos; save();
// 3. Compare: the record's figures are the POS's.
const baht = (s) => { const m = /(-|−)?฿([\d,]+(?:\.\d+)?)/.exec(s ?? ''); return m ? Number(m[2].replace(/,/g, '')) * (m[1] ? -1 : 1) : null; };
const cmp = {
  recordDeposit: baht(record.deposit), posDeposit: baht(pos.depositPaid) === null ? null : Math.abs(baht(pos.depositPaid)),
  recordStill: baht(record.still), posOutstanding: baht(pos.outstanding),
};
cmp.depositEqual = cmp.recordDeposit === cmp.posDeposit;
cmp.stillEqual = cmp.recordStill === cmp.posOutstanding;
cmp.recordNoFigure = /No quote from the POS|POS not reachable|Not settled at the POS/.test(record.deposit) && /No quote from the POS|POS not reachable|Not settled at the POS/.test(record.still);
cmp.posNoFigure = /—/.test(pos.outstanding) && !/฿/.test(pos.outstanding);
st.money[target.tag].compare = cmp; save();
return { record: { deposit: record.deposit, still: record.still, moneyRows: record.moneyRows, tillBilling: record.tillBilling }, pos, cmp };
