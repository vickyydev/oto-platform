// 3g. A second throwaway party: New Event "ZZ TEST VERIFY party B" (Central Floresta, Sat 26 Dec 2026,
// 15:00). Steps open; More: "Open as a record" (and no "Discard this new party", story-parked);
// Rename; Change park opened, Robinson Chalong picked, Cancel (the party stays at Floresta); Archive…
// asks, then archives: the record closes and the party leaves the list; "Show archived events" lists it.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '17-party-b-more';
if (S.sessions.B) { await S.sessions.B.callOrigin(APP, 'POST', '/logout', {}).catch(() => {}); await S.sessions.B.callOrigin(S.LAUNCHER, 'POST', '/auth/sign-out', {}).catch(() => {}); await S.sessions.B.ctx.close().catch(() => {}); delete S.sessions.B; }
const page = A.page;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('button-create-event').click();
await page.getByTestId('button-create-birthday').click();
await page.getByTestId('button-submit-event').waitFor({ timeout: 30000 });
const branchSelect = page.getByTestId('select-branch');
if (await branchSelect.isVisible().catch(() => false)) {
  if (!/Floresta/.test(await branchSelect.innerText())) { await branchSelect.click(); await page.getByRole('option', { name: /Floresta/ }).click(); await S.sleep(500); }
}
await page.getByTestId('input-event-title').fill('ZZ TEST VERIFY party B');
await page.getByTestId('input-event-date').click();
const cal = page.locator('[data-radix-popper-content-wrapper]').last();
await cal.waitFor({ timeout: 10000 });
for (let i = 0; i < 4; i++) { if (/December 2026/.test((await cal.innerText()).replace(/\s+/g, ' '))) break; await cal.getByRole('button', { name: /next/i }).click(); await S.sleep(300); }
await cal.getByRole('gridcell', { name: '26', exact: true }).first().click().catch(async () => { await cal.locator('button:not([disabled])').filter({ hasText: /^26$/ }).first().click(); });
await page.getByTestId('input-new-event-start').fill('15:00');
await page.getByTestId('input-child-name').fill('ZZ TEST Bo');
const created = page.waitForResponse((x) => new URL(x.url()).pathname === '/api/admin/events' && x.request().method() === 'POST', { timeout: 90000 });
await page.getByTestId('button-submit-event').click();
const resp = await created;
const body = await resp.json().catch(() => null);
S.assert.equal(resp.status(), 201);
st.partyB = { id: body.id, title: body.title };
st.created.push({ id: body.id, title: body.title, eventDate: body.eventDate, at: new Date().toISOString(), by: 'New Event' });
save();
await page.getByTestId('beo-steps').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-more').click();
r.stepsMore = await page.locator('[data-testid^="beo-record-more-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')).filter((x) => x !== 'beo-record-more-menu'));
r.discardOffered = (await page.getByText(/Discard this new party/i).count()) > 0;
await page.getByTestId('beo-record-more-open-as-record').click();
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
for (let i = 0; i < 30; i++) { if (!(await page.getByTestId('beo-steps').isVisible().catch(() => false))) break; await S.sleep(500); }
await S.sleep(1500);
r.openedAsRecord = await page.getByTestId('beo-record').isVisible();
// Rename.
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-rename').click();
await page.getByTestId('rw-title').waitFor({ timeout: 30000 });
await page.getByTestId('rw-title').fill('ZZ TEST VERIFY party B renamed');
let before = st.writes.length;
await page.getByTestId('beo-window-save').click();
await S.sleep(3000);
r.renameSent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
r.titleAfter = await txt('beo-record-title');
// Change park, then Cancel.
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-change-park').click();
await page.getByTestId('beo-record-change-park').waitFor({ timeout: 30000 });
r.parkChoices = await page.getByTestId('beo-record-change-park-pick').locator('option').allInnerTexts().catch(async () => (await page.getByTestId('beo-record-change-park').innerText()).split('\n'));
const pick = page.getByTestId('beo-record-change-park-pick');
const opts = await pick.locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent })));
const chalong = opts.find((o) => /Chalong/.test(o.text ?? ''));
if (chalong) await pick.selectOption(chalong.value);
await shot(page, 'a21-change-park-chalong-picked.png', { what: 'Change park: Robinson Chalong picked, before Cancel', hideList: true });
before = st.writes.length;
await page.getByTestId('beo-record-change-park-cancel').click();
await S.sleep(1500);
r.changeParkSent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
r.parkAfter = (await A.call('GET', `/admin/events/${st.partyB.id}`)).body?.branchId === st.floresta.id ? 'Central Floresta' : 'moved';
// Archive.
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-archive').click();
await page.getByTestId('beo-record-question').waitFor({ timeout: 30000 });
r.archiveAsk = (await page.getByTestId('beo-record-question').innerText()).replace(/\s+/g, ' ').trim();
before = st.writes.length;
await page.getByTestId('beo-record-question-archive').click();
await S.sleep(3500);
r.archiveSent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
r.recordClosed = !(await page.getByTestId('beo-record').isVisible().catch(() => false));
const ev = await A.call('GET', `/admin/events/${st.partyB.id}`);
r.archivedAt = Boolean(ev.body?.archivedAt);
const listed = (await A.call('GET', '/admin/events?range=all')).body.some((e) => e.id === st.partyB.id);
r.inDefaultList = listed;
const showArchived = page.getByText(/Show archived events/i).first();
r.showArchivedControl = await showArchived.count();
st.partyBMore = r; save();
return r;
