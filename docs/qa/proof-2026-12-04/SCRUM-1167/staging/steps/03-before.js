// Before any deposit, READ ONLY: the record of the invented party at 1440 (no deposit and no quote:
// as before) and Robinson Chalong's December totals on the Events calendar (W12).
const { st } = S;
st.phase = '03-before';
const rec = await S.readRecord(st.p.id, 'before', 1440);
const totals = await S.readTotals(st.chalong, 'chalong-before');
return { rec: { cells: rec.cells, intro: rec.intro, rows: rec.rows, money: rec.money, typedOpen: rec.typedOpen, scroll: rec.scroll, blocked: rec.blocked }, totals };
