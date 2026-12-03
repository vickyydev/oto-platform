// 7. The Events page, Central Floresta, December 2026, timed as a manager meets it: from opening the
// calendar to the month totals showing the POS's figures (the one batch read answered and "Reading
// the POS" gone); then the list's card for party A against its record's money; how many cards say
// "app estimate"; then "Show archived events" brings party B back into the list.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '25-events-page';
const page = A.page;
const r = { at: new Date().toISOString() };
const batch = [];
const opened = Date.now();
const onResp = (resp) => { try { const u = new URL(resp.url()); if (u.pathname === '/api/till-billing/parties') batch.push({ status: resp.status(), ms: Date.now() - opened, n: (u.searchParams.get('eventIds') ?? '').split(',').filter(Boolean).length }); } catch { /* ignore */ } };
page.on('response', onResp);
await page.setViewportSize({ width: 1440, height: 1000 });
const t0 = Date.now();
await page.goto(`${APP}/studio/events/calendar`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('stat-revenue').waitFor({ timeout: 90000 });
const tPage = Date.now() - t0;
const branchTrigger = page.getByTestId('select-branch-filter');
await branchTrigger.click();
await page.getByRole('option', { name: /Central Floresta/ }).click();
const tChose = Date.now();
let shownAt = null;
for (let i = 0; i < 240; i++) {
  const t = await page.getByTestId('stat-revenue').innerText().catch(() => '');
  if (!/Reading the POS/i.test(t) && batch.some((b) => b.status === 200 && b.ms >= tChose - opened)) { shownAt = Date.now(); break; }
  await S.sleep(250);
}
r.timing = { pageMs: tPage, afterParkChosenMs: shownAt ? shownAt - tChose : null, fromOpenMs: shownAt ? shownAt - t0 : null, batchReads: batch.map((b) => `${b.status} ${b.n} parties at ${b.ms} ms`) };
r.month = (await page.locator('h2').filter({ hasText: /\d{4}$/ }).first().innerText().catch(() => '')).trim();
const stat = async (id) => (await page.getByTestId(`stat-${id}`).innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
r.totals = { events: await stat('events'), revenue: await stat('revenue'), deposits: await stat('deposits'), confirmed: await stat('confirmed') };
await shot(page, 'a37-events-december-totals.png', { locator: page.getByTestId('stat-events').locator('..'), what: 'Events page, Central Floresta, December 2026: the month totals from the POS' });
// The list: party A's card.
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(1500);
const search = page.getByPlaceholder(/Search/i).first();
if (await search.count()) { await search.fill('ZZ TEST VERIFY'); await S.sleep(1500); }
const t1 = Date.now();
const card = page.getByTestId(`card-event-${st.party.id}`);
await card.waitFor({ timeout: 60000 }).catch(() => {});
let cardText = '';
for (let i = 0; i < 120; i++) { cardText = (await card.innerText().catch(() => '')).replace(/\s+/g, ' ').trim(); if (/฿/.test(cardText) && !/Reading/i.test(cardText)) break; await S.sleep(250); }
r.cardA = { text: cardText.slice(0, 400), ms: Date.now() - t1 };
await shot(page, 'a38-events-card-party-a.png', { locator: card, what: 'the Events list card for party A: the POS figure' });
const all = page.locator('[data-testid^="card-event-"]');
r.estimateCards = await all.filter({ hasText: /app estimate/i }).count();
// Show archived events.
r.partyBListedBefore = await page.getByTestId(`card-event-${st.partyB.id}`).count();
await page.getByTestId('button-toggle-archived').click();
await S.sleep(3000);
r.partyBListedAfter = await page.getByTestId(`card-event-${st.partyB.id}`).count();
await page.getByTestId('button-toggle-archived').click();
page.off('response', onResp);
const rec = await A.call('GET', `/events/${st.party.id}/beo/till-billing`);
r.posStillToPay = rec.body?.billing?.quote?.outstanding ?? rec.body?.billing?.quote?.stillToPay ?? null;
st.eventsPage = r; save();
return r;
