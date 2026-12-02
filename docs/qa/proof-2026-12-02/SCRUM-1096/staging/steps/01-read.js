// The invented party (made for SCRUM-1092's proof): its programme read as one list before
// anything is done, from the new route, with the BEO's part versions beside it.
const { A, st, save, APP, panel, shot, redact, rowCells, rowSummary } = S;
const id = '5745ae2d-031a-4465-bfa4-696e271f3ace';
st.mark = 'read';
const ev = await A.call('GET', `/admin/events/${id}`);
S.assert.equal(ev.status, 200, 'the party');
S.assert.match(ev.body.title, /^ZZ TEST Mila/);
st.party = { id, title: ev.body.title, eventDate: ev.body.eventDate, startTime: ev.body.startTime, endTime: ev.body.endTime, branchId: ev.body.branchId };
await A.page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await S.sleep(2500);
const p = await A.inPage('GET', `/events/${id}/beo/programme`);
S.assert.equal(p.status, 200, `GET programme ${p.status} ${JSON.stringify(p.body).slice(0, 200)}`);
const beo = await A.inPage('GET', `/events/${id}/beo`);
S.assert.equal(beo.status, 200);
S.assert.equal(p.body.version, p.body.partVersions.programme, 'the version is the Programme part\'s');
st.before = {
  readAt: new Date().toISOString(),
  version: p.body.version,
  partVersions: p.body.partVersions,
  rows: p.body.programme.rows.map(rowSummary),
  hidden: p.body.programme.hidden.map(rowSummary),
  untimed: p.body.programme.untimed.map(rowSummary),
  stepWords: Object.fromEntries(p.body.programme.rows.flatMap((r) => (r.members ?? []).map((m) => [m.key, m.words ?? null]))),
};
save();
const short = (v) => `${v.slice(0, 12)}…`;
await panel(A, `The party's programme as one list: "${st.party.title}" (${st.party.eventDate}, ${st.party.startTime} to ${st.party.endTime})`, [
  {
    method: 'GET', path: `/api/events/${id}/beo/programme`, status: p.status,
    answer: JSON.stringify({ version: short(p.body.version), rows: p.body.programme.rows.length, hidden: p.body.programme.hidden.length, untimed: p.body.programme.untimed.length }),
    list: p.body.programme.rows.map((r) => ({ cells: rowCells(r) })),
  },
], 'Before any step of this proof.');
await shot(A, 'p1-programme-before.png');
return redact(st.before);
