// Both papers from the record's own buttons (SCRUM-1098's step): Print (the Staff BEO) and the More
// menu's "Print the kitchen sheet". Each button opens its route in a new tab; the harness reads that
// route with the same session, saves the PDF in the scratch folder and turns each page into a picture
// on this laptop (driver.mjs, `paper`). Nothing goes to a printer. S.paperTag names the state;
// S.paperPic, when set, keeps one picture of the first page of each paper side by side.
const { A, st, save, APP, paper, composite } = S;
const tag = S.paperTag;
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
// Every line of the papers that names Pad Thai, as the text layer reads it.
const padThaiOf = (t) => t.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => /pad thai/i.test(l));
st.papers = st.papers ?? {};
st.papers[tag] = {
  staff: { pages: staff.pages, bytes: staff.bytes, namesFound: staff.namesFound, padThai: padThaiOf(staff.text) },
  kitchen: { pages: kitchen.pages, bytes: kitchen.bytes, namesFound: kitchen.namesFound, padThai: padThaiOf(kitchen.text) },
};
save();
if (S.paperPic) {
  const pick = (p) => p.pngs[(S.paperPage?.[p.tag.split('-')[0]] ?? 1) - 1] ?? p.pngs[0];
  await composite(S.paperPic, S.paperTitle, [
    { path: pick(staff), caption: `Staff BEO, page ${S.paperPage?.staff ?? 1} (PDF turned into a picture, not printed)` },
    { path: pick(kitchen), caption: `Kitchen sheet, page ${S.paperPage?.kitchen ?? 1} (PDF turned into a picture, not printed)` },
  ], `${S.paperTitle}: both papers as the record's own buttons open them`);
}
return { staff: { pages: staff.pages, namesFound: staff.namesFound, pngs: staff.pngs, padThai: st.papers[tag].staff.padThai }, kitchen: { pages: kitchen.pages, namesFound: kitchen.namesFound, pngs: kitchen.pngs, padThai: st.papers[tag].kitchen.padThai } };
