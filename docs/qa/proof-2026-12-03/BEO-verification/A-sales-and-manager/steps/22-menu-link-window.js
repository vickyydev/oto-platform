// 4b. The menu link's send window, READ ONLY (every write aborted, send paths aborted always):
//  (a) on the invented 28 Nov party, whose link was made for another set menu: Send the menu link
//      asks first ("Send a new menu link?"); Cancel;
//  (b) on a park party of 12 Nov whose link stands for its saved set menu (pressing makes nothing):
//      Send the menu link opens "Send to the family?"; Cancel. The To line and the whole message are
//      masked (a real family);
//  (c) on party A (mine): Copy the WhatsApp message, Copy pressed, the clipboard read back (length
//      only). This copy may write the party's message log, so it is done on my own party.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '22-menu-link-window';
const page = A.page;
const zz = st.zzBefore.find((p) => p.chat);
const park = st.chatParties.find((p) => !p.zz && p.date === '2026-11-12');
const r = { at: new Date().toISOString() };
const versions = async (id) => (await A.call('GET', `/events/${id}/beo`)).body?.partVersions;
const linkOf = async (id) => { const s = await A.call('GET', `/beo/set-menu-selections/${id}`); return s.status === 200 && s.body ? `${s.body.templateId}:${s.body.isSubmitted}:${s.body.updatedAt ?? ''}` : null; };
const blocked0 = st.blocked.length;
const writes0 = st.writes.length;
r.before = { zz: { v: await versions(zz.id), link: await linkOf(zz.id) }, park: { v: await versions(park.id), link: await linkOf(park.id) } };
S.readOnly = true;
try {
  await page.goto(`${APP}/studio/events/list?beo=${zz.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(2500);
  await page.getByTestId('beo-record-part-family').click();
  await S.sleep(1000);
  await page.getByTestId('beo-record-family-menu-link').click();
  await S.sleep(2000);
  const q = page.getByTestId('beo-record-question');
  r.zzAsk = { shown: await q.isVisible().catch(() => false) };
  if (r.zzAsk.shown) { r.zzAsk.words = (await q.innerText()).replace(/\s+/g, ' ').trim(); await page.getByTestId('beo-record-question-cancel').click().catch(async () => page.keyboard.press('Escape')); }
  else r.zzAsk.other = (await page.getByTestId('beo-record-pane-family').innerText()).replace(/\s+/g, ' ').slice(-300);
  await S.sleep(800);
  r.zzSendWindowOpened = await page.getByTestId('beo-send-window').isVisible().catch(() => false);
  if (r.zzSendWindowOpened) await page.getByTestId('beo-send-window-cancel').click();
  // (b) the park party.
  await page.goto(`${APP}/studio/events/list?beo=${park.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(2500);
  await page.getByTestId('beo-record-part-family').click();
  await S.sleep(1000);
  await page.getByTestId('beo-record-family-menu-link').click();
  const sw = page.getByTestId('beo-send-window');
  await sw.waitFor({ timeout: 30000 });
  await page.getByTestId('beo-send-window-message').waitFor({ timeout: 30000 }).catch(() => {});
  await S.sleep(1500);
  r.parkWindow = {
    title: (await page.getByTestId('beo-send-window-title').innerText()).trim(),
    reading: (await page.getByTestId('beo-send-window-reading').innerText().catch(() => '')).trim(),
    toShown: await page.getByTestId('beo-send-window-to').first().isVisible().catch(() => false),
    messageLength: (await page.getByTestId('beo-send-window-message').innerText().catch(() => '')).length,
    sendButton: (await page.getByTestId('beo-send-window-send').innerText().catch(() => '')).trim(),
    cancelButton: (await page.getByTestId('beo-send-window-cancel').innerText().catch(() => '')).trim(),
  };
  await shot(page, 'a26-park-party-menu-link-window.png', { what: 'a park party with a standing link: Send the menu link opens "Send to the family?"; who and the message masked (a real family); Cancel pressed', masks: [page.getByTestId('beo-send-window-to'), page.getByTestId('beo-send-window-message'), page.getByTestId('beo-record-title'), page.getByTestId('beo-record-summary')], hideList: true });
  await page.getByTestId('beo-send-window-cancel').click();
  await S.sleep(800);
  r.parkWindow.closed = !(await sw.isVisible().catch(() => false));
} finally {
  S.readOnly = false;
}
r.after = { zz: { v: await versions(zz.id), link: await linkOf(zz.id) }, park: { v: await versions(park.id), link: await linkOf(park.id) } };
r.unchanged = JSON.stringify(r.before) === JSON.stringify(r.after);
r.blocked = st.blocked.slice(blocked0).map((b) => `${b.method} ${b.path} (${b.why})`);
r.writesThatLeft = st.writes.slice(writes0).map((w) => `${w.method} ${w.path} ${w.status}`);
// (c) party A: Copy the WhatsApp message.
await page.goto(`${APP}/studio/events/list?beo=${st.party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('beo-record-part-family').click();
await S.sleep(1000);
await page.evaluate(() => navigator.clipboard.writeText('')).catch(() => {});
const w1 = st.writes.length;
await page.getByTestId('beo-record-family-whatsapp').click();
await page.getByTestId('beo-copy-window').waitFor({ timeout: 30000 });
await S.sleep(1500);
await shot(page, 'a27-copy-whatsapp-window.png', { what: 'party A: Copy the WhatsApp message shows the message and "Nothing is sent" before Copy', hideList: true });
await page.getByTestId('beo-copy-window-copy').click();
await S.sleep(1500);
r.copyA = { clipboardLength: ((await page.evaluate(() => navigator.clipboard.readText()).catch(() => '')) || '').length, writes: st.writes.slice(w1).map((w) => `${w.method} ${w.path} ${w.status}`), problem: (await page.getByTestId('beo-copy-window-problem').innerText().catch(() => '')).trim() };
await page.getByTestId('beo-copy-window-close').click().catch(async () => page.keyboard.press('Escape'));
st.menuLinkWindow = r; save();
return r;
