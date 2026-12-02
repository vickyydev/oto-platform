// Both papers from the app's own buttons: the record's Print (the Staff BEO) and its More menu's
// "Print the kitchen sheet". Each button opens its route in a new tab; the harness reads that
// route with the same session, saves the PDF outside the repository and turns every page into a
// colour and a black-and-white picture (driver.mjs, `paper`). Nothing goes to a printer.
const { A, st, save, APP, paper } = S;
const tag = S.paperTag; // e.g. "unnamed", "named"
S.assert.match(tag ?? '', /^[a-z0-9-]+$/);
st.phase = `06-papers-${tag}`;
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-print').waitFor({ timeout: 60000 });
const staff = await paper(`staff-${tag}`, () => page.getByTestId('beo-record-print').click());
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-kitchen-sheet').waitFor({ timeout: 30000 });
const kitchen = await paper(`kitchen-${tag}`, () => page.getByTestId('beo-record-more-kitchen-sheet').click());
await page.keyboard.press('Escape').catch(() => {});
st.papers = st.papers ?? {};
st.papers[tag] = { staff: { pages: staff.pages, bytes: staff.bytes, namesFound: staff.namesFound }, kitchen: { pages: kitchen.pages, bytes: kitchen.bytes, namesFound: kitchen.namesFound } };
save();
return { staff: { pages: staff.pages, namesFound: staff.namesFound, pngs: staff.pngs, texts: staff.texts }, kitchen: { pages: kitchen.pages, namesFound: kitchen.namesFound, pngs: kitchen.pngs, texts: kitchen.texts } };
