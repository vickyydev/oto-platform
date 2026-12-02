// AFTER the release, (a) today's editor, read-only. The counter deposit party's record, More, "Edit
// in the older BEO form": its Event info shows the deposit read-only with the words naming the
// POS's "Take a deposit", and its Billing section shows "Deposit Paid" read-only, with no Deposit
// box and no Date Paid box to type in. Closed with Escape; no Save is pressed.
const { st, save, A } = S;
st.phase = '03-older-form';
const page = A.page;
const dep = st.depositParty;
await page.goto(`${S.APP}/studio/events/list?beo=${dep.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-older-form').click();
const sheet = page.getByTestId('beo-record-older-form');
await sheet.waitFor({ timeout: 60000 });
await S.sleep(3000);
const info = sheet.getByTestId('accordion-event-info');
if ((await info.getAttribute('data-state').catch(() => null)) !== 'open') await info.click().catch(() => {});
await S.sleep(1500);
const atPos = sheet.getByTestId('text-deposit-at-the-pos').first();
await atPos.waitFor({ timeout: 30000 });
await atPos.evaluate((el) => el.scrollIntoView({ block: 'center' }));
await S.sleep(800);
const details = { words: (await atPos.innerText()).trim(), prepayment: (await sheet.getByTestId('text-prepayment').first().innerText().catch(() => '')).trim() };
await S.shot(page, 'p03a-older-form-event-info.png', { what: 'the older BEO form over the record: Event info shows the deposit read-only and names the POS\'s Take a deposit' });
const billing = sheet.getByTestId('accordion-billing');
if ((await billing.getAttribute('data-state').catch(() => null)) !== 'open') await billing.click();
const ro = sheet.getByTestId('billing-deposit-read-only');
await ro.waitFor({ timeout: 30000 });
await ro.evaluate((el) => el.scrollIntoView({ block: 'center' }));
await S.sleep(1200);
const bill = { text: (await ro.innerText()).replace(/\s+/g, ' ').trim(), inputsInside: await ro.locator('input').count() };
await S.shot(page, 'p03b-older-form-billing.png', { what: 'the older BEO form, Billing section: Deposit Paid read-only with the words to take it at the POS' });
const labels = await sheet.locator('label').allInnerTexts();
const out = {
  details, bill,
  depositLabelsWithInputs: await sheet.locator('input[data-testid*="deposit" i], input[data-testid*="prepayment" i], input[id*="deposit" i]').count(),
  datePaidLabel: labels.filter((l) => /Date Paid/i.test(l)).length,
  writesBeforeClose: st.writes.filter((w) => w.step === '03-older-form').length,
};
await page.keyboard.press('Escape');
await S.sleep(1500);
out.sheetOpenAfterEscape = await sheet.isVisible().catch(() => false);
out.writesAfterClose = st.writes.filter((w) => w.step === '03-older-form');
st.olderForm = out; save();
return out;
