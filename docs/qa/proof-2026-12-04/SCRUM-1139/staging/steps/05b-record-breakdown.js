// Harness change: the record pictures of (b) and (c) stopped above the POS breakdown's last rows.
// READ ONLY: open each record's Money part again, scroll its "On the POS bill" row into view (the
// total, the deposit, each tender and Still to pay below it), picture it, and put it beside the
// POS page picture taken in 05-bcd-read.js.
const { st, save, raw, composite, A } = S;
S.readOnly = true;
const out = {};
for (const [key, party] of [['b', st.B], ['c', st.C]]) {
  st.phase = `05b-${key}`;
  await S.recordMoney(party, null);
  const row = A.page.getByText('On the POS bill', { exact: false }).first();
  await row.scrollIntoViewIfNeeded().catch(() => {});
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => {});
  await S.sleep(800);
  out[key] = (await row.locator('xpath=ancestor::div[2]').innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 600);
  await raw(A.page, `${key}-record-breakdown.png`);
  await composite(`${key}-pos-beside-breakdown.png`, `${party.title}: the POS party page (left) and the BEO record's POS breakdown (right)`, [{ path: `${S.WORK}/${key}-pos-1440.png`, caption: 'POS party page, reception, invented till, 1440 wide' }, { path: `${S.WORK}/${key}-record-breakdown.png`, caption: 'BEO record, Money part, POS breakdown, administrator' }]);
}
st.items.breakdowns = out; save();
return out;
