// (c) After AI Fill's approval on the proof's own party: the record's Programme part at 1440 and on a
// phone (390), read and pictured: the outside company's show under its short name with the rest of
// the chat's words as its note, the neutral "Not on the POS bill", the moments the approval timed
// (Drinks, Kids' menu served, Cake moment) quiet as rows of the BEO's own times. No page write is
// allowed in this step.
const { A, st, save, APP, shot } = S;
st.phase = '04b-mine-programme-after-fill';
const id = st.mine.id;
const page = A.page;
S.allow.length = 0;
const norm = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
const out = {};
for (const [w, h] of [[1440, 1000], [390, 844]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(2000);
  await page.getByTestId('beo-record-part-programme').first().click();
  await page.getByTestId('beo-record-programme-rows').first().waitFor({ timeout: 60000 });
  await S.sleep(1200);
  out[w] = {
    rows: (await page.getByTestId('beo-record-programme-row').allInnerTexts()).map(norm),
    tones: await page.locator('[data-testid="beo-record-programme-row"] [data-tone]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-tone')}:${e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 50)}`)),
    pageWider: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1),
  };
  await shot(page, `p08-ai-fill-approved-programme-${w}.png`, { fullPage: w === 390, what: `the proof's own party after AI Fill's approval, its Programme part at ${w}` });
}
await page.setViewportSize({ width: 1440, height: 1000 });
out.blockedWrites = st.blockedWrites.filter((b) => b.step === st.phase);
st.reads.afterFill = out; save();
return out;
