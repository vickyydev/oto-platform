// Edit Food & Drinks on the record, at 1440 x 1100, one Save:
// - the kids' Served time picked: clock button, 14, 45 (a picture with the panel open first);
// - Ready by picked: 13, 30;
// - the bar's 14:30 cleared with the panel's Clear (a served time may stay empty);
// - the slips time's panel (in the window's options, ⋯) has no Clear (the slips time is required) and Escape closes the panel with
//   no change while the window stays open;
// - the cake time typed the old way, "1600" then Tab, with no panel opened: it reads 16:00.
// What Save sent and what the BEO then holds are recorded. If the window asks today's additional-bill
// question (SCRUM-1001), the party is checked unsettled (nothing paid, so nothing can be billed) and the
// question's Save is pressed, as the SCRUM-1132 proof did.
const { A, st, save, APP, shot } = S;
st.phase = '04-food-window';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(1500);
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await S.sleep(1200);
const val = (t) => page.getByTestId(t).inputValue();
const r = { at: new Date().toISOString(), before: {} };
for (const t of ['fw-kids-time', 'fw-ready-by', 'fw-bar-time', 'fw-cake-time']) r.before[t] = await val(t);

// The kids' Served time.
r.kidsPanel = await S.openPicker(page, 'fw-kids-time');
S.assert.ok(r.kidsPanel.clear, "the kids' served time may stay empty: Clear");
await page.getByTestId('fw-kids-time-panel').locator('[data-testid="tp-hour"][data-value="14"]').click();
await S.sleep(400);
r.kidsPanelAfterHour = await S.panelOf(page, 'fw-kids-time');
await shot(page, 'p02-food-kids-served-picker.png', { what: "Edit Food & Drinks at 1440: the kids' Served box's picker open (hour 14 chosen, the panel still open for the minute), 24-hour, Clear" });
await page.getByTestId('fw-kids-time-panel').locator('[data-testid="tp-minute"][data-value="45"]').click();
await page.getByTestId('fw-kids-time-panel').waitFor({ state: 'detached', timeout: 10000 });
r.kidsAfter = await val('fw-kids-time');
S.assert.equal(r.kidsAfter, '14:45');

// Ready by.
r.readyPanel = await S.openPicker(page, 'fw-ready-by');
await S.pick(page, 'fw-ready-by', '13', '30');
r.readyAfter = await val('fw-ready-by');
S.assert.equal(r.readyAfter, '13:30');

// The bar's time cleared.
r.barPanel = await S.openPicker(page, 'fw-bar-time');
S.assert.ok(r.barPanel.clear, 'the bar time may stay empty: Clear');
await page.getByTestId('fw-bar-time-panel').getByTestId('tp-clear').click();
await page.getByTestId('fw-bar-time-panel').waitFor({ state: 'detached', timeout: 10000 });
r.barAfter = await val('fw-bar-time');
S.assert.equal(r.barAfter, '');

// The slips time (in the window's options, ⋯): no Clear; Escape closes the panel only.
await page.getByTestId('fw-options').click();
await page.getByTestId('fw-slips').waitFor({ timeout: 15000 });
r.before['fw-slips'] = await val('fw-slips');
r.slipsPanel = await S.openPicker(page, 'fw-slips');
S.assert.equal(r.slipsPanel.clear, false, 'the slips time is required: no Clear');
await page.keyboard.press('Escape');
await page.getByTestId('fw-slips-panel').waitFor({ state: 'detached', timeout: 10000 });
r.slipsAfterEscape = await val('fw-slips');
r.windowOpenAfterEscape = await page.getByTestId('beo-window-food-fields').isVisible();
S.assert.equal(r.slipsAfterEscape, r.before['fw-slips']);
S.assert.ok(r.windowOpenAfterEscape, 'Escape closed the panel, not the window');
r.optionsOpenAfterEscape = await page.getByTestId('fw-options-menu').isVisible().catch(() => false);
if (r.optionsOpenAfterEscape) await page.getByTestId('fw-options').click();
await S.sleep(300);

// The cake time typed the old way.
await page.getByTestId('fw-cake-time').scrollIntoViewIfNeeded();
await page.getByTestId('fw-cake-time').fill('1600');
r.cakePanelWhileTyping = await page.getByTestId('fw-cake-time-panel').count();
await page.getByTestId('fw-cake-time').press('Tab');
await S.sleep(400);
r.cakeAfter = await val('fw-cake-time');
r.focusAfterTab = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName);
r.cakePanelAfterTab = await page.getByTestId('fw-cake-time-panel').count();
S.assert.equal(r.cakeAfter, '16:00');
S.assert.equal(r.cakePanelWhileTyping + r.cakePanelAfterTab, 0, 'typing opened no panel');
await page.getByTestId('fw-kids-time').scrollIntoViewIfNeeded();
await S.sleep(300);
await shot(page, 'p03-food-picked-cleared-typed.png', { what: "Edit Food & Drinks before Save: kids' Served 14:45 and Ready by 13:30 picked, the bar's time cleared, the cake's 16:00 typed as 1600" });

// Save, with the bill question if it is asked.
const put = page.waitForResponse((x) => x.url().includes(`/api/events/${id}/beo/parts/food`) && x.request().method() === 'PUT', { timeout: 120000 });
await page.getByTestId('beo-window-save').click();
const question = page.getByTestId('beo-window-question-yes');
const first = await Promise.race([put.then(() => 'put'), question.waitFor({ timeout: 60000 }).then(() => 'question')]);
r.billQuestion = first === 'question';
if (r.billQuestion) {
  const billing = await A.call('GET', `/events/${id}/beo/till-billing`);
  r.billingState = billing.body?.state ?? billing.body?.billing?.state ?? null;
  S.assert.ok(['quote', null, undefined].includes(r.billingState), `the party is not settled: ${r.billingState}`);
  await question.click();
}
const res = await put;
r.saveStatus = res.status();
const sent = JSON.parse(res.request().postData() ?? '{}');
r.sent = { kids: sent.kids ?? null, bar: sent.bar ? { serviceTime: sent.bar.serviceTime } : null, setup: sent.setup ? { readyBy: sent.setup.readyBy } : null, cake: sent.cake ? { time: sent.cake.time } : null, slipsTime: sent.slipsTime ?? null, keys: Object.keys(sent) };
S.assert.equal(r.saveStatus, 200, 'Save of Food & Drinks');
await page.getByTestId('beo-window-food-fields').waitFor({ state: 'detached', timeout: 60000 });
await S.sleep(2500);
r.stored = await S.timesOf(id);
S.assert.equal(r.stored.kidsServed, '14:45');
S.assert.equal(r.stored.readyBy, '13:30');
S.assert.equal(r.stored.cake, '16:00');
S.assert.ok(!r.stored.bar, 'the bar time is empty');
r.recordFoodText = (await page.getByTestId('beo-record-pane-food').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 700);
st.foodWindow = r; save();
return r;
