// a. The steps, as a birthday manager types them (invented values). Step 1 Event: turns 6, end
// 17:00, 12 kids and 8 adults, no package (the packages offered are read), a typed room, a booking
// name; no host (the hosts are real staff). Next saves Event only. Food & Drinks part 1: an invented
// allergy and kitchen notes; Next. Part 2 (kids' menu): served 14:45 typed, one dish from the
// park's POS menu counted 12 (or the words if the menu offers none); Next. Then the person leaves
// the page half way and comes back by the party's link: the steps reopen at the first step not done.
const { A, st, save, raw, APP } = S;
st.phase = '03-steps-event-food';
const page = A.page;
const id = st.p1.id;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
S.nextAndWait = async (expectPut) => {
  const before = st.writes.length;
  const kicker = await txt('beo-steps-kicker');
  const title = await txt('beo-steps-title');
  await page.getByTestId('beo-steps-next').click();
  for (let i = 0; i < 60; i++) { const k = await txt('beo-steps-kicker'); const t = await txt('beo-steps-title'); if ((k && k !== kicker) || (t && t !== title) || (await page.getByTestId('beo-steps-review').isVisible().catch(() => false))) break; await S.sleep(500); }
  await S.sleep(1500);
  const sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
  if (expectPut) S.assert.ok(sent.some((s) => s.startsWith(`PUT /api/events/:id/beo/${expectPut}`) && s.endsWith(' 200')), `Next saved ${expectPut}: ${sent.join('; ')}`);
  return { from: `${kicker} ${title}`, to: `${await txt('beo-steps-kicker')} ${await txt('beo-steps-title')}`, sent };
};
await page.getByTestId('beo-window-event-fields').waitFor({ timeout: 60000 });
await page.getByTestId('ew-turns').fill('6');
await page.getByTestId('ew-end').fill('17:00');
await page.getByTestId('ew-kids').fill('12');
await page.getByTestId('ew-adults').fill('8');
r.packageOptions = (await page.getByTestId('ew-package').locator('option').allInnerTexts()).map((t) => t.trim());
if (await page.getByTestId('ew-room-text').isVisible().catch(() => false)) { await page.getByTestId('ew-room-text').fill('ZZ TEST Party Room C'); r.room = 'typed'; }
else {
  const opts = await page.getByTestId('ew-room').locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent })));
  r.rooms = opts.map((o) => o.text);
  const room = opts.find((o) => o.value && !/choose|select|type another|other/i.test(o.text ?? ''));
  if (room) { await page.getByTestId('ew-room').selectOption(room.value); r.room = room.text; }
}
await page.getByTestId('ew-booking').fill('ZZ TEST Booking Nok');
await page.getByTestId('ew-booking').press('Tab');
await S.sleep(800);
r.eventPosWords = await S.posWords(page, 'Steps, Event step', page.getByTestId('beo-steps'));
r.event = await S.nextAndWait('parts/event');
// Food & Drinks part 1.
await page.getByTestId('fw-allergy').waitFor({ timeout: 30000 });
await page.getByTestId('fw-allergy').fill('ZZ TEST one child allergic to cashew nuts (invented)');
await page.getByTestId('fw-kitchen-notes').fill('ZZ TEST no chilli in the kids\' food (invented)');
await page.getByTestId('fw-kitchen-notes').press('Tab');
await S.sleep(600);
r.allergyPosWords = await S.posWords(page, 'Steps, Food & Drinks part 1 (allergy)', page.getByTestId('beo-steps'));
r.food1 = await S.nextAndWait('parts/food');
r.summaryAllergy = await txt('beo-steps-fact-allergy');
// Part 2: the kids' menu.
await page.getByTestId('fw-kids').waitFor({ timeout: 30000 });
await page.getByTestId('fw-kids-time').fill('14:45');
await page.getByTestId('fw-kids-time').press('Tab');
r.kidsAdd = null;
const addKids = page.getByTestId('fw-add-kids');
if (await addKids.isVisible().catch(() => false)) {
  await addKids.click();
  for (const q of ['Pad Thai', 'Fried rice', 'Nugget', 'Pizza']) {
    await page.getByTestId('fw-add-kids-search').fill(q);
    const m = page.getByTestId('fw-add-kids-found').getByTestId('fw-add-match').first();
    if (await m.waitFor({ timeout: 20000 }).then(() => true).catch(() => false)) { r.kidsAdd = (await m.innerText()).replace(/\s+/g, ' ').trim(); await m.click(); break; }
  }
  if (!r.kidsAdd) r.kidsAddWords = (await page.getByTestId('fw-kids').innerText()).replace(/\s+/g, ' ').slice(0, 600);
}
const row = page.locator('[data-testid="fw-dish"][data-list="kids"]').first();
if (await row.count()) { await row.getByTestId('fw-dish-count').fill('12'); await row.getByTestId('fw-dish-count').blur(); }
await S.sleep(800);
r.kids = (await page.getByTestId('fw-kids').innerText()).replace(/\s+/g, ' ').slice(0, 800);
r.kidsPosWords = await S.posWords(page, 'Steps, Food & Drinks part 2 (kids)', page.getByTestId('beo-steps'));
r.food2 = await S.nextAndWait('parts/food');
r.nowOn = `${await txt('beo-steps-kicker')} ${await txt('beo-steps-title')}`;
// Leave half way and come back.
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(1500);
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-steps-title').waitFor({ timeout: 90000 });
await S.sleep(2500);
r.cameBack = `${await txt('beo-steps-kicker')} ${await txt('beo-steps-title')}`;
r.progress = await txt('beo-steps-progress');
r.cameBackPic = await raw(page, 'r04-steps-came-back.png');
st.stepsA = r; save();
return r;
