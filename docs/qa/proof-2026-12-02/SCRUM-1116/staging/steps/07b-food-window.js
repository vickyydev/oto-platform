// The send this landing routed through the window after story C's edit windows landed: the Food &
// Drinks window's "Send the menu link" (beside the set menu), on the party with a chat. Nothing is
// typed in the window, its link already stands for the saved set menu, so nothing is saved or made:
// the record's send window opens over it; CANCEL; the Food & Drinks window is closed unsaved.
const { A, st, save, APP, shot, SEND, scrub } = S;
st.phase = '07b-food-window';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${S.chatParty}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('beo-record-part-food').click();
await S.sleep(800);
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food').waitFor({ timeout: 60000 });
await S.sleep(1500);
const button = page.getByTestId('fw-menu-link');
const r = { buttonVisible: await button.isVisible().catch(() => false) };
S.assert.ok(r.buttonVisible, 'the Food & Drinks window offers Send the menu link');
const mark = st.requests.length;
const attemptsBefore = st.sendAttempts.length;
const writesBefore = st.blockedWrites.length;
await button.click();
const win = page.getByTestId('beo-send-window');
await win.waitFor({ timeout: 30000 });
for (let i = 0; i < 60; i++) {
  if (await page.getByTestId('beo-send-window-message').isVisible().catch(() => false)) break;
  if (await page.getByTestId('beo-send-window-unread').isVisible().catch(() => false)) break;
  await S.sleep(500);
}
await S.sleep(800);
const to = (await page.getByTestId('beo-send-window-to').innerText().catch(() => null))?.trim() ?? null;
r.title = (await page.getByTestId('beo-send-window-title').innerText().catch(() => null))?.trim() ?? null;
r.toShape = to ? scrub(to).replace(/\d/g, '#') : null;
r.foodWindowStillOpen = await page.getByTestId('beo-window-food').isVisible().catch(() => false);
await shot(page, 'p11-food-window-send-window.png', { what: 'the Food & Drinks window\'s "Send the menu link": the same send window over it; To line and names masked' });
await page.getByTestId('beo-send-window-cancel').click();
await win.waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
r.closed = !(await win.isVisible().catch(() => false));
r.focusBack = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
await S.sleep(2500);
const during = st.requests.slice(mark);
r.requestsWhileOpen = during.map((q) => `${q.method} ${q.path} ${q.status ?? ''}`);
r.postsToSendPaths = during.filter((q) => q.method === 'POST' && SEND.test(q.path)).length;
r.safetyNetCaught = st.sendAttempts.length - attemptsBefore;
r.writesBlocked = st.blockedWrites.length - writesBefore;
// Close the Food & Drinks window unsaved (nothing typed).
await page.getByTestId('beo-window-close').click().catch(() => {});
await S.sleep(1500);
r.foodWindowClosed = !(await page.getByTestId('beo-window-food').isVisible().catch(() => false));
st.reads.foodWindow = r; save();
S.assert.equal(r.postsToSendPaths, 0, 'no send request went out');
S.assert.equal(r.safetyNetCaught, 0, 'the safety net caught nothing');
return r;
