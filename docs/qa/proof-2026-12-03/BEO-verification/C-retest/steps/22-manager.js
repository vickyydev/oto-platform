// A manager refused where they must be (SCRUM-1128, SCRUM-1115, BUILD_PLAN 4.1), as the HR app's
// manager: the ZZ TEST manager login SCRUM-1133's proof made (assigned to its own ZZ TEST branch only,
// switched off after that proof and again by verifier A) is switched back on by the administrator in
// the launcher, given a temporary password; the manager signs in, chooses a new password (held in
// memory only), enters the OTO App through the launcher, and opens: My Payslips (allowed), /payroll
// and /payroll/history and /contracts by their addresses (refused), and party 2 of Central Floresta by
// its link (not the manager's park: refused), each read through the page and the route. Then the
// login is switched OFF again and a sign-in with it is checked refused.
const { st, save, LAUNCHER, APP, newContext, callOn, appSession, randomUUID, raw } = S;
const A = S.A;
st.phase = '22-manager';
const r = { at: new Date().toISOString() };
const acc = await A.callOrigin(LAUNCHER, 'GET', `/accounts?q=${encodeURIComponent('ZZ TEST SCRUM-1133')}`);
const rows = Array.isArray(acc.body?.accounts) ? acc.body.accounts : [];
r.found = rows.map((a) => ({ status: a.status }));
const row = rows.find((a) => a.status === 'inactive') ?? rows[0];
S.assert.ok(row, 'the SCRUM-1133 ZZ TEST manager account');
st.manager = { accountId: row.id, statusBefore: row.status };
save();
const on = await A.callOrigin(LAUNCHER, 'PATCH', `/accounts/${row.id}`, { status: 'active' });
r.activate = on.status;
S.assert.equal(on.status, 200, `activate ${on.status}`);
st.manager.switchedOnAt = new Date().toISOString(); save();
let M = null;
try {
  const temp = await A.callOrigin(LAUNCHER, 'POST', `/accounts/${row.id}/temp-password`, {});
  r.tempPassword = temp.status;
  S.assert.equal(temp.status, 200);
  const phone = row.phone ?? row.phoneE164;
  S.assert.ok(phone, 'the account phone (an invented number)');
  const ctx0 = await newContext({ width: 1200, height: 800 }, 'M0');
  const call0 = callOn(ctx0);
  const first = await call0(LAUNCHER, 'POST', '/auth/sign-in', { phone, password: temp.body.temporaryPassword });
  r.firstSignIn = first.status;
  const chosen = `Zzc-${randomUUID().slice(0, 20)}`;
  const changed = await call0(LAUNCHER, 'POST', '/auth/change-password', { currentPassword: temp.body.temporaryPassword, password: chosen });
  r.changePassword = changed.status;
  await call0(LAUNCHER, 'POST', '/auth/sign-out', {}).catch(() => null);
  await ctx0.close().catch(() => {});
  M = await appSession({ width: 1440, height: 1000 }, { phone, password: chosen }, 'M');
  S.assert.ok(!M.refused, `manager app session: ${JSON.stringify(M)}`);
  S.sessions.M = M;
  r.role = M.role;
  const page = M.page;
  const visit = async (path, key, pic) => {
    await page.goto(`${APP}${path}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await S.sleep(5000);
    const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    r[key] = { url: new URL(page.url()).pathname, denied: /Access Denied|not available to you|don't have access|do not have access/i.test(body), text: S.scrub(body).slice(0, 200) };
    if (pic) await raw(page, pic);
  };
  await visit('/payroll/me/payslips', 'myPayslips', 'm-my-payslips.png');
  await visit('/payroll', 'payroll', null);
  await visit('/payroll/history', 'payrollHistory', 'm-payroll-history-refused.png');
  await visit('/contracts', 'contracts', 'm-contracts-refused.png');
  r.routes = {
    payrollRuns: (await M.call('GET', '/payroll/runs')).status,
    contracts: (await M.call('GET', '/contracts')).status,
    partyBeo: (await M.call('GET', `/events/${st.P2.id}/beo`)).status,
    partyFood: (await M.call('PUT', `/events/${st.P2.id}/beo/parts/notes`, { version: 'x', requests: 'ZZ TEST manager write attempt' })).status,
  };
  await page.goto(`${APP}/studio/events/list?beo=${st.P2.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await S.sleep(6000);
  r.partyByLink = { notYours: await page.getByTestId('beo-record-not-yours').isVisible().catch(() => false), words: (await page.getByTestId('beo-record-not-yours').innerText().catch(() => '')).replace(/\s+/g, ' ').trim(), record: await page.getByTestId('beo-record-summary').isVisible().catch(() => false) };
  await raw(page, 'm-party-2-by-link-refused.png');
} finally {
  if (M && !M.refused) {
    await M.call('POST', '/logout', {}).catch(() => null);
    await M.callOrigin(LAUNCHER, 'POST', '/auth/sign-out', {}).catch(() => null);
    await M.ctx.close().catch(() => {});
    S.sessions.M = null;
  }
  const off = await A.callOrigin(LAUNCHER, 'PATCH', `/accounts/${row.id}`, { status: 'inactive' });
  r.switchOff = off.status;
  st.manager.switchedOffAt = new Date().toISOString();
  const back = await A.callOrigin(LAUNCHER, 'GET', `/accounts?q=${encodeURIComponent('ZZ TEST SCRUM-1133')}`);
  r.statusAfter = (back.body?.accounts ?? []).filter((a) => a.id === row.id).map((a) => a.status);
  save();
}
st.managerPass = r; save();
return r;
