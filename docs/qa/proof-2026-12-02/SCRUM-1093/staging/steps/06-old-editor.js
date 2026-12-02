// Today's side-sheet editor still opens the party and saves it once, the old way (PUT /beo).
const { A, st, save, APP, clearPanel, shot, redact } = S;
const id = st.party.id;
st.mark = 'old-editor';
const before = await A.inPage('GET', `/events/${id}/beo`);
await clearPanel(A);
const saves = [];
A.page.on('response', (r) => {
  const u = new URL(r.url());
  if (u.pathname === `/api/events/${id}/beo` && r.request().method() === 'PUT') saves.push({ at: new Date().toISOString(), status: r.status() });
});
await A.page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const sheet = A.page.locator('[role="dialog"]').filter({ visible: true }).last();
await sheet.waitFor({ timeout: 90000 });
const saveButton = A.page.getByTestId('button-save-beo');
await saveButton.waitFor({ timeout: 60000 });
await S.sleep(2500);
await shot(A, 'p5a-old-editor-open.png');
const put = A.page.waitForResponse((r) => new URL(r.url()).pathname === `/api/events/${id}/beo` && r.request().method() === 'PUT', { timeout: 120000 });
await saveButton.click();
const res = await put;
await S.sleep(2000);
await shot(A, 'p5b-old-editor-saved.png');
const after = await A.inPage('GET', `/events/${id}/beo`);
const keys = ['event', 'food', 'notes', 'programme'];
st.oldEditor = {
  at: new Date().toISOString(), putStatus: res.status(), saves,
  versionsBefore: before.body.partVersions, versionsAfter: after.body.partVersions,
  movedParts: keys.filter((k) => before.body.partVersions[k] !== after.body.partVersions[k]),
  allergiesNotesAfter: after.body.allergiesNotes ?? null,
};
save();
S.assert.equal(res.status(), 200, 'the editor\'s Save');
await A.page.keyboard.press('Escape');
return redact(st.oldEditor);
