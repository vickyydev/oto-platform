// 9b. As the ZZ TEST manager: the menu; My Payslips (its own empty page: the login is invented, so no
// payslip of anyone's is shown); another payroll page by its address (refused); the Branches page
// (tools for the assigned branch, none of the administrator's controls; the Kiosk URL copied, no
// kiosk code made); a page the access limit closed (Contracts) refused; the Events page; party A of
// Central Floresta by its link (not the manager's park: refused).
const { st, save, APP, shot } = S;
const M = S.M;
st.phase = '28-manager-pages';
const page = M.page;
const r = { at: new Date().toISOString() };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await S.sleep(5000);
const navLinks = async () => page.locator('nav a, aside a, header a, [role="navigation"] a').evaluateAll((els) => [...new Set(els.filter((e) => e.offsetParent !== null).map((e) => `${e.textContent?.replace(/\s+/g, ' ').trim()} -> ${e.getAttribute('href')}`))]);
r.landing = new URL(page.url()).pathname;
r.topNav = await navLinks();
// Open each top section so its menu shows, and read again.
for (const name of ['HR', 'Ops', 'Setup', 'Events', 'Today']) {
  const b = page.getByRole('link', { name: new RegExp(`^${name}$`) }).first();
  if (await b.isVisible().catch(() => false)) { await b.click(); await S.sleep(2500); r[`menu${name}`] = await navLinks(); }
}
await shot(page, 'a43-manager-menu.png', { what: 'the ZZ TEST manager\'s HR menu' });
const visit = async (path, key, pic, what) => {
  await page.goto(`${APP}${path}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await S.sleep(5000);
  const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
  r[key] = { url: new URL(page.url()).pathname, denied: /Access Denied|not available to you|don't have access|do not have access/i.test(body), text: body.slice(0, 300) };
  if (pic) await shot(page, pic, { what });
};
await visit('/payroll/me/payslips', 'myPayslips', 'a44-manager-my-payslips.png', 'the manager\'s My Payslips: opens, its own (empty) list');
await visit('/payroll', 'payrollHub', null);
await visit('/payroll/history', 'payrollHistory', 'a45-manager-payroll-refused.png', 'another payroll page by its address: refused');
await visit('/contracts', 'contracts', null);
// Branches.
await page.goto(`${APP}/branches`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByRole('heading', { name: 'Branches', exact: true }).first().waitFor({ timeout: 60000 }).catch(() => {});
await S.sleep(3000);
const own = st.parks.find((p) => p.name === 'ZZ TEST SCRUM-1133');
r.branchesPage = {
  headers: (await page.locator('table thead th').allInnerTexts()).map((t) => t.trim()),
  rows: await page.locator('[data-testid^="row-branch-"]').count(),
  addBranch: await page.getByRole('button', { name: /Add Branch/i }).count(),
  setUpTimeClock: await page.getByRole('button', { name: /Set up time clock/i }).count(),
  editLogoDelete: await page.locator('[data-testid^="button-edit-branch-"],[data-testid^="button-logo-branch-"],[data-testid^="button-delete-branch-"]').count(),
  copyKiosk: await page.locator(`[data-testid="button-copy-kiosk-${own.id}"]`).count(),
  qr: await page.locator(`[data-testid="button-qr-${own.id}"]`).count(),
  kioskSetup: await page.locator(`[data-testid="button-reception-kiosk-${own.id}"]`).count(),
};
if (r.branchesPage.copyKiosk) {
  await page.locator(`[data-testid="button-copy-kiosk-${own.id}"]`).click();
  await S.sleep(800);
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
  r.branchesPage.copiedIsKioskUrl = clip === `${APP}/kiosk/${own.id}`;
}
await shot(page, 'a46-manager-branches.png', { what: 'the manager\'s Branches page: the assigned ZZ TEST branch with its tools, no administrator controls' });
// Events, and party A by its link.
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await S.sleep(5000);
r.events = { url: new URL(page.url()).pathname, newEvent: await page.getByTestId('button-create-event').count(), cards: await page.locator('[data-testid^="card-event-"]').count() };
await page.goto(`${APP}/studio/events/list?beo=${st.party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await S.sleep(6000);
r.partyAByLink = {
  notYours: await page.getByTestId('beo-record-not-yours').isVisible().catch(() => false),
  words: (await page.getByTestId('beo-record-not-yours').innerText().catch(() => '')).replace(/\s+/g, ' ').trim(),
  record: await page.getByTestId('beo-record-summary').isVisible().catch(() => false),
  api: (await M.call('GET', `/events/${st.party.id}/beo`)).status,
};
await shot(page, 'a47-manager-party-a-refused.png', { what: 'the manager opens a Central Floresta party by its link: not available', hideList: true });
st.managerPages = r; save();
return r;
