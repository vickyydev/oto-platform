// Defines the readers the proof's steps use (all READ ONLY; the page's own price read,
// POST .../settle/preview, prices and writes nothing):
//   S.posParty(tag, party, opts): the counter's POS party page of an invented party at the
//     invented till, on the party's own day (the day arrows), as a person opens it; waits until the
//     Party bill shows its figures (a price, "No price yet", or a settled sale's tenders); returns
//     the bill card's words, its rows, the buttons, and the till's own read of the party.
//   S.phoneParty(party): the same party on the phone till's party page (390 × 844).
//   S.recordMoney(party, rawName): the BEO record's summary cells (Deposit, Still to pay) and its
//     Money part (with the POS breakdown opened where there is one), as the HR app shows them.
const { st, POS, APP, A } = S;
S.cardText = async (page, title) => {
  const t = page.getByText(title, { exact: true }).first();
  if (!(await t.isVisible().catch(() => false))) return null;
  return (await t.locator('xpath=ancestor::div[contains(@class,"rounded")][1]').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n').trim();
};
S.rowText = async (page, label) => { const t = page.getByText(label, { exact: true }).first(); if (!(await t.count())) return ''; return (await t.locator('..').innerText({ timeout: 3000 }).catch(() => '')).replace(/\s+/g, ' ').trim(); };
const ready = async (page, opts) => {
  const total = await S.rowText(page, 'Total');
  const out = await S.rowText(page, 'Outstanding');
  if (!total || !out) return false;
  if (/No price yet/.test(total)) return true;
  if (!/฿/.test(total)) return false;
  if (opts.settled) {
    const bill = (await S.cardText(page, 'Party bill')) ?? '';
    return /\n(Cash|Card|QR|Credit|Voucher|Transfer|Other|Payments taken)\b/.test(bill);
  }
  return true;
};
const goDay = async (page, date) => {
  const todayBkk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${todayBkk}T00:00:00Z`)) / 86400000);
  S.assert.ok(Math.abs(days) < 60, `days away ${days}`);
  const button = days < 0 ? 'Previous day' : 'Next day';
  for (let i = 0; i < Math.abs(days); i++) { await page.getByRole('button', { name: button }).first().click(); await page.waitForTimeout(250); }
  return days;
};
const pageOf = async (till, party, tag, days, figuresMs) => ({
  at: new Date().toISOString(), tag, days, figuresMs,
  bill: await S.cardText(till, 'Party bill'),
  rows: { total: await S.rowText(till, 'Total'), depositPaid: await S.rowText(till, 'Deposit paid'), outstanding: await S.rowText(till, 'Outstanding') },
  outstandingClass: await till.getByText('Outstanding', { exact: true }).first().locator('xpath=following-sibling::span[1]').getAttribute('class').catch(() => null),
  buttons: (await till.getByRole('button').evaluateAll((els) => els.map((e) => ({ text: (e.innerText || '').replace(/\s+/g, ' ').trim(), disabled: e.disabled, title: e.getAttribute('title') })))).filter((b) => /deposit|balance|settle|fully paid|take payment|refund/i.test(b.text)),
});
S.posParty = async (tag, party, opts = {}) => {
  const ses = await S.posSession(tag);
  const till = ses.page;
  if (opts.width) await till.setViewportSize({ width: opts.width, height: 1000 });
  const reads = [];
  const onResponse = async (r) => {
    try {
      const u = new URL(r.url());
      if (r.request().method() === 'GET' && u.pathname.toLowerCase() === `/api/parties/${party.id}`.toLowerCase()) reads.push({ at: Date.now(), status: r.status(), body: await r.json() });
    } catch { /* not JSON */ }
  };
  till.on('response', onResponse);
  const t0 = Date.now();
  await till.goto(`${POS}/parties?party=${party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await till.getByRole('button', { name: 'Unlock' }).or(till.getByRole('button', { name: 'Next day' })).first().waitFor({ timeout: 60000 });
  if (await till.getByRole('button', { name: 'Unlock' }).isVisible().catch(() => false)) { await S.unlockIfLocked(tag); }
  await till.getByRole('button', { name: 'Next day' }).waitFor({ timeout: 60000 });
  const days = await goDay(till, party.date);
  await till.getByText(party.title, { exact: false }).first().waitFor({ timeout: 60000 });
  let figuresMs = null;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (await ready(till, opts)) { figuresMs = Date.now() - t0; break; }
    await till.waitForTimeout(250);
  }
  await till.waitForTimeout(1500);
  till.off('response', onResponse);
  const last = reads[reads.length - 1] ?? null;
  if (last) S.walkNames(last.body);
  const page = await pageOf(till, party, tag, days, figuresMs);
  page.read = last ? { status: last.status, planStatus: last.body?.planStatus ?? null, settlement: last.body?.party?.settlement ?? null, basePrice: last.body?.party?.basePrice ?? null } : null;
  return { till, page };
};
S.phoneParty = async (party, opts = {}) => {
  const ses = await S.posSession('phone');
  const till = ses.page;
  const t0 = Date.now();
  await till.goto(`${POS}/parties`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await till.getByRole('button', { name: 'Unlock' }).or(till.getByRole('button', { name: 'Next day' })).first().waitFor({ timeout: 60000 });
  if (await till.getByRole('button', { name: 'Unlock' }).isVisible().catch(() => false)) { await S.unlockIfLocked('phone'); }
  await till.getByRole('button', { name: 'Next day' }).first().waitFor({ timeout: 60000 });
  const days = await goDay(till, party.date);
  await till.getByText(party.title, { exact: false }).first().click({ timeout: 60000 });
  await till.getByText('Party bill', { exact: true }).first().waitFor({ timeout: 60000 });
  let figuresMs = null;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (await ready(till, opts)) { figuresMs = Date.now() - t0; break; }
    await till.waitForTimeout(250);
  }
  await till.waitForTimeout(1500);
  const page = await pageOf(till, party, 'phone', days, figuresMs);
  page.due = (await till.getByText('Due', { exact: true }).first().locator('..').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  return { till, page };
};
S.recordMoney = async (party, rawName, opts = {}) => {
  const page = A.page;
  await page.setViewportSize(opts.viewport ?? { width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  const cell = async (c) => (await page.getByTestId(`beo-record-cell-${c}`).first().innerText({ timeout: 3000 }).catch(() => '')).replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 600; i++) {
    const s = await cell('still'); const d = await cell('deposit');
    if (s && d && !/Reading the POS/.test(s) && !/Reading the POS/.test(d)) break;
    await S.sleep(100);
  }
  const out = { at: new Date().toISOString(), deposit: await cell('deposit'), still: await cell('still') };
  await page.getByTestId('beo-record-part-money').first().click();
  await S.sleep(2000);
  const see = page.getByRole('button', { name: /See the POS breakdown/i }).first();
  if (await see.isVisible().catch(() => false)) { await see.click(); await S.sleep(2500); out.breakdownOpened = true; }
  out.moneyRows = (await page.getByTestId('beo-record-money-rows').innerText({ timeout: 5000 }).catch(() => '')).replace(/\s+/g, ' ').trim();
  out.moneyPane = (await page.getByTestId('beo-record-pane-money').innerText().catch(async () => (await page.locator('[data-testid^="beo-record-pane"]').first().innerText().catch(() => '')))).replace(/\s+/g, ' ').trim().slice(0, 2500);
  const tb = await A.call('GET', `/events/${party.id}/beo/till-billing`);
  const q = tb.body?.billing?.quote ?? null;
  out.read = { status: tb.status, reading: tb.body?.status ?? null, state: tb.body?.billing?.state ?? null, noQuote: tb.body?.billing?.noQuote ?? null, quote: q ? { total: q.totalSatang, deposit: q.depositSatang, balance: q.balanceSatang } : null, sale: tb.body?.billing?.sale ?? null };
  if (rawName) await S.raw(page, rawName, { fullPage: opts.fullPage ?? false });
  return out;
};
st.phase = '02-readers-defined';
return 'readers defined';
