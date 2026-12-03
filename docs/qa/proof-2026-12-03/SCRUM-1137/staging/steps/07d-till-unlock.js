// The invented till's session was found locked (the shift stays open while it is locked). Unlock it
// with the same administrator's password, then read the Chalong party through the till's own party
// read at Chalong's park (read only). Nothing else is pressed.
const { st, save, need, POS } = S;
st.phase = '07d-till-unlock';
const { page } = await S.tillSession();
const out = {};
await page.goto(`${POS}/parties`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await S.sleep(3000);
const unlock = page.getByRole('button', { name: 'Unlock' });
out.lockedAtStart = await unlock.isVisible().catch(() => false);
if (out.lockedAtStart) {
  const pw = page.locator('input[type="password"]').first();
  await pw.fill('');
  await pw.pressSequentially(need('STAGING_ADMIN_PASSWORD'), { delay: 30 });
  await S.sleep(500);
  out.enabled = await unlock.isEnabled();
  await unlock.click();
  await S.sleep(4000);
  out.lockedAfter = await unlock.isVisible().catch(() => false);
  out.said = (await page.locator('[role="alert"], .text-destructive, .text-red-500').allInnerTexts().catch(() => [])).map((t) => S.scrub(t)).slice(0, 4);
}
const chalongCore = st.tillPark?.chalongLinkedTo;
out.partyRead = await page.evaluate(async ({ party, branch }) => { const r = await fetch(`/api/parties/${party}?branchId=${branch}`, { credentials: 'include' }); let b = null; try { b = await r.json(); } catch { b = null; } return { status: r.status, error: b?.error?.code ?? null, message: b?.error?.message ?? null, keys: b ? Object.keys(b).slice(0, 20) : null }; }, { party: st.off.id, branch: chalongCore });
st.tillUnlock = out; save();
return out;
