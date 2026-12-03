// g. One quick look at Central Floresta (record ON, deposits ON), READ ONLY, on an invented party that
// already stands there ("ZZ TEST 1028 Staff BEO", 10 Dec): the record's Money part has nothing to type
// (the board's words naming "Take a deposit"), the older form's Billing and Party Details read-only,
// Edit Event's Payment Details read-only. Every write of the page is aborted during this step.
const { A, st, save, raw, APP } = S;
st.phase = '14-floresta';
const page = A.page;
const party = st.florestaZz.find((p) => p.title === 'ZZ TEST 1028 Staff BEO') ?? st.florestaZz.find((p) => !p.archived && p.date >= '2026-12-04');
S.assert.ok(party, 'an invented Central Floresta party');
const id = party.id;
const txt = async (loc) => (await loc.innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString(), party: party.title, date: party.date };
const blocked0 = st.blocked.length;
r.routesBefore = await S.homes(id);
S.readOnly = true;
try {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  for (let i = 0; i < 40; i++) { const t = await txt(page.getByTestId('beo-record-cell-deposit')); if (t && !/Reading the POS/.test(t)) break; await S.sleep(500); }
  await S.sleep(1500);
  r.cells = { deposit: await txt(page.getByTestId('beo-record-cell-deposit')), still: await txt(page.getByTestId('beo-record-cell-still')) };
  await page.getByTestId('beo-record-part-money').click();
  await S.sleep(1500);
  r.money = { atThePos: (await txt(page.getByTestId('beo-record-money-at-the-pos'))) || null, typed: await page.getByTestId('beo-record-money-typed-deposit').count(), typedOpen: await page.getByTestId('beo-record-money-typed-open').count() };
  r.pic = await raw(page, 'r24-floresta-money-on.png');
  await page.getByTestId('beo-record-more').click();
  await page.getByTestId('beo-record-more-older-form').click();
  await page.getByTestId('accordion-billing').waitFor({ timeout: 90000 });
  await S.sleep(2500);
  const billing = page.getByTestId('accordion-billing');
  if ((await billing.getAttribute('data-state').catch(() => null)) !== 'open') await billing.click();
  await S.sleep(1200);
  r.older = { billingTyped: await page.getByTestId('billing-deposit-typed').count(), billingReadOnly: (await txt(page.getByTestId('billing-deposit-read-only'))) || null, atThePos: (await txt(page.getByTestId('text-deposit-at-the-pos').first())) || null };
  const info = page.getByTestId('accordion-event-info');
  if ((await info.getAttribute('data-state').catch(() => null)) !== 'open') await info.click();
  await S.sleep(1200);
  r.older.partyDetailsBox = await page.getByTestId('input-prepayment').count();
  r.older.partyDetailsText = (await txt(page.getByTestId('text-prepayment').first())) || null;
  await page.keyboard.press('Escape');
  await S.sleep(1200);
  for (let i = 0; i < 3; i++) {
    const discard = page.getByRole('button', { name: /Discard|Leave without saving|Close without saving/i }).first();
    if (await discard.isVisible().catch(() => false)) { await discard.click(); await S.sleep(800); }
    if (!(await page.getByTestId('accordion-billing').isVisible().catch(() => false))) break;
    await page.keyboard.press('Escape'); await S.sleep(800);
  }
  await page.goto(`${APP}/studio/events/kanban`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
  await S.sleep(3000);
  const item = page.getByTestId(`events-activity-${id}`).first();
  r.editEvent = { opened: await item.isVisible().catch(() => false) };
  if (r.editEvent.opened) {
    await item.click();
    await page.getByTestId('button-submit-event').waitFor({ timeout: 30000 });
    await S.sleep(1500);
    r.editEvent.readOnly = await page.getByTestId('event-money-read-only').count();
    r.editEvent.typed = await page.getByTestId('event-money-typed').count();
    r.editEvent.words = (await txt(page.getByTestId('text-event-money-from-the-pos'))) || null;
    await page.getByRole('button', { name: 'Cancel' }).last().click().catch(async () => page.keyboard.press('Escape'));
    await S.sleep(800);
  } else r.editEvent.why = 'not in Recent Updates';
} finally {
  S.readOnly = false;
}
r.routesAfter = await S.homes(id);
r.unchanged = JSON.stringify(r.routesBefore) === JSON.stringify(r.routesAfter);
r.blockedDuringStep = st.blocked.slice(blocked0).map((b) => `${b.method} ${b.path} (${b.why})`);
delete r.routesBefore;
st.floresta1 = r; save();
return r;
