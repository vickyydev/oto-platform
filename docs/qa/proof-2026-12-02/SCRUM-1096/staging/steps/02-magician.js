// The Programme window's one Save adds an activity: "ZZ TEST Magician" at 15:00, run by an
// outside company, with two of a role beside it; its id is minted on the device (as D4 will).
const { A, st, save, panel, shot, redact, rowCells, rowSummary, randomUUID } = S;
const id = st.party.id;
st.mark = 'magician';
const roles = await A.inPage('GET', '/beo/roles');
S.assert.equal(roles.status, 200, `roles ${roles.status}`);
const list = Array.isArray(roles.body) ? roles.body : (roles.body?.roles ?? []);
const role = list.find((r) => /animat|host|staff/i.test(r.name ?? '')) ?? list[0];
S.assert.ok(role?.id, 'a role of the park group');
const activityId = randomUUID();
const sent = {
  version: st.setup.version,
  activities: [{ id: activityId, name: 'ZZ TEST Magician', time: '15:00', note: 'ZZ TEST photo after the show', outsideCompany: true, people: [{ type: 'role', id: role.id, count: 2 }] }],
};
const r = await A.inPage('PUT', `/events/${id}/beo/programme`, sent);
st.magician = { at: new Date().toISOString(), activityId, role: { id: role.id, name: role.name }, sent, status: r.status, changed: r.body?.changed ?? null, version: r.body?.version ?? null, error: r.body?.error ?? null };
save();
S.assert.equal(r.status, 200, JSON.stringify(redact(r.body)).slice(0, 400));
const rows = r.body.programme.rows;
const mine = rows.filter((x) => x.activity?.id === activityId);
S.assert.equal(mine.length, 1, 'the activity is one row');
S.assert.equal(mine[0].time, '15:00');
S.assert.equal(mine[0].outsideCompany, true);
st.magician.row = rowSummary(mine[0]);
st.magician.people = mine[0].people ?? null;
st.magician.person = mine[0].person ?? null;
save();
const short = (v) => `${v.slice(0, 12)}…`;
await panel(A, 'Programme window Save: add "ZZ TEST Magician" at 15:00, outside company, two of a role', [
  {
    method: 'PUT', path: `/api/events/${id}/beo/programme`, status: r.status,
    sent: JSON.stringify({ ...sent, version: short(sent.version) }),
    answer: JSON.stringify({ part: r.body.part, version: short(r.body.version), changed: r.body.changed, magicianRow: { time: mine[0].time, label: mine[0].label, outsideCompany: mine[0].outsideCompany, person: mine[0].person, words: mine[0].words, key: mine[0].key } }),
    list: rows.map((x) => ({ cells: rowCells(x), mark: x.activity?.id === activityId })),
  },
], 'Saved: the new row sits at 15:00 in the one list.');
await shot(A, 'p2-magician-added.png');
return redact(st.magician);
