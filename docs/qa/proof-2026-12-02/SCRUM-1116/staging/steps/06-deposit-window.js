// (e) The same party's Money part, read only. With no open request: "Ask for the deposit by
// link", an amount, Continue: the window with the amount and the message (the payment link a
// marked placeholder, made only on Send); CANCEL. With an open request: its Resend window and its
// Cancel request window, each closed with Cancel / Keep it. Then the deposit state read again: the
// same request (or none) as before, so no request was made and no link exists that did not exist
// before; the request log shows GETs only.
const { A, st, save, shot, SEND, scrub } = S;
st.phase = '06-deposit-window';
const id = S.chatParty;
const page = A.page;
await page.getByTestId('beo-record-part-money').click();
await S.sleep(2500);
const text = async (tid) => (await page.getByTestId(tid).first().innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
const r = { windows: [] };
const mark = st.requests.length;
const attemptsBefore = st.sendAttempts.length;
const win = page.getByTestId('beo-send-window');
const readWindow = async () => {
  await win.waitFor({ timeout: 30000 });
  for (let i = 0; i < 60; i++) {
    if (await page.getByTestId('beo-send-window-message').isVisible().catch(() => false)) break;
    if (await page.getByTestId('beo-send-window-cancel-words').isVisible().catch(() => false)) break;
    if (await page.getByTestId('beo-send-window-unread').isVisible().catch(() => false)) break;
    await S.sleep(500);
  }
  await S.sleep(800);
  const to = await text('beo-send-window-to');
  const msg = await page.getByTestId('beo-send-window-message').innerText().catch(() => null);
  return {
    title: await text('beo-send-window-title'),
    toShape: to ? scrub(to).replace(/\d/g, '#') : null,
    cancelWords: await text('beo-send-window-cancel-words'),
    message: msg ? scrub(msg).replace(/https?:\/\/\S+/g, '[link]') : null,
    marked: await text('beo-send-window-marked'),
    unread: await text('beo-send-window-unread'),
    sendWords: await text('beo-send-window-send'),
    sendEnabled: await page.getByTestId('beo-send-window-send').isEnabled().catch(() => null),
  };
};
const closeWindow = async () => {
  await page.getByTestId('beo-send-window-cancel').click();
  await win.waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  return !(await win.isVisible().catch(() => false));
};
r.linkState = await text('beo-record-money-link-state');
const askButton = page.getByTestId('beo-record-money-ask');
if (await askButton.isVisible().catch(() => false)) {
  await askButton.click();
  await page.getByTestId('beo-record-money-ask-amount').fill('1000');
  await S.sleep(400);
  await shot(page, 'p08-ask-deposit-amount.png', { what: 'Ask for the deposit by link: the amount typed first, then Continue' });
  r.continueWords = await text('beo-record-money-ask-send');
  await page.getByTestId('beo-record-money-ask-send').click();
  const w = await readWindow();
  await shot(page, 'p09-ask-deposit-window.png', { what: 'the deposit request window: the amount, the message, the payment link a marked placeholder; To line masked' });
  w.closed = await closeWindow();
  r.windows.push({ kind: 'ask', ...w });
} else {
  for (const [kind, tid, pic] of [['resend', 'beo-record-money-link-resend', 'p09-resend-window.png'], ['cancel', 'beo-record-money-link-cancel', 'p09b-cancel-request-window.png']]) {
    const b = page.getByTestId(tid);
    if (!(await b.isVisible().catch(() => false))) { r.windows.push({ kind, shown: false }); continue; }
    await b.click();
    const w = await readWindow();
    await shot(page, pic, { what: `the ${kind} window, closed with Cancel / Keep it` });
    w.closed = await closeWindow();
    r.windows.push({ kind, ...w });
  }
}
await S.sleep(3000);
const during = st.requests.slice(mark);
r.requestsWhileOpen = during.map((q) => `${q.method} ${q.path}${q.query ?? ''} ${q.status ?? ''}`);
r.postsToSendPaths = during.filter((q) => q.method === 'POST' && SEND.test(q.path)).length;
r.nonGetRequests = during.filter((q) => q.method !== 'GET').map((q) => `${q.method} ${q.path}`);
r.safetyNetCaught = st.sendAttempts.length - attemptsBefore;
const after = await A.call('GET', `/events/${id}/beo/deposit-request`);
const was = st.before.withChat.find((x) => x.id === id)?.deposit?.current ?? null;
const now = after.body?.answer?.current ?? null;
r.depositBefore = was && { id: was.id, state: was.state, amountSatang: was.amountSatang };
r.depositAfter = now && { id: now.id, state: now.state, amountSatang: now.amountSatang };
r.sameRequest = (was?.id ?? null) === (now?.id ?? null) && (was?.state ?? null) === (now?.state ?? null);
st.reads.depositWindow = r; save();
S.assert.equal(r.postsToSendPaths, 0, 'no send request went out');
S.assert.equal(r.safetyNetCaught, 0, 'the safety net caught nothing');
S.assert.ok(r.sameRequest, 'the deposit state is as it was');
return r;
