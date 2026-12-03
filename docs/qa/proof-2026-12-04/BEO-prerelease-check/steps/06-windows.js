// b. Every edit window with its one Save, on party 1 (record ON, deposits OFF, Robinson Chalong):
//  - Event: the start 14:00 -> 15:00 asks "Move the whole plan by +60 min?"; Move all; Save.
//  - Food & Drinks: the set menu "Set at Robinson" (Chalong's) chosen in ⋯, its open choices chosen
//    where offered, and the kids' served time PICKED in the new time picker (15:30); Save.
//  - Programme: a moment "ZZ TEST Bubble show" added at a PICKED time (16:30); Save.
//  - Notes: the requests box changed; Save.
// Each Save is counted (writes sent while the window was open). Raw pictures of the move question
// and of the time picker open.
const { A, st, save, raw, APP } = S;
st.phase = '06-windows';
const page = A.page;
const id = st.p1.id;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(3500);
const saveWindow = async (fields) => {
  const before = st.writes.length;
  await page.getByTestId('beo-window-save').click();
  await S.sleep(1500);
  const q = await page.getByTestId('beo-record-question').isVisible().catch(() => false);
  const qWords = q ? (await page.getByTestId('beo-record-question').innerText()).replace(/\s+/g, ' ').trim() : null;
  await page.getByTestId(fields).waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
  await S.sleep(2500);
  return { sent: st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`), question: qWords, toast: (await page.locator('li[data-state="open"], [role="status"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3), stillOpen: await page.getByTestId(fields).isVisible().catch(() => false) };
};
const pick = async (testId, hh, mm) => {
  await page.getByTestId(`${testId}-pick`).first().click();
  const panel = page.getByTestId(`${testId}-panel`).first();
  await panel.waitFor({ timeout: 10000 });
  await panel.locator(`[data-testid="tp-hour"][data-value="${hh}"]`).click();
  await S.sleep(300);
  const shotPath = await raw(page, `r07-time-picker-${testId}.png`);
  await panel.locator(`[data-testid="tp-minute"][data-value="${mm}"]`).click();
  await S.sleep(400);
  return shotPath;
};
// Event window.
await page.getByTestId('beo-record-part-event').click();
await page.getByTestId('beo-record-edit-event').click();
await page.getByTestId('beo-window-event-fields').waitFor({ timeout: 60000 });
await S.sleep(800);
r.eventWindowWords = await S.posWords(page, 'Event window', page.getByRole('dialog').last());
await page.getByTestId('ew-start').fill('15:00');
await page.getByTestId('ew-start').press('Tab');
await S.sleep(800);
r.moveQuestion = await txt('ew-move-question');
await page.getByTestId('ew-move-question').scrollIntoViewIfNeeded().catch(() => {});
r.movePic = await raw(page, 'r07-event-move-plan.png');
await page.getByTestId('ew-move-all').click();
await S.sleep(800);
r.moveSaid = await txt('ew-move-said');
r.endAfterMove = await page.getByTestId('ew-end').inputValue();
r.eventSave = await saveWindow('beo-window-event-fields');
r.whenAfter = await txt('beo-record-when');
const prog = await A.call('GET', `/events/${id}/beo/programme`);
r.programmeAfterMove = (prog.body?.rows ?? []).map((x) => `${x.time ?? '--'} ${x.name ?? x.title ?? x.key ?? ''}`.trim());
// Food & Drinks window.
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await S.sleep(1000);
r.foodWindowWordsBefore = await S.posWords(page, 'Food & Drinks window', page.getByRole('dialog').last());
await page.getByTestId('fw-options').click();
await page.getByTestId('fw-options-menu').waitFor({ timeout: 10000 });
if (!(await page.getByTestId('fw-set-menu-on').isChecked())) await page.getByTestId('fw-set-menu-on').check();
const setOpts = await page.getByTestId('fw-set-menu').locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent?.trim() })));
r.setMenus = setOpts.map((o) => o.text);
const chalongSet = setOpts.find((o) => /Robinson/i.test(o.text ?? '')) ?? null;
if (chalongSet) { await page.getByTestId('fw-set-menu').selectOption(chalongSet.value); r.setMenu = chalongSet.text; }
await page.getByTestId('fw-options').click().catch(() => {});
await S.sleep(1200);
r.chosen = [];
for (let i = 0; i < 8; i++) {
  const box = page.getByTestId('fw-open-choice').first();
  if (!(await box.count())) break;
  const label = (await box.innerText()).replace(/\s+/g, ' ').trim().slice(0, 40);
  const sel = box.getByTestId('fw-open-choice-pick');
  const opts = await sel.locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent?.trim() })));
  const opt = opts.find((o) => o.value);
  if (!opt) break;
  await sel.selectOption(opt.value);
  r.chosen.push(`${label}: ${opt.text}`);
  await S.sleep(400);
}
r.kidsTimePickPic = await pick('fw-kids-time', '15', '30');
r.kidsTime = await page.getByTestId('fw-kids-time').inputValue();
r.foodWindowWords = await S.posWords(page, 'Food & Drinks window (set menu chosen)', page.getByRole('dialog').last());
r.kidsText = (await page.getByTestId('fw-kids').innerText()).replace(/\s+/g, ' ').slice(0, 900);
r.foodSave = await saveWindow('beo-window-food-fields');
r.foodPane = (await page.getByTestId('beo-record-pane-food').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 900);
// Programme window.
await page.getByTestId('beo-record-part-programme').click();
await page.getByTestId('beo-record-edit-programme').click();
await page.getByTestId('pw-rows').waitFor({ timeout: 60000 });
await S.sleep(1000);
r.programmeWindowWords = await S.posWords(page, 'Programme window', page.getByRole('dialog').last());
r.addTimePickPic = await pick('pw-add-time', '16', '30');
r.addTime = await page.getByTestId('pw-add-time').inputValue();
await page.getByTestId('pw-add-name').fill('ZZ TEST Bubble show');
await page.getByTestId('pw-add').click();
await S.sleep(800);
r.programmeRows = (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
r.programmeSave = await saveWindow('pw-rows');
// Notes window.
await page.getByTestId('beo-record-part-notes').click();
await page.getByTestId('beo-record-edit-notes').click();
await page.getByTestId('nw-requests').waitFor({ timeout: 60000 });
await S.sleep(800);
r.notesWindowWords = await S.posWords(page, 'Notes window', page.getByRole('dialog').last());
await page.getByTestId('nw-requests').fill('ZZ TEST photos during the cake, and one at the end (invented)');
await page.getByTestId('nw-requests').press('Tab');
r.notesSave = await saveWindow('nw-requests');
r.notesPane = (await page.getByTestId('beo-record-pane-notes').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600);
const beo = await A.call('GET', `/events/${id}/beo`);
const kp = beo.body?.kitchenPlan ?? {};
r.stored = { start: beo.body?.startTime, end: beo.body?.endTime, kidsTime: kp.menus?.kidsFoodTime ?? kp.kidsFoodTime ?? null, setMenu: kp.setMenuEnabled ? kp.setMenuTemplateId === chalongSet?.value : false, partVersions: beo.body?.partVersions };
st.windows = r; save();
return r;
