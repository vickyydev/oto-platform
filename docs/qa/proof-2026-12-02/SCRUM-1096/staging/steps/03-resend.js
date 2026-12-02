// The same Save sent again (a double press, a retry after a lost answer): the same body, the
// same device id, the version it was sent with the first time. Stored once: answered as saved
// with nothing changed, one "ZZ TEST Magician" activity, one row.
const { A, st, save, panel, shot, redact, rowCells } = S;
const id = st.party.id;
st.mark = 'resend';
const sent = st.magician.sent;
const r = await A.inPage('PUT', `/events/${id}/beo/programme`, sent);
const items = await A.inPage('GET', `/events/${id}/beo/entertainment-items`);
const p = await A.inPage('GET', `/events/${id}/beo/programme`);
const named = (items.body ?? []).filter((x) => /ZZ TEST Magician/i.test(x.customName ?? x.name ?? x.title ?? ''));
const rows = p.body.programme.rows.filter((x) => /ZZ TEST Magician/i.test(x.label ?? ''));
st.resend = { at: new Date().toISOString(), status: r.status, changed: r.body?.changed ?? null, version: r.body?.version ?? null, error: r.body?.error ?? null, storedActivities: named.length, storedIds: named.map((x) => x.id), programmeRows: rows.length, itemsStatus: items.status };
save();
S.assert.equal(r.status, 200, JSON.stringify(redact(r.body)).slice(0, 400));
S.assert.deepEqual(r.body.changed, [], 'nothing changed by the second send');
S.assert.equal(named.length, 1, 'one stored activity');
S.assert.equal(named[0].id, st.magician.activityId, 'stored under the device id');
S.assert.equal(rows.length, 1, 'one programme row');
const short = (v) => `${v.slice(0, 12)}…`;
await panel(A, 'The same Save sent again, the same device id: stored once', [
  { method: 'PUT', path: `/api/events/${id}/beo/programme`, status: r.status, sent: `the same body as the first send: version ${short(sent.version)}, activity id ${sent.activities[0].id}`, answer: JSON.stringify({ part: r.body.part, changed: r.body.changed, version: short(r.body.version) }) },
  { method: 'GET', path: `/api/events/${id}/beo/entertainment-items`, status: items.status, answer: JSON.stringify({ storedActivitiesNamedZZTestMagician: named.length, ids: named.map((x) => x.id) }) },
  { method: 'GET', path: `/api/events/${id}/beo/programme`, status: p.status, answer: JSON.stringify({ rowsNamedZZTestMagician: rows.length }), list: rows.map((x) => ({ cells: rowCells(x), mark: true })) },
], 'Answered as saved with nothing changed; still one activity and one row.');
await shot(A, 'p3-resend-stored-once.png');
return redact(st.resend);
