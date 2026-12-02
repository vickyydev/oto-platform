// The programme put back: "ZZ TEST Magician" removed with its people, the words on Guests arrive
// put back to what they were, through the same Save; then the list is compared, row by row, with
// the one read at step 1b (step 10b then puts the Food & Drinks set-up back as found at step 1).
const { A, st, save, panel, shot, redact, rowCells, rowSummary } = S;
const id = st.party.id;
st.mark = 'cleanup';
const now = await A.inPage('GET', `/events/${id}/beo/programme`);
const sent = { version: now.body.version, removeActivities: [st.magician.activityId], words: [{ key: 'guests_arrive', words: st.setup.stepWords.guests_arrive ?? null }] };
const r = await A.inPage('PUT', `/events/${id}/beo/programme`, sent);
S.assert.equal(r.status, 200, JSON.stringify(redact(r.body)).slice(0, 400));
const after = await A.inPage('GET', `/events/${id}/beo/programme`);
const items = await A.inPage('GET', `/events/${id}/beo/entertainment-items`);
const shape = (rows) => rows.map((x) => { const s = rowSummary(x); return JSON.stringify({ time: s.time, label: s.label, detail: s.detail, words: s.words, keys: s.keys, origin: s.origin, ticks: s.ticks }); });
const was = { rows: shape(st.setup.rows.map((x) => ({ ...x, ticks: Array.from({ length: x.ticks }) }))), hidden: st.setup.hidden.map((x) => x.key), untimed: st.setup.untimed.map((x) => x.key) };
const is = { rows: shape(after.body.programme.rows), hidden: after.body.programme.hidden.map((x) => x.key), untimed: after.body.programme.untimed.map((x) => x.key) };
st.cleanup = {
  at: new Date().toISOString(), status: r.status, changed: r.body.changed,
  magicianLeft: (items.body ?? []).filter((x) => x.id === st.magician.activityId).length,
  sameRows: JSON.stringify(was.rows) === JSON.stringify(is.rows),
  sameHidden: JSON.stringify(was.hidden) === JSON.stringify(is.hidden),
  sameUntimed: JSON.stringify(was.untimed) === JSON.stringify(is.untimed),
  versionAsStep1b: after.body.version === st.setup.version,
  partVersionsNow: after.body.partVersions,
  rowDiff: { was: was.rows.filter((x) => !is.rows.includes(x)), is: is.rows.filter((x) => !was.rows.includes(x)) },
};
save();
S.assert.equal(st.cleanup.magicianLeft, 0, 'the test activity is gone');
S.assert.ok(st.cleanup.sameRows, `rows differ: ${JSON.stringify(st.cleanup.rowDiff).slice(0, 400)}`);
S.assert.ok(st.cleanup.sameHidden && st.cleanup.sameUntimed, 'hidden and untimed as before');
const short = (v) => `${v.slice(0, 12)}…`;
await panel(A, 'The programme put back: the test activity removed, the words on Guests arrive cleared', [
  { method: 'PUT', path: `/api/events/${id}/beo/programme`, status: r.status, sent: JSON.stringify({ ...sent, version: short(sent.version) }), answer: JSON.stringify({ part: r.body.part, changed: r.body.changed, version: short(r.body.version) }) },
  {
    method: 'GET', path: `/api/events/${id}/beo/programme`, status: after.status,
    answer: JSON.stringify({ sameRowsAsStep1b: st.cleanup.sameRows, sameHiddenAsStep1b: st.cleanup.sameHidden, sameUntimedAsStep1b: st.cleanup.sameUntimed, programmeVersionAsStep1b: st.cleanup.versionAsStep1b, zzTestMagicianStored: st.cleanup.magicianLeft }),
    list: after.body.programme.rows.map((x) => ({ cells: rowCells(x) })),
  },
], 'The list reads as it did at step 1b.');
await shot(A, 'p10-programme-put-back.png');
return redact(st.cleanup);
