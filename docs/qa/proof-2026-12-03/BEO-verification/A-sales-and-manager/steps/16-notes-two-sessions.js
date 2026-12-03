// 3f. Notes, and two sessions on one part. A second signed-in session B (the administrator again, in
// its own browser context) opens party A's Notes window and types. Session A opens the Notes window,
// types a note that carries an agreed amount (the B27 status box), and saves. B then saves: refused
// "Changed by ... at ...", nothing overwritten, Load the newest offered; B cancels.
const { st, save, APP, shot, appSession } = S;
const A = S.A;
st.phase = '16-notes-two-sessions';
const id = st.party.id;
const r = { at: new Date().toISOString() };
const B = await appSession({ width: 1440, height: 1000 }, { phone: S.need('STAGING_ADMIN_PHONE'), password: S.need('STAGING_ADMIN_PASSWORD') }, 'B');
S.assert.ok(!B.refused, `session B: ${JSON.stringify(B)}`);
S.sessions.B = B;
const open = async (page) => {
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(2500);
  await page.getByTestId('beo-record-part-notes').click();
  await S.sleep(800);
  await page.getByTestId('beo-record-edit-notes').click();
  await page.getByTestId('beo-window-notes-fields').waitFor({ timeout: 60000 });
  await S.sleep(800);
};
await open(B.page);
await B.page.getByTestId('nw-requests').fill('ZZ TEST session B typed this (invented)');
await open(A.page);
const req = A.page.getByTestId('nw-requests');
const now = await req.inputValue();
await req.fill(`${now}\nZZ TEST preordered food agreed ฿7,290 (invented)`);
await req.press('Tab');
await S.sleep(800);
r.amountBox = await A.page.getByTestId('nw-amount').isVisible().catch(() => false);
r.amountWords = r.amountBox ? (await A.page.getByTestId('nw-amount').innerText()).replace(/\s+/g, ' ').trim() : null;
await shot(A.page, 'a19-notes-window-amount.png', { what: 'Notes window: a note with an agreed amount shows the waiting-for-the-owner box', hideList: true });
let before = st.writes.length;
await A.page.getByTestId('beo-window-save').click();
await A.page.getByTestId('beo-window-notes-fields').waitFor({ state: 'detached', timeout: 60000 });
await S.sleep(2000);
r.aSent = st.writes.slice(before).map((w) => `${w.on} ${w.method} ${w.path} ${w.status}`);
before = st.writes.length;
await B.page.getByTestId('beo-window-save').click();
await S.sleep(3000);
r.bSent = st.writes.slice(before).map((w) => `${w.on} ${w.method} ${w.path} ${w.status}`);
r.bBanner = (await B.page.getByTestId('beo-window-banner').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
r.bLoadNewest = await B.page.getByTestId('beo-window-load-newest').isVisible().catch(() => false);
r.bStillOpen = await B.page.getByTestId('beo-window-notes-fields').isVisible().catch(() => false);
r.bKeptTyping = await B.page.getByTestId('nw-requests').inputValue().catch(() => null);
await shot(B.page, 'a20-two-sessions-changed-by.png', { what: 'session B\'s Save refused: "Changed by ... at ...", Load the newest, its typing kept', hideList: true });
await B.page.getByTestId('beo-window-cancel').click();
await S.sleep(800);
if (await B.page.getByTestId('beo-record-leave-question').isVisible().catch(() => false)) await B.page.getByTestId('beo-record-leave-discard').click();
const beo = await A.call('GET', `/events/${id}/beo`);
r.stored = JSON.stringify(beo.body?.notes ?? beo.body?.notesPart ?? beo.body?.requests ?? null).slice(0, 300);
const notesText = (await A.page.getByTestId('beo-record-pane-notes').innerText().catch(() => '')).replace(/\s+/g, ' ');
r.paneHasA = /preordered food agreed/.test(notesText);
r.paneHasB = /session B typed/.test(notesText);
st.twoSessions = r; save();
return r;
