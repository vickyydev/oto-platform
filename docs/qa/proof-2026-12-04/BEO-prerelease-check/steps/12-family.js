// e. Family links and sending, on party 1 (Robinson Chalong; no inbox chat linked), READ ONLY: every
// write of the page is aborted by the harness during this step, and send paths are aborted always.
// Each send button pressed once: Family links' "Send the menu link", Money's "Ask for the deposit by
// link", the Food & Drinks window's "Send the menu link", and the older form's own send buttons. What
// each does is read: "Send to the family?" with who and what (then Cancel), or words that there is no
// chat. Send is never pressed. Before and after: the party's deposit request, menu link and versions.
const { A, st, save, raw, APP } = S;
st.phase = '12-family';
const page = A.page;
const id = st.p1.id;
const txt = async (loc) => (await loc.innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const stateOf = async () => {
  const dep = await A.call('GET', `/events/${id}/beo/deposit-request`);
  const sel = await A.call('GET', `/beo/set-menu-selections/${id}`);
  const beo = await A.call('GET', `/events/${id}/beo`);
  return { deposit: dep.body?.answer?.current ? { state: dep.body.answer.current.state } : null, depositStatus: dep.status, link: sel.status === 200 && sel.body ? { templateId: sel.body.templateId ?? null } : { status: sel.status }, versions: beo.body?.partVersions, chat: Boolean(beo.body?.inboxConversationId) };
};
const r = { at: new Date().toISOString(), before: await stateOf() };
const blocked0 = st.blocked.length;
const writes0 = st.writes.length;
const what = async () => {
  await S.sleep(1500);
  const win = page.getByTestId('beo-send-window');
  if (await win.isVisible().catch(() => false)) {
    const o = { window: true, title: await txt(page.getByTestId('beo-send-window-title')), to: await page.getByTestId('beo-send-window-to').first().isVisible().catch(() => false), sendButton: await page.getByTestId('beo-send-window-send').isVisible().catch(() => false) };
    await page.getByTestId('beo-send-window-cancel').click().catch(async () => page.keyboard.press('Escape'));
    await S.sleep(600);
    return o;
  }
  const said = [];
  for (const tid of ['beo-record-money-no-chat', 'beo-record-money-link-said', 'beo-record-money-link-refused', 'beo-record-family-said', 'fw-link-said', 'beo-record-toast']) {
    const t = await txt(page.getByTestId(tid).first());
    if (t) said.push(`${tid}: ${t}`);
  }
  const toasts = (await page.locator('li[data-state="open"], [role="status"], [role="alert"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 4);
  return { window: false, said, toasts, question: (await txt(page.getByTestId('beo-record-question'))) || null };
};
S.readOnly = true;
try {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(3000);
  // Family links.
  await page.getByTestId('beo-record-part-family').click();
  await S.sleep(1500);
  r.familyPane = (await txt(page.getByTestId('beo-record-pane-family'))).slice(0, 900);
  r.familyButtons = await page.getByTestId('beo-record-pane-family').locator('button').evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-testid'), text: e.textContent?.trim(), disabled: e.disabled })));
  const menu = page.getByTestId('beo-record-family-menu-link');
  r.familyMenuLink = { shown: await menu.isVisible().catch(() => false), disabled: await menu.isDisabled().catch(() => null) };
  if (r.familyMenuLink.shown && !r.familyMenuLink.disabled) { await menu.click(); r.familyMenuLink.after = await what(); }
  r.familyPic = await raw(page, 'r18-family-links.png');
  // Money: Ask for the deposit by link.
  await page.getByTestId('beo-record-part-money').click();
  await S.sleep(1200);
  const ask = page.getByTestId('beo-record-money-ask');
  r.moneyAsk = { shown: await ask.isVisible().catch(() => false), disabled: await ask.isDisabled().catch(() => null), noChat: (await txt(page.getByTestId('beo-record-money-no-chat'))) || null };
  if (r.moneyAsk.shown && !r.moneyAsk.disabled) {
    await ask.click();
    await S.sleep(600);
    if (await page.getByTestId('beo-record-money-ask-amount').isVisible().catch(() => false)) {
      await page.getByTestId('beo-record-money-ask-amount').fill('1000');
      await page.getByTestId('beo-record-money-ask-send').click();
    }
    r.moneyAsk.after = await what();
  }
  // The Food & Drinks window's Send the menu link (no change typed).
  await page.getByTestId('beo-record-part-food').click();
  await page.getByTestId('beo-record-edit-food').click();
  await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
  await S.sleep(1000);
  const fml = page.getByTestId('fw-menu-link');
  r.windowMenuLink = { shown: await fml.isVisible().catch(() => false) };
  if (r.windowMenuLink.shown) { await fml.click(); r.windowMenuLink.after = await what(); }
  await page.getByTestId('beo-window-cancel').click().catch(() => {});
  await S.sleep(800);
  if (await page.getByTestId('beo-record-leave-question').isVisible().catch(() => false)) await page.getByTestId('beo-record-leave-discard').click();
  // The older form's send buttons.
  await page.getByTestId('beo-record-more').click();
  await page.getByTestId('beo-record-more-older-form').click();
  await page.getByTestId('accordion-billing').waitFor({ timeout: 90000 });
  await S.sleep(2500);
  const sheet = page.getByRole('dialog').last();
  r.olderButtons = await sheet.locator('button').evaluateAll((els) => els.map((e) => e.textContent?.replace(/\s+/g, ' ').trim()).filter((t) => t && /send|request|link|whatsapp|deposit|menu/i.test(t)));
  const billing = page.getByTestId('accordion-billing');
  if ((await billing.getAttribute('data-state').catch(() => null)) !== 'open') await billing.click();
  await S.sleep(1200);
  const req = sheet.getByRole('button', { name: /Request deposit/i }).first();
  r.olderRequestDeposit = { shown: await req.isVisible().catch(() => false), disabled: await req.isDisabled().catch(() => null) };
  if (r.olderRequestDeposit.shown && !r.olderRequestDeposit.disabled) {
    await req.click();
    await S.sleep(1200);
    const amt = page.locator('input[type="number"], input[inputmode="numeric"]').filter({ hasNot: page.getByTestId('input-deposit-amount') }).last();
    r.olderRequestDeposit.after = await what();
    r.olderRequestDeposit.dialog = (await txt(page.getByRole('dialog').last())).slice(0, 500);
  }
  r.olderPic = await raw(page, 'r19-older-form-send.png');
  await page.keyboard.press('Escape');
  await S.sleep(1200);
  for (let i = 0; i < 3; i++) {
    const discard = page.getByRole('button', { name: /Discard|Leave without saving|Close without saving/i }).first();
    if (await discard.isVisible().catch(() => false)) { await discard.click(); await S.sleep(800); }
    if (!(await page.getByTestId('accordion-billing').isVisible().catch(() => false))) break;
    await page.keyboard.press('Escape'); await S.sleep(800);
  }
} finally {
  S.readOnly = false;
}
r.after = await stateOf();
r.unchanged = JSON.stringify(r.before) === JSON.stringify(r.after);
r.blockedDuringStep = st.blocked.slice(blocked0).map((b) => `${b.method} ${b.path} (${b.why})`);
r.writesThatLeft = st.writes.slice(writes0).filter((w) => !/route/.test(w.on)).map((w) => `${w.method} ${w.path} ${w.status}`);
st.family = r; save();
return r;
