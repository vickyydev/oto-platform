// 3d. The bill question, read only, on the earlier proof's invented party "ZZ TEST SCRUM-1100
// deposit" (settled at the POS on 1 Dec). Every write of the page is aborted by the harness during
// this step. Food & Drinks, Edit, Pad Thai added to the kids' menu (a new priced dish), Save: the
// question is asked before anything is sent; answered No; the window cancelled and its typing
// discarded. The party read before and after: unchanged.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '13-bill-question';
const page = A.page;
const target = st.zzBefore.find((p) => p.title === 'ZZ TEST SCRUM-1100 deposit');
S.assert.ok(target, 'the settled ZZ TEST party');
const id = target.id;
const versions = async () => (await A.call('GET', `/events/${id}/beo`)).body?.partVersions;
const r = { at: new Date().toISOString(), party: target.title };
r.versionsBefore = await versions();
S.readOnly = true;
try {
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(2500);
  await page.getByTestId('beo-record-part-food').click();
  await page.getByTestId('beo-record-edit-food').click();
  await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
  await S.sleep(1000);
  r.settledWords = await page.getByTestId('fw-settled').innerText().catch(() => null);
  await page.getByTestId('fw-add-kids').click();
  await page.getByTestId('fw-add-kids-search').fill('Pad Thai');
  const m = page.getByTestId('fw-add-kids-found').getByTestId('fw-add-match').first();
  await m.waitFor({ timeout: 60000 });
  await m.click();
  await S.sleep(600);
  const before = st.writes.length;
  const blockedBefore = st.blocked.length;
  await page.getByTestId('beo-window-save').click();
  await S.sleep(1500);
  const q = page.getByTestId('beo-window-question');
  r.asked = await q.isVisible().catch(() => false);
  r.words = r.asked ? (await q.innerText()).replace(/\s+/g, ' ').trim() : null;
  await shot(page, 'a14-bill-question.png', { what: 'a settled ZZ TEST party: a priced dish added, Save asks the bill question before sending', hideList: true });
  if (r.asked) await page.getByTestId('beo-window-question-no').click();
  await S.sleep(1000);
  r.sentAfterNo = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
  r.blockedAfterNo = st.blocked.slice(blockedBefore).map((b) => `${b.method} ${b.path}`);
  r.windowStillOpen = await page.getByTestId('beo-window-food-fields').isVisible().catch(() => false);
  await page.getByTestId('beo-window-cancel').click();
  await S.sleep(800);
  if (await page.getByTestId('beo-record-leave-question').isVisible().catch(() => false)) await page.getByTestId('beo-record-leave-discard').click();
  if (await page.getByTestId('beo-window-question').isVisible().catch(() => false)) await page.getByTestId('beo-window-question-yes').click();
  await S.sleep(800);
  r.windowClosed = !(await page.getByTestId('beo-window-food-fields').isVisible().catch(() => false));
} finally {
  S.readOnly = false;
}
r.versionsAfter = await versions();
r.unchanged = JSON.stringify(r.versionsBefore) === JSON.stringify(r.versionsAfter);
st.billQuestion = r; save();
return r;
