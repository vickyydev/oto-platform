// A phone, 390 x 844 (the admin's first session, its viewport narrowed): the record's phone layout.
// It edits little (the allergy's and the kitchen notes' sheets only, D3): no time box is drawn, so
// there is nothing to pick and nothing changed there. The page is counted for time boxes and clock
// buttons, and for being wider than the screen. Read only.
const { A, st, save, APP, shot } = S;
st.phase = '09-phone-390';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2500);
const count = () => page.evaluate(() => ({
  timeBoxes: document.querySelectorAll('input.br-tm').length,
  clockButtons: document.querySelectorAll('[data-testid$="-pick"].br-tf-btn').length,
  wider: document.documentElement.scrollWidth > window.innerWidth + 1,
}));
const r = { at: new Date().toISOString(), layout: await page.getByTestId('beo-record').getAttribute('data-layout').catch(() => null), onOpen: await count() };
// Every part the phone shows, opened in turn, counted again.
const parts = await page.locator('[data-testid^="beo-record-part-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
r.parts = parts;
for (const p of parts) {
  await page.getByTestId(p).click().catch(() => {});
  await S.sleep(500);
}
r.afterParts = await count();
r.editButtons = await page.locator('[data-testid^="beo-record-edit-"]').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.getAttribute('data-testid')));
await page.getByTestId('beo-record-part-food').click().catch(() => {});
await S.sleep(800);
await shot(page, 'p07-390-phone-record.png', { what: 'a phone (390 x 844): the record\'s phone layout, the Food & Drinks part; no time box is drawn on the phone (it edits the allergy and the kitchen notes only)' });
S.assert.equal(r.afterParts.timeBoxes, 0, 'no time box on the phone');
st.phone390 = r; save();
await page.setViewportSize({ width: 1440, height: 1100 });
return r;
