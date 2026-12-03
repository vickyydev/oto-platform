// Clean-up. The ZZ TEST manager signs out and is switched off again in the launcher (which also turns
// its HR app login off); a sign-in with its password is then refused. Every invented party this pass
// made (party A, party B archived, the Chalong party, the manager's party) is deleted through the
// app's own route and read back. The record switch is read against step 02. The earlier proofs' ZZ
// TEST parties this pass only read are read back unchanged where it opened them.
const { st, save, APP, LAUNCHER } = S;
const A = S.A;
st.phase = '32-cleanup';
const out = { at: new Date().toISOString() };
if (S.M) {
  out.managerLogout = (await S.M.callOrigin(APP, 'POST', '/logout', {}).catch(() => ({ status: null }))).status;
  out.managerLauncherSignOut = (await S.M.callOrigin(LAUNCHER, 'POST', '/auth/sign-out', {}).catch(() => ({ status: null }))).status;
  await S.M.ctx.close().catch(() => {});
  delete S.sessions.M; S.M = null;
}
if (st.manager?.accountId) {
  out.managerOff = (await A.callOrigin(LAUNCHER, 'PATCH', `/accounts/${st.manager.accountId}`, { status: 'inactive' })).status;
  const tryAgain = await S.appSession({ width: 1200, height: 800 }, S.managerCreds, 'M2');
  out.managerSignInAfter = tryAgain.refused ? { refused: true, stage: tryAgain.stage, status: tryAgain.status, code: tryAgain.code ?? null } : { refused: false };
  if (!tryAgain.refused) await tryAgain.ctx.close().catch(() => {});
  const acc = await A.callOrigin(LAUNCHER, 'GET', `/accounts?q=${encodeURIComponent('ZZ TEST SCRUM-1133')}`);
  out.managerAccountNow = (acc.body?.accounts ?? []).find((a) => a.id === st.manager.accountId)?.status ?? null;
}
out.deleted = [];
for (const c of st.created) {
  const del = await A.call('DELETE', `/admin/events/${c.id}`);
  const back = await A.call('GET', `/admin/events/${c.id}`);
  out.deleted.push({ title: c.title, delete: del.status, readBack: back.status, message: del.body?.message ? S.scrub(String(del.body.message).slice(0, 160)) : null });
}
const all = (await A.call('GET', '/admin/events?range=all')).body;
out.leftAfter = all.filter((e) => /^ZZ TEST VERIFY/.test(e.title || '')).map((e) => e.title);
const view = await A.call('GET', '/beo/record-view');
out.switchSame = JSON.stringify(view.body.parks) === JSON.stringify(st.recordViewBefore.parks);
out.switchParks = view.body.parks;
out.runtimeAtEnd = (await A.call('GET', '/qa-reports/config')).body?.version ?? null;
out.blockedTotal = st.blocked.length;
out.blocked = st.blocked.map((b) => `${b.method ?? 'POST'} ${b.path} (${b.why}, ${b.step})`);
st.cleanup = out; save();
return out;
