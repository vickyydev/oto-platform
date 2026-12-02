// The window's one Save, then the record's Programme part as it reads after it, and the list the
// server holds: one row per moment, the words on Guests arrive and on the Cake moment, the Magician
// once with "Outside company" and its two staff.
await S.mustRun();
const { A, st, save, shot, rowSummary, rowLine } = S;
st.phase = '04-save';
const id = st.party.id;
const page = A.page;
const before = st.writes.length;
await page.getByTestId('beo-window-save').click();
await page.getByTestId('beo-window-programme').waitFor({ state: 'detached', timeout: 60000 });
const toast = await page.locator('[role="status"], li[data-state="open"]').filter({ hasText: /Saved/ }).first().innerText().catch(() => null);
await page.getByTestId('beo-record-programme-rows').waitFor({ timeout: 60000 });
await S.sleep(2500);
const saves = st.writes.slice(before).filter((w) => /\/beo\/programme$/.test(w.path));
const p = await A.call('GET', `/events/${id}/beo/programme`);
S.assert.equal(p.status, 200);
S.walkNames(p.body);
const rows = p.body.programme.rows;
const lines = rows.map(rowLine);
st.afterSave = {
  at: new Date().toISOString(), saves, toast: toast ? toast.replace(/\s+/g, ' ').trim() : null,
  rows: rows.map(rowSummary), lines,
  oneRowPerMinute: new Set(rows.filter((r) => r.time).map((r) => r.time)).size === rows.filter((r) => r.time).length,
  magicianRows: rows.filter((r) => /ZZ TEST Magician/.test(r.label)).length,
  birthdayCakeRows: rows.filter((r) => /^Birthday cake$/i.test(r.label)).length,
  partRows: (await page.getByTestId('beo-record-programme-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()),
};
save();
S.assert.equal(saves.length, 1, 'one Save sent');
S.assert.equal(saves[0].status, 200, 'the Save was taken');
S.assert.equal(st.afterSave.magicianRows, 1);
S.assert.equal(st.afterSave.birthdayCakeRows, 0);
S.assert.ok(st.afterSave.oneRowPerMinute, 'one row per minute');
await shot(page, 'p08-record-programme-after-save.png', { what: 'the record\'s Programme part after the Save' });
return st.afterSave;
