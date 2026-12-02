// A new activity "Birthday cake" at the cake's minute: the same-moment guard refuses it and
// offers the Cake moment row instead; nothing is added.
const { A, st, save, panel, shot, redact, rowCells, randomUUID } = S;
const id = st.party.id;
st.mark = 'cake-guard';
const cakeRow = st.setup.rows.find((x) => (x.keys ?? []).includes('cake'));
S.assert.ok(cakeRow, 'the party has a Cake moment row');
const now = await A.inPage('GET', `/events/${id}/beo/programme`);
const activityId = randomUUID();
const sent = { version: now.body.version, activities: [{ id: activityId, name: 'Birthday cake', time: '16:00' }] };
const r = await A.inPage('PUT', `/events/${id}/beo/programme`, sent);
const after = await A.inPage('GET', `/events/${id}/beo/programme`);
const added = after.body.programme.rows.filter((x) => x.activity?.id === activityId || /^Birthday cake$/i.test(x.label ?? ''));
st.cakeGuard = { at: new Date().toISOString(), cakeRowTime: cakeRow.time, sent, status: r.status, body: r.body, versionUnchanged: after.body.version === now.body.version, addedRows: added.length };
save();
S.assert.equal(cakeRow.time, '16:00', 'the Cake moment is at 16:00 on this party');
S.assert.equal(r.status, 409, JSON.stringify(redact(r.body)).slice(0, 400));
S.assert.equal(r.body.code, 'BEO_PROGRAMME_SAME_MOMENT');
S.assert.equal(r.body.key, 'cake');
S.assert.equal(added.length, 0, 'nothing added');
S.assert.ok(st.cakeGuard.versionUnchanged, 'nothing written');
const short = (v) => `${v.slice(0, 12)}…`;
await panel(A, 'A new activity "Birthday cake" at 16:00: the guard offers the Cake moment', [
  { method: 'PUT', path: `/api/events/${id}/beo/programme`, status: r.status, sent: JSON.stringify({ ...sent, version: short(sent.version) }), answer: JSON.stringify(r.body, null, 1) },
  { method: 'GET', path: `/api/events/${id}/beo/programme`, status: after.status, answer: JSON.stringify({ versionUnchanged: st.cakeGuard.versionUnchanged, rowsNamedBirthdayCake: added.length }), list: after.body.programme.rows.filter((x) => x.time === '16:00').map((x) => ({ cells: rowCells(x), mark: (x.keys ?? []).includes('cake') })) },
], 'Refused before anything is written; the window (D4) offers "Add these words to “Cake moment”" or "Keep as its own activity".');
await shot(A, 'p4-cake-guard-409.png');
return redact(st.cakeGuard);
