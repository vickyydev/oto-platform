// b. The phone (390): the Money page opened from the overview's list (a button named "Money"), READ
// ONLY; what it offers for a typed deposit at that width, and its words.
const { A, st, save, raw, APP } = S;
st.phase = '13b-phone-money';
const page = A.page;
const id = st.p1.id;
const txt = async (loc) => (await loc.innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = {};
S.readOnly = true;
try {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(3500);
  const item = page.getByRole('button', { name: /^Money/ }).first();
  r.found = await item.count();
  if (r.found) {
    await item.click();
    await S.sleep(1800);
    r.money = (await txt(page.getByTestId('beo-record'))).slice(0, 1000);
    r.onATablet = (await txt(page.getByTestId('beo-record-money-on-a-tablet'))) || null;
    r.typedOpen = await page.getByTestId('beo-record-money-typed-open').count();
    r.scroll = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
    r.words = await S.posWords(page, 'Record at 390 (phone), Money page', page.getByTestId('beo-record'));
    r.pic = await raw(page, 'r23-phone-money.png');
  }
} finally {
  S.readOnly = false;
  await page.setViewportSize({ width: 1440, height: 1000 });
}
st.phoneMoney = r; save();
return r;
