// (a) The ZZ TEST manager's first sign-in: the launcher asks for a new password (the temporary one
// is single use), the manager chooses one (held in memory only), signs in again and enters the HR
// app through the hand-off, as a person would.
const { st, save, LAUNCHER, write, newContext, callOn, appSession, randomUUID } = S;
st.phase = '02-manager-sign-in';
const ctx = await newContext({ width: 1440, height: 1000 });
S.M0 = { ctx, callOrigin: callOn(ctx) };
const first = await S.M0.callOrigin(LAUNCHER, 'POST', '/auth/sign-in', { phone: S.managerCreds.phone, password: S.managerCreds.password });
const out = { firstSignIn: first.status, mustChange: first.body?.mustChangePassword ?? first.body?.account?.mustChangePassword ?? null };
S.assert.equal(first.status, 200, `first sign-in ${first.status} ${first.body?.error?.code ?? ''}`);
const chosen = `Zz1133-${randomUUID().slice(0, 18)}`;
const changed = await write(S.M0, LAUNCHER, 'POST', '/auth/change-password', { currentPassword: S.managerCreds.password, password: chosen });
out.changePassword = changed.status;
S.assert.ok(changed.status === 200 || changed.status === 204, `change password ${changed.status} ${changed.body?.error?.code ?? ''}`);
S.managerCreds = { phone: S.managerCreds.phone, password: chosen };
await S.M0.callOrigin(LAUNCHER, 'POST', '/auth/sign-out', {}).catch(() => null);
await ctx.close().catch(() => {});
S.M0 = null;
const M = await appSession({ width: 1440, height: 1000 }, S.managerCreds);
if (M.refused) { out.refused = M; st.manager = out; save(); return out; }
S.M = M;
S.sessions = { ...S.sessions, M };
out.role = M.role;
out.appHandoff = 200;
const branches = await M.call('GET', '/branches');
out.branchList = { status: branches.status, count: Array.isArray(branches.body) ? branches.body.length : null, onlyOwn: Array.isArray(branches.body) && branches.body.every((b) => b.id === S.mine.branchId) };
st.manager = out;
save();
return out;
