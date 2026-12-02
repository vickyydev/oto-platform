// (a) The proof's own party after the approval: an older typed row is added through the app's own
// timeline route as an older party's timeline can hold it ("Drinks" at the bar's own minute, 14:30),
// so the record shows "Looks like a repeat of …". Then the record's Programme part at 1440: the
// outside company's Magician with its short name and a neutral "Not on the POS bill", the rows the
// BEO makes from its own times quiet, the likely repeat amber; Edit opens the window, the typed row
// chosen: the amber note box with Keep both and Remove this one; pictured; CANCEL and Discard.
// Then the part on a tablet (820) and a phone (390). No page write is allowed in this step.
const { A, st, save, APP, shot, write } = S;
st.phase = '05-mine-programme';
const id = st.mine.id;
const page = A.page;
S.allow.length = 0;
const norm = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
const typed = await write('POST', `/events/${id}/beo/timeline`, { label: 'Drinks', offsetFromStartMinutes: 30 });
S.assert.equal(typed.status, 201, `typed row: ${typed.status} ${JSON.stringify(typed.body).slice(0, 200)}`);
st.mine.typedRowId = typed.body.id;
save();
const out = {};
const readPart = async () => ({
  rows: (await page.getByTestId('beo-record-programme-row').allInnerTexts()).map(norm),
  tones: await page.locator('[data-testid="beo-record-programme-row"]').evaluateAll((els) => els.map((e) => ({ row: e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 90), rowTone: e.getAttribute('data-tone'), tones: [...e.querySelectorAll('[data-tone]')].map((n) => `${n.getAttribute('data-tone')}:${n.textContent?.replace(/\s+/g, ' ').trim().slice(0, 50)}`), strong: [...e.querySelectorAll('strong,b,.br-strong-time,.br-st')].map((n) => n.textContent?.trim()).filter(Boolean) }))),
  pageWider: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1),
});
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-part-programme').first().click();
await page.getByTestId('beo-record-programme-rows').first().waitFor({ timeout: 60000 });
await S.sleep(1200);
out[1440] = await readPart();
await shot(page, 'p03-mine-programme-part-1440.png', { what: 'the proof\'s own party\'s Programme part: the outside Magician neutral "Not on the POS bill", the BEO\'s own rows quiet, the older typed "Drinks" an amber likely repeat' });
await page.getByTestId('beo-record-edit-programme').first().click();
await page.getByTestId('beo-window-programme').waitFor({ timeout: 60000 });
await page.getByTestId('pw-rows').waitFor({ timeout: 30000 });
await S.sleep(800);
out.window = { rows: (await page.getByTestId('pw-row').allInnerTexts()).map(norm) };
const typedRow = page.locator('[data-testid="pw-row"]').filter({ hasText: /repeat/i }).first();
if (await typedRow.count()) {
  await typedRow.getByTestId('pw-row-pick').click().catch(async () => { await typedRow.click(); });
  await S.sleep(600);
  const ask = page.getByTestId('pw-repeat');
  if (await ask.isVisible({ timeout: 5000 }).catch(() => false)) out.window.repeat = { words: norm(await ask.innerText()), tone: await ask.getAttribute('data-tone') };
  out.window.chosen = norm(await page.getByTestId('pw-chosen-title').innerText().catch(() => ''));
} else out.window.noRepeatRow = true;
out.window.rowTones = await page.locator('[data-testid="pw-row"]').evaluateAll((els) => els.map((e) => ({ row: e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 70), tones: [...e.querySelectorAll('[data-tone]')].map((n) => `${n.getAttribute('data-tone')}:${n.textContent?.replace(/\s+/g, ' ').trim().slice(0, 50)}`) })));
out.window.measure = await page.evaluate(() => {
  const body = document.querySelector('[data-testid="beo-window-body"]');
  const rows = [...document.querySelectorAll('[data-testid="pw-row"]')].map((e) => Math.round(e.getBoundingClientRect().height));
  return { bodyScrolls: body ? body.scrollHeight > body.clientHeight + 1 : null, rowHeights: [...new Set(rows)] };
});
st.reads.mineProgramme = out; save();
await shot(page, 'p04-mine-window-repeat-1440.png', { what: 'the window with the older typed row chosen: "Looks like a repeat … Both are printed until one is removed." an amber note box with Keep both and Remove this one' });
await page.getByTestId('beo-window-cancel').click();
const leave = page.getByTestId('beo-record-leave-discard');
if (await leave.isVisible({ timeout: 4000 }).catch(() => false)) await leave.click();
await page.getByTestId('beo-window-programme').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
out.window.closed = !(await page.getByTestId('beo-window-programme').isVisible().catch(() => false));
for (const [w, h] of [[820, 1180], [390, 844]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(2000);
  await page.getByTestId('beo-record-part-programme').first().click();
  await page.getByTestId('beo-record-programme-rows').first().waitFor({ timeout: 60000 });
  await S.sleep(1200);
  out[w] = await readPart();
  await shot(page, `p05-mine-programme-part-${w}.png`, { fullPage: w === 390, what: `the same Programme part at ${w}` });
}
await page.setViewportSize({ width: 1440, height: 1000 });
out.blockedWrites = st.blockedWrites.filter((b) => b.step === st.phase);
st.reads.mineProgramme = out; save();
return out;
