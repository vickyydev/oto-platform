// b. Party 1's record on an upright tablet (820 x 1180) and a phone (390 x 844), READ ONLY: the key
// facts, sideways scroll, the Money part (what the typed deposit offers at that width), the Food &
// Drinks window opened and cancelled on the tablet, the phone's overview, its Money page and its
// allergy editor opened and cancelled.
const { A, st, save, raw, APP } = S;
st.phase = '13-widths';
const page = A.page;
const id = st.p1.id;
const txt = async (loc) => (await loc.innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const scrollX = async () => page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
const r = { at: new Date().toISOString() };
const blocked0 = st.blocked.length;
S.readOnly = true;
try {
  // The upright tablet.
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(3500);
  r.tablet = { scroll: await scrollX(), cells: {} };
  for (const c of ['when', 'guests', 'allergy', 'deposit', 'still']) {
    const loc = page.getByTestId(`beo-record-cell-${c}`);
    r.tablet.cells[c] = { text: await txt(loc), cut: await loc.evaluate((el) => el.scrollWidth > el.clientWidth + 1).catch(() => null) };
  }
  r.tablet.parts = await page.locator('[data-testid^="beo-record-part-"]').evaluateAll((els) => els.map((e) => e.textContent?.replace(/\s+/g, ' ').trim()));
  await page.getByTestId('beo-record-part-money').click();
  await S.sleep(1500);
  r.tablet.money = (await txt(page.getByTestId('beo-record-pane-money'))).slice(0, 900);
  r.tablet.typedOpen = await page.getByTestId('beo-record-money-typed-open').isVisible().catch(() => false);
  r.tablet.words = await S.posWords(page, 'Record at 820 (upright tablet), Money part', page.getByTestId('beo-record'));
  r.tablet.pic = await raw(page, 'r20-tablet-820-money.png');
  await page.getByTestId('beo-record-part-food').click();
  await page.getByTestId('beo-record-edit-food').click();
  await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
  await S.sleep(1200);
  r.tablet.foodWindow = { scroll: await scrollX(), saveVisible: await page.getByTestId('beo-window-save').isVisible().catch(() => false) };
  r.tablet.foodPic = await raw(page, 'r21-tablet-820-food-window.png');
  await page.getByTestId('beo-window-cancel').click();
  await S.sleep(800);
  if (await page.getByTestId('beo-record-leave-question').isVisible().catch(() => false)) await page.getByTestId('beo-record-leave-discard').click();
  // The phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(3500);
  r.phone = { scroll: await scrollX(), home: (await txt(page.getByTestId('beo-record'))).slice(0, 900) };
  r.phone.pic = await raw(page, 'r22-phone-overview.png');
  const moneyLink = page.getByTestId('beo-record-phone-part').filter({ hasText: /Money/ }).first();
  if (await moneyLink.count()) {
    await moneyLink.click();
    await S.sleep(1500);
    r.phone.money = (await txt(page.getByTestId('beo-record'))).slice(0, 900);
    r.phone.onATablet = (await txt(page.getByTestId('beo-record-money-on-a-tablet'))) || null;
    r.phone.moneyScroll = await scrollX();
    r.phone.words = await S.posWords(page, 'Record at 390 (phone), Money page', page.getByTestId('beo-record'));
    r.phone.moneyPic = await raw(page, 'r23-phone-money.png');
    await page.getByTestId('beo-record-phone-back').click().catch(() => {});
    await S.sleep(1000);
  } else r.phone.money = 'no Money link on the overview';
  const allergyEdit = page.getByTestId('beo-record-allergy-edit').first();
  if (await allergyEdit.isVisible().catch(() => false)) {
    await allergyEdit.click();
    await S.sleep(1200);
    r.phone.allergyEditor = { open: await page.getByTestId('fw-allergy').isVisible().catch(() => false), scroll: await scrollX() };
    await page.getByTestId('beo-window-cancel').click().catch(() => {});
    await S.sleep(800);
    if (await page.getByTestId('beo-record-leave-question').isVisible().catch(() => false)) await page.getByTestId('beo-record-leave-discard').click();
  } else r.phone.allergyEditor = 'no allergy edit control visible';
} finally {
  S.readOnly = false;
  await page.setViewportSize({ width: 1440, height: 1000 });
}
r.blockedDuringStep = st.blocked.slice(blocked0).map((b) => `${b.method} ${b.path} (${b.why})`);
st.widths = r; save();
return r;
