// 5b. Party Details (/core/events/:id, the read-only page) and the Events calendar's preview of
// party A: their programme rows against the record's Programme part (read in step 14, after 15's
// Save read again here). The preview's deposit and still to pay against the record's cells.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '23-details-calendar';
const page = A.page;
const id = st.party.id;
const r = { at: new Date().toISOString() };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('beo-record-part-programme').click();
await S.sleep(1200);
r.record = (await page.getByTestId('beo-record-programme-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
r.recordCells = { deposit: (await page.getByTestId('beo-record-cell-deposit').innerText()).replace(/\s+/g, ' ').trim(), still: (await page.getByTestId('beo-record-cell-still').innerText()).replace(/\s+/g, ' ').trim() };
// Party Details.
await page.goto(`${APP}/core/events/${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await S.sleep(6000);
const progRows = page.getByTestId('beo-record-programme-row');
r.details = { rows: (await progRows.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()) };
if (!r.details.rows.length) {
  const tab = page.getByRole('tab', { name: /Programme|BEO|Details/i }).first();
  if (await tab.count()) { await tab.click(); await S.sleep(2000); r.details.rows = (await progRows.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()); }
}
r.details.editBeo = await page.getByRole('button', { name: /Edit BEO/i }).count() + await page.getByRole('link', { name: /Edit BEO/i }).count();
r.details.text = (await page.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600);
await shot(page, 'a28-party-details.png', { what: 'Party Details (read-only) for party A', fullPage: false });
// The calendar preview.
await page.goto(`${APP}/studio/events`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('tab-view-calendar').click();
await S.sleep(4000);
const pill = page.getByTestId(`calendar-event-${id}`);
r.pillVisible = await pill.isVisible().catch(() => false);
if (r.pillVisible) {
  await pill.click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('preview-programme') });
  await dialog.getByTestId('preview-programme-row').first().waitFor({ timeout: 60000 });
  await S.sleep(4000);
  r.preview = {
    rows: (await dialog.getByTestId('preview-programme-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()),
    money: (await dialog.getByTestId('text-preview-money').innerText().catch(() => '')).replace(/\s+/g, ' ').trim(),
  };
  await shot(page, 'a29-calendar-preview.png', { locator: dialog, what: 'the calendar preview of party A: the programme rows and the POS money' });
  await page.keyboard.press('Escape').catch(() => {});
}
st.detailsCalendar = r; save();
return r;
