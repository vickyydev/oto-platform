// Story step 6, continued (read only): every screen after the same-day whole refund: the POS party
// page (reception), the BEO record (cells, Money part, the POS breakdown), the Events page, the End
// of Day screen.
const { st, save, raw, A } = S;
st.phase = '18-after-refund';
const out = {};
const { till, page: pos } = await S.posParty('rec', st.B);
out.pos = { bill: pos.bill, rows: pos.rows, buttons: pos.buttons, figuresMs: pos.figuresMs };
await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded();
await raw(till, 'b-pos-after-refund.png');
out.record = await S.recordMoney(st.B, null);
const page = A.page;
await page.getByText('See the POS breakdown', { exact: true }).first().click().catch(() => {});
await S.sleep(2500);
out.breakdown = (await page.getByTestId('beo-record-money-rows').locator('xpath=..').innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 2500);
await raw(page, 'b-record-after-refund.png', { fullPage: true });
out.events = await S.eventsMoney(st.B);
S.eodPic = 'eod-after-refund.png';
out.eodScreen = await S.eodShot('eod-after-refund.png');
st.B.afterRefund = out; save();
return out;
