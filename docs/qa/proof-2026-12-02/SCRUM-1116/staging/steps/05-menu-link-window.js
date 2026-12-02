// (d) A party that HAS a family's chat linked (S.chatParty, chosen from step 01's read), read
// only: Family links, "Send the menu link" opens "Send to the family?" with the To line and the
// exact message; pictured with the To line, every name and the link masked; CANCEL. Then the
// page's own request log for the time the window was open: GETs only (the preview), no POST to a
// send path, and the safety net caught nothing.
const { A, st, save, APP, shot, SEND, scrub } = S;
st.phase = '05-menu-link-window';
const id = S.chatParty;
S.assert.ok(id, 'S.chatParty is set');
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('beo-record-part-family').click();
await S.sleep(2000);
const button = page.getByTestId('beo-record-family-menu-link');
const r = { buttonEnabled: await button.isEnabled().catch(() => null), buttonWords: (await button.innerText().catch(() => null))?.trim() ?? null };
S.assert.equal(r.buttonEnabled, true, 'Send the menu link is enabled on a party with a chat');
const mark = st.requests.length;
const attemptsBefore = st.sendAttempts.length;
await button.click();
const win = page.getByTestId('beo-send-window');
await win.waitFor({ timeout: 30000 });
for (let i = 0; i < 60; i++) {
  if (await page.getByTestId('beo-send-window-message').isVisible().catch(() => false)) break;
  if (await page.getByTestId('beo-send-window-unread').isVisible().catch(() => false)) break;
  await S.sleep(500);
}
await S.sleep(800);
const text = async (tid) => (await page.getByTestId(tid).first().innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
const to = await text('beo-send-window-to');
r.title = await text('beo-send-window-title');
r.toShape = to ? scrub(to).replace(/\d/g, '#') : null;
r.message = await page.getByTestId('beo-send-window-message').innerText().catch(() => null);
r.message = r.message ? scrub(r.message).replace(/https?:\/\/\S+/g, '[link]') : null;
r.unread = await text('beo-send-window-unread');
r.sendEnabled = await page.getByTestId('beo-send-window-send').isEnabled().catch(() => null);
r.windowWords = scrub((await text('beo-send-window')) ?? '').replace(/https?:\/\/\S+/g, '[link]').replace(/\d{4}\b/g, '####').slice(0, 900);
await shot(page, 'p07-send-menu-link-window.png', { what: '"Send the menu link" on a party with a chat: the window, To line and names masked' });
await page.getByTestId('beo-send-window-cancel').click();
await win.waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
r.closed = !(await win.isVisible().catch(() => false));
r.focusBack = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
await S.sleep(3000);
const during = st.requests.slice(mark);
r.requestsWhileOpen = during.map((q) => `${q.method} ${q.path} ${q.status ?? ''}`);
r.postsToSendPaths = during.filter((q) => q.method === 'POST' && SEND.test(q.path)).length;
r.nonGetRequests = during.filter((q) => q.method !== 'GET').map((q) => `${q.method} ${q.path}`);
r.safetyNetCaught = st.sendAttempts.length - attemptsBefore;
st.reads.menuLinkWindow = r; save();
S.assert.equal(r.postsToSendPaths, 0, 'no send request went out');
S.assert.equal(r.safetyNetCaught, 0, 'the safety net caught nothing');
return r;
