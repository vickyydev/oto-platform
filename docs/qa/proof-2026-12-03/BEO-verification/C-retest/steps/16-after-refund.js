// Party 1 after the manager's same-day whole refund (read only): the POS party page, the BEO
// record's cells and Money part, the Events card (Central Floresta), End of Day. Every screen must
// agree: the ฿500 deposit stays with the party and the bill is owed again (B's items 29 and 30).
const { st, save, raw } = S;
st.phase = '16-after-refund';
const out = {};
const { till, page } = await S.posParty('rec', st.P1);
out.pos = { rows: page.rows, bill: page.bill, buttons: page.buttons };
await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
await raw(till, 'p1-pos-after-refund.png');
const rec = await S.recordMoney(st.P1, 'p1-record-after-refund.png');
out.record = { deposit: rec.deposit, still: rec.still, moneyRows: rec.moneyRows, read: rec.read };
out.events = await S.eventsMoney(st.P1);
out.eod = await S.eod('after the refund, read again');
st.P1.afterRefund = out; save();
return out;
