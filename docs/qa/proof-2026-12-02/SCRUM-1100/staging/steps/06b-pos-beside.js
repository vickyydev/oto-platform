// (b) The POS party page the same minute as the BEO record of step 06: Deposit paid −฿3000,
// Outstanding ฿14600, the deposit in POS activity.
const till = S.pos.rec.page;
const rows = await S.partyRows('rec');
await till.getByText('Deposit paid', { exact: true }).first().scrollIntoViewIfNeeded();
await S.shot(till, 'p04b-pos-party-beside-record.png', { what: 'the POS party page beside the BEO record: Deposit paid −฿3000, Outstanding ฿14600' });
return rows;
