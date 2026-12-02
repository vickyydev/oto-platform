// The party opened once more in today's editor after everything (no Save): it opens as before.
// The events list behind the sheet is hidden with a style, so no other party shows and no
// mask box covers the sheet.
const { A, st, save, APP, shot } = S;
const id = st.party.id;
st.mark = 'editor-reopen';
await A.page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await A.page.locator('[role="dialog"]').filter({ visible: true }).last().waitFor({ timeout: 90000 });
await A.page.getByTestId('button-save-beo').waitFor({ timeout: 60000 });
await A.page.addStyleTag({ content: '[data-testid^="card-event-"]{visibility:hidden !important}' });
await S.sleep(2000);
const after = await A.inPage('GET', `/events/${id}/beo`);
st.reopen = { at: new Date().toISOString(), status: after.status, allergiesNotes: after.body.allergiesNotes ?? null, allergyState: after.body.allergy?.state ?? null, versions: after.body.partVersions };
save();
await shot(A, 'p8-old-editor-reopened.png');
await A.page.keyboard.press('Escape');
return st.reopen;
