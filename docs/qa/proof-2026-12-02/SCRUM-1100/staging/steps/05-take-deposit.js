// (a) Reception takes a deposit of ฿3,000 in CASH on the deposit party's POS page at
// "ZZ TEST SCRUM-718 path": Take a deposit, 3000, Cash, Take ฿3,000 by Cash, Deposit received.
// The money is recorded on staging (no real cash moves); the drawer kick goes to this till only.
const { st, save } = S;
st.phase = '05-take-deposit';
const till = S.pos.rec.page;
const answers = [];
const onResponse = async (r) => {
  const u = new URL(r.url());
  if (/\/api\/parties\/[^/]+\/deposits$/.test(u.pathname) && r.request().method() === 'POST') {
    let body = null; try { body = await r.json(); } catch {}
    let sent = null; try { sent = r.request().postDataJSON(); } catch {}
    S.depositTenderSent = sent?.tender ?? null;
    S.depositStationSent = sent?.stationId ?? null;
    answers.push({ status: r.status(), replay: r.headers()['x-oto-replay'] ?? null, tender: sent?.tender ?? null, idempotencyKey: (r.request().headers()['idempotency-key'] ?? '').replace(/[0-9a-f-]{36}/, '<payment id>'), deposit: body?.deposit ?? null, edit: body?.edit ?? null, error: body?.error ?? null });
  }
};
till.on('response', onResponse);
const dialog = till.getByRole('dialog');
if (!(await dialog.isVisible().catch(() => false))) await till.getByRole('button', { name: 'Take a deposit' }).click();
await dialog.getByText('Take a deposit').first().waitFor();
await dialog.locator('#party-deposit-amount').fill('3000');
const cash = dialog.getByRole('button', { name: /^Cash$/ });
await cash.first().click();
await S.shot(till, 'p02a-deposit-form.png', { what: 'the Take a deposit window: deposit paid so far, still to pay, ฿3,000, Cash' });
await dialog.getByRole('button', { name: /Take ฿3,?000 by Cash/ }).click();
await dialog.getByRole('button', { name: 'Deposit received' }).waitFor();
await dialog.getByRole('button', { name: 'Deposit received' }).click();
await dialog.getByText('Deposit recorded').waitFor({ timeout: 90000 });
await till.waitForTimeout(800);
await S.shot(till, 'p02b-deposit-recorded.png', { what: 'Deposit recorded: taken now ฿3,000' });
await dialog.getByRole('button', { name: 'Done' }).click();
till.off('response', onResponse);
await till.waitForTimeout(2500);
for (let i = 0; i < 40; i++) {
  const t = await till.getByText('Outstanding', { exact: true }).first().locator('..').innerText().catch(() => '');
  if (/฿/.test(t)) break;
  await till.waitForTimeout(1000);
}
const rows = await S.partyRows('rec');
st.p1.posAfterDeposit = rows;
st.p1.depositAnswers = answers;
st.money.push({ at: new Date().toISOString(), party: st.p1.title, what: 'deposit taken at the POS', tender: 'cash', satang: 300000, station: S.STATION, answers: answers.map((a) => ({ status: a.status, id: a.deposit?.id ?? null, amountSatang: a.deposit?.amountSatang ?? null, syncState: a.edit?.syncState ?? null })) });
save();
const activity = (await till.getByText('POS activity', { exact: true }).first().locator('xpath=ancestor::div[contains(@class,"rounded")][1]').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
await till.getByText('Deposit paid', { exact: true }).first().scrollIntoViewIfNeeded();
await S.shot(till, 'p03-pos-party-after-deposit.png', { what: 'the party page after the deposit: Deposit paid ฿3,000, Outstanding down by ฿3,000' });
return { before: st.p1.posBefore, after: rows, answers, activity: activity.slice(0, 400) };
