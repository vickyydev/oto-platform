// Session A saves Food & Drinks through the new part route with the version it read: 200.
const { A, st, save, panel, shot, redact } = S;
const id = st.party.id;
st.mark = 'a-saves';
const sent = { version: st.readA.food, allergies: 'ZZ TEST peanuts' };
const r = await A.inPage('PUT', `/events/${id}/beo/parts/food`, sent);
st.saveA = { at: new Date().toISOString(), status: r.status, version: r.body?.version ?? null, changed: r.body?.changed ?? null, allergy: r.body?.allergy ?? null, allergiesNotes: r.body?.allergiesNotes ?? null, error: r.body?.error ?? null };
save();
S.assert.equal(r.status, 200, JSON.stringify(redact(r.body)).slice(0, 300));
const short = (v) => `${v.slice(0, 12)}…`;
await panel(A, 'Session A saves Food & Drinks (one part) with the version it read', [
  { method: 'PUT', path: `/api/events/${id}/beo/parts/food`, status: r.status, sent: JSON.stringify({ version: short(sent.version), allergies: sent.allergies }), answer: JSON.stringify({ part: r.body.part, version: short(r.body.version), changed: r.body.changed, allergiesNotes: r.body.allergiesNotes, allergy: r.body.allergy }, null, 1) },
], 'Saved: the Food & Drinks version moved.');
await shot(A, 'p2-session-a-saves-200.png');
return redact(st.saveA);
