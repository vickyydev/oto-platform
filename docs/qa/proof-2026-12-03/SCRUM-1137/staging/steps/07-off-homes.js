// OFF, every home after the Events page's 2,500: the older side sheet read again (Billing's Deposit
// Paid and Party Details' Deposit, read only, closed without Save) and the POS party page at the
// invented till (if the till's park serves Robinson Chalong; the read is recorded either way). Kept
// pictures: the older form at 2,000 (step 05), Edit Event 2,000 then 2,500 (step 06), and every home
// at 2,500.
const { A, st, save, raw, composite, APP } = S;
st.phase = '07-off-homes';
const page = A.page;
const id = st.off.id;
const out = { at: new Date().toISOString(), homes: await S.homes(id) };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('accordion-billing').waitFor({ timeout: 90000 });
await S.sleep(3000);
const billing = page.getByTestId('accordion-billing');
if ((await billing.getAttribute('data-state').catch(() => null)) !== 'open') await billing.click();
const typed = page.getByTestId('billing-deposit-typed');
await typed.waitFor({ timeout: 30000 });
await typed.evaluate((el) => el.scrollIntoView({ block: 'center' }));
await S.sleep(1000);
out.billing = { amount: await page.getByTestId('input-deposit-amount').inputValue(), day: (await page.getByTestId('datepicker-deposit-paid-at').innerText()).trim() };
const card = typed.locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
const pB = await raw(page, 'off-older-form-billing-2500.png', { locator: (await card.count()) ? card.first() : typed });
const info = page.getByTestId('accordion-event-info');
if ((await info.getAttribute('data-state').catch(() => null)) !== 'open') await info.click();
await S.sleep(2000);
const pd = page.getByTestId('input-prepayment').first();
await pd.evaluate((el) => el.scrollIntoView({ block: 'center' }));
await S.sleep(800);
const tile = pd.locator('xpath=ancestor::div[contains(@class,"rounded") or contains(@class,"grid")][1]').first();
out.partyDetails = { depositBox: (await pd.inputValue().catch(() => null)) ?? (await pd.innerText().catch(() => null)), depositDay: (await page.getByTestId('datepicker-deposit-date').first().innerText().catch(() => '')).trim(), tile: (await tile.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 400) };
const pP = await raw(page, 'off-older-form-party-details-2500.png', { locator: tile });
await page.keyboard.press('Escape');
await S.sleep(1500);
const discard = page.getByRole('button', { name: /Discard|Leave without saving|Close without saving/i }).first();
if (await discard.isVisible().catch(() => false)) { await discard.click(); await S.sleep(1000); out.discardAsked = true; }
// The POS party page at the invented till.
let pPos = null;
try {
  const pos = await S.tillParty(id, st.off.eventDate, 'off-2500');
  out.pos = { found: pos.found, days: pos.days, card: pos.cardText.slice(0, 600), station: st.tillStation, readKeys: pos.body ? Object.keys(pos.body).slice(0, 30) : null, readDeposit: pos.body ? (pos.body.depositSatang ?? pos.body.deposit ?? pos.body.party?.deposit ?? null) : null };
  if (pos.found) pPos = await raw(pos.till, 'off-pos-bill-2500.png', { locator: pos.cardBox });
  else pPos = await raw(pos.till, 'off-pos-not-found.png');
} catch (e) {
  out.pos = { error: String(e.message).slice(0, 300), station: st.tillStation ?? null };
}
const b = st.offOlder?.pics ?? {};
const e = st.offEditPics ?? {};
out.pictures = [];
if (b.billing && b.partyDetails) out.pictures.push(await composite('p03-off-chalong-typed-2000-older-form.png', 'ZZ TEST SCRUM-1137 off, Robinson Chalong (the POS does not take deposits here): ฿2,000 typed in the older form', [
  { caption: "Billing: Deposit Paid typed 2,000 and Date Paid 1 Dec 2026", path: b.billing },
  { caption: 'Party Details read back: the Deposit box and its date', path: b.partyDetails },
], 'OFF: a manager types the deposit in the older form, and Party Details reads it back'));
if (e.before && e.after) out.pictures.push(await composite('p04-off-chalong-edit-event-2000-then-2500.png', 'ZZ TEST SCRUM-1137 off: the Events page\'s Edit Event types the deposit as before', [
  { caption: 'Edit Event opened: Prepayment Amount 2,000 (from the BEO)', path: e.before },
  { caption: 'Changed to 2,500, Update, opened again', path: e.after },
], 'OFF: Edit Event reads the BEO\'s 2,000 and types 2,500'));
const parts = [
  { caption: 'Older form, Billing, read again: 2,500', path: pB },
  { caption: 'Party Details, read again: 2,500', path: pP },
];
if (pPos) parts.push({ caption: out.pos?.found ? 'POS party page at the invented till: Deposit paid' : 'POS at the invented till: the party is not on this park\'s list', path: pPos });
out.pictures.push(await composite('p05-off-chalong-every-home-2500.png', 'ZZ TEST SCRUM-1137 off: one deposit, ฿2,500, in every home', parts, 'OFF: after the Events page\'s 2,500, the older form, Party Details and the POS read one figure'));
st.offHomes = out; save();
return out;
