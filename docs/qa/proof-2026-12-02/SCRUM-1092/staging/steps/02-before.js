// The party's stored timeline rows before anything is done, and the editor opened on it.
const { call, st, save, page, APP } = S;
const id = st.party.id;
const before = await call('GET', `/events/${id}/beo/timeline`);
S.assert.equal(before.status, 200);
st.before = before.body.map((r) => ({ id: r.id, label: r.label, offset: r.offsetFromStartMinutes, system: !!r.isSystemGenerated }));
save();
st.mark = 'open-editor';
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const sheet = page.locator('[role="dialog"]').filter({ visible: true }).last();
await sheet.waitFor({ timeout: 90000 });
await page.getByTestId('accordion-entertainment').click();
const part = page.getByTestId('part-other-steps');
await part.waitFor({ timeout: 30000 });
await part.scrollIntoViewIfNeeded();
await S.sleep(1500);
const rows = await part.locator('[data-testid^="timeline-item-"]').count();
await S.shot('p0-before-other-steps.png', part);
return { before: st.before, rowsOnScreen: rows };
