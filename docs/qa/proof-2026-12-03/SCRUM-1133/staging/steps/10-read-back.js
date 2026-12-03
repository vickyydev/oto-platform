// Read back (reads only): what this proof made and could not delete. The HR app keeps an employee
// whose login the platform linked ("Deactivate this account to preserve its HR record",
// server/lib/userDeletion.ts), and a branch that still holds an employee; so the ZZ TEST employee
// and the ZZ TEST branch stay, with the login turned off on both sides.
const { st, save, A, mine, LAUNCHER } = S;
st.phase = '10-read-back';
const users = await A.call('GET', '/users');
const user = Array.isArray(users.body) ? users.body.find((u) => u.id === mine.userId) : null;
const emp = await A.call('GET', `/employees/${mine.employeeId}`);
const acc = await A.callOrigin(LAUNCHER, 'GET', `/accounts?q=${encodeURIComponent('ZZ TEST SCRUM-1133')}`);
const row = Array.isArray(acc.body?.accounts) ? acc.body.accounts.find((a) => a.id === mine.accountId) : null;
const out = {
  hrUser: { listStatus: users.status, found: !!user, isActive: user?.isActive ?? null, role: user?.role ?? null },
  employee: { status: emp.status, employeeStatus: emp.body?.status ?? null, employmentState: emp.body?.employmentState ?? null, branchIsOwn: emp.body?.branchId === mine.branchId },
  platformAccount: { status: acc.status, found: !!row, accountStatus: row?.status ?? null },
  at: new Date().toISOString(),
};
st.readBack = out;
save();
return out;
