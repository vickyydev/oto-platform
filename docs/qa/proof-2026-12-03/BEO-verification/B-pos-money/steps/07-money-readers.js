// Defines the readers the story steps use after each money move (all READ ONLY):
//   S.eod(label): End of Day of today at Central Floresta as the platform answers it, through the
//     administrator's till session (Close Day is never pressed): the cash line and the party
//     prepayments line, and every channel.
//   S.eodShot(rawName): the End of Day screen, its Party prepayments line in view.
//   S.recordMoney(party, rawName): the BEO record's summary cells (Deposit, Still to pay) and its
//     Money part, as the HR app shows them (1440, administrator); how long the cells took to show
//     a figure from the page load; and the record's billing read (the POS's single read).
//   S.eventsMoney(party): the Events page, Central Floresta: the party's card in the list (search
//     "ZZ TEST VERIFY") and the calendar's month totals for the party's month.
const { st, save, POS, APP, A } = S;
S.eod = async (label) => {
  const adm = await S.posSession('adm');
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
  let r = await adm.api('GET', `/branches/${adm.branchId}/end-of-day?date=${date}`);
  if (r.status === 423) { await adm.page.goto(`${POS}/end-of-day`, { waitUntil: 'domcontentloaded' }); await S.unlockIfLocked('adm'); r = await adm.api('GET', `/branches/${adm.branchId}/end-of-day?date=${date}`); }
  S.assert.equal(r.status, 200, `end of day ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  const line = (c) => r.body.lines.find((l) => l.channel === c)?.expectedSatang ?? 0;
  const out = { label, at: new Date().toISOString(), date: r.body.date, status: r.body.status, cashSatang: line('cash'), partyPrepaySatang: line('party_prepay'), totalExpectedSatang: r.body.totalExpectedSatang, channels: r.body.lines.map((l) => `${l.channel}:${l.expectedSatang}`) };
  st.eodReads = [...(st.eodReads ?? []), out]; save();
  return out;
};
S.eodShot = async (rawName) => {
  const adm = await S.posSession('adm');
  const page = adm.page;
  await page.goto(`${POS}/end-of-day`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(1500);
  await S.unlockIfLocked('adm');
  await page.getByText('Party prepayments', { exact: false }).first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(2500);
  const closeVisible = await page.getByRole('button', { name: /Close Day/i }).first().isVisible().catch(() => false);
  await page.getByText('Party prepayments', { exact: false }).first().scrollIntoViewIfNeeded();
  const text = (await page.locator('main').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
  if (rawName) await S.raw(page, rawName);
  return { closeVisible, closePressed: false, text: S.scrub(text).slice(0, 2500) };
};
S.recordMoney = async (party, rawName, opts = {}) => {
  const page = A.page;
  await page.setViewportSize(opts.viewport ?? { width: 1440, height: 1000 });
  const t0 = Date.now();
  await page.goto(`${APP}/studio/events/list?beo=${party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  const cell = async (c) => (await page.getByTestId(`beo-record-cell-${c}`).first().innerText({ timeout: 3000 }).catch(() => '')).replace(/\s+/g, ' ').trim();
  let figuresMs = null;
  for (let i = 0; i < 600; i++) {
    const s = await cell('still'); const d = await cell('deposit'); // (cells exist once the record is up)
    if (s && d && !/Reading the POS/.test(s) && !/Reading the POS/.test(d)) { figuresMs = Date.now() - t0; break; }
    await S.sleep(100);
  }
  const out = { at: new Date().toISOString(), figuresMs, deposit: await cell('deposit'), still: await cell('still') };
  await page.getByTestId('beo-record-part-money').first().click();
  await S.sleep(2000);
  out.moneyRows = (await page.getByTestId('beo-record-money-rows').innerText({ timeout: 5000 }).catch(() => '')).replace(/\s+/g, ' ').trim();
  out.moneyPane = (await page.getByTestId('beo-record-money-rows').locator('xpath=ancestor::section[1]').innerText().catch(async () => (await page.getByTestId('beo-record-pane').innerText().catch(() => '')))).replace(/\s+/g, ' ').trim().slice(0, 2500);
  if (!out.moneyPane) out.moneyPane = (await page.locator('[data-testid^="beo-record-pane"]').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 2500);
  const tb = await A.call('GET', `/events/${party.id}/beo/till-billing`);
  const q = tb.body?.billing?.quote ?? null;
  out.read = { status: tb.status, reading: tb.body?.status ?? null, state: tb.body?.billing?.state ?? null, noQuote: tb.body?.billing?.noQuote ?? null, quote: q ? { total: q.totalSatang, deposit: q.depositSatang, balance: q.balanceSatang } : null, sale: tb.body?.billing?.sale ? { total: tb.body.billing.sale.totalSatang ?? null, paid: tb.body.billing.sale.paidSatang ?? null, status: tb.body.billing.sale.status ?? null } : null };
  if (rawName) await S.raw(page, rawName, { fullPage: opts.fullPage ?? false });
  return out;
};
S.eventsMoney = async (party) => {
  const page = A.page;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
  await page.getByTestId('select-branch-filter').click();
  await page.getByRole('option', { name: /Central Floresta/ }).click();
  await page.getByTestId('input-search-events').fill('ZZ TEST VERIFY');
  let card = '';
  for (let i = 0; i < 90; i++) {
    // Harness change (attempt-02): a card with no money line is read at once (no 30 s wait per poll).
    const cm = page.getByTestId(`card-money-${party.id}`);
    card = (await cm.count()) ? (await cm.innerText({ timeout: 3000 }).catch(() => '')).replace(/\s+/g, ' ').trim() : '';
    if (card && !/Reading the POS/.test(card)) break;
    if (!card && i >= 15 && (await page.getByTestId(`card-event-${party.id}`).count())) { card = `(no money line) ${(await page.getByTestId(`card-event-${party.id}`).innerText({ timeout: 3000 }).catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 300)}`; break; }
    await S.sleep(1000);
  }
  const estimate = await page.getByTestId(`card-money-estimate-${party.id}`).count();
  // The calendar's month totals for the party's month.
  await page.goto(`${APP}/studio/events/calendar`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('stat-revenue').waitFor({ timeout: 90000 });
  await page.getByTestId('select-branch-filter').click();
  await page.getByRole('option', { name: /Central Floresta/ }).click();
  const month = (await page.locator('h2').filter({ hasText: /\d{4}$/ }).first().innerText()).trim();
  let revenue = '';
  for (let i = 0; i < 90; i++) {
    revenue = (await page.getByTestId('stat-revenue').innerText()).replace(/\s+/g, ' ').trim();
    if (/฿/.test(revenue) && !/Reading the POS/.test(revenue)) break;
    await S.sleep(1000);
  }
  await S.sleep(2000);
  const stat = async (id) => (await page.getByTestId(`stat-${id}`).innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  return { at: new Date().toISOString(), card, cardEstimate: estimate, month, totals: { events: await stat('events'), revenue: await stat('revenue'), deposits: await stat('deposits'), confirmed: await stat('confirmed') } };
};
st.phase = '07-readers';
return 'readers defined';
