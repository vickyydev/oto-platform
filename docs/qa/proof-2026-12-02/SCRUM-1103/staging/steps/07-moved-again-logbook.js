// After the second apply: the allergy party moved again (its fields as after the first move); the
// Activity Logbook's rows of this job for the two invented parties, read and pictured (the page's
// search narrowed to "ZZ TEST SCRUM-1103"). Read only.
const { shot } = S;
st.phase = '07-moved-again-logbook';
const p1 = st.p1.id;
const first = st.reads.after.p1.data;
const now = await dataOf(p1);
const same = (k) => JSON.stringify(now[k]) === JSON.stringify(first[k]);
const r = { movedAgainAsFirst: { allergiesNotes: same('allergiesNotes'), specialRequests: same('specialRequests'), dietaryNotes: same('dietaryNotes'), updatedAt: same('updatedAt') }, now };
const log = await A.call('GET', `/activity-logs?types=beo_data_moved&search=${encodeURIComponent('ZZ TEST SCRUM-1103')}&limit=50`);
const rows = Array.isArray(log.body) ? log.body : log.body?.logs ?? [];
r.logbook = { status: log.status, rows: rows.map((x) => ({ type: x.activityType, summary: x.summaryText, at: x.createdAt, meta: x.metadataJson })) };
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${S.APP}/activity-logbook`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const search = page.getByTestId('input-search-activity');
await search.waitFor({ timeout: 60000 });
await search.fill('ZZ TEST SCRUM-1103');
await S.sleep(3500);
r.page = (await text(page.locator('main').first()))?.slice(0, 2000);
await shot(page, 'p08-activity-logbook.png', { what: 'the Activity Logbook narrowed to the invented parties: "BEO One-time Move" rows (moved, put back, moved again), counts and places only' });
st.reads.movedAgain = r; save();
return r;
