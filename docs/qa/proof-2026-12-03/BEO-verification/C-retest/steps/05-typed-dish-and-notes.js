// Party 1, as a person does it in the record (HR app, administrator, 1440):
//  (a) Food & Drinks window: "Not on the menu? Add it with its price": "ZZ TEST cupcake" at ฿50 on
//      the kids' menu, count 10, one Save (P14 / D10: charged at the POS at the typed price).
//  (b) Notes window: two reminders under "Reminders (not billed)", one line each, and a line in the
//      requests for the team; one Save (A's item 43: the Staff BEO prints them as "Extras on the
//      bill"?). The window's own words under each box are read.
const { st, save, A, APP, raw } = S;
st.phase = '05-typed-dish-and-notes';
const id = st.P1.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await S.sleep(1500);
await page.getByTestId('fw-add-kids').click();
await page.getByTestId('fw-add-kids-search').fill('ZZ TEST cupcake');
await page.getByTestId('fw-add-kids-with-price').click();
await page.getByTestId('fw-add-kids-price').fill('50');
await page.getByTestId('fw-add-kids-typed').click();
await S.sleep(500);
const row = page.getByTestId('fw-kids').locator('[data-testid="fw-dish"][data-list="kids"]').filter({ hasText: /ZZ TEST cupcake/i }).first();
await row.getByTestId('fw-dish-count').fill('10');
await row.getByTestId('fw-dish-count').blur();
await S.sleep(500);
const rowText = (await row.innerText()).replace(/\s+/g, ' ').trim();
const put = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 60000 }).catch(() => null);
await page.getByTestId('beo-window-save').click();
const res = await put;
const foodAnswer = res ? { status: res.status() } : null;
await S.sleep(2500);
// (b) Notes.
await page.getByTestId('beo-record-part-notes').click();
await S.sleep(800);
await page.getByTestId('beo-record-edit-notes').click();
await page.getByTestId('beo-window-notes-fields').waitFor({ timeout: 60000 });
await S.sleep(1000);
const fieldsBefore = (await page.getByTestId('beo-window-notes-fields').innerText()).replace(/\s+/g, ' ').trim();
await page.getByTestId('nw-requests').fill('ZZ TEST balloons on the table by 13:45 (invented)');
await page.getByTestId('nw-reminders').fill('ZZ TEST give the family the goodie bags at the end (invented)\nZZ TEST ask for a review card (invented)');
await S.sleep(500);
await raw(page, 'p1-notes-window.png');
const putN = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/notes`) && r.request().method() === 'PUT', { timeout: 60000 }).catch(() => null);
await page.getByTestId('beo-window-save').click();
const resN = await putN;
const notesAnswer = resN ? { status: resN.status() } : null;
await S.sleep(2500);
const pane = (await page.getByTestId('beo-record-pane-notes').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const beo = await A.call('GET', `/events/${id}/beo`);
const pd = beo.body?.partyDetails ?? beo.body?.event?.partyDetails ?? null;
const out = { rowText, foodAnswer, notesAnswer, fieldsBefore: fieldsBefore.slice(0, 900), pane: pane.slice(0, 900), partyDetailsItems: (pd?.items ?? []).map((i) => ({ type: i.type, label: i.label, price: i.price ?? i.unitPrice ?? null })) };
st.P1.typedAndNotes = out; save();
return out;
