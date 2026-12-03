// SCRUM-1116 ("nothing reaches a family on one click"), on the invented party with a linked chat,
// "ZZ Test Child's 7th Birthday" (28 Nov, Central Floresta), READ ONLY: S.readOnly aborts and LOGS
// every write the page attempts, so a write attempted by a single click shows in the log even though
// it never leaves the browser. Send paths are aborted always. Money: "Ask for the deposit by link",
// ฿1,000, its button: the window "Send to the family?" must open with who and what, and NOTHING may
// be attempted before Send. Send is never pressed: Cancel. Family links: "Send the menu link" the
// same, only where the press makes no new link (the link stands for the saved set menu). Before and
// after: the party's deposit request and part versions.
const { st, save, A, APP, raw } = S;
st.phase = '21-send-windows';
const party = st.zzBefore.find((p) => p.chat && /^ZZ/i.test(p.title));
S.assert.ok(party, 'the invented party with a chat');
const id = party.id;
const stateOf = async () => {
  const dep = await A.call('GET', `/events/${id}/beo/deposit-request`);
  const sel = await A.call('GET', `/beo/set-menu-selections/${id}`);
  const beo = await A.call('GET', `/events/${id}/beo`);
  const cur = dep.body?.answer?.current ?? null;
  return { deposit: cur ? { state: cur.state, amount: cur.amountSatang } : null, link: sel.status === 200 && sel.body ? { templateId: sel.body.templateId ?? null, submitted: Boolean(sel.body.isSubmitted) } : null, savedSet: beo.body?.kitchenPlan?.setMenuEnabled ? beo.body.kitchenPlan.setMenuTemplateId : null, versions: beo.body?.partVersions };
};
const out = { party: party.title, date: party.date };
out.before = await stateOf();
const linkStands = Boolean(out.before.link && (!out.before.savedSet || out.before.link.templateId === out.before.savedSet));
const page = A.page;
const toMask = (p) => [p.getByTestId('beo-send-window-to'), p.getByTestId('beo-send-window-message').locator('a'), p.getByText(/https?:\/\//)];
const attempts = () => st.blocked.filter((b) => b.step === st.phase).length;
const writes = () => st.writes.filter((w) => w.step === st.phase).length;
S.readOnly = true;
try {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(3000);
  const base = { attempts: attempts(), writes: writes() };
  out.base = base;
  // Money: Ask for the deposit by link.
  await page.getByTestId('beo-record-part-money').click();
  await S.sleep(1500);
  out.askShown = await page.getByTestId('beo-record-money-ask').isVisible().catch(() => false);
  if (out.askShown) {
    await page.getByTestId('beo-record-money-ask').click();
    await page.getByTestId('beo-record-money-ask-amount').fill('1000');
    const before = { attempts: attempts(), writes: writes() };
    await page.getByTestId('beo-record-money-ask-send').click();
    const sw = page.getByTestId('beo-send-window');
    await sw.waitFor({ timeout: 30000 });
    await S.sleep(2500);
    out.deposit = {
      title: (await page.getByTestId('beo-send-window-title').innerText()).trim(),
      toShown: await page.getByTestId('beo-send-window-to').first().isVisible().catch(() => false),
      messageChars: (await page.getByTestId('beo-send-window-message').innerText().catch(() => '')).length,
      amountInWindow: /1,?000/.test(await sw.innerText().catch(() => '')),
      sendButton: await page.getByTestId('beo-send-window-send').isVisible().catch(() => false),
      attemptedOnClick: attempts() - before.attempts,
      writtenOnClick: writes() - before.writes,
    };
    await raw(page, 'zz-ask-deposit-send-window.png', { masks: toMask(page) });
    await page.getByTestId('beo-send-window-cancel').click();
    await S.sleep(800);
    out.deposit.closed = !(await sw.isVisible().catch(() => false));
  }
  // Family links: Send the menu link (only where the press makes no new link).
  await page.getByTestId('beo-record-part-family').click();
  await S.sleep(1500);
  if (linkStands && (await page.getByTestId('beo-record-family-menu-link').isVisible().catch(() => false))) {
    const before = { attempts: attempts(), writes: writes() };
    await page.getByTestId('beo-record-family-menu-link').click();
    const sw = page.getByTestId('beo-send-window');
    await sw.waitFor({ timeout: 30000 });
    await S.sleep(2000);
    out.menuLink = { title: (await page.getByTestId('beo-send-window-title').innerText()).trim(), toShown: await page.getByTestId('beo-send-window-to').first().isVisible().catch(() => false), attemptedOnClick: attempts() - before.attempts, writtenOnClick: writes() - before.writes };
    await raw(page, 'zz-menu-link-send-window.png', { masks: toMask(page) });
    await page.getByTestId('beo-send-window-cancel').click();
    await S.sleep(800);
  } else out.menuLink = linkStands ? 'no Send the menu link button shown' : 'not pressed: the press would make a new link first';
} finally {
  S.readOnly = false;
}
out.after = await stateOf();
out.unchanged = JSON.stringify(out.before) === JSON.stringify(out.after);
out.blockedThisStep = st.blocked.filter((b) => b.step === st.phase);
st.sendWindows = out; save();
return out;
