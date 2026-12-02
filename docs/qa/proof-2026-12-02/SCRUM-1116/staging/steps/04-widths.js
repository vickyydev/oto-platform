// (b) The Mila record at 820 (upright tablet) and 390 (phone) wide: the tints and chips as each
// width draws them, and on the phone its Money page. Nothing is edited or sent.
const { A, st, save, APP, shot } = S;
st.phase = '04-widths';
const id = st.mila.id;
const page = A.page;
const text = async (tid) => (await page.getByTestId(tid).first().innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
const out = {};
for (const [w, h] of [[820, 1180], [390, 844]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  for (let i = 0; i < 40; i++) {
    const t = await text('beo-record-cell-still');
    if (t && !/Reading the POS/.test(t)) break;
    await S.sleep(1000);
  }
  await S.sleep(1800);
  out[w] = {
    summary: await text('beo-record-summary'),
    tones: await page.locator('[data-testid^="beo-record-cell-"]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-testid')?.replace('beo-record-cell-', '')}:${e.getAttribute('data-tone')}`)),
    horizontalScroll: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1),
  };
  await shot(page, `p05-record-${w}.png`, { fullPage: true, what: `the record at ${w} wide` });
}
await page.getByTestId('beo-record-part-money').first().click();
await S.sleep(1500);
out.phoneMoney = await text('beo-record-phone-part');
await shot(page, 'p06-record-390-money.png', { fullPage: true, what: 'the phone, the Money page' });
await page.setViewportSize({ width: 1440, height: 1000 });
st.reads.widths = out; save();
return out;
