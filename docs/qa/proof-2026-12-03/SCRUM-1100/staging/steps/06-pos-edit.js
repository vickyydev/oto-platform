// AFTER the release, (d). The POS at "ZZ TEST SCRUM-718 path" (reception) on an invented party
// with programme rows: the party page lists them under Programme; Edit party has no Activities box
// to type in; one harmless change (the Decoration) is saved, the request the till sends is read (no
// `activities` in it), and the party's programme in the HR app is read before and after: unchanged
// (same rows, same Programme version). The Decoration is put back afterwards with a second Save
// (the POS notes are the OTO App's: the till does not save them).
// No money field is touched; nothing is printed (no slip button is pressed; the party's day is
// not today).
const { st, save, A } = S;
st.phase = '06-pos-edit';
const before = JSON.parse(S.fs.readFileSync(`${S.OUT}/../before/before.json`, 'utf8'));
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
const cands = [];
if (!st.editParty) {
for (const p of before.zz.filter((x) => ['birthday', 'private_event'].includes(x.eventType) && x.eventDate !== today)) {
  const r = await A.call('GET', `/events/${p.id}/beo/programme`);
  const rows = (r.body?.programme?.rows ?? r.body?.programme ?? []);
  const n = Array.isArray(rows) ? rows.filter((x) => x && (x.kind === 'activity' || x.source === 'activity' || x.activityId || x.outsideCompany !== undefined)).length : 0;
  cands.push({ ...p, programmeStatus: r.status, rows: Array.isArray(rows) ? rows.length : null, activities: n, version: r.body?.version ?? null });
}
st.programmeCandidates = cands;
const pick0 = cands.filter((c) => c.activities > 0).sort((a, b) => (a.eventDate < today) === (b.eventDate < today) ? b.activities - a.activities : (a.eventDate < today ? -1 : 1))[0];
S.assert.ok(pick0, `an invented party with programme activities: ${JSON.stringify(cands.map((c) => [c.title, c.eventDate, c.rows, c.activities]))}`);
st.editParty = pick0; save();
}
const pick = st.editParty;
const progBefore = await A.call('GET', `/events/${pick.id}/beo/programme`);
const rec = await S.posSession('rec', 'RECEPTION');
const till = await S.openParty('rec', pick);
const prog = till.getByTestId('party-programme');
await prog.waitFor({ timeout: 60000 });
await prog.scrollIntoViewIfNeeded();
const programmeOnPos = (await prog.innerText()).replace(/\s+/g, ' ').trim();
await S.shot(till, 'p07-pos-party-programme.png', { what: `the POS party page of ${pick.title}: the programme rows under Programme in Event info` });
// Edit party: no Activities box to type in.
const sent = [];
const onReq = (r) => { const u = new URL(r.url()); if (r.method() === 'PATCH' && /^\/api\/parties\/[0-9a-f-]+$/.test(u.pathname)) sent.push({ path: '/api/parties/:id', body: r.postData() }); };
till.on('request', onReq);
await till.getByRole('button', { name: 'Edit party' }).click();
const notes = till.getByText('Decoration', { exact: true }).locator('..').locator('textarea, input').first();
await notes.waitFor({ timeout: 30000 });
const form = {
  activitiesBox: await till.getByText('Activities', { exact: true }).count(),
  olderActivities: await till.getByTestId('party-edit-activities-older').count(),
  olderActivitiesEditable: (await till.getByTestId('party-edit-activities-older').count()) ? await till.getByTestId('party-edit-activities-older').isEditable() : null,
};
const noteBefore = await notes.inputValue();
await notes.fill(`${noteBefore ? `${noteBefore} ` : ''}ZZ TEST balloons`);
await S.shot(till, 'p08-pos-edit-party-no-activities.png', { what: 'Edit party at ZZ TEST SCRUM-718 path: no Activities box; the Decoration typed', masks: [till.getByText('WhatsApp', { exact: true }).locator('..'), till.locator('input[type=tel], input[inputmode=tel]')] });
await till.getByRole('button', { name: 'Save changes' }).click();
await S.sleep(4000);
const progAfter = await A.call('GET', `/events/${pick.id}/beo/programme`);
// Put the note back.
await till.getByRole('button', { name: 'Edit party' }).click();
const notes2 = till.getByText('Decoration', { exact: true }).locator('..').locator('textarea, input').first();
await notes2.waitFor({ timeout: 30000 });
await notes2.fill(noteBefore);
await till.getByRole('button', { name: 'Save changes' }).click();
await S.sleep(4000);
const progAfter2 = await A.call('GET', `/events/${pick.id}/beo/programme`);
till.off('request', onReq);
const strip = (b) => JSON.stringify(b?.programme ?? null);
const out = {
  party: `${pick.title} ${pick.eventDate}`, programmeOnPos, form,
  patches: sent.map((s) => ({ path: s.path, keys: Object.keys(JSON.parse(s.body ?? '{}')), hasActivities: /"activities"/.test(s.body ?? '') })),
  programmeSame: strip(progBefore.body) === strip(progAfter.body) && strip(progBefore.body) === strip(progAfter2.body),
  versionBefore: progBefore.body?.version ?? null, versionAfter: progAfter.body?.version ?? null, versionAfterRestore: progAfter2.body?.version ?? null,
  writes: st.writes.filter((w) => w.step === '06-pos-edit'),
};
st.posEdit = out; save();
return out;
