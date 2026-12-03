// 6. Party A's record at 1024 and 820 wide (tablet landscape-ish and upright), then 390 (a phone):
// the layout, horizontal scroll, the part list or strip; on the phone its overview, a part page, the
// phone rule for Event/Food/Money ("Edit on a tablet or computer"), and the allergy editor (opened,
// typed, cancelled).
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '24-widths';
const page = A.page;
const id = st.party.id;
const r = { at: new Date().toISOString() };
const scrollX = async () => page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
for (const [w, h] of [[1024, 768], [820, 1180]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(3000);
  const k = `w${w}`;
  r[k] = { scroll: await scrollX(), cells: [] };
  for (const c of ['when', 'guests', 'allergy', 'deposit', 'still']) {
    const box = await page.getByTestId(`beo-record-cell-${c}`).boundingBox().catch(() => null);
    r[k].cells.push({ c, visible: Boolean(box), w: box ? Math.round(box.width) : null, cut: await page.getByTestId(`beo-record-cell-${c}`).evaluate((el) => el.scrollWidth > el.clientWidth + 1).catch(() => null) });
  }
  r[k].parts = await page.locator('[data-testid^="beo-record-part-"]').evaluateAll((els) => els.map((e) => e.textContent?.replace(/\s+/g, ' ').trim()));
  await page.getByTestId('beo-record-part-food').click();
  await S.sleep(1500);
  await shot(page, `a31-record-food-${w}.png`, { what: `party A's record at ${w} wide, Food & Drinks`, hideList: true });
  await page.getByTestId('beo-record-edit-food').click();
  await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
  await S.sleep(1200);
  r[k].foodWindow = { scroll: await scrollX(), cols: await page.getByTestId('beo-window-food-fields').evaluate((el) => getComputedStyle(el).gridTemplateColumns).catch(() => null) };
  await shot(page, `a32-food-window-${w}.png`, { what: `the Food & Drinks window at ${w} wide`, hideList: true });
  await page.getByTestId('beo-window-cancel').click();
  await S.sleep(800);
  if (await page.getByTestId('beo-record-leave-question').isVisible().catch(() => false)) await page.getByTestId('beo-record-leave-discard').click();
}
// The phone.
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(3500);
r.phone = { scroll: await scrollX(), home: await page.getByTestId('beo-record-phone-home').isVisible().catch(() => false) };
r.phone.homeText = (await page.getByTestId('beo-record').innerText()).replace(/\s+/g, ' ').slice(0, 700);
await shot(page, 'a33-phone-overview.png', { what: 'party A on a phone (390): the overview', hideList: true });
const partLinks = await page.getByTestId('beo-record-phone-part').evaluateAll((els) => els.map((e) => e.getAttribute('data-part') ?? e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 30)));
r.phone.partLinks = partLinks;
// A part page: Food & Drinks (the kitchen notes and allergy editable, the rest "Edit on a tablet").
const foodLink = page.getByTestId('beo-record-phone-part').filter({ hasText: /Food/ }).first();
if (await foodLink.count()) {
  await foodLink.click();
  await S.sleep(1500);
  r.phone.foodPage = (await page.getByTestId('beo-record').innerText()).replace(/\s+/g, ' ').slice(0, 600);
  r.phone.rule = (await page.getByTestId('beo-record-phone-rule').innerText().catch(() => '')).trim();
  r.phone.foodScroll = await scrollX();
  await shot(page, 'a34-phone-food-page.png', { what: 'phone: the Food & Drinks part page', hideList: true });
  await page.getByTestId('beo-record-phone-back').click().catch(() => {});
  await S.sleep(1000);
}
// The allergy editor on the phone.
const allergyEdit = page.getByTestId('beo-record-allergy-edit').first();
if (await allergyEdit.isVisible().catch(() => false)) {
  await allergyEdit.click();
  await S.sleep(1200);
  r.phone.allergyEditor = { open: await page.getByTestId('fw-allergy').isVisible().catch(() => false), scroll: await scrollX() };
  if (r.phone.allergyEditor.open) {
    await page.getByTestId('fw-allergy').fill('ZZ TEST one child allergic to peanuts and sesame (invented)');
    await shot(page, 'a35-phone-allergy-editor.png', { what: 'phone: the allergy editor open with a change typed (cancelled after)', hideList: true });
    await page.getByTestId('beo-window-cancel').click().catch(() => {});
    await S.sleep(800);
    if (await page.getByTestId('beo-record-leave-question').isVisible().catch(() => false)) await page.getByTestId('beo-record-leave-discard').click();
    if (await page.getByTestId('beo-window-question').isVisible().catch(() => false)) await page.getByTestId('beo-window-question-yes').click();
  }
} else r.phone.allergyEditor = 'no allergy edit control visible on the phone overview';
const beo = await A.call('GET', `/events/${id}/beo`);
r.phone.allergyStored = beo.body?.allergy ?? null;
await page.setViewportSize({ width: 1440, height: 1000 });
st.widths = r; save();
return r;
