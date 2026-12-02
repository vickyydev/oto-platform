// Leave the party as found: the allergies box put back to what it held before step 1,
// through the same part route with the version now.
const { A, st, save, panel, shot, redact } = S;
const id = st.party.id;
st.mark = 'restore';
const now = await A.inPage('GET', `/events/${id}/beo`);
const sent = { version: now.body.partVersions.food, allergies: st.before.allergiesNotes };
const r = await A.inPage('PUT', `/events/${id}/beo/parts/food`, sent);
const after = await A.inPage('GET', `/events/${id}/beo`);
st.restore = {
  at: new Date().toISOString(), status: r.status, changed: r.body?.changed ?? null,
  allergiesNotes: after.body.allergiesNotes ?? null, allergy: after.body.allergy,
  versionsAfter: after.body.partVersions,
  sameAsBefore: {
    allergiesNotes: (after.body.allergiesNotes ?? null) === st.before.allergiesNotes,
    allergyState: after.body.allergy?.state === st.before.allergy?.state,
    foodVersion: after.body.partVersions.food === st.before.partVersions.food,
    eventVersion: after.body.partVersions.event === st.before.partVersions.event,
    notesVersion: after.body.partVersions.notes === st.before.partVersions.notes,
    programmeVersion: after.body.partVersions.programme === st.before.partVersions.programme,
  },
};
save();
S.assert.equal(r.status, 200, JSON.stringify(redact(r.body)).slice(0, 300));
const short = (v) => `${v.slice(0, 12)}…`;
await panel(A, 'Session A puts the allergies box back as it was found', [
  { method: 'PUT', path: `/api/events/${id}/beo/parts/food`, status: r.status, sent: JSON.stringify({ version: short(sent.version), allergies: sent.allergies }), answer: JSON.stringify({ part: r.body.part, changed: r.body.changed, allergiesNotes: r.body.allergiesNotes, allergy: r.body.allergy }, null, 1) },
  { method: 'GET', path: `/api/events/${id}/beo`, status: after.status, answer: JSON.stringify({ allergiesNotes: after.body.allergiesNotes ?? null, allergy: after.body.allergy, foodVersionAsBeforeStep1: st.restore.sameAsBefore.foodVersion }, null, 1) },
], 'Nothing recorded again: the reader says "No allergy recorded. Ask the family.", never "all clear".');
await shot(A, 'p6-restored.png');
return redact(st.restore);
