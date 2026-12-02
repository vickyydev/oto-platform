// Step 1, Event, filled with invented values; Next saves the Event part only (one PUT) and opens
// Food & Drinks' first part; the allergy and kitchen notes typed; Next saves Food & Drinks; the
// kids' set menu shown (no package on this party) and left as it is.
const { A, st, save, shot } = S;
st.phase = '03-event-and-allergy';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
const id = st.party.id;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
const nextAndWait = async (expectPut) => {
  const before = st.writes.length;
  const title = await txt('beo-steps-title');
  await page.getByTestId('beo-steps-next').click();
  for (let i = 0; i < 60; i++) {
    const now = await txt('beo-steps-title');
    if (now && now !== title) break;
    await S.sleep(500);
  }
  await S.sleep(1500);
  const sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
  if (expectPut) S.assert.ok(sent.some((s) => s.startsWith(`PUT /api/events/:id/beo/${expectPut}`) && s.endsWith(' 200')), `Next saved ${expectPut}: ${sent.join('; ')}`);
  return { from: title, to: await txt('beo-steps-title'), kicker: await txt('beo-steps-kicker'), sent };
};
// Event.
await page.getByTestId('ew-end').fill('17:30');
await page.getByTestId('ew-kids').fill('12');
await page.getByTestId('ew-adults').fill('8');
await page.getByTestId('ew-booking').fill('ZZ TEST Booking Nara');
await page.getByTestId('ew-booking').press('Tab');
await S.sleep(500);
await shot(page, 'p04-step-event-typed-1440.png', { what: 'Event step with invented values typed, before Next' });
r.event = await nextAndWait('parts/event');
await shot(page, 'p05-step-food-allergy-1440.png', { what: 'Next saved Event and opened Food & Drinks, part 1 of 5 (Allergy and kitchen notes)' });
// Food & Drinks, part 1: the allergy and the kitchen notes.
await page.getByTestId('fw-allergy').fill('ZZ TEST one child is allergic to peanuts (invented)');
await page.getByTestId('fw-kitchen-notes').fill('ZZ TEST no nuts on the kids\' table (invented)');
await S.sleep(500);
r.summaryAllergyBefore = await txt('beo-steps-fact-allergy');
await shot(page, 'p06-step-food-allergy-typed-1440.png', { what: 'Allergy and kitchen notes typed' });
r.allergy = await nextAndWait('parts/food');
r.summaryAllergyAfter = await txt('beo-steps-fact-allergy');
await shot(page, 'p07-step-food-kids-1440.png', { what: 'Food & Drinks, part 2 of 5 (Kids\' set menu); the summary shows the allergy saved' });
const beo = await A.call('GET', `/events/${id}/beo`);
const steps = await A.call('GET', `/events/${id}/beo/steps`);
r.stored = { partVersions: beo.body.partVersions, allergy: beo.body.allergy, numChildren: beo.body.event?.numChildren ?? beo.body.numChildren ?? null, stepsRoute: steps.body };
st.reads.eventAndAllergy = r; save();
return r;
