// The record's Food & Drinks part (the kids' column and the adults' column, the adults' preorder
// line with the POS's figure) beside the POS party page's Party bill card read in step 03 for the
// same state (S.stateTag, read with S.withBill). The figure the record shows is the billing answer
// the HR app reads from the platform (`GET /api/events/:id/beo/till-billing`), recorded here with
// the quote's lines for Pad Thai. Read only. S.recordPic names the kept picture.
const { A, st, save, APP, raw, composite } = S;
const tag = S.stateTag;
st.phase = `05-record-${tag}`;
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-food').click();
const cols = page.getByTestId('beo-record-food-columns');
await cols.waitFor({ timeout: 60000 });
const line = page.getByTestId('beo-record-food-preorder');
const deadline = Date.now() + 90000;
let text = '';
while (Date.now() < deadline) {
  text = (await line.innerText().catch(() => '')).trim();
  if (/฿/.test(text)) break;
  await S.sleep(1500);
}
await cols.scrollIntoViewIfNeeded();
const colsText = (await cols.innerText()).replace(/\s+/g, ' ').trim();
const kidsText = (await page.getByTestId('beo-record-food-kids').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const adultsText = (await page.getByTestId('beo-record-food-adults').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const rec = await raw(page, `record-food-${tag}.png`, { locator: cols });
const billing = await A.call('GET', `/events/${id}/beo/till-billing`);
const answer = billing.body ?? {};
const pre = answer.adultsPreorder ?? answer.billing?.adultsPreorder ?? null;
const quote = answer.quote ?? answer.billing?.quote ?? null;
const padThai = (quote?.lines ?? []).filter((l) => /pad thai/i.test(l.label ?? '')).map((l) => ({ role: l.role, label: l.label, quantity: l.quantity, unitSatang: l.unitSatang, totalSatang: l.totalSatang, beoLines: (l.source?.beoLines ?? []).map((b) => ({ area: b.area, audience: b.audience ?? null, qty: b.qty })) }));
const bahtOf = (s) => (typeof s === 'number' ? (s / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) : null);
st.records = st.records ?? {};
st.records[tag] = {
  at: new Date().toISOString(),
  recordLine: text,
  kidsText,
  adultsText,
  billingStatus: billing.status,
  adultsPreorder: pre,
  adultsPreorderBaht: pre ? bahtOf(pre.totalSatang) : null,
  quoteTotalSatang: quote?.totalSatang ?? null,
  addOnsSatang: quote?.addOnsSatang ?? null,
  padThaiCharges: padThai,
  posBill: st.states?.[tag]?.billText ?? null,
};
save();
const misses = [
  ...(S.expectRecord?.kids ?? []).filter((w) => !kidsText.includes(w)).map((w) => `kids' column lacks "${w}"`),
  ...(S.expectRecord?.adults ?? []).filter((w) => !adultsText.includes(w)).map((w) => `adults' column lacks "${w}"`),
];
S.assert.deepEqual(misses, [], misses.join('; '));
S.assert.ok(/฿/.test(text), `the record's preorder line has no figure: "${text}"`);
S.assert.ok(pre && text.includes(bahtOf(pre.totalSatang)), `the record line "${text}" and the POS answer ${JSON.stringify(pre)}`);
if (S.recordPic) {
  await composite(S.recordPic, S.recordTitle, [
    { path: rec, caption: 'BEO record: Food & Drinks part (kids and adults)' },
    { path: `${S.WORK}/pos-${tag}-bill.png`, caption: 'POS party page: Party bill card (same party)' },
  ], `${S.recordTitle}: the record's Food & Drinks part beside the POS party page's bill`);
}
return st.records[tag];
