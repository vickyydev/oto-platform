// 9a. The manager: the ZZ TEST manager login SCRUM-1133's proof made (assigned to its own ZZ TEST
// branch only, switched off after that proof) is switched back on by the administrator in the
// launcher (account active, which also turns its HR app login back on, SCRUM-633), given a temporary
// password; the manager signs in, chooses a new password (held in memory only) and enters the OTO App
// through the launcher. It is switched off again in the clean-up step.
const { st, save, LAUNCHER, APP, newContext, callOn, appSession, randomUUID } = S;
const A = S.A;
st.phase = '27-manager-on';
const r = { at: new Date().toISOString() };
const acc = await A.callOrigin(LAUNCHER, 'GET', `/accounts?q=${encodeURIComponent('ZZ TEST SCRUM-1133')}`);
const rows = Array.isArray(acc.body?.accounts) ? acc.body.accounts : [];
r.found = rows.map((a) => ({ status: a.status, name: /ZZ TEST/.test(a.name ?? a.displayName ?? a.employee?.fullName ?? '') }));
const row = rows.find((a) => a.status === 'inactive') ?? rows[0];
S.assert.ok(row, 'the SCRUM-1133 ZZ TEST manager account');
st.manager = { accountId: row.id, statusBefore: row.status };
save();
const on = await A.callOrigin(LAUNCHER, 'PATCH', `/accounts/${row.id}`, { status: 'active' });
r.activate = on.status;
S.assert.equal(on.status, 200, `activate ${on.status} ${JSON.stringify(on.body?.error ?? '')}`);
const temp = await A.callOrigin(LAUNCHER, 'POST', `/accounts/${row.id}/temp-password`, {});
r.tempPassword = temp.status;
S.assert.equal(temp.status, 200);
const phone = row.phone ?? row.phoneE164;
S.assert.ok(phone, 'the account phone (an invented +66 6111 33 00x number)');
const ctx0 = await newContext({ width: 1200, height: 800 }, 'M0');
const call0 = callOn(ctx0);
const first = await call0(LAUNCHER, 'POST', '/auth/sign-in', { phone, password: temp.body.temporaryPassword });
r.firstSignIn = first.status;
S.assert.equal(first.status, 200);
const chosen = `Zzv-${randomUUID().slice(0, 20)}`;
const changed = await call0(LAUNCHER, 'POST', '/auth/change-password', { currentPassword: temp.body.temporaryPassword, password: chosen });
r.changePassword = changed.status;
await call0(LAUNCHER, 'POST', '/auth/sign-out', {}).catch(() => null);
await ctx0.close().catch(() => {});
S.managerCreds = { phone, password: chosen };
const M = await appSession({ width: 1440, height: 1000 }, S.managerCreds, 'M');
S.assert.ok(!M.refused, `manager app session: ${JSON.stringify(M)}`);
S.M = M; S.sessions.M = M;
r.role = M.role;
const branches = await M.call('GET', '/branches');
r.branches = Array.isArray(branches.body) ? branches.body.map((b) => b.name) : branches.status;
st.managerOn = r; save();
return r;
