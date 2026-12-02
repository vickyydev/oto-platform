// Event Settings, tab "BEO record": the switch for OTO Central Floresta turned on by the staging
// admin, through the screen (PUT /api/beo/record-view). Every other park is left as found.
const { A, st, save, APP, shot } = S;
st.phase = '02-switch-on';
const park = st.floresta;
const page = A.page;
await page.goto(`${APP}/events/settings`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('tab-beo-record').click({ timeout: 60000 });
const sw = page.getByTestId(`switch-record-view-${park.id}`);
await sw.waitFor({ timeout: 60000 });
await S.sleep(1500);
const before = await sw.getAttribute('aria-checked');
await shot(page, 'p01-settings-before.png', { what: 'Event Settings, tab BEO record, before the switch' });
let put = null;
if (before !== 'true') {
  const answer = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/beo/record-view' && r.request().method() === 'PUT', { timeout: 60000 });
  await sw.click();
  const r = await answer;
  put = { status: r.status() };
  S.assert.equal(r.status(), 200, 'the switch was changed');
  await S.sleep(1500);
}
const after = await sw.getAttribute('aria-checked');
const view = await A.call('GET', '/beo/record-view');
st.switchOn = { at: new Date().toISOString(), park: park.name, before, after, put, readBack: view.body };
save();
S.assert.equal(after, 'true');
S.assert.ok((view.body.parks ?? []).includes(park.id), 'the read names Central Floresta');
await shot(page, 'p02-settings-floresta-on.png', { what: 'Event Settings, tab BEO record: Central Floresta on' });
return st.switchOn;
