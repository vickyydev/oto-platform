// The party held only "Guests arrive" and "Party ends", so the moments the proof needs are put
// on it first, with invented values, through story A's Food & Drinks part route (no dish, no
// price, no money): the kids' food and the bar both at 14:45 (two rows the BEO makes at one
// minute) and the family's own cake at 16:00. Step 10b puts these fields back as found.
const { A, st, save, panel, shot, redact, rowCells, rowSummary } = S;
const id = st.party.id;
st.mark = 'setup-food';
const beo = await A.inPage('GET', `/events/${id}/beo`);
S.assert.equal(beo.status, 200);
const k = beo.body.kitchenPlan ?? null;
const b = beo.body.barPlan ?? null;
st.foodBefore = {
  kitchenPlanExists: !!k, foodRequired: k?.foodRequired ?? null,
  kidsFoodTime: k?.simplifiedMenus?.kidsFoodTime ?? null, adultsFoodTime: k?.simplifiedMenus?.adultsFoodTime ?? null,
  kidsLines: Array.isArray(k?.simplifiedMenus?.kids) ? k.simplifiedMenus.kids.length : null,
  cakeMode: k?.cakeMode ?? null, cakeQuantity: k?.cakeQuantity ?? null, cakeTime: k?.cakeTime ?? null, cakeNotes: k?.cakeNotes ?? null,
  barPlanExists: !!b, barServiceTime: b?.serviceTime ?? null, barItems: Array.isArray(b?.items) ? b.items.length : null,
  foodVersion: beo.body.partVersions.food,
};
save();
const sent = { version: beo.body.partVersions.food, foodRequired: true, kids: { foodTime: '14:45' }, bar: { serviceTime: '14:45' }, cake: { mode: 'EXTERNAL', time: '16:00', notes: 'ZZ TEST candles' } };
const r = await A.inPage('PUT', `/events/${id}/beo/parts/food`, sent);
st.setupFood = { at: new Date().toISOString(), sent, status: r.status, changed: r.body?.changed ?? null, error: r.body?.error ?? null, paidLinesKept: r.body?.paidLinesKept ?? null };
save();
S.assert.equal(r.status, 200, JSON.stringify(redact(r.body)).slice(0, 400));
const p = await A.inPage('GET', `/events/${id}/beo/programme`);
S.assert.equal(p.status, 200);
st.setup = {
  readAt: new Date().toISOString(), version: p.body.version, partVersions: p.body.partVersions,
  rows: p.body.programme.rows.map(rowSummary), hidden: p.body.programme.hidden.map(rowSummary), untimed: p.body.programme.untimed.map(rowSummary),
  stepWords: Object.fromEntries(p.body.programme.rows.flatMap((x) => (x.members ?? []).map((m) => [m.key, m.words ?? null]))),
};
save();
const short = (v) => `${v.slice(0, 12)}…`;
await panel(A, 'Set-up for the proof: the kids\' food and the bar at 14:45, the family\'s own cake at 16:00 (Food & Drinks part, invented values)', [
  { method: 'PUT', path: `/api/events/${id}/beo/parts/food`, status: r.status, sent: JSON.stringify({ ...sent, version: short(sent.version) }), answer: JSON.stringify({ part: r.body.part, changed: r.body.changed, version: short(r.body.version) }) },
  { method: 'GET', path: `/api/events/${id}/beo/programme`, status: p.status, answer: JSON.stringify({ version: short(p.body.version), rows: p.body.programme.rows.length }), list: p.body.programme.rows.map((x) => ({ cells: rowCells(x), mark: (x.keys ?? []).length > 1 })) },
], 'Highlighted: the kids\' food and the bar at one minute, read as one row.');
await shot(A, 'p1b-setup-food-and-cake.png');
return redact({ foodBefore: st.foodBefore, setupFood: st.setupFood, rows: st.setup.rows });
