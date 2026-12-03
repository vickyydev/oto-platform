// Story step 3 (POS, reception, "ZZ TEST SCRUM-718 path"): "Take a deposit" of ฿2,000 in CASH on
// party B's page, as reception does it (amount, Cash, Take ฿2,000 by Cash, Deposit received, Done).
// The page's figures are read right after Done, with no reload. The till's request is kept exactly
// as it went (the same body, Idempotency-Key and action id) and sent AGAIN from the same session,
// as a till whose answer was lost would send it: the platform must answer what the first took and
// take nothing. Money recorded on staging: ฿2,000 cash (no real cash moves).
const { st, save, raw } = S;
st.phase = '09-take-deposit';
const { till, page: before } = await S.posParty('rec', st.B);
let sent = null;
const answers = [];
const onResponse = async (r) => {
  const u = new URL(r.url());
  if (/\/api\/parties\/[^/]+\/deposits$/.test(u.pathname) && r.request().method() === 'POST') {
    let body = null; try { body = await r.json(); } catch {}
    sent = { body: r.request().postDataJSON(), headers: { 'idempotency-key': r.request().headers()['idempotency-key'], 'x-oto-action-id': r.request().headers()['x-oto-action-id'] } };
    answers.push({ via: 'the till', status: r.status(), replay: r.headers()['x-oto-replay'] ?? null, depositId: body?.deposit?.id ?? null, amountSatang: body?.deposit?.amountSatang ?? null, tender: sent.body?.tender ?? sent.body?.method ?? null, syncState: body?.edit?.syncState ?? null, error: body?.error ?? null });
  }
};
till.on('response', onResponse);
await till.getByRole('button', { name: 'Take a deposit' }).click();
const dialog = till.getByRole('dialog');
await dialog.getByText('Take a deposit').first().waitFor();
await dialog.locator('#party-deposit-amount').fill('2000');
await dialog.getByRole('button', { name: /^Cash$/ }).first().click();
await raw(till, 'b-deposit-window.png');
await dialog.getByRole('button', { name: /Take ฿2,?000 by Cash/ }).click();
await dialog.getByRole('button', { name: 'Deposit received' }).waitFor({ timeout: 30000 });
await dialog.getByRole('button', { name: 'Deposit received' }).click();
await dialog.getByText('Deposit recorded').waitFor({ timeout: 90000 });
const recorded = (await dialog.innerText()).replace(/\s+/g, ' ').trim();
await dialog.getByRole('button', { name: 'Done' }).click();
till.off('response', onResponse);
const t0 = Date.now();
let shownMs = null;
for (let i = 0; i < 300; i++) {
  const t = await S.rowText(till, 'Deposit paid');
  if (/2,?000/.test(t)) { shownMs = Date.now() - t0; break; }
  await till.waitForTimeout(100);
}
await till.waitForTimeout(1200);
const afterNoReload = { depositPaid: await S.rowText(till, 'Deposit paid'), outstanding: await S.rowText(till, 'Outstanding'), total: await S.rowText(till, 'Total'), buttons: (await till.getByRole('button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => /balance|deposit/i.test(t)) };
await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded();
await raw(till, 'b-pos-after-deposit-no-reload.png');
S.assert.ok(sent, 'the till sent the deposit');
st.money.push({ at: new Date().toISOString(), party: st.B.title, what: 'deposit taken at the POS ("Take a deposit")', tender: 'cash', satang: 200000, station: S.STATION, by: 'reception' });
save();
// The same request again.
const eodMid = await S.eod('after the deposit, before the same request again');
const again = await S.pos.rec.api('POST', `/parties/${st.B.id}/deposits`, sent.body, sent.headers);
answers.push({ via: 'the same request again', status: again.status, replay: again.replay, depositId: again.body?.deposit?.id ?? null, amountSatang: again.body?.deposit?.amountSatang ?? null, deposits: (again.body?.party?.party?.deposits ?? []).map((d) => ({ amountSatang: d.amountSatang })), partyDepositSatang: again.body?.party?.party?.depositSatang ?? null, error: again.body?.error ?? null });
const eodAfter = await S.eod('after the same deposit request sent again');
st.B.deposit = { recorded: S.scrub(recorded).slice(0, 400), sentKeys: Object.keys(sent.body ?? {}), answers, shownMs, afterNoReload, before: before.rows, eodMid, eodAfter, eodDeltaFromBefore: { cash: eodAfter.cashSatang - st.B.before.eod.cashSatang, partyPrepay: eodAfter.partyPrepaySatang - st.B.before.eod.partyPrepaySatang }, eodDeltaReplay: { cash: eodAfter.cashSatang - eodMid.cashSatang, partyPrepay: eodAfter.partyPrepaySatang - eodMid.partyPrepaySatang } };
save();
return st.B.deposit;
