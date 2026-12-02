// The till locks itself after a few minutes without a touch (as at the counter). Each till session
// is unlocked with its own login's password (through need(), never written) before a step uses it;
// S.openParty is wrapped to do so after it loads the page. From part 1 (proof-2026-12-02, 03b-unlock.js).
const WHO = { rec: 'RECEPTION', adm: 'ADMIN', mgr: 'MANAGER' };
S.unlockIfLocked = async (tag) => {
  const p = S.pos[tag].page;
  for (let i = 0; i < 20; i++) {
    const locked = await p.getByRole('button', { name: 'Unlock' }).isVisible().catch(() => false);
    if (!locked) { if (i > 0) return true; await p.waitForTimeout(500); if (!(await p.getByRole('button', { name: 'Unlock' }).isVisible().catch(() => false))) return false; }
    await p.locator('input[type="password"]').first().fill(S.need(`STAGING_${WHO[tag]}_PASSWORD`));
    await p.getByRole('button', { name: 'Unlock' }).click();
    await p.waitForTimeout(2000);
  }
  return true;
};
if (!S.openPartyRaw) S.openPartyRaw = S.openParty;
S.openParty = async (tag, party) => {
  const p = S.pos[tag].page;
  await p.goto(`${S.POS}/parties?party=${party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForTimeout(1500);
  await S.unlockIfLocked(tag);
  return S.openPartyRaw(tag, party);
};
const out = {};
for (const tag of Object.keys(S.pos ?? {})) out[tag] = await S.unlockIfLocked(tag);
return out;
