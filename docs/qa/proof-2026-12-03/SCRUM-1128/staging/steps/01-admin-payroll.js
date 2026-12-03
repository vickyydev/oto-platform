// (b) The administrator's payroll, as before: the Payroll section of the menu (every payroll page
// and My Payslips) and the payroll hub. Read only. The hub's month cards (company names, run
// states) and anything with a figure are masked; no payslip is opened (the harness aborts any
// request for a payslip file).
const { A, st, save, APP, shot } = S;
st.phase = '01-admin-payroll';
const page = A.page;
const own = await A.call('GET', '/payroll/me/payslips');
const hist = await A.call('GET', '/payroll/history');
const perms = await A.call('GET', '/permissions/me');
st.admin = {
  role: A.role,
  ownPayslips: { status: own.status, linked: own.body ? own.body.employee != null : null, count: Array.isArray(own.body?.payslips) ? own.body.payslips.length : null },
  history: { status: hist.status },
  permissionsMe: perms.status,
};
save();
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/payroll`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('page-payroll-hub').waitFor({ timeout: 90000 });
await S.sleep(2500);
const toggle = page.getByTestId('section-toggle-payroll');
const items = async () => (await page.locator('[data-testid^="nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid'))));
const before = await items();
if (!before.includes('nav-my-payslips') && (await toggle.count())) { await toggle.click(); await S.sleep(800); }
const navAll = await items();
const payrollNav = ['nav-payroll', 'nav-run-payroll', 'nav-payroll-profiles', 'nav-history-&-payslips', 'nav-statutory-documents', 'nav-payroll-setup', 'nav-my-payslips'].filter((t) => navAll.includes(t));
st.admin.payrollMenu = payrollNav;
save();
S.assert.ok(payrollNav.includes('nav-my-payslips') && payrollNav.includes('nav-run-payroll'), `the admin's payroll menu: ${payrollNav.join(', ')}`);
// Mask the month cards whole, and any element of the page body whose own text holds a digit.
await page.evaluate(() => {
  for (const el of document.querySelectorAll('[data-testid^="hub-month-"]')) el.setAttribute('data-proof-mask', '1');
  const main = document.querySelector('[data-testid="page-payroll-hub"]');
  for (const el of main ? main.querySelectorAll('*') : []) {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('');
    if (/\d|฿/.test(own)) el.setAttribute('data-proof-mask', '1');
  }
});
await shot(page, 'SCRUM-1128', 'p01-admin-payroll-hub-and-menu.png', { what: "The administrator's payroll as before: the Payroll section of the menu with every payroll page and My Payslips, and the payroll hub; the month cards and every figure masked" });
return st.admin;
