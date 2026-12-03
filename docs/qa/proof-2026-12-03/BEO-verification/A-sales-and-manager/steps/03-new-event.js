// 2a. Central Floresta (switch on), as the administrator: New Event asks the start time (no preset
// children or adults), refuses Create without one and sends nothing, then makes "ZZ TEST VERIFY
// party A" on Saturday 19 December 2026 at 14:00 and opens its steps.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '03-new-event';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('button-create-event').click();
await page.getByTestId('button-create-birthday').click();
const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('button-submit-event') });
await dialog.waitFor({ timeout: 30000 });
const r = { at: new Date().toISOString() };
const branchSelect = page.getByTestId('select-branch');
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
r.childrenBox = await page.getByTestId('input-num-children').count();
r.adultsBox = await page.getByTestId('input-num-adults').count();
r.depositBox = await dialog.getByText(/deposit/i).count();
r.dialogText = (await dialog.innerText()).replace(/\s+/g, ' ').slice(0, 900);
await shot(page, 'a03-new-event-floresta.png', { what: 'New Event at Central Floresta: start time asked and empty, no preset kids or adults, no deposit box' });
await page.getByTestId('input-event-title').fill('ZZ TEST VERIFY party A');
const writesBefore = st.writes.length;
await page.getByTestId('button-submit-event').click();
await page.getByTestId('text-new-event-start-needed').waitFor({ timeout: 10000 });
r.refusal = (await page.getByTestId('text-new-event-start-needed').innerText()).trim();
await S.sleep(800);
r.sentOnRefusal = st.writes.slice(writesBefore).map((w) => `${w.method} ${w.path} ${w.status}`);
await page.getByTestId('input-event-date').click();
const cal = page.locator('[data-radix-popper-content-wrapper]').last();
await cal.waitFor({ timeout: 10000 });
for (let i = 0; i < 4; i++) {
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
await start.fill('14:00');
await page.getByTestId('input-child-name').fill('ZZ TEST Lina');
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
r.kicker = (await page.getByTestId('beo-steps-kicker').innerText()).trim();
r.title = (await page.getByTestId('beo-steps-title').innerText()).trim();
r.progress = (await page.getByTestId('beo-steps-progress').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
r.stepper = (await page.locator('[data-testid^="beo-steps-item-"]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
st.newEvent = r; save();
return r;
