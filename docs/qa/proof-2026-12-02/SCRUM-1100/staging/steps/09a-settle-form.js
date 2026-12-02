// (d) Settle the deposit party, first half: reception presses Settle party on the POS party page and
// reads the form (the package as planned, Deposit paid −฿3,000, the balance). Nothing is settled.
const { st, save } = S;
st.phase = '09a-settle-form';
const party = S.settleTarget ?? st.p1;
const till = await S.openParty('rec', party);
await till.getByRole('button', { name: /Settle party/ }).first().click();
await till.getByRole('button', { name: /^Confirm/ }).first().waitFor({ timeout: 60000 });
for (let i = 0; i < 30; i++) { if (/฿/.test(await till.getByRole('button', { name: /^Confirm/ }).first().innerText().catch(() => ''))) break; await till.waitForTimeout(1000); }
await till.waitForTimeout(1500);
// Staging holds no Regular Socks at Central Floresta (the till's banner: 4 out of stock), and a
// settlement that hands out socks is refused STOCK_SHORT with nothing saved. The socks are free in
// the package, so the test party hands out none: the money is the same, and no stock is touched.
const fewer = till.getByRole('button', { name: 'Fewer socks given' });
for (let i = 0; i < 40 && (await fewer.isEnabled().catch(() => false)); i++) { await fewer.click(); await till.waitForTimeout(150); }
for (let i = 0; i < 30; i++) { if (/฿/.test(await till.getByRole('button', { name: /^Confirm/ }).first().innerText().catch(() => ''))) break; await till.waitForTimeout(1000); }
await till.waitForTimeout(1500);
const confirm = (await till.getByRole('button', { name: /^Confirm/ }).first().innerText()).replace(/\s+/g, ' ').trim();
const depositRow = (await till.getByText('Deposit paid', { exact: true }).first().locator('..').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const picture = S.settlePictures?.form ?? 'p07a-settle-form.png';
await S.shot(till, picture, { what: `Settle party for ${party.title}: the form with Deposit paid and the balance` });
party.settleForm = { confirm, depositRow }; save();
return { confirm, depositRow };
