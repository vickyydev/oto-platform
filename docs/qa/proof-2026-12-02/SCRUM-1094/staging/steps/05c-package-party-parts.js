// The package party's Event and Food & Drinks parts at 1440: a party with a package, add-ons and
// a set menu waiting for the family's choices, as the record reads it. Nothing is edited.
const { A, st, save, APP, shot } = S;
st.phase = '05c-package-party-parts';
const id = st.moneyParty.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const rec = page.getByTestId('beo-record');
await rec.waitFor({ timeout: 90000 });
for (let i = 0; i < 40; i++) { const t = await page.getByTestId('beo-record-cell-still').innerText().catch(() => ''); if (t && !/Reading the POS/.test(t)) break; await S.sleep(1000); }
const out = {};
for (const part of ['event', 'food']) {
  await page.getByTestId(`beo-record-part-${part}`).click();
  await S.sleep(1800);
  out[part] = (await rec.innerText()).replace(/\s+/g, ' ').trim().slice(600, 1800);
  await shot(page, `p06b-package-party-${part}-1440.png`, { fullPage: true, what: `the package party's ${part} part at 1440` });
}
st.reads.packageParty = out; save();
return out;
