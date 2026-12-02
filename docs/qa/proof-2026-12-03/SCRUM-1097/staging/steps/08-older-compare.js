// The older party, after the release, against its reading taken BEFORE the release (attempt-01,
// step 00b): the plan the POS reads (every key but the new adultsMode), the Kitchen plan card's text
// and the slip preview's lines, each by fingerprint taken before any masking. One picture: the card
// before and after, every name masked. Read only.
const { st, save, fs, OUT, WORK, composite } = S;
st.phase = '08-older-compare';
const beforeReceipt = JSON.parse(fs.readFileSync(`${OUT}/../attempt-01/receipt.json`, 'utf8'));
const before = beforeReceipt.older?.before;
const after = st.older?.after;
S.assert.ok(before && after, 'both readings');
S.assert.equal(beforeReceipt.older.id, st.older.id, 'the same party');
const same = {
  planWithoutMode: before.planWithoutModeFingerprint === after.planWithoutModeFingerprint,
  cardText: before.cardTextFingerprint === after.cardTextFingerprint,
  slips: before.slipFingerprint === after.slipFingerprint,
  lines: before.lines === after.lines && before.adultsLines === after.adultsLines && before.bar === after.bar,
};
st.olderCompare = { at: new Date().toISOString(), before: { adultsMode: before.adultsMode, planKeys: before.planKeys }, after: { adultsMode: after.adultsMode, planKeys: after.planKeys }, same };
save();
await composite('p09-older-party-before-after.png', 'An older party (stored before today): its POS Kitchen plan card before and after the release', [
  { path: `${WORK}/older-before-card.png`, caption: `Before the release (read ${before.at.slice(0, 16).replace('T', ' ')} UTC)` },
  { path: `${WORK}/older-after-card.png`, caption: `After the release (read ${after.at.slice(0, 16).replace('T', ' ')} UTC)` },
], 'an older party of the park, names masked: the same food on the POS party page before and after the release');
return st.olderCompare;
