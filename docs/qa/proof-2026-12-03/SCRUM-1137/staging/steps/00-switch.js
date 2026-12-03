// Right after the deploy, as the administrator in Event Settings ("BEO record" tab, the "Deposits at
// the POS" card beside the record switch): "The POS takes deposits here" turned ON for Central
// Floresta (every park starts off); Robinson Chalong left off. Both read back through the route the
// screens read, and the Activity Logbook's row for the change. One kept picture of the card after.
const { A, st, save, shot, APP } = S;
st.phase = '00-switch';
const page = A.page;
const out = { at: new Date().toISOString() };
const branches = await A.call('GET', '/branches');
const floresta = branches.body.find((b) => /Floresta/.test(b.name ?? ''));
const chalong = branches.body.find((b) => /Chalong/.test(b.name ?? ''));
S.assert.ok(floresta && chalong, 'both parks');
const before = await A.call('GET', '/beo/pos-deposits');
S.assert.equal(before.status, 200, `GET /beo/pos-deposits ${before.status}`);
out.before = { parks: before.body.parks.length, floresta: before.body.parks.includes(floresta.id), chalong: before.body.parks.includes(chalong.id) };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/event-settings`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('tab-beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('tab-beo-record').click();
const card = page.getByTestId('card-pos-deposits');
await card.waitFor({ timeout: 30000 });
await S.sleep(2500);
const sw = page.getByTestId(`switch-pos-deposits-${floresta.id}`);
await sw.waitFor({ timeout: 30000 });
out.switchBefore = { floresta: await sw.getAttribute('aria-checked'), chalong: await page.getByTestId(`switch-pos-deposits-${chalong.id}`).getAttribute('aria-checked').catch(() => null) };
if (out.switchBefore.floresta !== 'true') {
  const put = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/beo/pos-deposits' && r.request().method() === 'PUT', { timeout: 60000 });
  await sw.click();
  const resp = await put;
  out.put = { status: resp.status(), sent: resp.request().postDataJSON?.() ? { on: resp.request().postDataJSON().on, florestaNamed: resp.request().postDataJSON().branchId === floresta.id } : null };
  await S.sleep(2500);
}
out.switchAfter = { floresta: await sw.getAttribute('aria-checked'), chalong: await page.getByTestId(`switch-pos-deposits-${chalong.id}`).getAttribute('aria-checked').catch(() => null) };
out.hint = (await page.getByTestId('text-pos-deposits-hint').innerText()).trim();
await card.scrollIntoViewIfNeeded();
await S.sleep(800);
out.picture = await shot(page, 'p00-event-settings-floresta-on-chalong-off.png', { locator: card, what: 'Event Settings, BEO record tab: "The POS takes deposits here" on at Central Floresta, off at Robinson Chalong' });
const after = await A.call('GET', '/beo/pos-deposits');
out.readBack = { floresta: after.body.parks.includes(floresta.id), chalong: after.body.parks.includes(chalong.id) };
const log = await A.call('GET', '/activity-logs?limit=20');
out.logRow = Array.isArray(log.body) ? log.body.filter((r) => r.activityType === 'beo_pos_deposits_switched').slice(0, 2).map((r) => ({ summary: r.summaryText, at: r.createdAt })) : { status: log.status };
st.switchSet = out; save();
return out;
