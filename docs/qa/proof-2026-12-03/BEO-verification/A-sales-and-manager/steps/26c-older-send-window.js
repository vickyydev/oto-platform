// 8c. The older form's send window, READ ONLY (every write aborted; send paths aborted always): the
// park party of 12 Nov whose menu link stands (pressing makes nothing), the record's More, "Edit in the
// older BEO form", Billing, "Send the menu choice link": the same "Send to the family?" window over the
// older editor; Cancel; the editor closed unsaved. To line, message and party name masked.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '26c-older-send-window';
const page = A.page;
const park = st.chatParties.find((p) => !p.zz && p.date === '2026-11-12');
const r = {};
const v0 = (await A.call('GET', `/events/${park.id}/beo`)).body?.partVersions;
const b0 = st.blocked.length; const w0 = st.writes.length;
S.readOnly = true;
try {
  await page.goto(`${APP}/studio/events/list?beo=${park.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(2500);
  await page.getByTestId('beo-record-more').click();
  await page.getByTestId('beo-record-more-older-form').click();
  const billing = page.getByTestId('accordion-billing');
  await billing.waitFor({ timeout: 90000 });
  await S.sleep(1500);
  await billing.click();
  for (let i = 0; i < 40; i++) { if (await page.getByTestId('button-send-menu-link').isVisible().catch(() => false)) break; await S.sleep(750); }
  const button = page.getByTestId('button-send-menu-link');
  r.buttonEnabled = await button.isEnabled().catch(() => null);
  r.depositTyped = await page.locator('input[data-testid="input-deposit-amount"], input[id="depositAmount"]').count();
  await button.scrollIntoViewIfNeeded();
  await button.click();
  const win = page.getByTestId('beo-send-window');
  await win.waitFor({ timeout: 30000 });
  await page.getByTestId('beo-send-window-message').waitFor({ timeout: 30000 }).catch(() => {});
  await S.sleep(1200);
  r.window = { title: (await page.getByTestId('beo-send-window-title').innerText()).trim(), to: await page.getByTestId('beo-send-window-to').first().isVisible().catch(() => false), message: (await page.getByTestId('beo-send-window-message').innerText().catch(() => '')).length };
  await shot(page, 'a42-older-form-send-window.png', { what: 'the older BEO form, Billing, Send the menu choice link: the same "Send to the family?" window; masked; Cancel', masks: [page.getByTestId('beo-send-window-to'), page.getByTestId('beo-send-window-message')] });
  await page.getByTestId('beo-send-window-cancel').click();
  await S.sleep(800);
  r.closed = !(await win.isVisible().catch(() => false));
  await page.keyboard.press('Escape'); await S.sleep(1200);
  if (await page.getByRole('button', { name: /Discard|Leave without saving/i }).first().isVisible().catch(() => false)) await page.getByRole('button', { name: /Discard|Leave without saving/i }).first().click();
} finally { S.readOnly = false; }
r.unchanged = JSON.stringify(v0) === JSON.stringify((await A.call('GET', `/events/${park.id}/beo`)).body?.partVersions);
r.blocked = st.blocked.slice(b0).map((b) => `${b.method} ${b.path} (${b.why})`);
r.writes = st.writes.slice(w0).map((w) => `${w.method} ${w.path} ${w.status}`);
st.olderSend = r; save();
return r;
