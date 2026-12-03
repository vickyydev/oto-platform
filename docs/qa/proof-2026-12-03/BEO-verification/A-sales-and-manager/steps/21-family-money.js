// 4. Family links and Money on the invented party with a linked chat, "ZZ Test Child's 7th Birthday"
// (28 Nov, Central Floresta), READ ONLY: every write of the page is aborted by the harness during
// this step and send paths are aborted always. Each send button opens "Send to the family?" with who
// and what; Cancel each; Send is never pressed. The copy buttons copy (the clipboard read back, never
// written down). Then "Save first?": the Food & Drinks window with a change typed, "Send the menu
// link" in it asks first; Cancel; the window's typing discarded. Before and after: the party's deposit
// state, its menu link and its part versions.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '21-family-money';
const page = A.page;
const party = st.zzBefore.find((p) => p.chat);
S.assert.ok(party, 'the invented party with a chat');
const id = party.id;
const stateOf = async () => {
  const dep = await A.call('GET', `/events/${id}/beo/deposit-request`);
  const sel = await A.call('GET', `/beo/set-menu-selections/${id}`);
  const beo = await A.call('GET', `/events/${id}/beo`);
  const cur = dep.body?.answer?.current ?? null;
  return { deposit: cur ? { id: cur.id, state: cur.state, amount: cur.amountSatang } : null, depositStatus: dep.body?.status ?? null, link: sel.status === 200 && sel.body ? { templateId: sel.body.templateId ?? null, submitted: Boolean(sel.body.isSubmitted), id: sel.body.id ?? null } : null, savedSet: beo.body?.kitchenPlan?.setMenuEnabled ? beo.body.kitchenPlan.setMenuTemplateId : null, versions: beo.body?.partVersions };
};
const r = { at: new Date().toISOString(), party: party.title, date: party.date };
r.before = await stateOf();
r.menuLinkPressWritesNothing = Boolean(r.before.link && (!r.before.savedSet || r.before.link.templateId === r.before.savedSet));
const blocked0 = st.blocked.length;
const writes0 = st.writes.length;
const toMask = (p) => [p.getByTestId('beo-send-window-to'), p.getByTestId('beo-send-window-message').locator('a'), p.getByText(/https?:\/\//)];
S.readOnly = true;
try {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(3000);
  // Family links.
  await page.getByTestId('beo-record-part-family').click();
  await S.sleep(1500);
  r.family = (await page.getByTestId('beo-record-pane-family').innerText()).replace(/\s+/g, ' ').slice(0, 800);
  // The copy buttons.
  r.copies = {};
  await page.getByTestId('beo-record-family-whatsapp').click();
  const cw = page.getByTestId('beo-copy-window');
  await cw.waitFor({ timeout: 30000 });
  await S.sleep(1500);
  r.copyWindow = { nothingSent: (await page.getByTestId('beo-copy-window-nothing-sent').innerText().catch(() => '')).trim(), hasMessage: (await page.getByTestId('beo-copy-window-message').innerText().catch(() => '')).length > 20 };
  await page.evaluate(() => navigator.clipboard.writeText('')).catch(() => {});
  await page.getByTestId('beo-copy-window-copy').click();
  await S.sleep(800);
  r.copies.whatsapp = ((await page.evaluate(() => navigator.clipboard.readText()).catch(() => '')) || '').length;
  await page.getByTestId('beo-copy-window-close').click().catch(async () => page.keyboard.press('Escape'));
  await S.sleep(600);
  for (const [k, tid] of [['portal', 'beo-record-family-portal'], ['rsvp', 'beo-record-family-rsvp-link']]) {
    await page.evaluate(() => navigator.clipboard.writeText('')).catch(() => {});
    await page.getByTestId(tid).click();
    await S.sleep(1500);
    const c = (await page.evaluate(() => navigator.clipboard.readText()).catch(() => '')) || '';
    r.copies[k] = { length: c.length, isLink: /^https?:\/\//.test(c) };
  }
  // Send the menu link -> the window; Cancel.
  r.sendButtons = {};
  if (r.menuLinkPressWritesNothing) {
    await page.getByTestId('beo-record-family-menu-link').click();
    const sw = page.getByTestId('beo-send-window');
    await sw.waitFor({ timeout: 30000 });
    await page.getByTestId('beo-send-window-message').waitFor({ timeout: 30000 }).catch(() => {});
    await S.sleep(1200);
    r.sendButtons.menuLink = { title: (await page.getByTestId('beo-send-window-title').innerText()).trim(), toShown: await page.getByTestId('beo-send-window-to').first().isVisible().catch(() => false), messageShown: (await page.getByTestId('beo-send-window-message').innerText().catch(() => '')).length > 20, sendButton: await page.getByTestId('beo-send-window-send').isVisible().catch(() => false) };
    await shot(page, 'a23-send-menu-link-window.png', { what: 'Family links: Send the menu link opens "Send to the family?" with who and what; Cancel pressed', masks: toMask(page), hideList: true });
    await page.getByTestId('beo-send-window-cancel').click();
    await S.sleep(800);
    r.sendButtons.menuLink.closed = !(await sw.isVisible().catch(() => false));
  } else r.sendButtons.menuLink = 'not pressed: the press would make a new link first';
  // Money: Ask for the deposit by link -> amount -> the window; Cancel. Resend when a link stands.
  await page.getByTestId('beo-record-part-money').click();
  await S.sleep(1500);
  r.money = (await page.getByTestId('beo-record-pane-money').innerText()).replace(/\s+/g, ' ').slice(0, 900);
  r.moneyTones = await page.getByTestId('beo-record-pane-money').locator('[data-tone]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-tone')}:${e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 40)}`));
  if (await page.getByTestId('beo-record-money-ask').isVisible().catch(() => false)) {
    await page.getByTestId('beo-record-money-ask').click();
    await page.getByTestId('beo-record-money-ask-amount').fill('1000');
    await page.getByTestId('beo-record-money-ask-send').click();
    const sw = page.getByTestId('beo-send-window');
    await sw.waitFor({ timeout: 30000 });
    await S.sleep(2000);
    r.sendButtons.deposit = { title: (await page.getByTestId('beo-send-window-title').innerText()).trim(), toShown: await page.getByTestId('beo-send-window-to').first().isVisible().catch(() => false), marked: (await page.getByTestId('beo-send-window-marked').innerText().catch(() => '')).trim() };
    await shot(page, 'a24-ask-deposit-window.png', { what: 'Money: Ask for the deposit by link, ฿1,000: the window with who, the amount and the message; Cancel pressed', masks: toMask(page), hideList: true });
    await page.getByTestId('beo-send-window-cancel').click();
    await S.sleep(800);
    r.sendButtons.deposit.closed = !(await sw.isVisible().catch(() => false));
  }
  if (await page.getByTestId('beo-record-money-link-resend').isVisible().catch(() => false)) {
    await page.getByTestId('beo-record-money-link-resend').click();
    const sw = page.getByTestId('beo-send-window');
    r.sendButtons.resend = { opened: await sw.waitFor({ timeout: 30000 }).then(() => true).catch(() => false) };
    await S.sleep(1500);
    if (r.sendButtons.resend.opened) {
      r.sendButtons.resend.title = (await page.getByTestId('beo-send-window-title').innerText()).trim();
      await page.getByTestId('beo-send-window-cancel').click();
      await S.sleep(800);
    }
  } else r.sendButtons.resend = 'no Resend shown on this party';
  // "Save first?": the Food & Drinks window with a change typed, then its Send the menu link.
  await page.getByTestId('beo-record-part-food').click();
  await page.getByTestId('beo-record-edit-food').click();
  await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
  await S.sleep(800);
  await page.getByTestId('fw-kitchen-notes').fill('ZZ TEST typed and never saved (invented)');
  if (await page.getByTestId('fw-menu-link').isVisible().catch(() => false)) {
    await page.getByTestId('fw-menu-link').click();
    await S.sleep(1200);
    const q = page.getByTestId('beo-record-question');
    r.saveFirst = { shown: await q.isVisible().catch(() => false) };
    if (r.saveFirst.shown) {
      r.saveFirst.words = (await q.innerText()).replace(/\s+/g, ' ').trim();
      await shot(page, 'a25-save-first.png', { what: 'Food & Drinks window with a change: Send the menu link asks "Save first?"; Cancel pressed', hideList: true });
      await page.getByTestId('beo-record-question-cancel').click().catch(async () => page.keyboard.press('Escape'));
      await S.sleep(600);
    }
  } else r.saveFirst = 'no menu link button in the window';
  await page.getByTestId('beo-window-cancel').click();
  await S.sleep(800);
  if (await page.getByTestId('beo-record-leave-question').isVisible().catch(() => false)) await page.getByTestId('beo-record-leave-discard').click();
  if (await page.getByTestId('beo-window-question').isVisible().catch(() => false)) await page.getByTestId('beo-window-question-yes').click();
  await S.sleep(800);
} finally {
  S.readOnly = false;
}
r.after = await stateOf();
r.unchanged = JSON.stringify(r.before) === JSON.stringify(r.after);
r.blockedDuringStep = st.blocked.slice(blocked0).map((b) => `${b.method} ${b.path} (${b.why})`);
r.writesThatLeft = st.writes.slice(writes0).map((w) => `${w.method} ${w.path} ${w.status}`);
delete r.before.link?.id; delete r.after.link?.id;
st.familyMoney = r; save();
return r;
