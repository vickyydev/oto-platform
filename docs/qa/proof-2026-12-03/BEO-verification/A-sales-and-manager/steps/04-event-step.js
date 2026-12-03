// 2b. Step 1, Event, typed as a birthday manager would (invented values): end 17:00, the child 6,
// 12 kids and 10 adults, the park's birthday package, a room, a booking name, expected extra
// +1 kid +2 adults, socks paid by guests at reception. No host chosen (the hosts are real staff).
// Next saves the Event part only.
const { st, save, shot } = S;
const A = S.A;
st.phase = '04-event-step';
const page = A.page;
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
await page.getByTestId('ew-adults').fill('10');
const pkgOptions = await page.getByTestId('ew-package').locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent })));
r.packageOptions = pkgOptions.map((o) => o.text);
const pkg = pkgOptions.find((o) => /^Birthday package, Central Floresta$/.test((o.text ?? '').trim())) ?? pkgOptions.find((o) => /Birthday package/.test(o.text ?? ''));
S.assert.ok(pkg, 'the park birthday package is offered');
await page.getByTestId('ew-package').selectOption(pkg.value);
await S.sleep(800);
r.packageAsk = await page.getByTestId('ew-package-ask').isVisible().catch(() => false);
if (r.packageAsk) await page.getByTestId('ew-package-ask-yes').click();
r.packageWords = await txt('ew-package-words');
r.packageAtSave = await txt('ew-package-at-save');
const roomSel = page.getByTestId('ew-room');
if (await roomSel.count()) {
  const rooms = await roomSel.locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent })));
  r.rooms = rooms.map((o) => o.text);
  const room = rooms.find((o) => o.value && !/choose|select|typed|other/i.test(o.text ?? ''));
  if (room) { await roomSel.selectOption(room.value); r.room = room.text; }
} else if (await page.getByTestId('ew-room-text').count()) {
  await page.getByTestId('ew-room-text').fill('ZZ TEST Party Room');
  r.room = 'typed';
}
await page.getByTestId('ew-booking').fill('ZZ TEST Booking Lina');
await page.getByTestId('ew-xkids').fill('1');
await page.getByTestId('ew-xadults').fill('2');
const socks = page.getByTestId('ew-socks');
r.socksChoices = (await socks.getByRole('button').allInnerTexts()).map((t) => t.trim());
await socks.getByRole('button', { name: /Guests pay/i }).click();
await page.getByTestId('ew-booking').press('Tab');
await S.sleep(800);
r.guestsHint = await txt('ew-guests-hint');
r.summary = (await page.getByTestId('beo-steps-summary').innerText()).replace(/\s+/g, ' ').slice(0, 600);
await page.getByTestId('beo-window-event-fields').scrollIntoViewIfNeeded();
await shot(page, 'a04-step-event-typed.png', { what: 'Step 1 Event with invented values, before Next', fullPage: false });
r.next = await S.nextAndWait('parts/event');
const beo = await A.call('GET', `/events/${st.party.id}/beo`);
r.stored = { numChildren: beo.body.numChildren ?? beo.body.event?.numChildren, numAdults: beo.body.numAdults ?? beo.body.event?.numAdults, endTime: beo.body.endTime, partVersions: beo.body.partVersions };
r.summaryAfter = (await page.getByTestId('beo-steps-summary').innerText()).replace(/\s+/g, ' ').slice(0, 600);
st.eventStep = r; save();
return r;
