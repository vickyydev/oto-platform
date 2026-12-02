// (f) One window at each of two widths: the Event window on an upright tablet (820 × 1180), and
// on a phone (390 × 844) the Notes sheet ("Edit the notes"; a phone opens only the allergy, the
// kitchen notes and the notes, D3). Each is opened and closed with nothing changed.
const { A, st, save, APP, shot } = S;
st.phase = '08-f-widths';
const id = st.party.id;
const page = A.page;
const out = {};
// 820: the Event window.
await page.setViewportSize({ width: 820, height: 1180 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-part-event').click();
await page.getByTestId('beo-record-edit-event').click();
await page.getByTestId('ew-start').waitFor({ timeout: 60000 });
await S.sleep(1200);
const box820 = await page.getByTestId('beo-window-body').evaluate((el) => { const d = el.closest('[role="dialog"]') ?? el; const r = d.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; });
await shot(page, 'p21-event-window-820.png', { what: 'the Event window on an upright tablet, 820 × 1180' });
out.w820 = { window: box820, saveVisible: await page.getByTestId('beo-window-save').isVisible() };
await page.getByTestId('beo-window-cancel').click();
await S.sleep(800);
// 390: the phone's notes sheet.
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2500);
const notesWay = page.getByTestId('beo-record-part-notes').first();
await notesWay.click();
await S.sleep(1000);
const editPhone = page.getByTestId('beo-record-notes-edit-phone').first();
if (await editPhone.isVisible().catch(() => false)) await editPhone.click(); else await page.getByTestId('beo-record-edit-notes').first().click();
await page.getByTestId('nw-requests').waitFor({ timeout: 60000 });
await S.sleep(1200);
const box390 = await page.getByTestId('beo-window-body').evaluate((el) => { const d = el.closest('[role="dialog"]') ?? el; const r = d.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; });
const title390 = (await page.locator('[role="dialog"]').last().locator('h2,h3').first().innerText().catch(() => '')).trim();
await shot(page, 'p22-notes-sheet-390.png', { what: 'a phone, 390 × 844: the notes sheet "Edit the notes"' });
out.w390 = { window: box390, title: title390, saveVisible: await page.getByTestId('beo-window-save').isVisible() };
await page.getByTestId('beo-window-cancel').click();
await S.sleep(800);
await page.setViewportSize({ width: 1440, height: 1000 });
st.f = { at: new Date().toISOString(), ...out };
save();
return st.f;
