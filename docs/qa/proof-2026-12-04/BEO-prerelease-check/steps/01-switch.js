// As the administrator, in Events -> Event Settings -> "BEO record": the record switch turned ON for
// "Oto Play Park, Robinson Chalong" (one press); "Deposits at the POS" left OFF there. Central
// Floresta's two settings are not touched. Both read back on screen and through the routes the
// screens read, and the Activity Logbook row of the change. One raw picture of the two cards.
const { A, st, save, raw, APP } = S;
st.phase = '01-switch';
const page = A.page;
const ch = st.chalong; const fl = st.floresta;
const out = { at: new Date().toISOString() };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/event-settings`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('tab-beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('tab-beo-record').click();
await page.getByTestId('card-pos-deposits').waitFor({ timeout: 30000 });
await S.sleep(2500);
const rv = (id) => page.getByTestId(`switch-record-view-${id}`);
const pd = (id) => page.getByTestId(`switch-pos-deposits-${id}`);
const readSwitches = async () => ({
  recordView: { chalong: await rv(ch.id).getAttribute('aria-checked'), floresta: await rv(fl.id).getAttribute('aria-checked') },
  posDeposits: { chalong: await pd(ch.id).getAttribute('aria-checked'), floresta: await pd(fl.id).getAttribute('aria-checked') },
});
out.screenBefore = await readSwitches();
S.assert.equal(out.screenBefore.posDeposits.chalong, 'false', 'deposits at the POS is off at Chalong before');
if (out.screenBefore.recordView.chalong !== 'true') {
  const put = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/beo/record-view' && r.request().method() === 'PUT', { timeout: 60000 });
  await rv(ch.id).click();
  const resp = await put;
  const sent = resp.request().postDataJSON?.() ?? null;
  out.put = { status: resp.status(), on: sent?.on ?? null, chalongNamed: sent?.branchId === ch.id };
  await S.sleep(2500);
}
out.screenAfter = await readSwitches();
out.hints = {
  recordView: (await page.getByTestId('text-record-view-hint').innerText().catch(() => '')).trim() || null,
  posDeposits: (await page.getByTestId('text-pos-deposits-hint').innerText().catch(() => '')).trim(),
};
out.cardsText = (await page.getByTestId('card-pos-deposits').locator('..').innerText()).replace(/\s+/g, ' ').slice(0, 1500);
await page.getByTestId('card-pos-deposits').scrollIntoViewIfNeeded();
await S.sleep(600);
out.picture = await raw(page, 'r01-settings.png', { fullPage: true });
const view = await A.call('GET', '/beo/record-view');
const dep = await A.call('GET', '/beo/pos-deposits');
out.readBack = {
  recordView: { chalong: view.body.parks.includes(ch.id), floresta: view.body.parks.includes(fl.id), parks: view.body.parks.length },
  posDeposits: { chalong: dep.body.parks.includes(ch.id), floresta: dep.body.parks.includes(fl.id), parks: dep.body.parks.length },
};
const log = await A.call('GET', '/activity-logs?limit=30');
out.logRows = Array.isArray(log.body) ? log.body.filter((r) => /beo_record_view|beo_pos_deposits/.test(r.activityType ?? '')).slice(0, 3).map((r) => ({ type: r.activityType, summary: S.scrub(r.summaryText ?? ''), at: r.createdAt })) : { status: log.status };
st.switchSet = out; save();
return out;
