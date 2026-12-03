// Story step 3, continued (HR app, administrator, read only): after the deposit, the BEO record's
// Deposit and Still to pay cells and Money part beside the POS's figures; the older BEO form (More,
// "Edit in the older BEO form"): Event info's deposit and the Billing section's deposit read-only,
// no box to type one (closed with Escape, no Save); Edit Event (the Events page's dialog): Payment
// Details read-only (closed with Cancel); the Events page's card and month totals.
const { st, save, A, APP, raw } = S;
st.phase = '11-after-deposit-hr';
const out = {};
out.record = await S.recordMoney(st.B, 'b-record-after-deposit.png');
// The older form.
const page = A.page;
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-older-form').click();
const sheet = page.getByTestId('beo-record-older-form');
await sheet.waitFor({ timeout: 60000 });
await S.sleep(3000);
const info = sheet.getByTestId('accordion-event-info');
if ((await info.getAttribute('data-state').catch(() => null)) !== 'open') await info.click().catch(() => {});
await S.sleep(1200);
const atPos = sheet.getByTestId('text-deposit-at-the-pos').first();
const atPosText = (await atPos.innerText().catch(() => '')).trim();
const prepay = (await sheet.getByTestId('text-prepayment').first().innerText().catch(() => '')).trim();
const billing = sheet.getByTestId('accordion-billing');
if ((await billing.getAttribute('data-state').catch(() => null)) !== 'open') await billing.click().catch(() => {});
const ro = sheet.getByTestId('billing-deposit-read-only');
await ro.waitFor({ timeout: 30000 }).catch(() => {});
await ro.evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => {});
await S.sleep(1200);
const bill = { text: (await ro.innerText().catch(() => '')).replace(/\s+/g, ' ').trim(), inputsInside: await ro.locator('input').count().catch(() => null) };
await raw(page, 'b-older-form-billing.png');
const labels = await sheet.locator('label').allInnerTexts();
out.olderForm = { atPosText, prepay, bill, depositInputs: await sheet.locator('input[data-testid*="deposit" i], input[data-testid*="prepayment" i], input[id*="deposit" i]').count(), datePaidLabels: labels.filter((l) => /Date Paid|Deposit Paid/i.test(l)).length };
await page.keyboard.press('Escape');
await S.sleep(1500);
out.olderForm.writes = st.writes.filter((w) => w.step === st.phase && w.on?.startsWith('hr-app')).map((w) => `${w.method} ${w.path} ${w.status}`);
// Edit Event on the Events page (list, the card's edit).
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
await page.getByTestId('select-branch-filter').click();
await page.getByRole('option', { name: /Central Floresta/ }).click();
await page.getByTestId('input-search-events').fill('ZZ TEST VERIFY party B');
await S.sleep(2500);
const card = page.getByTestId(`card-event-${st.B.id}`);
await card.waitFor({ timeout: 60000 });
const editBtn = card.getByRole('button', { name: /edit/i }).first();
let editEvent = null;
if (await editBtn.count()) {
  await editBtn.click();
  const ro2 = page.getByTestId('event-money-read-only');
  await ro2.waitFor({ timeout: 30000 }).catch(() => {});
  editEvent = { readOnly: (await ro2.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 500), amountInputs: await page.locator('[data-testid="input-amount-paid"],[data-testid="input-amount-total"]').count() };
  await ro2.evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => {});
  await raw(page, 'b-edit-event-money.png');
  await page.getByRole('button', { name: 'Cancel' }).first().click().catch(() => page.keyboard.press('Escape'));
} else {
  editEvent = { found: false, cardButtons: await card.getByRole('button').allInnerTexts() };
}
out.editEvent = editEvent;
out.events = await S.eventsMoney(st.B);
st.B.afterDeposit = out;
save();
return out;
