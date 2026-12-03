// A new party's first step (Event), at 1440 x 1000: the End box's clock button opens the picker inside
// the record over the step's column (24-hour, the end's 17 marked, Clear because the end may stay
// empty); 17 then 30 sets 17:30 and closes it; Next saves the Event part, which then holds 17:30. Then
// the steps are finished through the app's own route (the More menu's "Open as a record" posts the
// same), so the party opens as the record for the windows. Only this invented party.
const { A, st, save, APP, shot } = S;
st.phase = '03-step-event';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-steps').waitFor({ timeout: 90000 });
await page.getByTestId('beo-window-event-fields').waitFor({ timeout: 60000 });
await S.sleep(2000);
const r = { at: new Date().toISOString() };
r.kicker = (await page.getByTestId('beo-steps-kicker').innerText()).trim();
r.title = (await page.getByTestId('beo-steps-title').innerText()).trim();
r.endBefore = await page.getByTestId('ew-end').inputValue();
r.startBefore = await page.getByTestId('ew-start').inputValue();
r.panel = await S.openPicker(page, 'ew-end');
S.assert.deepEqual(r.panel.hours, Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')), '24 hours, 00 to 23');
S.assert.deepEqual(r.panel.minutes, Array.from({ length: 12 }, (_, m) => String(m * 5).padStart(2, '0')), 'minutes in 5-minute steps');
S.assert.equal(r.panel.ampm, false, 'no AM or PM');
S.assert.ok(r.panel.clear, 'the end may stay empty: Clear');
await shot(page, 'p01-step-event-end-picker.png', { what: "a new party's Event step at 1440: the End box's picker open inside the record, 24-hour, the end's 17:00 marked, Clear" });
await S.pick(page, 'ew-end', '17', '30');
r.endAfterPick = await page.getByTestId('ew-end').inputValue();
S.assert.equal(r.endAfterPick, '17:30');
r.focusAfter = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName);
const put = page.waitForResponse((x) => x.url().includes(`/api/events/${id}/beo/parts/event`) && x.request().method() === 'PUT', { timeout: 120000 });
await page.getByTestId('beo-steps-next').click();
const res = await put;
r.saveStatus = res.status();
const sent = JSON.parse(res.request().postData() ?? '{}');
r.sentTimes = { start: sent.startTime ?? sent.start ?? null, end: sent.endTime ?? sent.end ?? null, keys: Object.keys(sent) };
S.assert.equal(r.saveStatus, 200, 'Next saved the Event part');
await S.sleep(2500);
r.kickerAfter = (await page.getByTestId('beo-steps-kicker').innerText().catch(() => '')).trim();
r.titleAfter = (await page.getByTestId('beo-steps-title').innerText().catch(() => '')).trim();
r.stored = await S.timesOf(id);
S.assert.equal(r.stored.end, '17:30', 'the Event part holds the picked end');
const fin = await A.call('POST', `/events/${id}/beo/steps/finish`, {});
S.assert.ok([200, 204].includes(fin.status), `steps/finish: ${fin.status}`);
r.finished = (await S.timesOf(id)).stepsDoneAt;
S.assert.ok(r.finished, 'the steps are finished');
st.stepEvent = r; save();
return r;
