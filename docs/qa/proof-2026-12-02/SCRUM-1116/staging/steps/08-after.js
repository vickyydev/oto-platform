// After every window: the deposit state of every party with a chat read again and compared with
// step 01 (no request made, no link that did not exist before); every request the pages made that
// was not a GET, over the whole run; and what the safety net caught (it must be nothing).
const { A, st, save, SEND } = S;
st.phase = '08-after';
const changed = [];
for (const b of st.before.withChat) {
  const dep = await A.call('GET', `/events/${b.id}/beo/deposit-request`);
  const now = dep.body?.answer?.current ?? null;
  const was = b.deposit?.current ?? null;
  if ((was?.id ?? null) !== (now?.id ?? null) || (was?.state ?? null) !== (now?.state ?? null)) changed.push({ id: b.id, was: was && { id: was.id, state: was.state }, now: now && { id: now.id, state: now.state } });
}
const mila = await A.call('GET', `/events/${st.mila.id}/beo/deposit-request`);
const milaWas = st.before.milaDeposit?.answer?.current ?? null;
const milaNow = mila.body?.answer?.current ?? null;
const r = {
  at: new Date().toISOString(),
  partiesWithChatRead: st.before.withChat.length,
  depositChanged: changed,
  milaUnchanged: (milaWas?.id ?? null) === (milaNow?.id ?? null) && (milaWas?.state ?? null) === (milaNow?.state ?? null),
  requestsTotal: st.requests.length,
  nonGetRequests: st.requests.filter((q) => q.method !== 'GET').map((q) => `${q.step} ${q.method} ${q.path} ${q.status ?? ''}`),
  postsToSendPaths: st.requests.filter((q) => q.method === 'POST' && SEND.test(q.path)).length,
  previewReads: st.requests.filter((q) => q.method === 'GET' && /\/preview$/.test(q.path)).map((q) => `${q.step} ${q.path}${q.query ?? ''} ${q.status ?? ''}`),
  safetyNetCaught: st.sendAttempts.length,
  writesBlocked: st.blockedWrites.map((w) => `${w.step} ${w.method} ${w.path}`),
};
st.after = r; save();
S.assert.equal(r.depositChanged.length, 0, 'no deposit state moved');
S.assert.equal(r.postsToSendPaths, 0, 'no send request went out');
S.assert.equal(r.safetyNetCaught, 0, 'the safety net caught nothing');
return r;
