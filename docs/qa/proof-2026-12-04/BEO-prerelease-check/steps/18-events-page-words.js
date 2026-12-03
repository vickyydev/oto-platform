// d. The Events page itself, READ ONLY: the calendar (Robinson Chalong chosen in the park filter) with
// its month totals, and the list; every sentence naming the POS or a till; the month totals read.
const { A, st, save, raw, APP } = S;
st.phase = '18-events-page-words';
const page = A.page;
const r = { at: new Date().toISOString() };
const blocked0 = st.blocked.length;
S.readOnly = true;
try {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/calendar`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('stat-revenue').waitFor({ timeout: 90000 });
  const trigger = page.getByTestId('select-branch-filter');
  if (await trigger.isVisible().catch(() => false)) { await trigger.click(); await page.getByRole('option', { name: /Robinson Chalong/ }).click(); }
  for (let i = 0; i < 120; i++) { const t = await page.getByTestId('stat-revenue').innerText().catch(() => ''); if (!/Reading the POS/i.test(t)) break; await S.sleep(500); }
  await S.sleep(1500);
  const stat = async (k) => (await page.getByTestId(`stat-${k}`).innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  r.totals = { events: await stat('events'), revenue: await stat('revenue'), deposits: await stat('deposits'), confirmed: await stat('confirmed') };
  r.calendarWords = await S.posWords(page, 'Events page, calendar and month totals (Robinson Chalong)');
  r.totalsPic = await raw(page, 'r25-events-totals-chalong.png', { locator: page.getByTestId('stat-events').locator('..') });
  await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
  await S.sleep(3000);
  r.listWords = await S.posWords(page, 'Events page, list');
  await page.goto(`${APP}/studio/events/kanban`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
  await S.sleep(3000);
  r.boardWords = await S.posWords(page, 'Events page, board');
} finally {
  S.readOnly = false;
}
r.blockedDuringStep = st.blocked.slice(blocked0).map((b) => `${b.method} ${b.path} (${b.why})`);
st.eventsPageWords = r; save();
return r;
