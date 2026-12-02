// A Save from a window opened before the steps above (the version read at step 1): refused
// 409 naming who changed the Programme and when; nothing of it is written.
const { A, st, save, panel, shot, redact } = S;
const id = st.party.id;
st.mark = 'stale-version';
const now = await A.inPage('GET', `/events/${id}/beo/programme`);
const sent = { version: st.setup.version, words: [{ key: 'cake', words: 'ZZ TEST sparklers' }] };
const r = await A.inPage('PUT', `/events/${id}/beo/programme`, sent);
const after = await A.inPage('GET', `/events/${id}/beo/programme`);
const cake = after.body.programme.rows.find((x) => (x.keys ?? []).includes('cake'));
const words = r.body?.error ?? '';
st.stale = {
  at: new Date().toISOString(), status: r.status, code: r.body?.code ?? null, part: r.body?.part ?? null,
  errorWords: redact(words), namesTheAccount: A.names.some((n) => words.includes(n)),
  versionNowBefore: now.body.version, versionAfter: after.body.version, unchanged: now.body.version === after.body.version,
  cakeWordsAfter: cake?.words ?? null,
};
save();
S.assert.equal(r.status, 409, JSON.stringify(redact(r.body)).slice(0, 400));
S.assert.equal(r.body.code, 'BEO_PART_CHANGED');
S.assert.equal(r.body.part, 'programme');
S.assert.match(words, /^Changed by .+ at \d{2}:\d{2}$/);
S.assert.ok(st.stale.unchanged, 'nothing written');
S.assert.notEqual(cake?.words ?? null, 'ZZ TEST sparklers');
const short = (v) => (v ? `${v.slice(0, 12)}…` : v);
await panel(A, 'A Save with the version read before the steps above: refused', [
  { method: 'PUT', path: `/api/events/${id}/beo/programme`, status: r.status, sent: JSON.stringify({ ...sent, version: `${short(sent.version)} (read at step 1b)` }), answer: JSON.stringify({ ...r.body, version: short(r.body.version) }, null, 1) },
  { method: 'GET', path: `/api/events/${id}/beo/programme`, status: after.status, answer: JSON.stringify({ versionUnchanged: st.stale.unchanged, cakeWords: cake?.words ?? null }) },
], 'Refused naming who changed the Programme and when (the signed-in account, masked); the cake row was not given the words.');
await shot(A, 'p7-old-version-refused-409.png');
return redact(st.stale);
