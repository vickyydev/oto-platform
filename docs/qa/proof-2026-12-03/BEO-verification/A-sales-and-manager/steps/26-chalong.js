// 8. Robinson Chalong, where the record switch is off. New Event as before (read: start box, presets);
// "ZZ TEST VERIFY Chalong party" dated Sun 20 Dec 2026 (in the future: no slips today); Create: does
// anything of the record or the steps open? The party opened from the list: the older side sheet, not
// the record. In it: the Billing section's deposit (typed or read-only, and why); the programme list;
// AI Fill with the invented chat C01: times in their fields, the outside show; not approved; the side
// sheet closed unsaved.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '26-chalong';
const page = A.page;
const r = { at: new Date().toISOString() };
const view = await A.call('GET', '/beo/record-view');
r.chalongOff = !(view.body.parks ?? []).includes(st.chalong.id);
S.assert.ok(r.chalongOff, 'the switch is off at Robinson Chalong');
await page.setViewportSize({ width: 1440, height: 1000 });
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
r.dialog = {
  startAsked: await page.getByTestId('input-new-event-start').isVisible().catch(() => false),
  children: await page.getByTestId('input-num-children').inputValue().catch(() => null),
  adults: await page.getByTestId('input-num-adults').inputValue().catch(() => null),
  deposit: await page.getByRole('dialog').getByText(/deposit/i).count(),
};
await page.getByTestId('input-event-title').fill('ZZ TEST VERIFY Chalong party');
await page.getByTestId('input-event-date').click();
const cal = page.locator('[data-radix-popper-content-wrapper]').last();
await cal.waitFor({ timeout: 10000 });
for (let i = 0; i < 4; i++) { if (/December 2026/.test((await cal.innerText()).replace(/\s+/g, ' '))) break; await cal.getByRole('button', { name: /next/i }).click(); await S.sleep(300); }
await cal.getByRole('gridcell', { name: '20', exact: true }).first().click().catch(async () => { await cal.locator('button:not([disabled])').filter({ hasText: /^20$/ }).first().click(); });
await S.sleep(500);
r.dialog.date = (await page.getByTestId('input-event-date').innerText()).trim();
await shot(page, 'a39-new-event-chalong.png', { what: 'New Event at Robinson Chalong (switch off), before Create' });
const created = page.waitForResponse((x) => new URL(x.url()).pathname === '/api/admin/events' && x.request().method() === 'POST', { timeout: 90000 });
await page.getByTestId('button-submit-event').click();
const resp = await created;
const body = await resp.json().catch(() => null);
S.assert.equal(resp.status(), 201);
st.partyC = { id: body.id, title: body.title };
st.created.push({ id: body.id, title: body.title, eventDate: body.eventDate, at: new Date().toISOString(), by: 'New Event (Chalong)' });
save();
await S.sleep(3000);
r.made = { date: body.eventDate, start: body.startTime, kids: body.numChildren, adults: body.numAdults };
r.afterCreate = { steps: await page.getByTestId('beo-steps').isVisible().catch(() => false), record: await page.getByTestId('beo-record').isVisible().catch(() => false), url: new URL(page.url()).pathname + new URL(page.url()).search };
// Opened from its link.
await page.goto(`${APP}/studio/events/list?beo=${body.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('accordion-billing').waitFor({ timeout: 90000 });
await S.sleep(2500);
r.opened = { record: await page.getByTestId('beo-record').isVisible().catch(() => false), steps: await page.getByTestId('beo-steps').isVisible().catch(() => false), sideSheet: true };
await page.getByTestId('accordion-billing').click();
await S.sleep(2500);
const billingText = (await page.getByTestId('accordion-billing').locator('..').innerText().catch(() => '')).replace(/\s+/g, ' ');
r.billing = {
  depositInputs: await page.locator('input[id*="deposit" i], input[name*="deposit" i], input[data-testid*="input-deposit" i]').count(),
  readOnly: (await page.getByTestId('billing-deposit-read-only').innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 300),
  atThePos: (await page.getByTestId('text-deposit-at-the-pos').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 300),
  recordButton: await page.getByRole('button', { name: /Record a deposit/i }).count(),
  text: billingText.slice(0, 700),
};
await shot(page, 'a40-chalong-older-form-billing.png', { what: 'Robinson Chalong: the older side sheet\'s Billing, no typed deposit' });
// The programme list in the older form.
const ent = page.getByTestId('accordion-entertainment');
if (await ent.count()) { await ent.click(); await S.sleep(1500); }
r.programme = (await page.getByTestId('accordion-entertainment').locator('..').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 700);
// AI Fill with C01.
const { CHATS } = await import('file:///C:/oto-lanes/beo-verify-a-20261203/docs/qa/proof-2026-12-02/SCRUM-1099/ten-chats/chats.mjs');
await page.getByTestId('button-ai-fill-beo').click();
await page.getByTestId('textarea-ai-fill-beo').fill(CHATS.find((c) => c.id === 'C01').text);
const parse = page.waitForResponse((x) => new URL(x.url()).pathname === '/api/ai/parse-beo' && x.request().method() === 'POST', { timeout: 300000 });
await page.getByTestId('button-ai-parse-beo').click();
const pr = await parse;
const pb = await pr.json().catch(() => null);
await page.getByTestId('button-ai-review-approve').waitFor({ timeout: 90000 });
await S.sleep(2000);
const p = pb?.review?.proposal ?? {};
r.aiFill = { status: pr.status(), shows: (p.entertainment ?? []).map((e) => `${e.name} ${e.time} outside=${e.outsideCompany}`), timeInputs: await page.locator('[role="dialog"] input[type="time"]').evaluateAll((els) => els.map((e) => e.value)) };
await shot(page, 'a41-chalong-ai-fill-review.png', { what: 'Robinson Chalong older form: AI Fill review of invented chat C01, not approved' });
await page.keyboard.press('Escape'); await S.sleep(1200);
if (await page.getByTestId('button-ai-review-approve').isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await S.sleep(1200); }
await page.keyboard.press('Escape'); await S.sleep(1500);
if (await page.getByRole('button', { name: /Discard|Leave without saving/i }).first().isVisible().catch(() => false)) await page.getByRole('button', { name: /Discard|Leave without saving/i }).first().click();
st.chalongRun = r; save();
return r;
