// Where the two papers open: the record's Print, and "Print the kitchen sheet" in its More menu.
const { A, st, save, APP, shot } = S;
st.phase = '07e-record-more';
for (const im of st.images) if (im.name === 'p01-settings-set-menus-after.png') im.name = 'p06-settings-set-menus-after.png';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${st.party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-food').click().catch(() => {});
await S.sleep(2500);
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-kitchen-sheet').waitFor({ timeout: 30000 });
await S.sleep(500);
await shot(page, 'p06b-record-more-print-kitchen-sheet.png', { what: "the record of the ZZ TEST party, Food & Drinks part, More menu open: \"Print the kitchen sheet\"; Print beside it opens the Staff BEO" });
const items = await page.getByTestId('beo-record-more-menu').innerText();
await page.keyboard.press('Escape');
save();
return items.replace(/\s+/g, ' ');
