// (a) The guest check-in tool: the QR dialog opens for the manager's branch (a read), its QR image
// and link are masked; then it is closed. Download and Copy are seen, not pressed.
const { st, save, shot, mine } = S;
st.phase = '04-manager-qr';
const page = S.M.page;
const answer = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/admin/branches/${mine.branchId}/qr`, { timeout: 60000 });
await page.locator(`[data-testid="button-qr-${mine.branchId}"]`).click();
const res = await answer;
const dialog = page.getByRole('dialog');
await dialog.locator('[data-testid="img-qr-code"]').waitFor({ timeout: 60000 });
const seen = {
  qrStatus: res.status(),
  title: (await dialog.getByRole('heading').first().innerText()).trim(),
  download: await dialog.locator('[data-testid="button-download-qr"]').count(),
  copy: await dialog.locator('[data-testid="button-copy-checkin-url"]').count(),
};
seen.picture = await shot(page, 'p02-manager-checkin-qr.png', {
  what: "The manager opens the branch's Guest Check-in QR: the dialog with its QR, link, Download and Copy URL (QR and link masked)",
  masks: [dialog.locator('[data-testid="img-qr-code"]'), dialog.locator('p.break-all')],
});
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'hidden', timeout: 10000 });
seen.closed = true;
st.managerQr = seen;
save();
return seen;
