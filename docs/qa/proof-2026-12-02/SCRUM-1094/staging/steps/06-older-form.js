// The review's finding 1 on staging, with no write: Event's Edit opens today's side-sheet editor
// over the record; words are typed into its title box (never saved); the window is made to "come
// back" (the browser's visibilitychange and focus events, which is what the app listens to). The
// typed words stay and the record makes no read of the BEO meanwhile. The sheet is then closed
// without saving: the record reads the BEO afresh, and is live again on the next "come back".
const { A, st, save, APP, shot } = S;
st.phase = '06-older-form';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2500);
const reads = [];
const onReq = (r) => { const u = new URL(r.url()); if (r.method() === 'GET' && u.pathname === `/api/events/${id}/beo`) reads.push({ at: Date.now(), mark: st.mark6 ?? null }); };
page.on('request', onReq);
const comeBack = async () => page.evaluate(() => {
  window.dispatchEvent(new Event('visibilitychange'));
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('focus'));
});
try {
  await page.getByTestId('beo-record-part-event').click();
  await S.sleep(800);
  await page.getByTestId('beo-record-edit-event').click();
  const title = page.getByTestId('input-event-title');
  await title.waitFor({ timeout: 60000 });
  await S.sleep(2000);
  const stored = (await title.innerText()).trim();
  // The title box is a text that turns into a box when pressed; Enter puts the words into the
  // editor's own form (nothing is sent until its Save).
  await title.click();
  const box = page.locator('input[data-testid="input-event-title"]');
  await box.waitFor({ timeout: 30000 });
  const typed = `${stored} ZZ typed, not saved`;
  await box.fill(typed);
  await box.press('Enter');
  await S.sleep(800);
  st.mark6 = 'sheet open, after typing';
  const before = reads.length;
  await comeBack();
  await S.sleep(4000);
  await comeBack();
  await S.sleep(4000);
  const kept = (await page.getByTestId('input-event-title').innerText().catch(() => '')).trim() || await box.inputValue().catch(() => '');
  const readsWhileOpen = reads.length - before;
  await shot(page, 'p08-older-form-typing-kept.png', { what: 'today\'s editor over the record after the window came back twice: the typed title stays' });
  // Close without saving.
  st.mark6 = 'closing the sheet';
  const closeAt = reads.length;
  await page.keyboard.press('Escape');
  await S.sleep(1500);
  const discard = page.getByRole('button', { name: /Discard|Leave without saving|Close without saving/i }).first();
  let asked = false;
  if (await discard.isVisible().catch(() => false)) { asked = true; await discard.click(); }
  await S.sleep(4000);
  const sheetGone = !(await title.isVisible().catch(() => false));
  const readsOnClose = reads.length - closeAt;
  st.mark6 = 'record live again';
  const liveAt = reads.length;
  await comeBack();
  await S.sleep(4000);
  const readsLive = reads.length - liveAt;
  const after = await A.call('GET', `/admin/events/${id}`);
  st.olderForm = { at: new Date().toISOString(), typedKept: kept === typed, readsWhileOpen, closeAskedFirst: asked, sheetGone, readsOnClose, readsLive, titleStoredUnchanged: after.body.title === stored, storedTitle: after.body.title };
  save();
  await shot(page, 'p09-record-after-close.png', { what: 'the record after the sheet was closed without saving' });
  return st.olderForm;
} finally {
  page.off('request', onReq);
}
