// Edit Programme on the record, at 1440 x 1100, two Saves:
// 1. "Add to the programme": the new moment's time picked (16, 20; its panel has no Clear, a new moment
//    needs its time), "ZZ TEST Bubble show" typed, Add, Save.
// 2. The window again: that row's own time box's picker (a picture with the panel open over the rows),
//    16 then 35: the row moves to 16:35 (the row's commit on leaving, as typing does); Save.
// The programme as the record reads it is recorded before and after each.
const { A, st, save, APP, shot } = S;
st.phase = '06-programme';
const id = st.party.id;
const page = A.page;
const NAME = 'ZZ TEST Bubble show';
const r = { at: new Date().toISOString(), before: await S.programmeOf(id) };
const openWindow = async () => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(1500);
  await page.getByTestId('beo-record-part-programme').click();
  await S.sleep(800);
  await page.getByTestId('beo-record-edit-programme').click();
  await page.getByTestId('pw-rows').waitFor({ timeout: 60000 });
  await S.sleep(1000);
};
const saveWindow = async () => {
  const before = st.writes.length;
  await page.getByTestId('beo-window-save').click();
  await page.getByTestId('pw-rows').waitFor({ state: 'detached', timeout: 60000 });
  await S.sleep(2500);
  return st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
};

// 1. A new moment at a picked time.
await openWindow();
r.rowsInWindow = (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
r.addPanel = await S.openPicker(page, 'pw-add-time');
S.assert.equal(r.addPanel.clear, false, 'a new moment needs its time: no Clear');
await S.pick(page, 'pw-add-time', '16', '20');
r.addTime = await page.getByTestId('pw-add-time').inputValue();
S.assert.equal(r.addTime, '16:20');
await page.getByTestId('pw-add-name').fill(NAME);
await page.getByTestId('pw-add').click();
await S.sleep(800);
r.sameOffer = await page.getByTestId('pw-add-same').isVisible().catch(() => false);
if (r.sameOffer) await page.getByTestId('pw-add-same-keep').click();
r.rowsBeforeSave1 = (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
r.sent1 = await saveWindow();
r.after1 = await S.programmeOf(id);
S.assert.ok(r.after1.some((x) => x === `16:20 ${NAME}`), `the new moment at 16:20: ${r.after1.join(' | ')}`);

// 2. That row's time picked.
await openWindow();
const row = page.getByTestId('pw-row').filter({ hasText: NAME }).first();
await row.scrollIntoViewIfNeeded();
r.rowBefore = await row.getByTestId('pw-row-time').inputValue();
await row.getByTestId('pw-row-time-pick').click();
r.rowPanel = await S.panelOf(page, 'pw-row-time');
S.assert.ok(r.rowPanel.clear, "an activity's row may be emptied: Clear");
await page.getByTestId('pw-row-time-panel').locator('[data-testid="tp-hour"][data-value="16"]').click();
await S.sleep(400);
await shot(page, 'p04-programme-row-picker.png', { what: 'Edit Programme at 1440: the "ZZ TEST Bubble show" row\'s picker open over the rows below (16:20 marked, hour 16 chosen), Clear' });
await page.getByTestId('pw-row-time-panel').locator('[data-testid="tp-minute"][data-value="35"]').click();
await page.getByTestId('pw-row-time-panel').waitFor({ state: 'detached', timeout: 10000 });
await S.sleep(600);
r.rowAfter = await page.getByTestId('pw-row').filter({ hasText: NAME }).first().getByTestId('pw-row-time').inputValue();
S.assert.equal(r.rowAfter, '16:35');
r.rowsBeforeSave2 = (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
r.sent2 = await saveWindow();
r.after2 = await S.programmeOf(id);
S.assert.ok(r.after2.some((x) => x === `16:35 ${NAME}`), `the row at 16:35: ${r.after2.join(' | ')}`);
st.programme = r; save();
return r;
