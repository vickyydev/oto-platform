// (b), (c), (d), READ ONLY, each chosen in 03b-select.js from what 01-find read:
//   (b) st.B, the settled invented party: the counter's POS party page (its total, the deposit paid
//       in advance, each tender, the receipt number) beside the BEO record's POS breakdown;
//   (c) st.C, an invented party settled and refunded the same day: the page beside the record;
//   (d) st.D, a priced, unpaid invented party: the page as before.
// One picture of each page and of each record, then side by side.
const { st, save, raw, composite } = S;
S.readOnly = true;
const out = {};
for (const [key, party, settled] of [['b', st.B, true], ['c', st.C, false], ['c2', st.C2, false], ['d', st.D, false]]) {
  if (!party) { out[key] = 'no party chosen'; continue; }
  st.phase = `05-${key}`;
  let opened;
  try { opened = await S.posParty('rec', party, { width: 1440, settled }); } catch (e) { out[key] = { notOnTheTill: String(e.message).split('\n')[0].slice(0, 200) }; continue; }
  const { till, page } = opened;
  await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
  const posPic = await raw(till, `${key}-pos-1440.png`);
  const record = await S.recordMoney(party, `${key}-record-money.png`);
  await composite(`${key}-pos-beside-record.png`, `${party.title}: the POS party page (left) and the BEO record (right)`, [{ path: posPic, caption: 'POS party page, reception, invented till, 1440 wide' }, { path: `${S.WORK}/${key}-record-money.png`, caption: 'BEO record, Money part, administrator' }]);
  out[key] = { party: { title: party.title, date: party.date }, pos: page, record };
  st.items[key] = out[key]; save();
}
return out;
