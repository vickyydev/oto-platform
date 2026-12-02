// (e) Money, third part: the party settled at the POS the way the counter settles one today
// ("Settle party", Confirm, the balance taken in CASH, "Confirm Payment Received"), at the invented
// till only. No card, no QR, no payment link. Its receipt and bands print at that till's own virtual
// box (read in 07b), never at the park. The POS's money reading is read after.
const { A, st, save, shot } = S;
st.phase = '07c-e-settle-cash';
const id = st.party.id;
const till = S.pos.page;
S.assert.match(st.e2?.label ?? '', /^Settle party$/, 'the party was not settled before');
// Socks given set to 0 (staff set this count at the counter): the settlement then takes no pairs off
// the park's Regular Socks shelf on staging. Everything else as the form opened.
const fewerSocks = till.getByRole('button', { name: 'Fewer socks given' }).first();
for (let i = 0; i < 30 && (await fewerSocks.isEnabled().catch(() => false)); i++) { await fewerSocks.click(); await till.waitForTimeout(150); }
await till.waitForTimeout(2500);
const confirm = till.getByRole('button', { name: /^Confirm ·/ }).first();
await confirm.waitFor({ timeout: 60000 });
const confirmWords = (await confirm.innerText()).trim();
await shot(till, 'p15b-pos-settle-party-form-no-socks.png', { what: 'the same form with socks given set to 0, the figure to pay, before Confirm' });
S.assert.equal(confirmWords, S.expectConfirm ?? 'Confirm · ฿22,250 to pay', `the figure to pay moved: ${confirmWords}`);
await confirm.click();
// The payment step: the cash tile, then "Confirm Payment Received".
const cash = till.locator('[data-testid="payment-step"]').getByRole('button').filter({ hasText: /^\s*Cash\s*$/ }).first();
const cashH3 = till.locator('[data-testid="payment-step"] h3', { hasText: /^Cash$/ }).first();
await till.locator('[data-testid="payment-step"]').waitFor({ timeout: 90000 });
await S.sleep(1000);
if (await cash.isVisible().catch(() => false)) await cash.click(); else await cashH3.click();
await S.sleep(1000);
await shot(till, 'p16-pos-settle-cash-chosen.png', { what: 'the POS payment step for the settlement: Cash chosen, before Confirm Payment Received' });
const take = till.getByRole('button', { name: /Confirm Payment Received/ }).first();
await take.waitFor({ timeout: 30000 });
await take.click();
await till.getByText(/^Settled/).first().waitFor({ timeout: 120000 });
await S.sleep(1500);
const doneText = (await till.locator('[role="dialog"]').last().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600);
await shot(till, 'p17-pos-party-settled-cash.png', { what: 'the POS: the party settled in cash at the invented till, its receipt number' });
await till.getByRole('button', { name: 'Done' }).first().click().catch(() => {});
await S.sleep(2000);
const reading = (await A.call('GET', `/events/${id}/beo/till-billing`)).body;
st.e3 = { at: new Date().toISOString(), confirmWords, doneText, reading: { status: reading?.status ?? null, state: reading?.billing?.state ?? null, beoLines: reading?.billing?.beoLines ?? null, receipt: reading?.billing?.sale?.receiptNumber ?? reading?.billing?.receiptNumber ?? null } };
save();
return st.e3;
