// ON (Central Floresta, the POS takes deposits there). "ZZ TEST SCRUM-1137 on", read only:
// (a) the record's Money part: no box or button to type a deposit, the words name "Take a deposit";
// (b) the older form over the record (More, "Edit in the older BEO form"): Billing's Deposit Paid
//     read-only with the words, Party Details' deposit read-only; closed with Escape, no Save;
// (c) the Events page's Edit Event: Payment Details read-only with the words; closed with Cancel.
// Three raw pictures, joined into one kept picture.
const { A, st, save, raw, composite, APP } = S;
st.phase = '03-on-screens';
const page = A.page;
const id = st.on.id;
const out = { at: new Date().toISOString() };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('beo-record-part-money').click();
const pane = page.getByTestId('beo-record-pane-money');
await pane.waitFor({ timeout: 30000 });
await S.sleep(4000);
out.money = {
  text: (await pane.innerText()).replace(/\s+/g, ' ').trim().slice(0, 900),
  typedOpen: await page.getByTestId('beo-record-money-typed-open').count(),
  typedBlock: await page.getByTestId('beo-record-money-typed-deposit').count(),
};
const p1 = await raw(page, 'on-record-money.png', { locator: pane });
// (b) the older form over the record.
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-older-form').click();
const sheet = page.getByTestId('beo-record-older-form');
await sheet.waitFor({ timeout: 60000 });
await S.sleep(3000);
const billing = sheet.getByTestId('accordion-billing');
if ((await billing.getAttribute('data-state').catch(() => null)) !== 'open') await billing.click();
const ro = sheet.getByTestId('billing-deposit-read-only');
await ro.waitFor({ timeout: 30000 });
await ro.evaluate((el) => el.scrollIntoView({ block: 'center' }));
await S.sleep(1200);
out.olderForm = {
  billing: (await ro.innerText()).replace(/\s+/g, ' ').trim(),
  typedBilling: await sheet.getByTestId('billing-deposit-typed').count(),
  depositInputs: await sheet.getByTestId('input-deposit-amount').count(),
  atThePos: await sheet.getByTestId('text-deposit-at-the-pos').count(),
};
const card = ro.locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
const p2 = await raw(page, 'on-older-form-billing.png', { locator: (await card.count()) ? card.first() : ro });
await page.keyboard.press('Escape');
await S.sleep(1500);
out.olderFormOpenAfterEscape = await sheet.isVisible().catch(() => false);
// (c) Edit Event on the Events page.
await page.goto(`${APP}/studio/events/kanban`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
await S.sleep(3000);
const item = page.getByTestId(`events-activity-${id}`).first();
out.editFromActivity = await item.isVisible().catch(() => false);
let p3 = null;
if (out.editFromActivity) {
  await item.click();
  const money = page.getByTestId('event-money-read-only');
  await money.waitFor({ timeout: 30000 });
  await money.scrollIntoViewIfNeeded();
  await S.sleep(1500);
  out.editEvent = {
    text: (await money.innerText()).replace(/\s+/g, ' ').trim(),
    typed: await page.getByTestId('event-money-typed').count(),
    totalEditable: await page.getByTestId('input-total-value').isEditable(),
    prepaymentEditable: await page.getByTestId('input-prepayment-amount').isEditable(),
  };
  p3 = await raw(page, 'on-edit-event-money.png', { locator: money });
  await page.getByRole('button', { name: 'Cancel' }).last().click().catch(async () => page.keyboard.press('Escape'));
  await S.sleep(1000);
}
out.writes = st.writes.filter((w) => w.step === '03-on-screens').map((w) => `${w.method} ${w.path} ${w.status}`);
const parts = [
  { caption: "Record, Money part: nothing to type; the deposit is taken at the POS", path: p1 },
  { caption: "Older form, Billing: Deposit Paid read-only, with the words", path: p2 },
];
if (p3) parts.push({ caption: 'Events page, Edit Event: Payment Details read-only, with the words', path: p3 });
out.picture = await composite('p01-on-floresta-nothing-to-type.png', 'ZZ TEST SCRUM-1137 on, Central Floresta (the POS takes deposits here): nothing types the deposit', parts, 'ON: the record, the older form and Edit Event have nothing to type and say where the deposit is taken');
st.onScreens = out; save();
return out;
