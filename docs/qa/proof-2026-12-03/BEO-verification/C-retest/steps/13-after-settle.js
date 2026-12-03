// Party 1 after settling (read only): the POS party page (reception), opened again as a person
// opens it, beside the BEO record's cells and its Money part with the POS breakdown (B's item 26:
// the POS page reads Total ฿0 and Deposit paid −฿0 where the record reads the ฿500 deposit and the
// ฿20,410 bill?). One picture each, then side by side.
const { st, save, raw, composite, A } = S;
st.phase = '13-after-settle';
const out = {};
const { till, page } = await S.posParty('rec', st.P1);
out.pos = { rows: page.rows, bill: page.bill, buttons: page.buttons };
await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
const posPic = await raw(till, 'p1-pos-after-settle.png');
out.record = await S.recordMoney(st.P1, null);
// The POS breakdown inside the Money part.
const hr = A.page;
const see = hr.getByRole('button', { name: /See the POS breakdown/i }).first();
if (await see.isVisible().catch(() => false)) { await see.click(); await S.sleep(2500); }
out.record.breakdown = (await hr.getByTestId('beo-record-pane-money').innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 1500);
const recPic = await raw(hr, 'p1-record-after-settle.png');
await composite('p1-settled-pos-beside-record.png', 'ZZ TEST VERIFY C party 1, settled (receipt Z718-000012): the POS party page (left) and the BEO record (right)', [{ path: posPic, caption: 'POS party page, reception, invented till' }, { path: recPic, caption: 'BEO record, Money part, administrator' }]);
st.P1.afterSettle = out; save();
return out;
