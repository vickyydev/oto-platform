// An upright tablet, 820 x 1180, a touch screen (a second HR app session with hasTouch, signed in the
// same way): Edit Food & Drinks, a TAP on the kids' Served box opens the picker in place of the keypad
// (the focus on the panel's hour, not in the box); taps on 15 then 50 set 15:50, close it and leave the
// focus on the clock button (so no keypad opens); Save. What Save sent and what the BEO holds are
// recorded.
const { st, save, APP, shot } = S;
st.phase = '08-touch-820';
const id = st.party.id;
if (!S.T) S.T = await S.appSession({ width: 820, height: 1180 }, { hasTouch: true });
const page = S.T.page;
const r = { at: new Date().toISOString(), before: await S.timesOf(id) };
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(1500);
r.layout = await page.getByTestId('beo-record').getAttribute('data-layout').catch(() => null);
await page.getByTestId('beo-record-part-food').tap().catch(() => page.getByTestId('beo-record-part-food').click());
await S.sleep(800);
await page.getByTestId('beo-record-edit-food').tap();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await S.sleep(1200);
r.kidsBefore = await page.getByTestId('fw-kids-time').inputValue();
await page.getByTestId('fw-kids-time').scrollIntoViewIfNeeded();
await page.getByTestId('fw-kids-time').tap();
r.panel = await S.panelOf(page, 'fw-kids-time');
r.focusOnOpen = r.panel.focus;
S.assert.ok(!/^fw-kids-time$/.test(String(r.focusOnOpen)), `a tap opened the picker without focusing the box (${r.focusOnOpen})`);
await shot(page, 'p06-820-touch-kids-served-picker.png', { what: "an upright touch tablet (820 x 1180): a tap on the kids' Served box opened the picker inside the window, the focus on its hour (no keypad)" });
await S.pick(page, 'fw-kids-time', '15', '50', 'tap');
r.kidsAfter = await page.getByTestId('fw-kids-time').inputValue();
r.focusAfterChoice = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName);
S.assert.equal(r.kidsAfter, '15:50');
const put = page.waitForResponse((x) => x.url().includes(`/api/events/${id}/beo/parts/food`) && x.request().method() === 'PUT', { timeout: 120000 });
await page.getByTestId('beo-window-save').tap();
const question = page.getByTestId('beo-window-question-yes');
const first = await Promise.race([put.then(() => 'put'), question.waitFor({ timeout: 60000 }).then(() => 'question')]);
r.billQuestion = first === 'question';
if (r.billQuestion) {
  const billing = await S.A.call('GET', `/events/${id}/beo/till-billing`);
  r.billingState = billing.body?.state ?? billing.body?.billing?.state ?? null;
  S.assert.ok(['quote', null, undefined].includes(r.billingState), `the party is not settled: ${r.billingState}`);
  await question.tap();
}
const res = await put;
r.saveStatus = res.status();
const sent = JSON.parse(res.request().postData() ?? '{}');
r.sent = { kids: sent.kids ?? null, keys: Object.keys(sent) };
S.assert.equal(r.saveStatus, 200);
await page.getByTestId('beo-window-food-fields').waitFor({ state: 'detached', timeout: 60000 });
await S.sleep(2500);
r.stored = await S.timesOf(id);
S.assert.equal(r.stored.kidsServed, '15:50');
st.touch820 = r; save();
return r;
