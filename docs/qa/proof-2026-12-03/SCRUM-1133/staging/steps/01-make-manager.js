// (setup) As the administrator: the park's branches are read (their names and addresses become
// masks), then the proof makes its own branch "ZZ TEST SCRUM-1133", a ZZ TEST employee in it, and
// a manager login for that employee on that branch only (the HR app's own "Enable login", which
// provisions the launcher sign-in with a temporary password: nothing is sent to anyone).
const { st, save, A, write, mine, APP, randomUUID, addPhrase, OWN_BRANCH, OWN_PERSON } = S;
st.phase = '01-make-manager';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
for (const b of branches.body) { addPhrase(b.name); addPhrase(b.address); }
const real = branches.body.filter((b) => !/^ZZ TEST/i.test(b.name) && !b.archived);
S.assert.ok(real.length >= 2, 'two real branches of this park group');
S.other = { id: real[0].id, operatorId: real[0].operatorId };
S.other2 = real[1] ? { id: real[1].id } : null;
const existing = branches.body.find((b) => b.name === OWN_BRANCH);
S.assert.ok(!existing, 'no ZZ TEST SCRUM-1133 branch is left from before');
const made = await write(A, APP, 'POST', '/branches', { name: OWN_BRANCH, address: 'ZZ TEST address, not a real place', operatorId: real[0].operatorId ?? null, timezone: 'Asia/Bangkok' });
S.assert.equal(made.status, 201, `branch create ${made.status}`);
mine.branchId = made.body.id;
const emp = await write(A, APP, 'POST', '/employees', { fullName: OWN_PERSON, nickname: 'ZZ TEST 1133', email: 'zz-test-scrum-1133@example.com', branchId: mine.branchId });
S.assert.ok(emp.status === 201 || emp.status === 200, `employee create ${emp.status} ${JSON.stringify(emp.body?.message ?? '')}`);
mine.employeeId = emp.body.id;
let login = null; let phone = null;
for (const candidate of ['+66611133001', '+66611133002', '+66611133003']) {
  login = await write(A, APP, 'POST', `/employees/${mine.employeeId}/enable-login`, {
    actionId: randomUUID(), phone: candidate, accessLevel: 'MANAGER', branchScope: 'SELECTED', branchIds: [mine.branchId],
    enableHrModule: true, enableCoreModule: true,
  });
  if (login.status === 200 || login.status === 201) { phone = candidate; break; }
  if (login.status !== 409) break;
}
S.assert.ok(phone, `enable login ${login?.status} ${JSON.stringify(login?.body?.message ?? login?.body?.code ?? '')}`);
mine.accountId = login.body.accountId;
mine.userId = login.body.userId;
S.managerCreds = { phone, password: login.body.temporaryPassword };
S.assert.ok(S.managerCreds.password, 'a temporary password came back');
st.made = { branch: 'ZZ TEST SCRUM-1133', employee: OWN_PERSON, login: 'MANAGER, selected branch: the ZZ TEST branch only', platformManaged: login.body.platformManaged, replayed: login.body.replayed, at: new Date().toISOString() };
save();
return { realBranches: real.length, made: st.made };
