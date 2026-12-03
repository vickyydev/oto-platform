// Edit Event on the record, at 1440 x 1100: the Start box's picker (no Clear: the start is required),
// 15 then 00. The window asks "Move the whole plan by +60 min?" and asks it once: the page counts every
// time the question is put on the screen, through the choice, the focus coming back to the box and the
// box being left afterwards. Move all, then Save (one Save of Event). Every time of the plan and the
// programme read before and after.
const { A, st, save, APP, shot } = S;
st.phase = '07-event-window';
const id = st.party.id;
const page = A.page;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString(), timesBefore: await S.timesOf(id), programmeBefore: await S.programmeOf(id) };
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(1500);
await page.getByTestId('beo-record-part-event').click();
await page.getByTestId('beo-record-edit-event').click();
await page.getByTestId('beo-window-event-fields').waitFor({ timeout: 60000 });
await S.sleep(1000);
// Count each time the question is put on the screen.
await page.evaluate(() => {
  window.__moveAsked = 0;
  const seen = new WeakSet();
  const look = () => {
    for (const el of document.querySelectorAll('[data-testid="ew-move-question"]')) {
      if (!seen.has(el)) { seen.add(el); window.__moveAsked += 1; }
    }
  };
  look();
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
});
r.startBefore = await page.getByTestId('ew-start').inputValue();
r.endBefore = await page.getByTestId('ew-end').inputValue();
r.startPanel = await S.openPicker(page, 'ew-start');
S.assert.equal(r.startPanel.clear, false, 'the start is required: no Clear');
await S.pick(page, 'ew-start', '15', '00');
r.startAfterPick = await page.getByTestId('ew-start').inputValue();
S.assert.equal(r.startAfterPick, '15:00');
await page.getByTestId('ew-move-question').waitFor({ timeout: 10000 });
r.questionWords = await txt('ew-move-question');
r.focusAfterPick = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName);
await page.getByTestId('ew-move-question').scrollIntoViewIfNeeded().catch(() => {});
await shot(page, 'p05-event-start-picked-move-question.png', { what: 'Edit Event at 1440: the start picked 14:00 -> 15:00 asks "Move the whole plan by +60 min?" once' });
r.askedAfterPick = await page.evaluate(() => window.__moveAsked);
await page.getByTestId('ew-move-all').click();
await S.sleep(800);
r.said = await txt('ew-move-said');
r.endAfterMove = await page.getByTestId('ew-end').inputValue();
// The box left afterwards (a press on the window's title): its leave rule runs again and asks nothing.
await page.getByTestId('ew-start').focus();
await page.getByTestId('beo-window-event').locator('.br-win-head h2').first().click();
r.focusAfterLeave = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName);
await S.sleep(800);
r.askedInAll = await page.evaluate(() => window.__moveAsked);
r.questionShownAfterLeave = await page.getByTestId('ew-move-question').isVisible().catch(() => false);
S.assert.equal(r.askedInAll, 1, 'the question was asked once');
S.assert.equal(r.questionShownAfterLeave, false);
const put = page.waitForResponse((x) => x.url().includes(`/api/events/${id}/beo/parts/event`) && x.request().method() === 'PUT', { timeout: 120000 });
await page.getByTestId('beo-window-save').click();
const res = await put;
r.saveStatus = res.status();
const sent = JSON.parse(res.request().postData() ?? '{}');
r.sent = { startTime: sent.startTime ?? null, endTime: sent.endTime ?? null, moveBy: sent.moveBy ?? sent.movePlanBy ?? sent.shiftMinutes ?? null, keys: Object.keys(sent) };
S.assert.equal(r.saveStatus, 200, 'Save of Event');
await page.getByTestId('beo-window-event-fields').waitFor({ state: 'detached', timeout: 60000 });
await S.sleep(3000);
r.when = await txt('beo-record-when');
r.timesAfter = await S.timesOf(id);
r.programmeAfter = await S.programmeOf(id);
S.assert.equal(r.timesAfter.start, '15:00');
st.eventWindow = r; save();
return r;
