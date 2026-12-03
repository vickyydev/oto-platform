// 4. An invented birthday package at Robinson Chalong, through the app's own package route (no park
// package is touched): "ZZ TEST PRERELEASE package", Chalong only, ฿12,000 weekday / ฿14,000 weekend,
// 10 kids and 10 adults included, extra child ฿600, extra adult ฿300, 3 hours, slips at 11:00, no set
// menu. Then "ZZ TEST PRERELEASE party 2" made with New Event on Sunday 27 December 2026 at 14:00;
// in its Event step the package chosen, end 17:00, 10 kids and 6 adults, a typed room; Next; then
// More -> "Open as a record". What the POS quotes is read.
const { A, st, save, raw, APP } = S;
st.phase = '16-package-party';
const page = A.page;
const r = { at: new Date().toISOString() };
const pkg = await A.call('POST', '/beo/birthday-packages', {
  name: 'ZZ TEST PRERELEASE package', description: 'ZZ TEST invented package for a staging check; archived after', isActive: true, branchId: st.chalong.id,
  basePrice: 12000, pricingMode: 'fixed', kidsIncluded: 10, adultsIncluded: 10, hours: 3, sortOrder: 999,
  priceWeekday: 1200000, priceWeekend: 1400000, extraChildWeekday: 60000, extraChildWeekend: 60000, extraAdultWeekday: 30000, extraAdultWeekend: 30000, slipsTime: '11:00',
});
r.package = { status: pkg.status, id: pkg.body?.id ?? null, said: pkg.status >= 300 ? JSON.stringify(pkg.body).slice(0, 300) : null };
S.assert.equal(pkg.status, 201, r.package.said ?? '');
st.created.push({ id: pkg.body.id, title: pkg.body.name, kind: 'package', at: new Date().toISOString() });
st.pkg = { id: pkg.body.id, name: pkg.body.name };
save();
// New Event, party 2.
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('button-create-event').click();
await page.getByTestId('button-create-birthday').click();
await page.getByTestId('button-submit-event').waitFor({ timeout: 30000 });
const branchSelect = page.getByTestId('select-branch');
if (!/Chalong/.test((await branchSelect.innerText().catch(() => '')))) { await branchSelect.click(); await page.getByRole('option', { name: /Chalong/ }).click(); await S.sleep(800); }
await page.getByTestId('input-event-title').fill('ZZ TEST PRERELEASE party 2');
await page.getByTestId('input-event-date').click();
const cal = page.locator('[data-radix-popper-content-wrapper]').last();
await cal.waitFor({ timeout: 10000 });
for (let i = 0; i < 4; i++) { if (/December 2026/.test((await cal.innerText()).replace(/\s+/g, ' '))) break; await cal.getByRole('button', { name: /next/i }).click(); await S.sleep(300); }
await cal.getByRole('gridcell', { name: '27', exact: true }).first().click().catch(async () => { await cal.locator('button:not([disabled])').filter({ hasText: /^27$/ }).first().click(); });
await S.sleep(400);
await page.getByTestId('input-new-event-start').fill('14:00');
await page.getByTestId('input-child-name').fill('ZZ TEST Fah');
const created = page.waitForResponse((x) => new URL(x.url()).pathname === '/api/admin/events' && x.request().method() === 'POST', { timeout: 90000 });
await page.getByTestId('button-submit-event').click();
const resp = await created;
const body = await resp.json().catch(() => null);
S.assert.equal(resp.status(), 201);
st.created.push({ id: body.id, title: body.title, kind: 'party', at: new Date().toISOString(), by: 'New Event' });
st.p2 = { id: body.id, title: body.title, eventDate: body.eventDate };
save();
await page.getByTestId('beo-window-event-fields').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('ew-turns').fill('7');
await page.getByTestId('ew-end').fill('17:00');
await page.getByTestId('ew-kids').fill('10');
await page.getByTestId('ew-adults').fill('6');
const opts = await page.getByTestId('ew-package').locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent?.trim() })));
const ours = opts.find((o) => o.text === 'ZZ TEST PRERELEASE package');
S.assert.ok(ours, 'the invented package is offered at Chalong');
await page.getByTestId('ew-package').selectOption(ours.value);
await S.sleep(800);
if (await page.getByTestId('ew-package-ask').isVisible().catch(() => false)) await page.getByTestId('ew-package-ask-yes').click();
if (await page.getByTestId('ew-room-text').isVisible().catch(() => false)) await page.getByTestId('ew-room-text').fill('ZZ TEST Party Room D');
await page.getByTestId('ew-booking').fill('ZZ TEST Booking Fah');
await page.getByTestId('ew-booking').press('Tab');
await S.sleep(800);
r.packageWords = (await page.getByTestId('ew-package-words').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
r.guestsHint = (await page.getByTestId('ew-guests-hint').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
r.next = await S.nextAndWait('parts/event');
r.summary = (await page.getByTestId('beo-steps-summary').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600);
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-open-as-record').click();
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
for (let i = 0; i < 40; i++) { if (!(await page.getByTestId('beo-steps').isVisible().catch(() => false))) break; await S.sleep(500); }
await S.sleep(2500);
r.recordOpen = await page.getByTestId('beo-record').isVisible();
r.quote = (await S.homes(body.id)).pos;
st.party2 = r; save();
return r;
