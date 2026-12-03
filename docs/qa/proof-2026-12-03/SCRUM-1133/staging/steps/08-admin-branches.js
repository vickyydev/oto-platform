// (c) The administrator's Branches page, unchanged: Add Branch, Logo, Name, Address, Kiosk URL,
// Check-in Tools with "Set up time clock", Created and Actions. Every real branch's logo, name and
// address cells are masked (the proof's own ZZ TEST row is left readable). Nothing is pressed.
const { st, save, APP, shot, A } = S;
st.phase = '08-admin-branches';
const page = A.page;
await page.goto(`${APP}/branches`, { waitUntil: 'domcontentloaded' });
await page.getByRole('heading', { name: 'Branches', exact: true }).first().waitFor({ timeout: 60000 });
await page.locator('[data-testid^="row-branch-"]').first().waitFor({ timeout: 60000 });
const marked = await page.evaluate(() => {
  let n = 0;
  for (const row of document.querySelectorAll('[data-testid^="row-branch-"]')) {
    const cells = row.querySelectorAll('td');
    const name = (cells[1]?.textContent ?? '').trim();
    if (/^ZZ TEST/i.test(name)) continue;
    for (const i of [0, 1, 2]) cells[i]?.setAttribute('data-proof-mask', '');
    n++;
  }
  return n;
});
const headers = (await page.locator('table thead th').allInnerTexts()).map((t) => t.trim());
const seen = {
  headers,
  rows: await page.locator('[data-testid^="row-branch-"]').count(),
  realRowsMasked: marked,
  addBranch: await page.getByRole('button', { name: /Add Branch/i }).count(),
  setUpTimeClock: await page.getByRole('button', { name: /Set up time clock/i }).count(),
  edit: await page.locator('[data-testid^="button-edit-branch-"]').count(),
  logo: await page.locator('[data-testid^="button-logo-branch-"]').count(),
  del: await page.locator('[data-testid^="button-delete-branch-"]').count(),
};
seen.picture = await shot(page, 'p06-admin-branches-unchanged.png', { what: "The administrator's Branches page, unchanged: Add Branch, the Kiosk URL, Check-in Tools with Set up time clock, Created and the edit, logo and delete actions (every real branch's logo, name and address masked)" });
st.adminPage = seen;
save();
return seen;
