// (d) The settlement's own payments as the BEO record shows them from the POS ("See the POS
// breakdown" on the Money part): the deposit paid in advance and the cash, and the sale's tenders
// as the platform holds them.
const { st, save, A } = S;
const page = A.page;
await page.getByText('See the POS breakdown', { exact: true }).first().click();
await page.waitForTimeout(2000);
const text = (await page.getByTestId('beo-record-money-rows').locator('xpath=..').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
await S.shot(page, 'p10b-beo-record-pos-breakdown.png', { fullPage: true, what: 'the settled deposit party: the POS breakdown on the BEO record, Deposit paid in advance ฿3,000 and Cash ฿14,600' });
st.p1.breakdown = S.scrub(text).slice(0, 1500); save();
return st.p1.breakdown;
