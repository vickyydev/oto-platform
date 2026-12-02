// Session B saves Food & Drinks with the version it read before A's Save: refused 409,
// "Changed by <A's name> at HH:MM", and nothing of B's written.
const { A, B, st, save, panel, shot, redact } = S;
const id = st.party.id;
st.mark = 'b-refused';
const sent = { version: st.readB.food, allergies: 'ZZ TEST sesame' };
const r = await B.inPage('PUT', `/events/${id}/beo/parts/food`, sent);
const after = await B.inPage('GET', `/events/${id}/beo`);
const namesA = A.names;
const words = r.body?.error ?? '';
st.refusalB = {
  at: new Date().toISOString(), status: r.status, code: r.body?.code ?? null, part: r.body?.part ?? null,
  errorWords: redact(words), namesSessionA: namesA.some((n) => words.includes(n)),
  changedAt: r.body?.changedAt ?? null, versionNow: r.body?.version ?? null, sameAsAsSave: r.body?.version === st.saveA.version,
  readBack: { allergiesNotes: after.body?.allergiesNotes ?? null, allergy: after.body?.allergy ?? null, food: after.body?.partVersions?.food ?? null },
};
save();
S.assert.equal(r.status, 409, JSON.stringify(redact(r.body)).slice(0, 300));
S.assert.equal(r.body.code, 'BEO_PART_CHANGED');
S.assert.match(words, /^Changed by .+ at \d{2}:\d{2}$/);
S.assert.ok(st.refusalB.namesSessionA, 'the refusal names the person of session A');
S.assert.equal(after.body.allergiesNotes, 'ZZ TEST peanuts', 'B\'s text was not written');
const short = (v) => (v ? `${v.slice(0, 12)}…` : v);
await panel(B, 'Session B saves Food & Drinks with the version it read before A\'s Save', [
  { method: 'PUT', path: `/api/events/${id}/beo/parts/food`, status: r.status, sent: JSON.stringify({ version: short(sent.version), allergies: sent.allergies }), answer: JSON.stringify({ ...r.body, version: short(r.body.version) }, null, 1) },
  { method: 'GET', path: `/api/events/${id}/beo`, status: after.status, answer: JSON.stringify({ allergiesNotes: after.body.allergiesNotes, allergy: after.body.allergy, partVersions: { food: short(after.body.partVersions.food) } }, null, 1) },
], 'Refused: B is told who changed the part and when; A\'s text stands, B\'s was not written.');
await shot(B, 'p3-session-b-refused-409.png');
return st.refusalB;
