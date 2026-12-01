// Change the step just stored: its own row changes (PATCH); no second row is posted.
const { call, st, save, page } = S;
const id = st.party.id;
const WORDS = 'ZZ TEST Bubble show 1092';
const EDITED = 'ZZ TEST Bubble show 1092 edited';
const part = page.getByTestId('part-other-steps');
st.mark = 'edit-stored-step';
await part.getByText(WORDS, { exact: true }).first().click();
const box = part.locator('input[data-testid^="input-timeline-label-"]').first();
await box.fill(EDITED);
await box.press('Enter');
await S.sleep(4000);
// a second change, by clicking away (the blur), to the same row
await part.getByText(EDITED, { exact: true }).first().click();
const box2 = part.locator('input[data-testid^="input-timeline-label-"]').first();
await box2.fill(EDITED + ' again');
await page.getByTestId('badge-other-steps').click();
await S.sleep(4000);
const onScreen = await part.locator('[data-testid^="timeline-item-"]').filter({ hasText: WORDS }).count();
const stored = (await call('GET', `/events/${id}/beo/timeline`)).body.filter((r) => r.label?.includes(WORDS)).map((r) => ({ id: r.id, label: r.label, offset: r.offsetFromStartMinutes }));
const reqs = st.timelineRequests.filter((r) => r.mark === 'edit-stored-step');
st.results.push({ step: 'edit-stored-step', rowsOnScreenWithWords: onScreen, stored, posts: reqs.filter((r) => r.method === 'POST').length, patches: reqs.filter((r) => r.method === 'PATCH').length });
st.created = [...new Set([...(st.created ?? []), ...stored.map((r) => r.id)])];
save();
await S.shot('p2-edit-same-row.png', part);
return st.results.at(-1);
