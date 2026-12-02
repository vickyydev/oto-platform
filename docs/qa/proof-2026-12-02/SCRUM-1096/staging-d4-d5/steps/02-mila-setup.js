// After the deploy. The invented party of the plan ("ZZ TEST Mila turns 6", 12 Dec 2026, 14:00 to
// 17:00, Central Floresta) read as found, then the moments the proof needs put on it, with invented
// values and no dish, no price and no money, through story A's Food & Drinks part route: the kids'
// food and the bar both at 14:45 (two rows the BEO makes at one minute, one joined row) and the
// family's own cake at 16:00. Step 10 puts every field back as read here.
await S.mustRun();
const { A, st, save, inPage, rowSummary, walkNames } = S;
st.phase = '02-mila-setup';
const id = '5745ae2d-031a-4465-bfa4-696e271f3ace';
const ev = await A.call('GET', `/admin/events/${id}`);
S.assert.equal(ev.status, 200, 'the party');
S.assert.match(ev.body.title, /^ZZ TEST Mila/);
const floresta = st.parks.find((p) => p.id === ev.body.branchId);
S.assert.ok(/Floresta/.test(floresta?.name ?? ''), 'the party is at Central Floresta');
const view = await A.call('GET', '/beo/record-view');
S.assert.ok((view.body.parks ?? []).includes(floresta.id), 'the record is on at Central Floresta');
const beo = await A.call('GET', `/events/${id}/beo`);
S.assert.equal(beo.status, 200);
walkNames(beo.body);
const prog = await A.call('GET', `/events/${id}/beo/programme`);
S.assert.equal(prog.status, 200);
walkNames(prog.body);
const tl = await A.call('GET', `/events/${id}/beo/timeline`);
const k = beo.body.kitchenPlan ?? null;
const b = beo.body.barPlan ?? null;
st.party = { id, title: ev.body.title, eventDate: ev.body.eventDate, startTime: ev.body.startTime, endTime: ev.body.endTime, park: floresta.name, activitiesText: ev.body.activities ?? null };
st.before = {
  at: new Date().toISOString(), partVersions: beo.body.partVersions,
  food: {
    kitchenPlanExists: !!k, foodRequired: k?.foodRequired ?? null,
    kidsFoodTime: k?.simplifiedMenus?.kidsFoodTime ?? k?.menus?.kidsFoodTime ?? null,
    cakeMode: k?.cakeMode ?? null, cakeTime: k?.cakeTime ?? null, cakeNotes: k?.cakeNotes ?? null,
    barPlanExists: !!b, barServiceTime: b?.serviceTime ?? null,
  },
  rows: prog.body.programme.rows.map(rowSummary), hidden: prog.body.programme.hidden.map((x) => x.key), untimed: prog.body.programme.untimed.map((x) => x.key),
  stored: (tl.body ?? []).map((x) => ({ id: x.id, label: x.label, sourceKey: x.sourceKey ?? null, isCompleted: !!x.isCompleted })),
};
save();
const sent = { version: beo.body.partVersions.food, foodRequired: true, kids: { foodTime: '14:45' }, bar: { serviceTime: '14:45' }, cake: { mode: 'EXTERNAL', time: '16:00', notes: 'ZZ TEST candles' } };
const r = await inPage('PUT', `/events/${id}/beo/parts/food`, sent);
S.assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
const p = await A.call('GET', `/events/${id}/beo/programme`);
st.setup = { at: new Date().toISOString(), changed: r.body.changed, rows: p.body.programme.rows.map(rowSummary) };
save();
return { party: st.party, before: st.before, setup: st.setup };
