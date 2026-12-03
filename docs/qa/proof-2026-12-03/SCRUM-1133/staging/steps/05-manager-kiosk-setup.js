// (a) "Staff Kiosk Setup" on the manager's branch, which is the proof's own ZZ TEST branch: the one
// write this proof lets a page make (POST /api/branches/<the ZZ TEST branch>/kiosk-code). Making a
// code only adds one single-use, expiring code row; no paired device is touched (server/kiosk-auth.ts
// createKioskCode). The code is never copied, opened or scanned: it expires unused. QR masked.
const { st, save, shot, mine, allow } = S;
st.phase = '05-manager-kiosk-setup';
const page = S.M.page;
const path = `/api/branches/${mine.branchId}/kiosk-code`;
allow.push({ method: 'POST', path });
const answer = page.waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === 'POST', { timeout: 60000 });
await page.locator(`[data-testid="button-reception-kiosk-${mine.branchId}"]`).click();
const res = await answer;
allow.splice(allow.findIndex((a) => a.path === path), 1);
const dialog = page.getByRole('dialog');
await dialog.locator('[data-testid="img-kiosk-qr-code"]').waitFor({ timeout: 60000 });
await S.sleep(1500);
const seen = {
  codeStatus: res.status(),
  title: (await dialog.getByRole('heading').first().innerText()).trim(),
  countdown: (await dialog.locator('div.text-3xl').innerText()).trim(),
  copySetupUrl: await dialog.locator('[data-testid="button-copy-kiosk-setup-url"]').count(),
  at: new Date().toISOString(),
};
seen.picture = await shot(page, 'p03-manager-kiosk-setup.png', {
  what: "The manager's Staff Kiosk Setup on their branch (the ZZ TEST branch): the countdown, the setup QR (masked) and Copy URL; the code was never used",
  masks: [dialog.locator('[data-testid="img-kiosk-qr-code"]')],
});
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'hidden', timeout: 10000 });
seen.closed = true;
st.managerKioskSetup = seen;
save();
return seen;
