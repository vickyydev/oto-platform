// Harness change made during the run (the first picture of the window, taken before Save, had the
// adults' column scrolled past its Pad Thai): the Food & Drinks window is opened again on the saved
// state and pictured with the adults' food at the top of the view, so the kids' Pad Thai and the
// adults' Pad Thai show together; the window is then closed with Cancel. Nothing is saved.
const { A, st, save, APP, shot } = S;
st.phase = '04b-window-picture';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
const adults = page.getByTestId('fw-adults');
await adults.waitFor({ timeout: 30000 });
await adults.evaluate((el) => el.scrollIntoView({ block: 'start' }));
await S.sleep(800);
const kidsRow = page.getByTestId('fw-kids').locator('[data-testid="fw-dish"][data-list="kids"]').filter({ hasText: /Pad Thai/i }).first();
const adultsRow = adults.locator('[data-testid="fw-dish"][data-list="adults"]').filter({ hasText: /Pad Thai/i }).first();
const seen = {
  kidsCount: await kidsRow.getByTestId('fw-dish-count').inputValue(),
  adultsCount: await adultsRow.getByTestId('fw-dish-count').inputValue(),
  kidsVisible: await kidsRow.isVisible(),
  adultsVisible: await adultsRow.isVisible(),
};
await shot(page, S.windowPic ?? 'p01-food-window-kids-3-adults-4.png', { what: "the Food & Drinks window on the saved party: Pad Thai from the POS menu on the kids' menu (3) and the adults' own menu (4); closed with Cancel" });
await page.getByTestId('beo-window-cancel').click();
await S.sleep(800);
const discard = page.getByRole('button', { name: /discard/i });
if (await discard.isVisible().catch(() => false)) await discard.click();
st.windowPicture = { at: new Date().toISOString(), ...seen };
save();
return st.windowPicture;
