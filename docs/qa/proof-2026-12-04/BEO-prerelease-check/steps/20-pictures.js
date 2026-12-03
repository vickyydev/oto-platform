// The pictures kept for the record, taken again so that nothing on them is masked that is not a
// person: ฿2,500 typed once more in each party's record (party 1 with no quote, party 2 with the
// invented package's quote; both parties are deleted in the clean-up), then the record with the
// Money part and the "Change the deposit paid" dialog, and the calendar preview with every other
// party's chip hidden behind it. Masks: every name met except a weekday's three letters (one name
// met is a weekday's), phone-shaped and email-shaped text; the account corner and the events list
// are hidden.
const { A, st, save, APP, WORK } = S;
st.phase = '20-pictures';
const page = A.page;
const WEEKDAY = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/i;
const PHONE = /\+\d[\d\s-]{7,14}\d|(?<![\d-])0\d{1,2}[\s-]?\d{3}[\s-]?\d{3,4}(?![\d-])/;
const masks = () => [
  ...S.needles().filter((n) => !WEEKDAY.test(n)).map((n) => page.getByText(new RegExp(`(?<![A-Za-z0-9\\u00C0-\\u024F\\u0400-\\u04FF\\u0E00-\\u0E7F])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9\\u00C0-\\u024F\\u0400-\\u04FF\\u0E00-\\u0E7F])`, 'i')).filter({ visible: true })),
  page.getByText(PHONE).filter({ visible: true }),
  page.getByText(/[\w.+-]+@[\w-]+\.[\w.]+/).filter({ visible: true }),
];
const HIDE = '[data-testid^="card-event-"],[data-testid^="calendar-event-"],[data-testid^="button-user-menu"]{visibility:hidden !important}';
const snap = async (name, locator) => {
  await page.addStyleTag({ content: HIDE }).catch(() => {});
  const path = `${WORK}/${name}`;
  await (locator ?? page).screenshot({ path, mask: masks(), maskColor: '#111827', animations: 'disabled' });
  return path;
};
const r = { at: new Date().toISOString() };
for (const [key, party] of [['p1', st.p1], ['p2', st.p2]]) {
  const id = party.id;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(3000);
  await page.getByTestId('beo-record-part-money').click();
  await S.sleep(1200);
  await page.getByTestId('beo-record-money-typed-open').click();
  await page.getByTestId('beo-record-money-typed-dialog').waitFor({ timeout: 15000 });
  await page.getByTestId('beo-record-money-typed-amount').fill('2500');
  await page.getByTestId('beo-record-money-typed-day').fill('2026-12-02');
  const put = page.waitForResponse((x) => new URL(x.url()).pathname === `/api/events/${id}/beo/billing` && x.request().method() === 'PUT', { timeout: 60000 });
  await page.getByTestId('beo-record-money-typed-save').click();
  r[`${key}Put`] = (await put).status();
  await S.sleep(3000);
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  for (let i = 0; i < 40; i++) { const t = await page.getByTestId('beo-record-cell-deposit').innerText().catch(() => ''); if (t && !/Reading the POS/.test(t)) break; await S.sleep(500); }
  await S.sleep(1500);
  await page.getByTestId('beo-record-part-money').click();
  await S.sleep(1500);
  r[`${key}Cells`] = { deposit: (await page.getByTestId('beo-record-cell-deposit').innerText()).replace(/\s+/g, ' '), still: (await page.getByTestId('beo-record-cell-still').innerText()).replace(/\s+/g, ' ') };
  r[`${key}Record`] = await snap(`k-${key}-record-2500.png`);
  await page.getByTestId('beo-record-money-typed-open').click();
  const dlg = page.getByTestId('beo-record-money-typed-dialog');
  await dlg.waitFor({ timeout: 15000 });
  r[`${key}Dialog`] = (await dlg.innerText()).replace(/\s+/g, ' ');
  r[`${key}DialogPic`] = await snap(`k-${key}-dialog-2500.png`, dlg);
  await page.keyboard.press('Escape');
  await S.sleep(800);
  // The calendar preview.
  S.readOnly = true;
  try {
    await page.goto(`${APP}/studio/events/calendar`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.getByTestId('stat-revenue').waitFor({ timeout: 90000 });
    await S.sleep(2000);
    await page.getByTestId(`calendar-event-${id}`).first().click();
    await page.getByTestId('button-open-full-editor').waitFor({ timeout: 30000 });
    for (let i = 0; i < 60; i++) { const t = await page.getByRole('dialog').last().innerText().catch(() => ''); if (!/Reading the POS/i.test(t)) break; await S.sleep(500); }
    await S.sleep(1500);
    r[`${key}Preview`] = await snap(`k-${key}-preview-2500.png`, page.getByRole('dialog').last());
    await page.getByTestId('button-close-preview').click().catch(async () => page.keyboard.press('Escape'));
    await S.sleep(800);
  } finally {
    S.readOnly = false;
  }
}
st.pictures = r; save();
return r;
