// Harness change made during the run (the first window step found no record parts: since SCRUM-1101 a
// party made after that release opens in the new party's steps until they are finished). As the
// SCRUM-1131 proof did, the invented party's steps are finished through the app's own route (the More
// menu's "Open as a record" posts the same), so it opens as the record. Only this invented party.
const { A, st, save } = S;
st.phase = '02b-finish-steps';
const id = st.party.id;
const r = await A.call('POST', `/events/${id}/beo/steps/finish`, {});
S.assert.ok([200, 204].includes(r.status), `steps/finish: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
const beo = await A.call('GET', `/events/${id}/beo`);
st.party.stepsDoneAt = beo.body.beoStepsDoneAt ?? null;
save();
S.assert.ok(st.party.stepsDoneAt, 'the steps are finished');
return { status: r.status, stepsDoneAt: st.party.stepsDoneAt };
