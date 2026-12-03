// Story step 8, continued, READ ONLY, counts only, no picture of a park's own party: each upcoming
// party of Central Floresta (the till's park) opened on the POS party page (reception at the invented
// till; the page's own Settle preview on load is a read) and in the BEO record: the seconds until
// each shows its figures, and what each says (the POS's bill rows and its balance button against
// the record's cells). Then party B (a party the POS prices) opened five times on each page.
const { st, save, A } = S;
st.phase = '22-park-pos-pages';
const figs = JSON.parse(S.fs.readFileSync(`${S.WORK}/park-parties-figures.json`, 'utf8'));
const mine = figs.upcoming.filter((u) => u.park.startsWith(st.floresta.name.trim()));
const rows = [];
for (const u of mine) {
  const { till, page } = await S.posParty('rec', { id: u.id, title: u.title, eventDate: u.eventDate }, { noQuote: true });
  const rec = await S.recordMoney({ id: u.id }, null);
  rows.push({ k: u.id.slice(0, 8), posMs: page.figuresMs, recordMs: rec.figuresMs, posOutstanding: page.rows.outstanding, posButtons: page.buttons, posSaysPaid: page.buttons.some((b) => /Fully paid/i.test(b)), recordDeposit: rec.deposit.replace(/[\d,]+/g, 'n'), recordStill: rec.still.replace(/[\d,]+/g, 'n'), recordNoQuote: /No quote/.test(rec.still) });
}
const timing = { pos: [], record: [] };
for (let i = 0; i < 5; i++) {
  const { page } = await S.posParty('rec', st.B);
  timing.pos.push({ ms: page.figuresMs, outstanding: page.rows.outstanding });
  const rec = await S.recordMoney(st.B, null);
  timing.record.push({ ms: rec.figuresMs, still: rec.still });
}
st.parkPages = { parties: rows.length, posSaysFullyPaid: rows.filter((r) => r.posSaysPaid).length, posOutstandingZero: rows.filter((r) => /฿0$/.test(r.posOutstanding)).length, recordNoQuote: rows.filter((r) => r.recordNoQuote).length, posMs: rows.map((r) => r.posMs), recordMs: rows.map((r) => r.recordMs), timingB: timing };
S.fs.writeFileSync(`${S.WORK}/park-pos-pages.json`, JSON.stringify(rows, null, 1));
save();
return st.parkPages;
