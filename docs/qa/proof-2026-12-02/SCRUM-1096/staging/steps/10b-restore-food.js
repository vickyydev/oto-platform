// Leave the party as found: the Food & Drinks fields step 1b set are put back to the values read
// before it, through the same part route; then the programme is compared with step 1's.
const { A, st, save, panel, shot, redact, rowCells, rowSummary } = S;
const id = st.party.id;
st.mark = 'restore-food';
const f = st.foodBefore;
const beo = await A.inPage('GET', `/events/${id}/beo`);
const sent = {
  version: beo.body.partVersions.food,
  foodRequired: f.foodRequired ?? false,
  kids: { foodTime: f.kidsFoodTime ?? null },
  bar: { serviceTime: f.barServiceTime ?? null },
  cake: { mode: f.cakeMode ?? 'NONE', time: f.cakeTime ?? null, notes: f.cakeNotes ?? null },
};
const r = await A.inPage('PUT', `/events/${id}/beo/parts/food`, sent);
S.assert.equal(r.status, 200, JSON.stringify(redact(r.body)).slice(0, 400));
const after = await A.inPage('GET', `/events/${id}/beo`);
const p = await A.inPage('GET', `/events/${id}/beo/programme`);
const k = after.body.kitchenPlan ?? null;
const b = after.body.barPlan ?? null;
const now = {
  foodRequired: k?.foodRequired ?? null, kidsFoodTime: k?.simplifiedMenus?.kidsFoodTime ?? null,
  cakeMode: k?.cakeMode ?? null, cakeTime: k?.cakeTime ?? null, cakeNotes: k?.cakeNotes ?? null, barServiceTime: b?.serviceTime ?? null,
};
const shape = (rows) => rows.map((x) => { const s = rowSummary(x); return JSON.stringify({ time: s.time, label: s.label, detail: s.detail, words: s.words, keys: s.keys, origin: s.origin, ticks: s.ticks }); });
const was = shape(st.before.rows.map((x) => ({ ...x, ticks: Array.from({ length: x.ticks }) })));
const is = shape(p.body.programme.rows);
st.restoreFood = {
  at: new Date().toISOString(), sent, status: r.status, changed: r.body.changed,
  fieldsNow: now,
  fieldsAsFound: Object.fromEntries(Object.entries(now).map(([key, v]) => [key, v === (f[key] ?? null) || (key === 'cakeMode' && f.cakeMode == null && v === 'NONE') || (key === 'foodRequired' && f.foodRequired == null && v === false)])),
  sameRowsAsStep1: JSON.stringify(was) === JSON.stringify(is),
  sameHiddenAsStep1: JSON.stringify(st.before.hidden.map((x) => x.key)) === JSON.stringify(p.body.programme.hidden.map((x) => x.key)),
  sameUntimedAsStep1: JSON.stringify(st.before.untimed.map((x) => x.key)) === JSON.stringify(p.body.programme.untimed.map((x) => x.key)),
  versionsNow: after.body.partVersions, versionsAtStep1: st.before.partVersions,
  rowDiff: { was: was.filter((x) => !is.includes(x)), is: is.filter((x) => !was.includes(x)) },
};
save();
S.assert.ok(st.restoreFood.sameRowsAsStep1, `rows differ: ${JSON.stringify(st.restoreFood.rowDiff).slice(0, 400)}`);
const short = (v) => `${v.slice(0, 12)}…`;
await panel(A, 'Left as found: the Food & Drinks set-up of step 1b put back', [
  { method: 'PUT', path: `/api/events/${id}/beo/parts/food`, status: r.status, sent: JSON.stringify({ ...sent, version: short(sent.version) }), answer: JSON.stringify({ part: r.body.part, changed: r.body.changed }) },
  { method: 'GET', path: `/api/events/${id}/beo`, status: after.status, answer: JSON.stringify({ fieldsNow: now, asFoundAtStep1: st.restoreFood.fieldsAsFound }) },
  { method: 'GET', path: `/api/events/${id}/beo/programme`, status: p.status, answer: JSON.stringify({ sameRowsAsStep1: st.restoreFood.sameRowsAsStep1, sameHiddenAsStep1: st.restoreFood.sameHiddenAsStep1, sameUntimedAsStep1: st.restoreFood.sameUntimedAsStep1 }), list: p.body.programme.rows.map((x) => ({ cells: rowCells(x) })) },
], 'The programme reads as it did at step 1.');
await shot(A, 'p10b-left-as-found.png');
return redact(st.restoreFood);
