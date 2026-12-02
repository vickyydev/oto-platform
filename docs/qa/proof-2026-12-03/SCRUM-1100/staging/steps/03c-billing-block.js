// (a) continued, read-only: the older form's Billing section photographed at its own deposit block
// (the module's summary card: totals, Deposit Paid read-only and the words), as the element itself.
// Closed with Escape; nothing pressed.
const { st, save, A } = S;
st.phase = '03c-billing-block';
const page = A.page;
await page.goto(`${S.APP}/studio/events/list?beo=${st.depositParty.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-older-form').click();
const sheet = page.getByTestId('beo-record-older-form');
await sheet.waitFor({ timeout: 60000 });
await S.sleep(2500);
const billing = sheet.getByTestId('accordion-billing');
if ((await billing.getAttribute('data-state').catch(() => null)) !== 'open') await billing.click();
const ro = sheet.getByTestId('billing-deposit-read-only');
await ro.waitFor({ timeout: 30000 });
const card = ro.locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
const target = (await card.count()) ? card.first() : ro;
await target.scrollIntoViewIfNeeded();
await S.sleep(1000);
await target.screenshot({ path: `${S.OUT}/p03c-older-form-billing-deposit.png`, animations: 'disabled', mask: S.needles().map((n) => page.getByText(n, { exact: false })), maskColor: '#111827' });
st.images.push({ name: 'p03c-older-form-billing-deposit.png', what: 'the older BEO form, Billing section: Deposit Paid ฿3,000 · 2 Dec 2026 read-only, the words naming Take a deposit' });
const text = (await target.innerText()).replace(/\s+/g, ' ').trim().slice(0, 600);
await page.keyboard.press('Escape');
await S.sleep(1000);
save();
return { text, writes: st.writes.filter((w) => w.step === '03c-billing-block') };
