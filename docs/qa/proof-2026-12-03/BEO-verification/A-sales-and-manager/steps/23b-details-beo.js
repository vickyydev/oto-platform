// 5c. Party Details: the "BEO" section (the record read-only, BeoRecordReadOnly) opened; its
// Programme part's rows read against the record's; its edit and money actions counted (none).
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '23b-details-beo';
const page = A.page;
const id = st.party.id;
const r = { at: new Date().toISOString() };
await page.goto(`${APP}/core/events/${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('accordion-beo-record').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('accordion-beo-record').click();
await page.getByTestId('beo-record-details').waitFor({ timeout: 60000 }).catch(() => {});
await S.sleep(3000);
const box = page.getByTestId('beo-record-details');
r.parts = await box.locator('[data-testid^="beo-record-part-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid'))).catch(() => []);
const prog = box.getByTestId('beo-record-part-programme');
if (await prog.count()) { await prog.click(); await S.sleep(1500); }
r.rows = (await box.getByTestId('beo-record-programme-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
r.edits = await box.locator('[data-testid^="beo-record-edit-"]').count();
r.familyPart = await box.getByTestId('beo-record-part-family').count();
r.same = JSON.stringify(r.rows) === JSON.stringify(st.detailsCalendar.record);
await box.scrollIntoViewIfNeeded();
await shot(page, 'a30-party-details-beo.png', { locator: box, what: 'Party Details, the BEO section: the Programme part read-only, the same rows as the record' });
st.detailsBeo = r; save();
return r;
