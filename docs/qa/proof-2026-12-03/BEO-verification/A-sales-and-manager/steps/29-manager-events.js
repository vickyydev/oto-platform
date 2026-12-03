// 9c. Events and the BEO for the manager's own branch (the ZZ TEST SCRUM-1133 branch, where the
// record switch is off): New Event as the manager ("ZZ TEST VERIFY manager party", Mon 21 Dec 2026),
// its park choices; Create; the party opened by its link: the older form (the switch is off there);
// the booking name typed, Save; read back. The administrator's party A stays refused (step 28).
const { st, save, APP, shot } = S;
const M = S.M;
st.phase = '29-manager-events';
const page = M.page;
const r = { at: new Date().toISOString() };
const view = await M.call('GET', '/beo/record-view');
r.recordViewForManager = { status: view.status, ownBranchOn: Array.isArray(view.body?.parks) ? view.body.parks.includes(st.parks.find((p) => p.name === 'ZZ TEST SCRUM-1133').id) : null };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('button-create-event').click();
await page.getByTestId('button-create-birthday').click();
await page.getByTestId('button-submit-event').waitFor({ timeout: 30000 });
const branchSelect = page.getByTestId('select-branch');
if (await branchSelect.isVisible().catch(() => false)) {
  await branchSelect.click();
  r.parkChoices = (await page.getByRole('option').allInnerTexts()).map((t) => t.trim());
  await page.getByRole('option', { name: /ZZ TEST SCRUM-1133/ }).click();
  await S.sleep(600);
}
r.startAsked = await page.getByTestId('input-new-event-start').isVisible().catch(() => false);
await page.getByTestId('input-event-title').fill('ZZ TEST VERIFY manager party');
await page.getByTestId('input-event-date').click();
const cal = page.locator('[data-radix-popper-content-wrapper]').last();
await cal.waitFor({ timeout: 10000 });
for (let i = 0; i < 4; i++) { if (/December 2026/.test((await cal.innerText()).replace(/\s+/g, ' '))) break; await cal.getByRole('button', { name: /next/i }).click(); await S.sleep(300); }
await cal.getByRole('gridcell', { name: '21', exact: true }).first().click().catch(async () => { await cal.locator('button:not([disabled])').filter({ hasText: /^21$/ }).first().click(); });
await S.sleep(400);
if (r.startAsked) await page.getByTestId('input-new-event-start').fill('14:00');
const created = page.waitForResponse((x) => new URL(x.url()).pathname === '/api/admin/events' && x.request().method() === 'POST', { timeout: 90000 });
await page.getByTestId('button-submit-event').click();
const resp = await created;
const body = await resp.json().catch(() => null);
r.createStatus = resp.status();
S.assert.equal(resp.status(), 201, JSON.stringify(body).slice(0, 200));
st.partyM = { id: body.id, title: body.title };
st.created.push({ id: body.id, title: body.title, eventDate: body.eventDate, at: new Date().toISOString(), by: 'New Event (the ZZ TEST manager)' });
save();
await S.sleep(3000);
await page.goto(`${APP}/studio/events/list?beo=${body.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await S.sleep(5000);
r.opened = { record: await page.getByTestId('beo-record').isVisible().catch(() => false), steps: await page.getByTestId('beo-steps').isVisible().catch(() => false), older: await page.getByTestId('accordion-billing').isVisible().catch(() => false) };
if (r.opened.older) {
  await page.getByTestId('input-booking-name').fill('ZZ TEST manager booking (invented)').catch(() => {});
  const w0 = st.writes.length;
  await page.getByTestId('button-save-beo').click();
  await S.sleep(4000);
  r.saved = st.writes.slice(w0).map((w) => `${w.method} ${w.path} ${w.status}`);
  await shot(page, 'a48-manager-older-form.png', { what: 'the ZZ TEST manager\'s own party at their branch: the BEO (older form, the switch is off there), saved' });
} else if (r.opened.record || r.opened.steps) {
  await shot(page, 'a48-manager-record.png', { what: 'the ZZ TEST manager\'s own party: the BEO opens', hideList: true });
}
const ev = await M.call('GET', `/admin/events/${body.id}`);
r.readBack = { status: ev.status, booking: ev.body?.bookingName ?? null };
const list = await M.call('GET', '/admin/events?range=all');
r.managerSees = Array.isArray(list.body) ? { count: list.body.length, onlyOwnBranch: list.body.every((e) => e.branchId === st.parks.find((p) => p.name === 'ZZ TEST SCRUM-1133').id) } : list.status;
st.managerEvents = r; save();
return r;
