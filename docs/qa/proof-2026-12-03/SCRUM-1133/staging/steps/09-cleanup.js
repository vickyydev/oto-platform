// Clean-up: the ZZ TEST manager signs out; the administrator deactivates the ZZ TEST launcher
// account (which also ends its sessions and turns its HR app user off), deletes the ZZ TEST
// employee and then the ZZ TEST branch; each is read back. Only records this proof made are touched.
const { st, save, APP, LAUNCHER, A, write, mine, OWN_BRANCH } = S;
st.phase = '09-cleanup';
const out = {};
if (S.M) {
  out.managerLogout = (await S.M.callOrigin(APP, 'POST', '/logout', {}).catch(() => ({ status: null }))).status;
  out.managerLauncherSignOut = (await S.M.callOrigin(LAUNCHER, 'POST', '/auth/sign-out', {}).catch(() => ({ status: null }))).status;
  await S.M.ctx.close().catch(() => {});
  delete S.sessions.M; S.M = null;
}
if (mine.accountId) out.deactivateAccount = (await write(A, LAUNCHER, 'PATCH', `/accounts/${mine.accountId}`, { status: 'inactive' })).status;
if (mine.employeeId) {
  const d = await write(A, APP, 'DELETE', `/employees/${mine.employeeId}`);
  out.deleteEmployee = { status: d.status, message: d.body?.message ? S.scrub(String(d.body.message).slice(0, 200)) : null };
}
if (mine.branchId) {
  const d = await write(A, APP, 'DELETE', `/branches/${mine.branchId}`);
  out.deleteBranch = { status: d.status, message: d.body?.message ? S.scrub(String(d.body.message).slice(0, 240)) : null };
}
const branches = await A.call('GET', '/branches');
out.readBack = {
  branchListed: Array.isArray(branches.body) && branches.body.some((b) => b.id === mine.branchId || b.name === OWN_BRANCH),
  employee: mine.employeeId ? (await A.call('GET', `/employees/${mine.employeeId}`)).status : null,
};
if (mine.accountId) {
  const acc = await A.callOrigin(LAUNCHER, 'GET', `/accounts?q=${encodeURIComponent('ZZ TEST SCRUM-1133')}`);
  const row = Array.isArray(acc.body?.accounts) ? acc.body.accounts.find((a) => a.id === mine.accountId) : null;
  out.readBack.account = { status: acc.status, found: !!row, accountStatus: row?.status ?? null };
}
const tryAgain = await S.appSession({ width: 1200, height: 800 }, S.managerCreds);
out.readBack.managerSignInAfter = tryAgain.refused ? { refused: true, stage: tryAgain.stage, status: tryAgain.status, code: tryAgain.code ?? null } : { refused: false };
if (!tryAgain.refused) await tryAgain.ctx.close().catch(() => {});
st.cleanup = out;
save();
return out;
