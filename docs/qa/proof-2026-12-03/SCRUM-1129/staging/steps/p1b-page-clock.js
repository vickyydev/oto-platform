// SCRUM-1129 (c), read-only: the Events page's clock without the harness's waits. Three times: the
// calendar opened afresh (a full page load: nothing kept from before), Central Floresta chosen at
// once, and the time until the month's revenue shows a figure from the POS's answer for that park
// (checked every 100 ms). Counts and timings only.
const { A, APP, st, save } = S;
st.phase = 'p1b-page-clock';
const page = A.page;
const runs = [];
for (let run = 1; run <= 3; run += 1) {
  const answered = [];
  const onResponse = (r) => { if (new URL(r.url()).pathname === '/api/till-billing/parties') answered.push({ at: Date.now(), status: r.status() }); };
  page.on('response', onResponse);
  const t0 = Date.now();
  await page.goto(`${APP}/studio/events/calendar`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('stat-revenue').waitFor({ timeout: 90000 });
  const loadedMs = Date.now() - t0;
  await page.getByTestId('select-branch-filter').click();
  await page.getByRole('option', { name: /Central Floresta/ }).click();
  const chosenMs = Date.now() - t0;
  const asked = answered.length;
  let shownMs = null;
  for (let i = 0; i < 1200; i += 1) {
    const t = await page.getByTestId('stat-revenue').innerText().catch(() => '');
    if (answered.length > asked && /฿/.test(t) && !/Reading the POS|not reachable/i.test(t)) { shownMs = Date.now() - t0; break; }
    await page.waitForTimeout(100);
  }
  page.off('response', onResponse);
  runs.push({ run, pageLoadedMs: loadedMs, parkChosenMs: chosenMs, figuresShownMs: shownMs, posReads: answered.map((a) => ({ ms: a.at - t0, status: a.status })) });
}
st.pageClock = runs;
save();
return runs;
