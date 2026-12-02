// The Day-of view, opened from the record's More: its timeline reads the same rows as the record.
// Then, as a host on the day: Add Step, a step typed and Enter pressed, then a click elsewhere (the
// blur that stored a second row before SCRUM-1092): one stored row. Then the tick of the joined row
// "Food and drinks" at 14:45: each of its two stored parts ticked once.
await S.mustRun();
const { A, st, save, shot, rowSummary } = S;
st.phase = '05-day-of';
const id = st.party.id;
const page = A.page;
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-day-of').click();
const sheet = page.getByTestId('beo-record-day-of');
await sheet.waitFor({ timeout: 60000 });
await sheet.getByTestId('day-of-programme-row').first().waitFor({ timeout: 60000 });
const heading = sheet.locator('h3', { hasText: /^Timeline$/ }).first();
await heading.scrollIntoViewIfNeeded();
await S.sleep(1500);
const masks = [sheet.getByTestId('text-host-name'), sheet.getByTestId('text-entertainment-host-name'), sheet.getByTestId('link-whatsapp-parent')];
const rowsOf = async () => sheet.getByTestId('day-of-programme-row').evaluateAll((els) => els.map((e) => ({ key: e.getAttribute('data-key'), time: e.getAttribute('data-time'), text: e.innerText.replace(/\s+/g, ' ').trim() })));
st.dayOf = { rows: await rowsOf() };
save();
const section = heading.locator('..');
await shot(page, 'p09-day-of-timeline.png', { locator: section, masks, what: 'the Day-of view\'s timeline: the same rows and words as the record' });

// Add Step: Enter, then a click away. One POST, one stored row.
const stored = async () => (await A.call('GET', `/events/${id}/beo/timeline`)).body.filter((x) => x.label === 'ZZ TEST balloons out');
S.assert.equal((await stored()).length, 0, 'no such row before');
const w0 = st.writes.length;
await sheet.getByTestId('button-add-timeline-step').scrollIntoViewIfNeeded();
await sheet.getByTestId('button-add-timeline-step').click();
const local = sheet.getByTestId('day-of-programme-local').last();
await local.waitFor({ timeout: 10000 });
st.dayOf.newStepTime = (await local.locator('[data-testid^="input-timeline-time-new-"]').innerText()).trim();
await local.locator('[data-testid^="input-timeline-label-new-"]').click();
await local.locator('input[data-testid^="input-timeline-label-new-"]').fill('ZZ TEST balloons out');
await local.locator('input[data-testid^="input-timeline-label-new-"]').press('Enter');
await sheet.locator('h3', { hasText: /^Timeline$/ }).first().click();
await S.sleep(4000);
const posts = st.writes.slice(w0).filter((w) => w.method === 'POST' && /\/beo\/timeline$/.test(w.path));
const rowsNow = await stored();
st.dayOf.addStep = { posts: posts.map((w) => `${w.method} ${w.path} ${w.status}`), storedRows: rowsNow.length, storedRowId: rowsNow[0]?.id ?? null, at: new Date().toISOString() };
save();
S.assert.equal(posts.length, 1, 'one POST');
S.assert.equal(rowsNow.length, 1, 'one stored row');
await S.sleep(1500);
st.dayOf.rowsAfterAdd = await rowsOf(); save();
await shot(page, 'p10-day-of-step-added-once.png', { locator: section, masks, what: 'Add Step, Enter, then a click away: one row "ZZ TEST balloons out"' });

// The joined row's tick: each part not done yet, once.
const p0 = await A.call('GET', `/events/${id}/beo/programme`);
const joined = p0.body.programme.rows.find((r) => (r.keys ?? []).length > 1);
S.assert.ok(joined, 'a joined row');
const idx = st.dayOf.rowsAfterAdd.findIndex((r) => r.key === joined.key);
S.assert.ok(idx >= 0, 'the joined row on the Day-of view');
const w1 = st.writes.length;
await sheet.getByTestId(`button-complete-${idx}`).click();
await S.sleep(4000);
const ticks = st.writes.slice(w1).filter((w) => /\/complete$/.test(w.path));
const p1 = await A.call('GET', `/events/${id}/beo/programme`);
const after = p1.body.programme.rows.find((r) => r.key === joined.key);
st.dayOf.tick = { row: rowSummary(joined), posts: ticks.map((w) => `${w.method} ${w.path} ${w.status}`), after: rowSummary(after), at: new Date().toISOString() };
save();
S.assert.equal(ticks.length, joined.keys.length, 'one tick per part');
S.assert.ok(after.ticks.every((t) => t.isCompleted), 'every part done');
await S.sleep(1500);
await shot(page, 'p11-day-of-joined-row-ticked.png', { locator: section, masks, what: 'the joined row ticked: its two parts done, one press each' });
return st.dayOf;
