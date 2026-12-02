// New Event at Central Floresta (the record switch on): the dialog asks the start time and holds no
// preset children or adults; Create with no start says the server's words and sends nothing; with an
// invented ZZ TEST title, date and start, Create makes the party and opens its steps on Event.
const { A, st, save, APP, shot } = S;
st.phase = '02-new-event';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('button-create-event').click();
await page.getByTestId('button-create-birthday').click();
const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('button-submit-event') });
await dialog.waitFor({ timeout: 30000 });
// The park: Central Floresta, chosen in the dialog's own Branch picker.
const branchSelect = page.getByTestId('select-branch');
const r = { at: new Date().toISOString() };
if (await branchSelect.isVisible().catch(() => false)) {
  r.parkBefore = (await branchSelect.innerText()).trim();
  if (!/Floresta/.test(r.parkBefore)) {
    await branchSelect.click();
    await page.getByRole('option', { name: /Floresta/ }).click();
    await S.sleep(600);
  }
  r.parkChosen = (await branchSelect.innerText()).trim();
}
const start = page.getByTestId('input-new-event-start');
r.startAsked = await start.isVisible().catch(() => false);
r.startValue = r.startAsked ? await start.inputValue() : null;
r.children = await page.getByTestId('input-num-children').inputValue().catch(() => null);
r.adults = await page.getByTestId('input-num-adults').inputValue().catch(() => null);
await shot(page, 'p01-new-event-floresta-1440.png', { what: 'New Event at Central Floresta: Start time asked, empty; no preset children or adults' });
// Create with a title and date but no start: refused on the page, nothing sent.
await page.getByTestId('input-event-title').fill('ZZ TEST SCRUM-1101 Steps party');
const writesBefore = st.writes.length;
await page.getByTestId('button-submit-event').click();
await page.getByTestId('text-new-event-start-needed').waitFor({ timeout: 10000 });
r.refusal = (await page.getByTestId('text-new-event-start-needed').innerText()).trim();
r.sentOnRefusal = st.writes.slice(writesBefore).map((w) => `${w.method} ${w.path} ${w.status}`);
await shot(page, 'p02-new-event-start-needed-1440.png', { what: 'Create with no start: "A party needs a start time", nothing sent' });
// The date: Saturday 19 December 2026 (invented), through the dialog's own date picker.
await page.getByTestId('input-event-date').click();
const cal = page.locator('[data-radix-popper-content-wrapper]').last();
await cal.waitFor({ timeout: 10000 });
for (let i = 0; i < 3; i++) {
  const caption = (await cal.innerText()).replace(/\s+/g, ' ');
  if (/December 2026/.test(caption)) break;
  await cal.getByRole('button', { name: /next/i }).click();
  await S.sleep(300);
}
await cal.getByRole('gridcell', { name: '19', exact: true }).first().click().catch(async () => {
  await cal.locator('button:not([disabled])').filter({ hasText: /^19$/ }).first().click();
});
await S.sleep(400);
r.date = (await page.getByTestId('input-event-date').innerText()).trim();
await start.fill('15:00');
await page.getByTestId('input-child-name').fill('ZZ TEST Nara');
const created = page.waitForResponse((x) => new URL(x.url()).pathname === '/api/admin/events' && x.request().method() === 'POST', { timeout: 90000 });
await page.getByTestId('button-submit-event').click();
const resp = await created;
r.createStatus = resp.status();
const body = await resp.json().catch(() => null);
S.assert.equal(r.createStatus, 201, 'the party was made');
st.created.push({ id: body.id, title: body.title, branchId: body.branchId, eventDate: body.eventDate, startTime: body.startTime, at: new Date().toISOString(), by: 'New Event' });
st.party = { id: body.id, title: body.title, branchId: body.branchId };
r.party = { id: body.id, title: body.title, eventDate: body.eventDate, startTime: body.startTime, numChildren: body.numChildren, numAdults: body.numAdults, atFloresta: body.branchId === st.floresta.id };
save();
await page.getByTestId('beo-steps').waitFor({ timeout: 90000 });
await page.getByTestId('beo-steps-title').waitFor({ timeout: 60000 });
await S.sleep(2500);
r.url = new URL(page.url()).pathname + new URL(page.url()).search;
r.kicker = (await page.getByTestId('beo-steps-kicker').innerText()).trim();
r.title = (await page.getByTestId('beo-steps-title').innerText()).trim();
r.progress = (await page.getByTestId('beo-steps-progress').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const beo = await A.call('GET', `/events/${body.id}/beo`);
const steps = await A.call('GET', `/events/${body.id}/beo/steps`);
r.beoStepsDoneAt = beo.body?.beoStepsDoneAt ?? 'absent';
r.stepsRoute = steps.body;
st.reads.newEvent = r; save();
await shot(page, 'p03-steps-event-1440.png', { what: 'Create opened the new party\'s steps on Event' });
return r;
