// Party 1 (POS, reception, "ZZ TEST SCRUM-718 path"): "Take a deposit" of ฿500 in CASH, as reception
// does it (amount, Cash, Take ฿500 by Cash, Deposit received, Done). The page's figures are read
// right after Done, with no reload. The till's request is kept exactly as it went (the same body,
// Idempotency-Key and action id) and sent AGAIN from the same session, as a till whose answer was
// lost would send it: one deposit, End of Day once (B12, B16). Then the BEO record's cells and Money
// part (B13: equal to the POS). Money recorded on staging: ฿500 cash (no real cash moves).
const { st, save, raw } = S;
st.phase = '10-take-deposit';
const eodBefore = await S.eod('before the party 1 deposit');
const { till, page: before } = await S.posParty('rec', st.P1);
let sent = null;
const answers = [];
const onResponse = async (r) => {
  const u = new URL(r.url());
  if (/\/api\/parties\/[^/]+\/deposits$/.test(u.pathname) && r.request().method() === 'POST') {
    let body = null; try { body = await r.json(); } catch {}
    sent = { body: r.request().postDataJSON(), headers: { 'idempotency-key': r.request().headers()['idempotency-key'], 'x-oto-action-id': r.request().headers()['x-oto-action-id'] } };
    answers.push({ via: 'the till', status: r.status(), replay: r.headers()['x-oto-replay'] ?? null, depositId: body?.deposit?.id ?? null, amountSatang: body?.deposit?.amountSatang ?? null, error: body?.error ?? null });
  }
};
till.on('response', onResponse);
await till.getByRole('button', { name: 'Take a deposit' }).click();
const dialog = till.getByRole('dialog');
await dialog.getByText('Take a deposit').first().waitFor();
await dialog.locator('#party-deposit-amount').fill('500');
await dialog.getByRole('button', { name: /^Cash$/ }).first().click();
await raw(till, 'p1-deposit-window.png');
await dialog.getByRole('button', { name: /Take ฿500 by Cash/ }).click();
await dialog.getByRole('button', { name: 'Deposit received' }).waitFor({ timeout: 30000 });
await dialog.getByRole('button', { name: 'Deposit received' }).click();
await dialog.getByText('Deposit recorded').waitFor({ timeout: 90000 });
const recorded = (await dialog.innerText()).replace(/\s+/g, ' ').trim();
await dialog.getByRole('button', { name: 'Done' }).click();
till.off('response', onResponse);
st.money.push({ at: new Date().toISOString(), party: st.P1.title, what: 'deposit taken at the POS ("Take a deposit")', tender: 'cash', satang: 50000, station: S.STATION, by: 'reception' });
save();
const t0 = Date.now();
let shownMs = null;
for (let i = 0; i < 300; i++) {
  const t = await S.rowText(till, 'Deposit paid');
  if (/฿500\b/.test(t)) { shownMs = Date.now() - t0; break; }
  await till.waitForTimeout(100);
}
await till.waitForTimeout(1500);
const afterNoReload = { depositPaid: await S.rowText(till, 'Deposit paid'), outstanding: await S.rowText(till, 'Outstanding'), total: await S.rowText(till, 'Total'), buttons: (await till.getByRole('button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => /balance|deposit|settle/i.test(t)) };
await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
await raw(till, 'p1-pos-after-deposit.png');
S.assert.ok(sent, 'the till sent the deposit');
const eodMid = await S.eod('after the party 1 deposit, before the same request again');
const again = await S.pos.rec.api('POST', `/parties/${st.P1.id}/deposits`, sent.body, sent.headers);
answers.push({ via: 'the same request again', status: again.status, replay: again.replay, depositId: again.body?.deposit?.id ?? null, amountSatang: again.body?.deposit?.amountSatang ?? null, deposits: (again.body?.party?.party?.deposits ?? []).map((d) => d.amountSatang), error: again.body?.error ?? null });
const eodAfter = await S.eod('after the same deposit request sent again');
const record = await S.recordMoney(st.P1, 'p1-record-after-deposit.png');
const out = { recorded: S.scrub(recorded).slice(0, 300), answers, shownMs, before: before.rows, afterNoReload, eod: { before: eodBefore, mid: eodMid, after: eodAfter, deltaDeposit: { cash: eodMid.cashSatang - eodBefore.cashSatang, partyPrepay: eodMid.partyPrepaySatang - eodBefore.partyPrepaySatang }, deltaReplay: { cash: eodAfter.cashSatang - eodMid.cashSatang, partyPrepay: eodAfter.partyPrepaySatang - eodMid.partyPrepaySatang } }, record: { deposit: record.deposit, still: record.still, moneyRows: record.moneyRows, read: record.read } };
st.P1.deposit = out; save();
return out;
