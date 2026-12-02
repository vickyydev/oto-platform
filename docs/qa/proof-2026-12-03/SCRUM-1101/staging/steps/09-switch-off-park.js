// New Event at Robinson Chalong, where the record switch is off: exactly as before. No Start time box,
// the preset 14:00, 10 children and 5 adults; Create makes the party, says so in a toast and opens
// nothing. The party is invented (no phone, no money) and deleted in step 10.
const { A, st, save, APP, shot } = S;
st.phase = '09-switch-off-park';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
const r = { at: new Date().toISOString() };
const view = await A.call('GET', '/beo/record-view');
r.chalongOff = !(view.body.parks ?? []).includes(st.chalong.id);
S.assert.ok(r.chalongOff, 'the switch is off at Robinson Chalong');
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('button-create-event').click();
await page.getByTestId('button-create-birthday').click();
await page.getByTestId('button-submit-event').waitFor({ timeout: 30000 });
const branchSelect = page.getByTestId('select-branch');
await branchSelect.click();
await page.getByRole('option', { name: /Chalong/ }).click();
await S.sleep(800);
r.park = (await branchSelect.innerText()).trim();
r.startAsked = await page.getByTestId('input-new-event-start').isVisible().catch(() => false);
r.children = await page.getByTestId('input-num-children').inputValue();
r.adults = await page.getByTestId('input-num-adults').inputValue();
await page.getByTestId('input-event-title').fill('ZZ TEST SCRUM-1101 Chalong as before');
await shot(page, 'p25-new-event-chalong-switch-off-1440.png', { what: 'New Event at Robinson Chalong (switch off): no Start time box, 10 children and 5 adults as before' });
const created = page.waitForResponse((x) => new URL(x.url()).pathname === '/api/admin/events' && x.request().method() === 'POST', { timeout: 90000 });
await page.getByTestId('button-submit-event').click();
const resp = await created;
const body = await resp.json().catch(() => null);
r.createStatus = resp.status();
S.assert.equal(r.createStatus, 201);
st.created.push({ id: body.id, title: body.title, branchId: body.branchId, at: new Date().toISOString(), by: 'New Event (switch off)' });
save();
await S.sleep(3000);
r.made = { startTime: body.startTime, numChildren: body.numChildren, numAdults: body.numAdults, atChalong: body.branchId === st.chalong.id };
r.after = {
  steps: await page.getByTestId('beo-steps').isVisible().catch(() => false),
  record: await page.getByTestId('beo-record').isVisible().catch(() => false),
  sideSheet: await page.getByTestId('button-save-beo').isVisible().catch(() => false),
  toast: (await page.locator('li[data-state="open"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()),
  url: new URL(page.url()).pathname + new URL(page.url()).search,
};
await shot(page, 'p26-chalong-created-nothing-opens-1440.png', { what: 'Create at Robinson Chalong: the toast, nothing opens (as before)', hideList: false });
st.reads.switchOff = r; save();
return r;
