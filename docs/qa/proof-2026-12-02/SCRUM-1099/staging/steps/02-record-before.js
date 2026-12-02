// The party's record before AI Fill: no allergy, no bar time, the programme holds only the two
// rows the BEO makes (Guests arrive, Party ends).
const { A, st, save, APP, shot } = S;
st.phase = '02-record-before';
const page = A.page;
await page.goto(`${APP}/studio/events/list?beo=${st.mila.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-title').waitFor({ timeout: 90000 });
await S.sleep(3000);
await shot(page, 'p1-record-before.png', { what: 'the record of the ZZ TEST Mila party before AI Fill' });
// The Programme part, chosen in the part list.
const prog = page.getByRole('button', { name: /^Programme/ }).first();
if (await prog.isVisible().catch(() => false)) {
  await prog.click();
  await S.sleep(1500);
  await shot(page, 'p2-programme-before.png', { what: 'the Programme part before AI Fill' });
}
save();
return { images: st.images.map((i) => i.name) };
