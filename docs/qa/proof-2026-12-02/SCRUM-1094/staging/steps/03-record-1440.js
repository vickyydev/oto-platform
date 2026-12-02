// The party opened from the Events list with the switch on: the record, at 1440 wide. The whole
// page once, then each part once (Event, Food & Drinks, Programme, Notes, Money, Family links).
// Nothing is edited. The events list behind the record is hidden by a style.
const { A, st, save, APP, shot } = S;
st.phase = '03-record-1440';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const rec = page.getByTestId('beo-record');
await rec.waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 60000 });
// The POS's money read settles (never "Reading the POS…" in the picture).
for (let i = 0; i < 40; i++) {
  const t = await page.getByTestId('beo-record-cell-still').innerText().catch(() => '');
  if (t && !/Reading the POS/.test(t)) break;
  await S.sleep(1000);
}
await S.sleep(1500);
const text = async (tid) => (await page.getByTestId(tid).innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
const r = {
  url: new URL(page.url()).pathname + new URL(page.url()).search,
  title: await text('beo-record-title'),
  when: await text('beo-record-when'),
  status: await text('beo-record-status'),
  cells: {},
  parts: await text('beo-record-parts'),
  sideSheetOpen: await page.getByTestId('button-save-beo').isVisible().catch(() => false),
};
for (const c of ['when', 'guests', 'allergy', 'deposit', 'still']) r.cells[c] = await text(`beo-record-cell-${c}`);
st.reads.record1440 = r; save();
await shot(page, 'p03-record-1440.png', { fullPage: true, what: 'the record at 1440, as it opens' });
const parts = ['event', 'food', 'programme', 'notes', 'money', 'family'];
r.partTexts = {};
for (const part of parts) {
  await page.getByTestId(`beo-record-part-${part}`).click();
  await S.sleep(1800);
  r.partTexts[part] = (await rec.innerText()).replace(/\s+/g, ' ').trim().slice(0, 1600);
  await shot(page, `p04-part-${part}-1440.png`, { fullPage: true, what: `the ${part} part at 1440` });
}
st.reads.record1440 = r; save();
return { ...r, partTexts: Object.fromEntries(Object.entries(r.partTexts).map(([k, v]) => [k, v.slice(0, 500)])) };
