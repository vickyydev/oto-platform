// The plan exactly as the POS read it for this party (the read the party page and the platform's
// slip job both take, `GET /api/parties/:id`), saved outside the repository for the slip preview;
// and the whole party page, scrolled to the Kitchen plan card's last line. Read only.
const { st, save, fs, WORK, POS } = S;
st.phase = '08b-pos-plan';
const till = S.pos.page;
const id = st.party.id;
const got = till.waitForResponse((r) => new URL(r.url()).pathname === `/api/parties/${id}` && r.request().method() === 'GET', { timeout: 180000 });
await till.goto(`${POS}/parties?party=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
// The till locks itself after a while without a touch: unlocked with the same password.
await till.getByRole('button', { name: 'Unlock' }).or(till.getByRole('button', { name: 'Next day' })).first().waitFor({ timeout: 60000 });
if (await till.getByRole('button', { name: 'Unlock' }).isVisible()) {
  await till.locator('input[type="password"]').first().fill(S.need('STAGING_ADMIN_PASSWORD'));
  await till.getByRole('button', { name: 'Unlock' }).click();
  await till.waitForTimeout(2000);
  st.tillUnlocked = (st.tillUnlocked ?? 0) + 1;
}
await till.getByRole('button', { name: 'Next day' }).waitFor({ timeout: 60000 });
for (let i = 0; i < st.pos.named.daysAhead; i++) { await till.getByRole('button', { name: 'Next day' }).click(); await till.waitForTimeout(250); }
const res = await got;
const body = await res.json();
fs.writeFileSync(`${WORK}/pos-party-read.json`, JSON.stringify({ kitchenPlan: body.kitchenPlan }, null, 2));
await till.getByText('Kitchen plan', { exact: true }).first().waitFor({ timeout: 90000 });
await till.waitForTimeout(3000);
await S.shot(till, 'p08-pos-party-page-named-full.png', { fullPage: true, what: 'the POS party page, whole: the Kitchen plan card to its last line and the cake' });
save();
return { keys: Object.keys(body), setMenu: body.kitchenPlan?.setMenu?.length, counts: body.kitchenPlan?.counts ?? null, kpKeys: Object.keys(body.kitchenPlan ?? {}) };
