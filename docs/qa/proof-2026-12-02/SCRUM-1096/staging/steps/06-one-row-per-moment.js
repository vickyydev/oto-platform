// The list has one row per moment: no two rows say the same thing at one minute, food and
// drinks served at one minute are one row (their stored rows stay one per key, for the Day-of
// view's ticks). Today's timeline (GET …/timeline/built, which today's editor, Day-of view and
// print read) is shown beside it, unchanged.
const { A, st, save, panel, shot, redact, rowCells, rowSummary } = S;
const id = st.party.id;
st.mark = 'one-row-per-moment';
const p = await A.inPage('GET', `/events/${id}/beo/programme`);
const built = await A.inPage('GET', `/events/${id}/beo/timeline/built`);
S.assert.equal(p.status, 200);
S.assert.equal(built.status, 200);
const rows = p.body.programme.rows;
const fold = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9฀-๿Ѐ-ӿ]+/g, ' ').trim();
const byMoment = new Map();
for (const r of rows) {
  const k = `${r.minuteOfDay}|${fold(r.label)}`;
  byMoment.set(k, (byMoment.get(k) ?? 0) + 1);
}
const repeats = [...byMoment.entries()].filter(([, n]) => n > 1);
const foodPerMinute = new Map();
for (const r of rows.filter((x) => x.kind === 'food')) foodPerMinute.set(r.minuteOfDay, (foodPerMinute.get(r.minuteOfDay) ?? 0) + 1);
const foodSplit = [...foodPerMinute.entries()].filter(([, n]) => n > 1);
const joined = rows.filter((x) => (x.keys ?? []).length > 1);
st.oneRow = {
  at: new Date().toISOString(),
  rows: rows.map(rowSummary),
  sameWordsSameMinute: repeats,
  foodRowsAtOneMinute: foodSplit,
  joinedRows: joined.map((x) => ({ time: x.time, label: x.label, keys: x.keys, ticks: (x.ticks ?? []).length })),
  builtSteps: built.body.steps.map((s) => ({ time: s.time, label: s.label, key: s.key, detail: s.detail, person: s.person })),
};
save();
S.assert.equal(repeats.length, 0, `a moment twice: ${JSON.stringify(repeats)}`);
S.assert.equal(foodSplit.length, 0, `food split at a minute: ${JSON.stringify(foodSplit)}`);
await panel(A, 'One row per moment: the one list beside today\'s timeline', [
  {
    method: 'GET', path: `/api/events/${id}/beo/programme`, status: p.status,
    answer: JSON.stringify({ rows: rows.length, sameWordsAtOneMinute: repeats.length, foodRowsSplitAtOneMinute: foodSplit.length, joinedRows: st.oneRow.joinedRows }),
    list: rows.map((x) => ({ cells: rowCells(x), mark: (x.keys ?? []).length > 1 })),
  },
  {
    method: 'GET', path: `/api/events/${id}/beo/timeline/built`, status: built.status,
    answer: `today's timeline (the editor, the Day-of view and the print read it, unchanged by this story): ${built.body.steps.length} steps`,
    list: built.body.steps.map((s) => ({ cells: [s.time, [s.label, s.detail, s.person].filter(Boolean).join(' · '), s.kind, `key ${s.key}`] })),
  },
], 'Highlighted: a row that stands for several stored rows at one minute (each keeps its own tick).');
await shot(A, 'p6-one-row-per-moment.png');
return redact({ sameWordsSameMinute: repeats, foodRowsAtOneMinute: foodSplit, joinedRows: st.oneRow.joinedRows, rows: rows.length, builtSteps: built.body.steps.length });
