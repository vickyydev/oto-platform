// After the real move: the allergy party's record (the Allergy cell, Food & Drinks, Notes), its
// stored fields against what was typed, the Activity Logbook's rows, and the old-keys party's
// Day-of view with the tick still there. Read only.
const { shot } = S;
st.phase = '05-after';
const p1 = st.p1.id;
const p2 = st.p2.id;
const before = st.reads.before;
const r = { p1: { data: await dataOf(p1) }, p2: { data: await dataOf(p2) } };
// The note exactly as typed, the Allergy line alone gone; the Day-of note emptied into Allergies.
r.p1.requestsAsTypedLessTheLine = r.p1.data.specialRequests === 'ZZ TEST balloons, blue\nZZ TEST photo at 15:00';
r.p1.allergiesBox = r.p1.data.allergiesNotes;
r.p1.dietaryEmptied = r.p1.data.dietaryNotes === null || r.p1.data.dietaryNotes === '';
r.p1.savedTimeSame = r.p1.data.updatedAt === before.p1.data.updatedAt;
let page = await openRecord(p1);
r.p1.cell = await cellOf(page);
await part(page, 'food');
r.p1.foodLine = await lineOf(page);
await shot(page, 'p04-after-allergy-party-food.png', { what: 'after the move: the Allergy cell red, Food & Drinks\' allergy line, now from the Allergies box' });
await part(page, 'notes');
r.p1.notes = await text(page.getByTestId('beo-record'));
await shot(page, 'p05-after-allergy-party-notes.png', { what: 'after the move: Notes, Requests without the Allergy line, otherwise as typed' });
// The Activity Logbook, filtered to the two invented parties' rows of this job.
const log = await A.call('GET', `/activity-logs?types=beo_data_moved&search=${encodeURIComponent('ZZ TEST SCRUM-1103')}&limit=50`);
const rows = Array.isArray(log.body) ? log.body : log.body?.logs ?? [];
r.logbook = { status: log.status, rows: rows.map((x) => ({ type: x.activityType, summary: x.summaryText, at: x.createdAt, meta: x.metadataJson ?? null })) };
// The old-keys party: the programme read and the Day-of view.
const prog = await A.call('GET', `/events/${p2}/beo/programme`);
r.p2.programme = (prog.body.rows ?? prog.body.programme?.rows ?? []).map((x) => ({ key: x.key, time: x.time, label: x.label, isCompleted: x.isCompleted ?? null }));
page = await openRecord(p2);
await page.getByTestId('beo-record-more').click();
await S.sleep(600);
await page.getByText('Day-of view', { exact: true }).click();
const dayOf = page.getByTestId('beo-record-day-of');
await dayOf.waitFor({ timeout: 30000 });
await S.sleep(3000);
r.p2.dayOf = (await text(dayOf))?.slice(0, 1500);
r.p2.dayOfChecks = await dayOf.locator('[role="checkbox"],input[type="checkbox"]').evaluateAll((els) => els.map((e) => ({ checked: e.getAttribute('aria-checked') ?? String(e.checked), label: (e.closest('[data-testid]')?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) })));
await shot(page, 'p06-after-old-keys-day-of.png', { what: 'after the move: the old-keys party\'s Day-of view, the dessert row still ticked (now under its stable key)' });
await page.keyboard.press('Escape');
st.reads.after = r; save();
return r;
