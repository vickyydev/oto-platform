// OFF (Robinson Chalong, the POS does not take deposits there; the BEO record switch is off there too,
// so the party opens in the older side sheet). On "ZZ TEST SCRUM-1137 off": the Billing section's
// Deposit Paid typed as 2,000 THB with Date Paid 1 Dec 2026, as a manager typed it before SCRUM-1100
// part 2 (the section writes it itself). Then Party Details read back (the Deposit box and its date).
// Every home read. Two raw pictures. The side sheet closed without the form's Save.
const { A, st, save, raw, APP } = S;
st.phase = '05-off-older-form';
const page = A.page;
const id = st.off.id;
const out = { at: new Date().toISOString(), before: await S.homes(id) };
await page.setViewportSize({ width: 1440, height: 1000 });
const writes = [];
const onResp = async (r) => {
  const u = new URL(r.url());
  if (u.pathname === `/api/events/${id}/beo/billing` && r.request().method() === 'PUT') {
    let body = null; try { body = await r.json(); } catch { body = null; }
    writes.push({ status: r.status(), sent: r.request().postDataJSON?.() ?? null, depositSave: body?.depositSave ?? null, answered: body ? { depositPaid: body.depositPaid, depositPaidAmount: body.depositPaidAmount, depositPaidAt: body.depositPaidAt } : null });
  }
};
page.on('response', onResp);
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('accordion-billing').waitFor({ timeout: 90000 });
await S.sleep(3000);
out.opened = { record: await page.getByTestId('beo-record').isVisible().catch(() => false) };
const billing = page.getByTestId('accordion-billing');
if ((await billing.getAttribute('data-state').catch(() => null)) !== 'open') await billing.click();
const typed = page.getByTestId('billing-deposit-typed');
await typed.waitFor({ timeout: 30000 });
await typed.evaluate((el) => el.scrollIntoView({ block: 'center' }));
await S.sleep(800);
out.billingBefore = { text: (await typed.innerText()).replace(/\s+/g, ' ').trim(), amount: await page.getByTestId('input-deposit-amount').inputValue(), atThePos: await page.getByTestId('text-deposit-at-the-pos').count() };
const amount = page.getByTestId('input-deposit-amount');
await amount.click();
await amount.fill('2000');
await amount.press('Tab');
await S.sleep(2500);
await page.getByTestId('datepicker-deposit-paid-at').click();
const cal = page.locator('[data-radix-popper-content-wrapper]').last();
await cal.waitFor({ timeout: 10000 });
for (let i = 0; i < 4; i++) { if (/December 2026/.test((await cal.innerText()).replace(/\s+/g, ' '))) break; await cal.getByRole('button', { name: /previous|next/i }).first().click(); await S.sleep(300); }
out.calendarMonth = (await cal.innerText()).split('\n')[0];
await cal.getByRole('gridcell', { name: '1', exact: true }).first().click().catch(async () => { await cal.locator('button:not([disabled])').filter({ hasText: /^1$/ }).first().click(); });
await S.sleep(3500);
out.billingAfter = { text: (await typed.innerText()).replace(/\s+/g, ' ').trim(), amount: await page.getByTestId('input-deposit-amount').inputValue(), day: (await page.getByTestId('datepicker-deposit-paid-at').innerText()).trim() };
const card = typed.locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
const p1 = await raw(page, 'off-older-form-billing-typed.png', { locator: (await card.count()) ? card.first() : typed });
// Party Details (Event info): the Deposit box and its date, read back.
const info = page.getByTestId('accordion-event-info');
if ((await info.getAttribute('data-state').catch(() => null)) !== 'open') await info.click();
await S.sleep(2000);
const pd = page.getByTestId('input-prepayment').first();
const hasInput = await pd.count();
let tile = null;
if (hasInput) {
  await pd.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await S.sleep(800);
  tile = pd.locator('xpath=ancestor::div[contains(@class,"rounded") or contains(@class,"grid")][1]');
}
out.partyDetails = {
  depositBox: hasInput ? ((await pd.inputValue().catch(() => null)) ?? (await pd.innerText().catch(() => null))) : null,
  depositDay: (await page.getByTestId('datepicker-deposit-date').first().innerText().catch(() => '')).trim(),
  readOnlyText: (await page.getByTestId('text-prepayment').first().innerText().catch(() => '')).trim() || null,
  tile: tile ? (await tile.first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 400) : null,
};
const p2 = await raw(page, 'off-older-form-party-details.png', { locator: tile ? tile.first() : page.getByTestId('accordion-event-info').locator('..') });
out.billingWrites = writes;
out.after = await S.homes(id);
page.off('response', onResp);
await page.keyboard.press('Escape');
await S.sleep(1500);
const discard = page.getByRole('button', { name: /Discard|Leave without saving|Close without saving/i }).first();
out.discardAsked = await discard.isVisible().catch(() => false);
if (out.discardAsked) { await discard.click(); await S.sleep(1000); }
out.afterClose = await S.homes(id);
st.offOlder = { ...out, pics: { billing: p1, partyDetails: p2 } }; save();
return out;
