// The End of Day picture again with two parts (three overflowed the page and were cut).
const { composite, keep, WORK } = S;
S.st.images = S.st.images.filter((i) => i.name !== 'k05-end-of-day.png');
await composite('k05-end-of-day.png', 'End of Day, Central Floresta, 3 Dec (read only, Close Day never pressed): after the ฿2,000 deposit, and after the ฿19,610 cash settlement', [{ path: `${WORK}/eod-after-deposit.png`, caption: 'After the deposit: Party prepayments ฿2,000, Cash ฿1,140' }, { path: `${WORK}/eod-after-settle.png`, caption: 'After the settlement: Cash ฿20,750, Party prepayments ฿2,000' }]);
return keep('k05-end-of-day.png', 'k05-end-of-day.png', 'WORKS: End of Day party prepayments and cash');
