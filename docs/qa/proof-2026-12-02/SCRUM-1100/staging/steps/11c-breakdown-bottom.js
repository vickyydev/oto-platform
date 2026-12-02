// (d) The foot of the same breakdown: the deposit paid in advance, the cash, nothing still to pay.
const page = S.A.page;
await page.getByText('Deposit paid in advance', { exact: false }).first().scrollIntoViewIfNeeded();
await page.mouse.wheel(0, 250);
await page.waitForTimeout(800);
await S.shot(page, 'p10b-beo-record-pos-breakdown.png', { what: 'the settled deposit party: the POS breakdown on the BEO record, Deposit paid in advance ฿3,000, Cash ฿14,600, still to pay ฿0' });
return 'ok';
