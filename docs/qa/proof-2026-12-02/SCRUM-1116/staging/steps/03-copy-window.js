// (c) Family links, "Copy the WhatsApp message": its window with the message in the chosen
// language and "Nothing is sent"; Close. Copy is never pressed (pressing it logs the message, as
// today). On the party with a chat dated 28 Nov (S.copyParty), which already holds its RSVP link, so
// opening the window makes nothing (on the Mila party it would make one). Every name in the message
// and every link is masked; nothing is sent or written.
const { A, st, save, APP, shot, needles } = S;
st.phase = '03-copy-window';
const page = A.page;
const id = S.copyParty;
S.assert.ok(id, 'S.copyParty is set');
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('beo-record-part-family').click();
await S.sleep(1500);
const before = st.requests.length;
const writesBefore = st.blockedWrites.length;
await page.getByTestId('beo-record-family-whatsapp').click();
const win = page.getByTestId('beo-copy-window');
await win.waitFor({ timeout: 30000 });
for (let i = 0; i < 30; i++) {
  if (await page.getByTestId('beo-copy-window-message').isVisible().catch(() => false)) break;
  if (await page.getByTestId('beo-copy-window-problem').isVisible().catch(() => false)) break;
  await S.sleep(500);
}
await S.sleep(800);
// Each name inside the message wrapped so that only the name is masked, not the whole message.
await page.evaluate((names) => {
  const q = document.querySelector('[data-testid="beo-copy-window-message"]');
  if (!q) return;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = names.length ? new RegExp(`(${names.map(esc).join('|')})`, 'gu') : null;
  const walker = document.createTreeWalker(q, NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
  for (const n of nodes) {
    const t = n.nodeValue ?? '';
    if (!re || !re.test(t)) continue;
    re.lastIndex = 0;
    const span = document.createElement('span');
    for (const piece of t.split(re)) {
      if (!piece) continue;
      if (names.includes(piece)) { const m = document.createElement('span'); m.setAttribute('data-proof-mask', 'name'); m.textContent = piece; span.appendChild(m); }
      else span.appendChild(document.createTextNode(piece));
    }
    n.replaceWith(span);
  }
}, needles());
const text = async (tid) => (await page.getByTestId(tid).innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
const r = {
  title: (await win.locator('h2').first().innerText().catch(() => null))?.trim() ?? null,
  nothingSent: await text('beo-copy-window-nothing-sent'),
  language: await page.getByTestId('beo-copy-window-language').inputValue().catch(() => null),
  hasMessage: await page.getByTestId('beo-copy-window-message').isVisible().catch(() => false),
  problem: await text('beo-copy-window-problem'),
  buttons: (await win.locator('button').allInnerTexts()).map((b) => b.trim()).filter(Boolean),
};
await shot(page, 'p04-copy-whatsapp-window.png', { what: 'Copy the WhatsApp message: its window, "Nothing is sent. Copy it and paste it in the family\'s chat."; names and the link masked' });
await page.getByTestId('beo-copy-window-close').click();
await win.waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
r.closed = !(await win.isVisible().catch(() => false));
r.focusBack = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
r.requestsWhileOpen = st.requests.slice(before).map((q) => `${q.method} ${q.path} ${q.status ?? ''}`);
r.writesBlocked = st.blockedWrites.length - writesBefore;
st.reads.copyWindow = r; save();
return r;
