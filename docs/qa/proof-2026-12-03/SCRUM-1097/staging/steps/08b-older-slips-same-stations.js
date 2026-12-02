// Harness correction made during the run (attempt-02): the BEFORE slip preview of the older party
// was drawn in attempt-01 before the park's till menu had been read (step 01 ran only in attempt-02),
// so every till code was drawn as "not on the till menu"; its one line with a code on the menu
// ("7 balloons") differed from the AFTER preview for that reason alone. Both previews are drawn
// again here from the two saved POS reads (before and after the release) with the same station map,
// and compared. Read only: the saved reads are not taken again.
const { st, save, slipPreview } = S;
const crypto = await import('node:crypto');
st.phase = '08b-older-slips-same-stations';
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
const fp = (v) => crypto.createHash('sha256').update(canon(v)).digest('hex').slice(0, 16);
const b = await slipPreview('older-before', 'Older party', null);
const a = await slipPreview('older-after', 'Older party', null);
const before = { kitchen: b.kitchen, bar: b.bar };
const after = { kitchen: a.kitchen, bar: a.bar };
st.olderCompare = { ...(st.olderCompare ?? {}), slipsSameStations: { before: fp(before), after: fp(after), same: fp(before) === fp(after), stations: a.stations } };
save();
S.assert.equal(fp(before), fp(after), 'the older party prints the same slips before and after');
return st.olderCompare;
