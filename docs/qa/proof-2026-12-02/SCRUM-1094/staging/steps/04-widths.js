// The same record at 1180 (landscape tablet), 820 (upright tablet) and 390 (phone) wide: the
// whole page at each, as each width's board draws it. Nothing is edited.
const { A, st, save, APP, shot } = S;
st.phase = '04-widths';
const id = st.party.id;
const page = A.page;
const text = async (tid) => (await page.getByTestId(tid).first().innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
const out = {};
for (const [w, h] of [[1180, 820], [820, 1180], [390, 844]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  for (let i = 0; i < 40; i++) {
    const t = await text('beo-record-cell-still');
    if (t && !/Reading the POS/.test(t)) break;
    await S.sleep(1000);
  }
  await S.sleep(1800);
  out[w] = { title: await text('beo-record-title'), status: await text('beo-record-status'), summary: await text('beo-record-summary'), parts: await text('beo-record-parts'), phoneRule: await text('beo-record-phone-rule') };
  await shot(page, `p05-record-${w}.png`, { fullPage: true, what: `the record at ${w} wide` });
}
// The phone: one part page (Food & Drinks) as the phone draws it.
await page.getByTestId('beo-record-part-food').first().click();
await S.sleep(1500);
out.phoneFood = await text('beo-record-phone-part');
await shot(page, 'p05-record-390-food.png', { fullPage: true, what: 'the phone, the Food & Drinks page' });
await page.setViewportSize({ width: 1440, height: 1000 });
st.reads.widths = out; save();
return out;
