// 6b. The phone (390): a part page (Food & Drinks, then Notes) opened from the overview's list; what it
// offers to edit; no sideways scroll.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '24b-phone-part';
const page = A.page;
const id = st.party.id;
const r = {};
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(3000);
r.ids = await page.locator('[data-testid^="beo-record-"]').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-testid')))].filter((t) => /phone|part/.test(t)));
for (const name of ['Food & Drinks', 'Notes']) {
  const item = page.getByRole('button', { name: new RegExp(`^${name}`) }).first();
  if (!(await item.count())) { r[name] = 'no button'; continue; }
  await item.click();
  await S.sleep(1500);
  r[name] = { text: (await page.getByTestId('beo-record').innerText()).replace(/\s+/g, ' ').slice(0, 500), scroll: await page.evaluate(() => document.documentElement.scrollWidth), edits: await page.locator('[data-testid$="-edit"], [data-testid$="-edit-phone"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid'))) };
  await shot(page, `a36-phone-${name.startsWith('Food') ? 'food' : 'notes'}-page.png`, { what: `phone: the ${name} part page`, hideList: true });
  await page.getByTestId('beo-record-phone-back').click().catch(async () => page.goBack());
  await S.sleep(1200);
}
await page.setViewportSize({ width: 1440, height: 1000 });
st.phonePart = r; save();
return r;
