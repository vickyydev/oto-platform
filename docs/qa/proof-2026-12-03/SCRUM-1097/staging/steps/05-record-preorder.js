// The record's Food & Drinks part after the adults' own menu was saved: the adults' preorder line
// with the POS's figure (D7: "Adults' preorder · … · ฿… (POS prices)"), beside the POS party page's
// Party bill card read in step 03 (own). The figure the record shows is the billing answer the HR app
// reads from the platform (`GET /api/events/:id/beo/till-billing`), recorded here. Read only.
const { A, st, save, APP, raw, composite } = S;
st.phase = '05-record-preorder';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-food').click();
const block = page.getByTestId('beo-record-food-adults');
await block.waitFor({ timeout: 60000 });
const line = page.getByTestId('beo-record-food-preorder');
// The POS's figure arrives with the billing read; wait for the baht.
const deadline = Date.now() + 90000;
let text = '';
while (Date.now() < deadline) {
  text = (await line.innerText().catch(() => '')).trim();
  if (/฿/.test(text)) break;
  await S.sleep(1500);
}
await block.scrollIntoViewIfNeeded();
const blockText = (await block.innerText()).replace(/\s+/g, ' ').trim();
const rec = await raw(page, 'record-food-adults.png', { locator: block });
const billing = await A.call('GET', `/events/${id}/beo/till-billing`);
const answer = billing.body ?? {};
const pre = answer.adultsPreorder ?? answer.billing?.adultsPreorder ?? null;
const bahtOf = (s) => (typeof s === 'number' ? (s / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) : null);
st.preorder = {
  at: new Date().toISOString(),
  recordLine: text,
  recordBlock: blockText,
  billingStatus: billing.status,
  billingKeys: Object.keys(answer),
  adultsPreorder: pre,
  adultsPreorderBaht: pre ? bahtOf(pre.totalSatang) : null,
  posBill: st.states?.own?.billText ?? null,
};
save();
S.assert.ok(/฿/.test(text), `the record's preorder line has no figure: "${text}"`);
S.assert.ok(pre && text.includes(bahtOf(pre.totalSatang)), `the record line "${text}" and the POS answer ${JSON.stringify(pre)}`);
const bill = `${S.WORK}/pos-own-bill.png`;
await composite('p04-own-preorder-pos-total.png', "Own menu: the record's adults' preorder line carries the POS's figure", [
  { path: rec, caption: "BEO record: Food & Drinks, adults' food" },
  { path: bill, caption: 'POS party page: Party bill card (same party)' },
], "the record's adults' preorder line with the POS's total, beside the POS party page's bill for the same party");
return st.preorder;
