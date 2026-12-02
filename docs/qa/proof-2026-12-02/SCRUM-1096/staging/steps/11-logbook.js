// The HR app's Activity Logbook, searched for the party: the Programme saves of this proof, each
// recorded once (the second send of step 3 and the refused Saves wrote no record).
const { A, st, save, APP, clearPanel, shot, redact } = S;
const id = st.party.id;
st.mark = 'logbook';
const api = await A.inPage('GET', `/activity-logs?types=beo_programme_changed&search=${encodeURIComponent('ZZ TEST Mila')}&limit=20&offset=0`);
S.assert.equal(api.status, 200, `activity-logs ${api.status}`);
const since = st.startedAt;
const rows = (api.body.logs ?? []).filter((l) => String(l.metadataJson ?? '').includes(id) && l.createdAt >= since);
const pick = (l) => { let m = l.metadataJson; if (typeof m === 'string') { try { m = JSON.parse(m); } catch { m = {}; } } return { createdAt: l.createdAt, summary: l.summaryText ?? l.description ?? null, part: m?.part ?? null, parts: m?.parts ?? null, fields: m?.fields ?? null, counts: { activitiesAdded: m?.activitiesAdded, activitiesRemoved: m?.activitiesRemoved, wordsSet: m?.wordsSet, wordsCleared: m?.wordsCleared } }; };
st.logbook = { at: new Date().toISOString(), total: api.body.totalCount, rowsOfThisProof: rows.map(pick) };
save();
await clearPanel(A);
await A.page.goto(`${APP}/activity-logbook`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await A.page.getByTestId('text-activity-logbook-title').waitFor({ timeout: 90000 });
await A.page.getByTestId('input-search-activity').fill('ZZ TEST Mila');
await S.sleep(3000);
await A.page.locator('[data-testid^="activity-log-"]').first().waitFor({ timeout: 30000 });
const onScreen = await A.page.locator('[data-testid^="activity-log-"]').allInnerTexts();
st.logbook.onScreen = redact(onScreen.slice(0, 8).map((t) => t.replace(/\s+/g, ' ').slice(0, 220)));
save();
await shot(A, 'p11-logbook.png');
return redact(st.logbook);
