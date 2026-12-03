// Story step 6, continued (read only): after the settlement, the BEO record (cells, Money part and
// "See the POS breakdown": the deposit paid in advance and the cash), the POS party page, the End
// of Day screen and the Events page; the sale as History shows it on the till (its lines).
const { st, save, raw, A, POS } = S;
st.phase = '15-after-settle';
const out = {};
out.record = await S.recordMoney(st.B, null);
const page = A.page;
await page.getByText('See the POS breakdown', { exact: true }).first().click();
await S.sleep(2500);
out.breakdown = (await page.getByTestId('beo-record-money-rows').locator('xpath=..').innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 2500);
await raw(page, 'b-record-breakdown-after-settle.png', { fullPage: true });
const { till, page: pos } = await S.posParty('rec', st.B);
out.pos = { bill: pos.bill, rows: pos.rows, buttons: pos.buttons, figuresMs: pos.figuresMs };
await raw(till, 'b-pos-after-settle.png');
out.events = await S.eventsMoney(st.B);
S.eodPic = 'eod-after-settle.png';
out.eodScreen = await S.eodShot('eod-after-settle.png');
// The sale on the till's History (reception), its receipt lines.
await till.goto(`${POS}/history`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await S.unlockIfLocked('rec');
await till.waitForTimeout(3000);
const row = till.getByText(st.B.settle.sale.receipt, { exact: false }).first();
out.historyRow = await row.isVisible().catch(() => false);
if (out.historyRow) {
  await row.click();
  await till.waitForTimeout(3000);
  out.saleView = (await till.locator('main').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n').slice(0, 3000);
  await raw(till, 'b-history-sale.png');
}
st.B.afterSettle = out;
save();
return out;
