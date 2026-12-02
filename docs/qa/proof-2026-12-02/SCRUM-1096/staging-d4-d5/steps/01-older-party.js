// Before the deploy, under the release staging ran until now: an older party at a park where the
// record's switch is off (Robinson Chalong), invented data only (no money, no phone, no message),
// with a step typed by hand on its timeline, "Drinks", at the bar's own minute, ticked on the Day-of
// view. The review of this story found the one list hid such a row with its tick (fixed in
// shared/beoProgramme.ts); after the deploy step 09 reads the same party. Deleted in step 10.
const { A, st, save, APP, shot, inPage, rowSummary } = S;
st.phase = '01-older-party';
const chalong = st.parks.find((p) => /Chalong/.test(p.name));
S.assert.ok(chalong, 'a second park');
const view = await A.call('GET', '/beo/record-view');
S.assert.equal(view.status, 200);
st.recordViewBefore = view.body;
S.assert.ok(!(view.body.parks ?? []).includes(chalong.id), 'the switch is off at Robinson Chalong');
const r = await A.call('POST', '/admin/events', {
  branchId: chalong.id, eventType: 'birthday', title: 'ZZ TEST SCRUM-1096 Chalong older party', childName: 'ZZ TEST Nina', kidTurningAge: 5,
  eventDate: '2026-12-13', startTime: '10:00', endTime: '12:00', numChildren: 8, numAdults: 6,
  locationText: 'ZZ TEST Room', bookingName: 'ZZ TEST Booking', status: 'upcoming',
});
S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 200));
const id = r.body.id;
st.older = { id, title: r.body.title, park: chalong.name, createdAt: new Date().toISOString() };
save();
// Its BEO: the kids' food at 10:45, the bar at 10:30, the family's own cake at 11:30 (no dish, no price).
const beo = await A.call('GET', `/events/${id}/beo`);
S.assert.equal(beo.status, 200, 'the BEO');
const food = await A.call('PUT', `/events/${id}/beo/parts/food`, { version: beo.body.partVersions.food, foodRequired: true, kids: { foodTime: '10:45' }, bar: { serviceTime: '10:30' }, cake: { mode: 'EXTERNAL', time: '11:30', notes: 'ZZ TEST candles' } });
S.assert.equal(food.status, 200, JSON.stringify(food.body).slice(0, 300));
// The step typed by hand at the bar's minute (start 10:00 + 30), as an older party's timeline holds it.
const typed = await A.call('POST', `/events/${id}/beo/timeline`, { label: 'Drinks', offsetFromStartMinutes: 30, assignedToType: 'PARTY_HOST' });
S.assert.equal(typed.status, 201, JSON.stringify(typed.body).slice(0, 300));
const tick = await A.call('POST', `/events/${id}/beo/timeline/${typed.body.id}/complete`);
S.assert.equal(tick.status, 200);
S.assert.equal(tick.body.isCompleted, true, 'ticked');
st.older.typedRowId = typed.body.id;
// What the readers of this release say of it: today's timeline (the Day-of view's reader until this
// story) and the one list as the server part built it before the review's fix.
const built = await A.call('GET', `/events/${id}/beo/timeline/built`);
const prog = await A.call('GET', `/events/${id}/beo/programme`);
const builtSteps = (built.body?.steps ?? built.body?.timeline ?? built.body ?? []);
st.older.before = {
  at: new Date().toISOString(), runtime: await S.runtime(),
  built: Array.isArray(builtSteps) ? builtSteps.map((s) => ({ time: s.time ?? null, label: s.label, isCompleted: s.isCompleted ?? null, sourceKey: s.sourceKey ?? null })) : JSON.stringify(built.body).slice(0, 800),
  programme: prog.body.programme.rows.map(rowSummary),
  typedInOneList: prog.body.programme.rows.some((x) => x.origin === 'typed'),
};
save();
// Today's Day-of view (the party's page, the accordion), as hosts see it before the deploy.
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/core/events/${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('accordion-day-of').waitFor({ timeout: 90000 });
const heading = page.locator('h3', { hasText: /^Timeline$/ }).first();
await heading.waitFor({ timeout: 90000 });
await page.locator('[data-testid^="timeline-item-"]').first().waitFor({ timeout: 60000 });
await heading.scrollIntoViewIfNeeded();
await S.sleep(1500);
const section = heading.locator('..');
st.older.dayOfBefore = (await section.innerText()).replace(/\s+/g, ' ').trim().slice(0, 900);
save();
await shot(page, 'p01-older-party-day-of-before-deploy.png', { locator: section, masks: [page.getByTestId('text-host-name'), page.getByTestId('link-whatsapp-parent')], what: 'before the deploy: the older party\'s Day-of timeline, the typed "Drinks" ticked' });
return st.older;
