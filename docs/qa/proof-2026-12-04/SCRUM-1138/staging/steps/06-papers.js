// Both papers from the record's own buttons (SCRUM-1098's step): Print (the Staff BEO) and the More
// menu's "Print the kitchen sheet". Each button opens its route in a new tab; the harness reads that
// route with the same session, saves the PDF in the scratch folder and turns each page into a picture
// on this laptop (driver.mjs, `paper`). Nothing goes to a printer. S.paperTag names the state;
// S.watch lists the names counted on each paper's text (the set's always-included dishes, the
// choices made, the reminders); S.paperPic, when set, keeps the first page of each side by side.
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
const flat = (t) => t.replace(/\s+/g, ' ');
const countIn = (text, name) => (flat(text).toLowerCase().match(new RegExp(name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? []).length;
const linesOf = (t, names) => t.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => names.some((n) => l.toLowerCase().includes(n.toLowerCase())));
const watch = S.watch ?? [];
// The Staff BEO's "Extras on the bill" line, as its text reads it.
const staffLines = staff.text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim());
const extras = staffLines.filter((l) => /Extras on the bill/i.test(l));
st.papers = st.papers ?? {};
st.papers[tag] = {
  staff: { pages: staff.pages, bytes: staff.bytes, namesFound: staff.namesFound, counts: Object.fromEntries(watch.map((n) => [n, countIn(staff.text, n)])), lines: linesOf(staff.text, watch), extrasOnTheBill: extras, remindersLabel: countIn(staff.text, 'Reminders (not billed)') },
  kitchen: { pages: kitchen.pages, bytes: kitchen.bytes, namesFound: kitchen.namesFound, counts: Object.fromEntries(watch.map((n) => [n, countIn(kitchen.text, n)])), lines: linesOf(kitchen.text, watch) },
};
save();
if (S.paperPic) {
  const pick = (p, which) => p.pngs[(S.paperPage?.[which] ?? 1) - 1] ?? p.pngs[0];
  const parts = [];
  if (S.paperOnly !== 'kitchen') parts.push({ path: pick(staff, 'staff'), caption: `Staff BEO, page ${S.paperPage?.staff ?? 1} (PDF turned into a picture, not printed)` });
  if (S.paperOnly !== 'staff') parts.push({ path: pick(kitchen, 'kitchen'), caption: `Kitchen sheet, page ${S.paperPage?.kitchen ?? 1} (PDF turned into a picture, not printed)` });
  await composite(S.paperPic, S.paperTitle, parts, `${S.paperTitle}: the papers as the record's own buttons open them`);
}
return { staff: { ...st.papers[tag].staff, pngs: staff.pngs }, kitchen: { ...st.papers[tag].kitchen, pngs: kitchen.pngs } };
