// (e) and (g) The refund party: reception takes a ฿500 CASH deposit on its POS page at
// "ZZ TEST SCRUM-718 path" (on the tills' build with the page fix 1d2fcbebb: the bill must show the
// deposit as soon as the window closes). The till's request is kept exactly as it went (the same
// deposit id, Idempotency-Key and action id) and sent AGAIN from the same session: the platform
// answers what the first took under x-oto-replay and takes nothing. Then the party page lists ONE
// deposit of ฿500 and End of Day's party prepayments rose by ฿500 once.
const { st, save } = S;
st.phase = '10-deposit-twice';
const rec = S.pos.rec;
const eodBefore = await S.eod('before the ฿500 deposit');
const till = await S.openParty('rec', st.p2);
st.p2.posBefore = await S.partyRows('rec');
let sent = null;
const answers = [];
const onResponse = async (r) => {
  const u = new URL(r.url());
  if (/\/api\/parties\/[^/]+\/deposits$/.test(u.pathname) && r.request().method() === 'POST') {
    let body = null; try { body = await r.json(); } catch {}
    sent = { body: r.request().postDataJSON(), headers: { 'idempotency-key': r.request().headers()['idempotency-key'], 'x-oto-action-id': r.request().headers()['x-oto-action-id'] } };
    answers.push({ via: 'the till', status: r.status(), replay: r.headers()['x-oto-replay'] ?? null, depositId: body?.deposit?.id ?? null, amountSatang: body?.deposit?.amountSatang ?? null, syncState: body?.edit?.syncState ?? null, error: body?.error ?? null });
  }
};
till.on('response', onResponse);
await till.getByRole('button', { name: 'Take a deposit' }).click();
const dialog = till.getByRole('dialog');
await dialog.locator('#party-deposit-amount').fill('500');
await dialog.getByRole('button', { name: /^Cash$/ }).first().click();
await dialog.getByRole('button', { name: /Take ฿500 by Cash/ }).click();
await dialog.getByRole('button', { name: 'Deposit received' }).click();
await dialog.getByText('Deposit recorded').waitFor({ timeout: 90000 });
await dialog.getByRole('button', { name: 'Done' }).click();
till.off('response', onResponse);
// The page prices the party again by itself (the fix): no reload.
for (let i = 0; i < 30; i++) {
  const t = await till.getByText('Deposit paid', { exact: true }).first().locator('..').innerText().catch(() => '');
  if (/500/.test(t)) break;
  await till.waitForTimeout(1000);
}
await till.waitForTimeout(1500);
const rowsNoReload = await S.partyRows('rec');
await till.getByText('Deposit paid', { exact: true }).first().scrollIntoViewIfNeeded();
await S.shot(till, 'p08a-refund-party-deposit-no-reload.png', { what: 'the refund party right after Deposit received (no reload): Deposit paid −฿500, Outstanding down by ฿500' });
S.assert.ok(sent, 'the till sent the deposit');
// The same request again, as a till whose answer was lost would send it.
const again = await rec.api('POST', `/parties/${st.p2.id}/deposits`, sent.body, sent.headers);
answers.push({ via: 'the same request again', status: again.status, replay: again.replay, depositId: again.body?.deposit?.id ?? null, amountSatang: again.body?.deposit?.amountSatang ?? null, deposits: (again.body?.party?.party?.deposits ?? []).map((d) => ({ id: d.id, amountSatang: d.amountSatang })), partyDepositSatang: again.body?.party?.party?.depositSatang ?? null, error: again.body?.error ?? null });
st.money.push({ at: new Date().toISOString(), party: st.p2.title, what: 'deposit taken at the POS (the same request sent twice)', tender: 'cash', satang: 50000, station: S.STATION, answers });
save();
const eodAfter = await S.eod('after the ฿500 deposit sent twice');
await S.openParty('rec', st.p2);
const rows = await S.partyRows('rec');
st.p2.posAfterDeposit = rows;
const activityText = (await S.pos.rec.page.getByText('POS activity', { exact: true }).first().locator('xpath=ancestor::div[contains(@class,"rounded")][1]').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const act = S.pos.rec.page.getByText('POS activity', { exact: true }).first();
if (await act.isVisible().catch(() => false)) await act.scrollIntoViewIfNeeded();
await S.shot(S.pos.rec.page, 'p08b-refund-party-one-deposit.png', { what: 'the refund party after the same deposit request was sent twice: one deposit of ฿500 in POS activity' });
const delta = { partyPrepaySatang: eodAfter.partyPrepaySatang - eodBefore.partyPrepaySatang, cashSatang: eodAfter.cashSatang - eodBefore.cashSatang };
st.p2.twice = { answers, delta, rowsNoReload, rows, activity: S.scrub(activityText).slice(0, 300) }; save();
return st.p2.twice;
