// The HR app's Activity Logbook, as a manager opens it: the party's "BEO Part Saved" rows.
// Usage: posted as is; S.logbookShot names the picture (default p4-logbook-after-a-save.png).
const { B, st, save, APP, clearPanel, shot, redact } = S;
const id = st.party.id;
st.mark = 'logbook';
const name = S.logbookShot ?? 'p4-logbook-after-a-save.png';
const api = await B.inPage('GET', `/activity-logs?types=beo_part_saved&search=${encodeURIComponent('ZZ TEST Mila')}&limit=20&offset=0`);
S.assert.equal(api.status, 200, `activity-logs ${api.status}`);
const rows = (api.body.logs ?? []).filter((l) => (l.metadataJson ?? '').includes(id) || JSON.stringify(l.metadataJson ?? {}).includes(id));
const pick = (l) => { let m = l.metadataJson; if (typeof m === 'string') { try { m = JSON.parse(m); } catch { m = {}; } } return { type: l.activityType, createdAt: l.createdAt, summary: l.summaryText ?? l.description ?? null, part: m?.part ?? null, fields: m?.fields ?? null, branchId: l.branchId ?? null }; };
st.logbook = st.logbook ?? [];
st.logbook.push({ shot: name, at: new Date().toISOString(), total: api.body.totalCount, rowsOfParty: rows.map(pick) });
save();
S.assert.ok(rows.length >= 1, 'a BEO Part Saved row of the party');
await clearPanel(B);
await B.page.goto(`${APP}/activity-logbook`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await B.page.getByTestId('text-activity-logbook-title').waitFor({ timeout: 90000 });
await B.page.getByTestId('input-search-activity').fill('ZZ TEST Mila');
await S.sleep(3000);
const first = B.page.locator('[data-testid^="activity-log-"]').first();
await first.waitFor({ timeout: 30000 });
const onScreen = await B.page.locator('[data-testid^="activity-log-"]').allInnerTexts();
st.logbook[st.logbook.length - 1].onScreen = redact(onScreen.slice(0, 6).map((t) => t.replace(/\s+/g, ' ').slice(0, 220)));
save();
await shot(B, name);
return st.logbook[st.logbook.length - 1];
