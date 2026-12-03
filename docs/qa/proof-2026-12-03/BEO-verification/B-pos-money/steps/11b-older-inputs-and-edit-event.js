// Read only. (1) Which input of the older BEO form matched "deposit" (its test id, label, whether it
// takes typing), and which label says "Date Paid" or "Deposit Paid"; closed with Escape, no Save.
// (2) Edit Event (the Events page's dialog, opened from the board's activity item as the earlier
// proof did): Payment Details read-only; closed with Cancel, no Update pressed.
const { st, save, A, APP, raw } = S;
st.phase = '11b-older-inputs-edit-event';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${st.B.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-older-form').click();
const sheet = page.getByTestId('beo-record-older-form');
await sheet.waitFor({ timeout: 60000 });
await S.sleep(3000);
for (const acc of ['accordion-event-info', 'accordion-billing']) { const a = sheet.getByTestId(acc); if ((await a.getAttribute('data-state').catch(() => null)) !== 'open') await a.click().catch(() => {}); await S.sleep(800); }
const inputs = await sheet.locator('input[data-testid*="deposit" i], input[data-testid*="prepayment" i], input[id*="deposit" i]').evaluateAll((els) => els.map((e) => ({ testid: e.getAttribute('data-testid'), id: e.id, type: e.type, disabled: e.disabled, readOnly: e.readOnly, placeholder: e.getAttribute('placeholder'), near: (e.closest('div')?.parentElement?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 200) })));
const labels = (await sheet.locator('label').allInnerTexts()).filter((l) => /Date Paid|Deposit Paid/i.test(l));
await page.keyboard.press('Escape');
await S.sleep(1200);
// Edit Event.
await page.goto(`${APP}/studio/events/kanban`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
await page.getByTestId('input-search-events').fill('ZZ TEST VERIFY party B');
await S.sleep(3000);
const item = page.getByTestId(`events-activity-${st.B.id}`).first();
const found = await item.isVisible().catch(() => false);
let dialog = null;
if (found) {
  await item.click();
  const ro = page.getByTestId('event-money-read-only');
  await ro.waitFor({ timeout: 30000 });
  await ro.scrollIntoViewIfNeeded();
  await S.sleep(800);
  dialog = { text: (await ro.innerText()).replace(/\s+/g, ' ').trim().slice(0, 600), totalEditable: await page.getByTestId('input-total-value').isEditable().catch(() => null), prepaymentEditable: await page.getByTestId('input-prepayment-amount').isEditable().catch(() => null) };
  await raw(page, 'b-edit-event-money.png');
  await page.getByRole('button', { name: 'Cancel' }).last().click().catch(async () => page.keyboard.press('Escape'));
  await S.sleep(1000);
}
st.B.olderInputs = { inputs, labels, editEvent: { found, dialog }, writes: st.writes.filter((w) => w.step === st.phase && w.on?.startsWith('hr-app')).map((w) => `${w.method} ${w.path} ${w.status}`) };
save();
return st.B.olderInputs;
