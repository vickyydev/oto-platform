// Since SCRUM-1101 landed (between attempt 01 and attempt 02), a party made after its release opens
// in the new party's steps until they are finished. The proof's own party is a party made by hand
// for the proof: its steps are finished through the app's own route (the More menu's "Open as a
// record" posts the same), so it opens as the record, as in attempt 01. Only this invented party.
const { A, st, save, write } = S;
st.phase = '02b-finish-steps';
const id = st.mine.id;
const r = await write('POST', `/events/${id}/beo/steps/finish`, {});
S.assert.ok([200, 204].includes(r.status), `steps/finish: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
const beo = await A.call('GET', `/events/${id}/beo`);
st.mine.stepsDoneAt = beo.body.beoStepsDoneAt ?? null;
save();
S.assert.ok(st.mine.stepsDoneAt, 'the steps are finished');
return { status: r.status, stepsDoneAt: st.mine.stepsDoneAt };
