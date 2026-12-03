// (a) The manager's Branches page: the full table for their assigned branch (the ZZ TEST branch),
// with the Kiosk URL and its copy button and the Check-in Tools; no Add Branch, no Created or
// Actions column, no "Set up time clock". The Kiosk URL is copied (the clipboard is read back to
// check it is that branch's kiosk address; the address itself is not written down).
const { st, save, APP, shot, mine } = S;
st.phase = '03-manager-branches';
const page = S.M.page;
await page.goto(`${APP}/branches`, { waitUntil: 'domcontentloaded' });
await page.getByRole('heading', { name: 'Branches', exact: true }).first().waitFor({ timeout: 60000 });
await page.locator(`[data-testid="row-branch-${mine.branchId}"]`).waitFor({ timeout: 60000 });
const headers = (await page.locator('table thead th').allInnerTexts()).map((t) => t.trim());
const rows = await page.locator('[data-testid^="row-branch-"]').count();
const seen = {
  headers,
  rows,
  addBranch: await page.getByRole('button', { name: /Add Branch/i }).count(),
  setUpTimeClock: await page.getByRole('button', { name: /Set up time clock/i }).count(),
  editLogoDelete: await page.locator('[data-testid^="button-edit-branch-"],[data-testid^="button-logo-branch-"],[data-testid^="button-delete-branch-"]').count(),
  copyKiosk: await page.locator(`[data-testid="button-copy-kiosk-${mine.branchId}"]`).count(),
  qr: await page.locator(`[data-testid="button-qr-${mine.branchId}"]`).count(),
  kioskSetup: await page.locator(`[data-testid="button-reception-kiosk-${mine.branchId}"]`).count(),
};
await page.locator(`[data-testid="button-copy-kiosk-${mine.branchId}"]`).click();
await page.getByText('Copied!').first().waitFor({ timeout: 10000 });
const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
seen.copiedIsKioskUrl = clip === `${APP}/kiosk/${mine.branchId}`;
seen.picture = await shot(page, 'p01-manager-branches-tools.png', { what: "The ZZ TEST manager's Branches page: their one assigned branch (the proof's own ZZ TEST branch) with Logo, Name, Address, Kiosk URL just copied and the Check-in Tools; no Add Branch, Created, Actions or 'Set up time clock'" });
st.managerPage = seen;
save();
return seen;
