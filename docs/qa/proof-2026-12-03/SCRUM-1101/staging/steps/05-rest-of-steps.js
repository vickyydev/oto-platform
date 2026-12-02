// The rest of the steps with invented values: the adults' food (Same as kids, restored in step 04)
// saved by Next; the bar and cake; the setup; the Programme (one invented moment added); the Notes.
// On Notes, the stepper's Programme entry is pressed with the request typed: the step is saved
// first (one PUT of the Notes part), then the Programme opens. Then Review.
const { A, st, save, shot } = S;
st.phase = '05-rest-of-steps';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
const waitTitleChange = async (title) => {
  for (let i = 0; i < 60; i++) { const now = await txt('beo-steps-kicker'); if (now && now !== title) break; await S.sleep(500); }
  await S.sleep(1500);
};
const nextAndWait = async (expectPut) => {
  const before = st.writes.length;
  const kicker = await txt('beo-steps-kicker');
  await page.getByTestId('beo-steps-next').click();
  await waitTitleChange(kicker);
  const sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
  if (expectPut) S.assert.ok(sent.some((s) => s.startsWith(`PUT /api/events/:id/beo/${expectPut}`) && s.endsWith(' 200')), `Next saved ${expectPut}: ${sent.join('; ')}`);
  return { from: kicker, to: await txt('beo-steps-kicker'), sent };
};
r.at0 = await txt('beo-steps-kicker');
await shot(page, 'p11-step-food-adults-1440.png', { what: 'Food & Drinks, part 3 of 5 (Adults\' food): Same as kids' });
r.adults = await nextAndWait('parts/food');
// Bar and cake.
await page.getByTestId('fw-bar-time').fill('15:30');
await page.getByTestId('fw-cake-mode').getByRole('button', { name: 'Our cake' }).click();
await S.sleep(400);
await page.getByTestId('fw-cake-time').fill('16:30');
await page.getByTestId('fw-cake-note').fill('ZZ TEST candles and "Happy 6th" (invented)');
await page.getByTestId('fw-cake-note').press('Tab');
await S.sleep(500);
await shot(page, 'p12-step-food-barcake-1440.png', { what: 'Food & Drinks, part 4 of 5 (Bar and cake) with invented values' });
r.barcake = await nextAndWait('parts/food');
// Setup and table.
await page.getByTestId('fw-decoration').fill('ZZ TEST green balloons (invented)');
await page.getByTestId('fw-setup-notes').fill('ZZ TEST one long table by the window (invented)');
await S.sleep(500);
await shot(page, 'p13-step-food-setup-1440.png', { what: 'Food & Drinks, part 5 of 5 (Setup & table) with invented values' });
r.setup = await nextAndWait('parts/food');
// Programme: one invented moment added.
await page.getByTestId('pw-add-time').fill('15:45');
await page.getByTestId('pw-add-name').fill('ZZ TEST Bubble games');
await page.getByTestId('pw-add').click();
await S.sleep(1200);
r.programmeRows = await txt('pw-rows');
await shot(page, 'p14-step-programme-1440.png', { what: 'Programme step: the BEO\'s own rows and the invented moment added' });
r.programme = await nextAndWait('programme');
// Notes: the request typed, then the stepper's Programme entry pressed: one PUT of Notes, then the Programme.
await page.getByTestId('nw-requests').fill('ZZ TEST requests at booking: a quiet corner for grandparents (invented)');
await S.sleep(500);
await shot(page, 'p15-step-notes-1440.png', { what: 'Notes step with the request typed' });
let before = st.writes.length;
const kicker = await txt('beo-steps-kicker');
await page.getByTestId('beo-steps-item-programme').click();
await waitTitleChange(kicker);
r.stepperJump = { from: kicker, to: await txt('beo-steps-kicker'), sent: st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`) };
S.assert.equal(r.stepperJump.sent.filter((s) => s.startsWith('PUT /api/events/:id/beo/parts/notes')).length, 1, 'the stepper saved Notes once before leaving it');
// Back to Review through the stepper (nothing typed on the Programme now: it moves at once).
before = st.writes.length;
await page.getByTestId('beo-steps-item-review').click();
await page.getByTestId('beo-steps-review').waitFor({ timeout: 60000 });
await S.sleep(2500);
r.toReview = { sent: st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`), progress: await txt('beo-steps-progress') };
r.review = {};
for (const p of ['event', 'food', 'programme', 'notes']) r.review[p] = (await txt(`beo-steps-review-${p}`)).slice(0, 700);
await shot(page, 'p16-review-1440.png', { what: 'Review: the record\'s own parts with a Change link each, Finish', fullPage: true });
st.reads.restOfSteps = r; save();
return r;
