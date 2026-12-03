// ON, read only: the POS party page of "ZZ TEST SCRUM-1137 on" at the invented till (Central Floresta's
// park), on its day (1 Dec): after the two direct requests that typed ฿2,000, the bill still reads
// "Deposit paid −฿0" and Outstanding the whole ฿16,900. One kept picture of the bill beside the record.
const { st, save, raw, composite, WORK } = S;
st.phase = '08-on-pos';
const pos = await S.tillParty(st.on.id, st.on.eventDate, 'on');
const out = { found: pos.found, days: pos.days, card: pos.cardText.slice(0, 600) };
if (pos.found) {
  const p = await raw(pos.till, 'on-pos-bill.png', { locator: pos.cardBox });
  out.picture = await composite('p06-on-floresta-pos-bill-unchanged.png', 'ZZ TEST SCRUM-1137 on: the POS party page after the typed requests', [
    { caption: "The record's Money part (read after the requests)", path: `${WORK}/on-record-money-after-direct.png` },
    { caption: 'POS party page at the invented till, 1 Dec: Party bill', path: p },
  ], 'ON: the POS still reads no deposit after the requests that typed one');
} else out.lockPicture = await raw(pos.till, 'on-pos-not-found.png');
st.onPos = out; save();
return out;
