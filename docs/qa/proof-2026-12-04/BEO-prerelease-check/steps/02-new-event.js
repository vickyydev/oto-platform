// a. New Event at Robinson Chalong (record now ON, deposits OFF), as a birthday manager meets it:
// the start time asked (empty, no preset kids or adults); whether the form offers any money field;
// Create without a start refused and nothing sent; then "ZZ TEST PRERELEASE party 1" on Wednesday
// 23 December 2026 at 14:00, child "ZZ TEST Nok"; Create opens the new party's steps.
const { A, st, save, raw, APP } = S;
st.phase = '02-new-event';
const page = A.page;
const r = { at: new Date().toISOString() };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('button-create-event').click();
await page.getByTestId('button-create-birthday').click();
const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('button-submit-event') });
await dialog.waitFor({ timeout: 30000 });
const branchSelect = page.getByTestId('select-branch');
r.parkBefore = (await branchSelect.innerText().catch(() => '')).trim();
if (!/Chalong/.test(r.parkBefore)) {
  await branchSelect.click();
  await page.getByRole('option', { name: /Chalong/ }).click();
  await S.sleep(800);
}
r.parkChosen = (await branchSelect.innerText()).trim();
const start = page.getByTestId('input-new-event-start');
r.startAsked = await start.isVisible().catch(() => false);
r.startValue = r.startAsked ? await start.inputValue() : null;
r.children = await page.getByTestId('input-num-children').inputValue().catch(() => null);
r.adults = await page.getByTestId('input-num-adults').inputValue().catch(() => null);
r.moneyFields = {
  totalValue: await dialog.getByTestId('input-total-value').count(),
  prepayment: await dialog.getByTestId('input-prepayment-amount').count(),
  method: await dialog.getByTestId('select-payment-method').count(),
  wordsDeposit: await dialog.getByText(/deposit|prepayment|total value/i).count(),
};
r.posWords = await S.posWords(page, 'New Event dialog (Robinson Chalong)', dialog);
await page.getByTestId('input-event-title').fill('ZZ TEST PRERELEASE party 1');
const writesBefore = st.writes.length;
await page.getByTestId('button-submit-event').click();
await page.getByTestId('text-new-event-start-needed').waitFor({ timeout: 10000 });
r.refusal = (await page.getByTestId('text-new-event-start-needed').innerText()).trim();
await S.sleep(800);
r.sentOnRefusal = st.writes.slice(writesBefore).map((w) => `${w.method} ${w.path} ${w.status}`);
await page.getByTestId('input-event-date').click();
const cal = page.locator('[data-radix-popper-content-wrapper]').last();
await cal.waitFor({ timeout: 10000 });
for (let i = 0; i < 4; i++) { if (/December 2026/.test((await cal.innerText()).replace(/\s+/g, ' '))) break; await cal.getByRole('button', { name: /next/i }).click(); await S.sleep(300); }
await cal.getByRole('gridcell', { name: '23', exact: true }).first().click().catch(async () => { await cal.locator('button:not([disabled])').filter({ hasText: /^23$/ }).first().click(); });
await S.sleep(400);
r.date = (await page.getByTestId('input-event-date').innerText()).trim();
await start.fill('14:00');
await page.getByTestId('input-child-name').fill('ZZ TEST Nok');
r.dialogPic = await raw(page, 'r02-new-event-chalong.png');
const created = page.waitForResponse((x) => new URL(x.url()).pathname === '/api/admin/events' && x.request().method() === 'POST', { timeout: 90000 });
await page.getByTestId('button-submit-event').click();
const resp = await created;
r.createStatus = resp.status();
const body = await resp.json().catch(() => null);
S.assert.equal(r.createStatus, 201, 'the party was made');
st.created.push({ id: body.id, title: body.title, kind: 'party', at: new Date().toISOString(), by: 'New Event' });
st.p1 = { id: body.id, title: body.title, eventDate: body.eventDate };
r.party = { title: body.title, eventDate: body.eventDate, startTime: body.startTime, numChildren: body.numChildren, numAdults: body.numAdults, atChalong: body.branchId === st.chalong.id, moneyKept: body.moneyKept ?? null };
save();
await page.getByTestId('beo-steps').waitFor({ timeout: 90000 });
await page.getByTestId('beo-steps-title').waitFor({ timeout: 60000 });
await S.sleep(2500);
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
r.kicker = await txt('beo-steps-kicker');
r.title = await txt('beo-steps-title');
r.progress = await txt('beo-steps-progress');
r.stepper = (await page.locator('[data-testid^="beo-steps-item-"]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
r.summary = (await page.getByTestId('beo-steps-summary').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600);
r.stepsPosWords = await S.posWords(page, 'Steps, Event step', page.getByTestId('beo-steps'));
r.stepsPic = await raw(page, 'r03-steps-event.png');
st.newEvent = r; save();
return r;
