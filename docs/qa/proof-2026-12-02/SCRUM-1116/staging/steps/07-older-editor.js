// (f) Today's older BEO editor, one send button: "Send the menu choice link" in its Billing
// section opens the same window; CANCEL. S.olderParty is a party with a chat at a park whose record
// switch is off (the older editor opens as before); with none, the chat party's record and its
// More menu's "Edit in the older BEO form", which opens today's editor over the record. Nothing is
// typed, saved or sent; the editor is closed with Escape.
const { A, st, save, APP, shot, SEND, scrub } = S;
st.phase = '07-older-editor';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
const id = S.olderParty ?? S.chatParty;
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await S.sleep(3000);
const r = { via: null };
if (await page.getByTestId('beo-record').isVisible().catch(() => false)) {
  // Story C's windows replaced Edit; today's editor stays reachable from More until K4.
  r.via = 'the record, More, "Edit in the older BEO form"';
  await page.getByTestId('beo-record-more').click();
  await page.getByTestId('beo-record-more-older-form').click();
} else {
  r.via = 'the older editor at a park with the record off';
}
const billing = page.getByTestId('accordion-billing');
await billing.waitFor({ timeout: 90000 });
await S.sleep(1500);
await billing.click();
const panel = page.getByTestId('panel-deposit-request');
await panel.waitFor({ timeout: 60000 });
for (let i = 0; i < 40; i++) {
  if (await page.getByTestId('button-send-menu-link').isVisible().catch(() => false)) break;
  if (await page.getByTestId('text-deposit-request-unavailable').isVisible().catch(() => false)) break;
  await S.sleep(750);
}
await S.sleep(1000);
const button = page.getByTestId('button-send-menu-link');
r.buttonEnabled = await button.isEnabled().catch(() => null);
r.unavailable = (await page.getByTestId('text-deposit-request-unavailable').innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
S.assert.equal(r.buttonEnabled, true, 'Send the menu choice link is enabled');
const mark = st.requests.length;
const attemptsBefore = st.sendAttempts.length;
await button.scrollIntoViewIfNeeded();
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
const msg = await page.getByTestId('beo-send-window-message').innerText().catch(() => null);
r.message = msg ? scrub(msg).replace(/https?:\/\/\S+/g, '[link]') : null;
r.unread = await text('beo-send-window-unread');
await shot(page, 'p10-older-editor-send-window.png', { what: 'today\'s older editor, Billing, "Send the menu choice link": the same window; To line and names masked' });
await page.getByTestId('beo-send-window-cancel').click();
await win.waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
r.closed = !(await win.isVisible().catch(() => false));
await S.sleep(3000);
const during = st.requests.slice(mark);
r.requestsWhileOpen = during.map((q) => `${q.method} ${q.path} ${q.status ?? ''}`);
r.postsToSendPaths = during.filter((q) => q.method === 'POST' && SEND.test(q.path)).length;
r.nonGetRequests = during.filter((q) => q.method !== 'GET').map((q) => `${q.method} ${q.path}`);
r.safetyNetCaught = st.sendAttempts.length - attemptsBefore;
// Close the editor without saving.
await page.keyboard.press('Escape');
await S.sleep(1500);
const discard = page.getByRole('button', { name: /Discard|Leave without saving|Close without saving/i }).first();
if (await discard.isVisible().catch(() => false)) { r.closeAskedFirst = true; await discard.click(); }
await S.sleep(2000);
st.reads.olderEditor = r; save();
S.assert.equal(r.postsToSendPaths, 0, 'no send request went out');
S.assert.equal(r.safetyNetCaught, 0, 'the safety net caught nothing');
return r;
