// The helper the money steps share (defines S.readEveryHome; changes nothing): every place a person
// reads the party's deposit, READ ONLY (S.readOnly is on while it reads, so any write a screen tried
// would be aborted and logged):
//  1. the record: the five facts (Deposit, Still to pay) and the Money part;
//  2. the older form over the record (More -> "Edit in the older BEO form"): Party Details' Deposit
//     box and its date, the Billing section's Deposit Paid and Date Paid; closed with no Save;
//  3. the Events page's Edit Event (opened from Recent Updates): Total Value, Prepayment Amount,
//     Prepayment Date, Payment Method; Cancel;
//  4. the Events list card and the calendar preview (Deposit, Still to pay).
// Plus the app's own routes (S.homes). Raw pictures of each, named by the tag.
const { A, st, save, raw, APP } = S;
S.readEveryHome = async (id, tag, opts = {}) => {
  const page = A.page;
  const out = { tag, at: new Date().toISOString(), blockedBefore: st.blocked.length };
  const pics = {};
  const txt = async (loc) => (await loc.innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
  S.readOnly = true;
  try {
    await page.setViewportSize({ width: 1440, height: 1000 });
    // 1. The record.
    await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
    for (let i = 0; i < 40; i++) { const t = await txt(page.getByTestId('beo-record-cell-deposit')); if (t && !/Reading the POS/.test(t)) break; await S.sleep(500); }
    await S.sleep(1500);
    out.cells = { deposit: await txt(page.getByTestId('beo-record-cell-deposit')), still: await txt(page.getByTestId('beo-record-cell-still')) };
    out.cellTones = { deposit: await page.getByTestId('beo-record-cell-deposit').evaluate((el) => (el.closest('[data-tone]') ?? el.querySelector('[data-tone]'))?.getAttribute('data-tone') ?? null).catch(() => null), still: await page.getByTestId('beo-record-cell-still').evaluate((el) => (el.closest('[data-tone]') ?? el.querySelector('[data-tone]'))?.getAttribute('data-tone') ?? null).catch(() => null) };
    await page.getByTestId('beo-record-part-money').click();
    await S.sleep(1500);
    out.money = (await txt(page.getByTestId('beo-record-pane-money'))).slice(0, 1400);
    out.moneyRows = await page.locator('[data-testid^="beo-record-money-"][data-tone]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-testid')}:${e.getAttribute('data-tone')}:${e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80)}`)).catch(() => []);
    out.typedOpen = (await page.getByTestId('beo-record-money-typed-open').innerText().catch(() => '')).trim() || null;
    pics.record = await raw(page, `r10-${tag}-record.png`);
    // 2. The older form over the record.
    await page.getByTestId('beo-record-more').click();
    await page.getByTestId('beo-record-more-older-form').click();
    await page.getByTestId('accordion-billing').waitFor({ timeout: 90000 });
    await S.sleep(3000);
    const billing = page.getByTestId('accordion-billing');
    if ((await billing.getAttribute('data-state').catch(() => null)) !== 'open') await billing.click();
    await S.sleep(1500);
    const typed = page.getByTestId('billing-deposit-typed');
    out.billing = { typed: await typed.count(), readOnly: (await txt(page.getByTestId('billing-deposit-read-only'))) || null, atThePos: await page.getByTestId('text-deposit-at-the-pos').count() };
    if (out.billing.typed) {
      await typed.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await S.sleep(600);
      out.billing.amount = await page.getByTestId('input-deposit-amount').inputValue().catch(() => null);
      out.billing.day = (await page.getByTestId('datepicker-deposit-paid-at').innerText().catch(() => '')).trim();
      out.billing.text = (await txt(typed)).slice(0, 300);
      const card = typed.locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
      pics.billing = await raw(page, `r11-${tag}-older-billing.png`, { locator: (await card.count()) ? card.first() : typed });
    }
    out.billingSection = (await txt(billing.locator('..'))).slice(0, 900);
    out.olderBillingWords = await S.posWords(page, 'Older form, Billing section', billing.locator('..'));
    const info = page.getByTestId('accordion-event-info');
    if ((await info.getAttribute('data-state').catch(() => null)) !== 'open') await info.click();
    await S.sleep(1500);
    const pd = page.getByTestId('input-prepayment').first();
    out.partyDetails = { box: await pd.count(), value: (await pd.inputValue().catch(() => null)) ?? null, day: (await page.getByTestId('datepicker-deposit-date').first().innerText().catch(() => '')).trim(), readOnly: (await txt(page.getByTestId('text-prepayment').first())) || null, atThePos: await page.getByTestId('text-deposit-at-the-pos').count() };
    if (out.partyDetails.box) {
      await pd.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await S.sleep(600);
      const tile = pd.locator('xpath=ancestor::div[contains(@class,"rounded") or contains(@class,"grid")][1]').first();
      out.partyDetails.tile = (await txt(tile)).slice(0, 300);
      pics.partyDetails = await raw(page, `r12-${tag}-older-party-details.png`, { locator: tile });
    }
    if (opts.olderWords) out.olderFormWords = await S.posWords(page, 'Older form (whole side sheet)', page.getByRole('dialog').last());
    await page.keyboard.press('Escape');
    await S.sleep(1500);
    for (let i = 0; i < 3; i++) {
      const discard = page.getByRole('button', { name: /Discard|Leave without saving|Close without saving/i }).first();
      if (await discard.isVisible().catch(() => false)) { await discard.click(); await S.sleep(1000); out.discardAsked = true; }
      if (!(await page.getByTestId('accordion-billing').isVisible().catch(() => false))) break;
      await page.keyboard.press('Escape'); await S.sleep(1000);
    }
    // 3. Edit Event from Recent Updates.
    await page.goto(`${APP}/studio/events/kanban`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
    await S.sleep(3000);
    const item = page.getByTestId(`events-activity-${id}`).first();
    out.editEvent = { opened: await item.isVisible().catch(() => false) };
    if (out.editEvent.opened) {
      await item.click();
      await page.getByTestId('button-submit-event').waitFor({ timeout: 30000 });
      await S.sleep(1500);
      const typedMoney = page.getByTestId('event-money-typed');
      const roMoney = page.getByTestId('event-money-read-only');
      const block = (await typedMoney.count()) ? typedMoney : roMoney;
      out.editEvent.block = (await typedMoney.count()) ? 'typed' : (await roMoney.count()) ? 'read-only' : 'none';
      await block.scrollIntoViewIfNeeded().catch(() => {});
      await S.sleep(600);
      out.editEvent.total = await page.getByTestId('input-total-value').inputValue().catch(() => null);
      out.editEvent.prepayment = await page.getByTestId('input-prepayment-amount').inputValue().catch(() => null);
      out.editEvent.day = (await page.getByTestId('input-prepayment-date').innerText().catch(() => '')).trim() || (await page.getByTestId('input-prepayment-date').inputValue().catch(() => '')).trim();
      out.editEvent.method = (await page.getByTestId('select-payment-method').first().innerText().catch(() => '')).trim();
      out.editEvent.text = (await txt(block)).slice(0, 500);
      out.editEventWords = await S.posWords(page, 'Events page, Edit Event dialog', page.getByRole('dialog').last());
      pics.editEvent = await raw(page, `r13-${tag}-edit-event.png`, { locator: block });
      await page.getByRole('button', { name: 'Cancel' }).last().click().catch(async () => page.keyboard.press('Escape'));
      await S.sleep(1000);
    }
    // 4. The Events list card, then the calendar preview.
    await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
    await S.sleep(1500);
    const search = page.getByTestId('input-search-events');
    if (await search.count()) { await search.fill(opts.search ?? 'ZZ TEST PRERELEASE'); await S.sleep(1500); }
    const card = page.getByTestId(`card-event-${id}`);
    await card.waitFor({ timeout: 60000 }).catch(() => {});
    let cardText = '';
    for (let i = 0; i < 60; i++) { cardText = await txt(card); if (cardText && !/Reading the POS/i.test(cardText)) break; await S.sleep(500); }
    await S.sleep(1500);
    out.card = (await txt(card)).slice(0, 400);
    out.cardWords = await S.posWords(page, 'Events list card', card);
    await card.evaluate((el) => { el.setAttribute('data-proof-keep', '1'); }).catch(() => {});
    await page.addStyleTag({ content: '[data-testid^="card-event-"][data-proof-keep]{visibility:visible !important}' }).catch(() => {});
    pics.card = await raw(page, `r14-${tag}-card.png`, { locator: card, hide: false });
    await page.goto(`${APP}/studio/events/calendar`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.getByTestId('stat-revenue').waitFor({ timeout: 90000 });
    await S.sleep(2000);
    const cal = page.getByTestId(`calendar-event-${id}`).first();
    out.preview = { found: await cal.isVisible().catch(() => false) };
    if (out.preview.found) {
      await cal.click();
      await page.getByTestId('button-open-full-editor').waitFor({ timeout: 30000 });
      for (let i = 0; i < 60; i++) { const t = await txt(page.getByRole('dialog').last()); if (!/Reading the POS/i.test(t)) break; await S.sleep(500); }
      await S.sleep(1500);
      const dlg = page.getByRole('dialog').last();
      out.preview.text = (await txt(dlg)).slice(0, 900);
      out.previewWords = await S.posWords(page, 'Events calendar preview', dlg);
      pics.preview = await raw(page, `r15-${tag}-preview.png`, { locator: dlg });
      await page.getByTestId('button-close-preview').click().catch(async () => page.keyboard.press('Escape'));
      await S.sleep(800);
    }
  } finally {
    S.readOnly = false;
  }
  out.routes = await S.homes(id);
  out.blockedDuring = st.blocked.slice(out.blockedBefore).map((b) => `${b.method} ${b.path} (${b.why})`);
  delete out.blockedBefore;
  out.pics = pics;
  st.homesRead = { ...(st.homesRead ?? {}), [tag]: out }; save();
  return out;
};
return { defined: true };
