// Two steps at an upright tablet (820 x 1180) and at a phone (390 x 844), before Finish. Nothing is
// typed: the stepper moves at once. On a phone the party opens as the record, never the steps (D3).
const { A, st, save, shot } = S;
st.phase = '06-widths';
const page = A.page;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
const before = st.writes.length;
const go = async (tid) => {
  const k = await txt('beo-steps-kicker');
  await page.getByTestId(tid).click();
  for (let i = 0; i < 40; i++) { if ((await txt('beo-steps-kicker')) !== k) break; await S.sleep(400); }
  await S.sleep(1500);
};
// 820: Event, then Food & Drinks' allergy part.
await page.setViewportSize({ width: 820, height: 1180 });
await S.sleep(1500);
await go('beo-steps-item-event');
r.t820event = { kicker: await txt('beo-steps-kicker'), stepsShown: await page.getByTestId('beo-steps').isVisible() };
await shot(page, 'p17-step-event-820.png', { what: 'Event step at 820 (upright tablet)' });
await go('beo-steps-item-food');
r.t820food = { kicker: await txt('beo-steps-kicker') };
await shot(page, 'p18-step-food-allergy-820.png', { what: 'Food & Drinks, part 1 at 820' });
// 390: the phone opens the record (D3), and its Food & Drinks page.
await page.setViewportSize({ width: 390, height: 844 });
await S.sleep(2500);
r.p390 = { steps: await page.getByTestId('beo-steps').isVisible().catch(() => false), record: await page.getByTestId('beo-record').isVisible().catch(() => false) };
await shot(page, 'p19-phone-record-390.png', { what: 'At 390 the party opens as the record, never the steps (D3)' });
const foodPart = page.getByTestId('beo-record-part-food');
if (await foodPart.isVisible().catch(() => false)) {
  await foodPart.click();
  await S.sleep(1800);
  await shot(page, 'p20-phone-record-food-390.png', { what: 'At 390, the Food & Drinks part of the record with the saved allergy' });
}
await page.setViewportSize({ width: 1440, height: 1000 });
await S.sleep(2500);
r.back1440 = { steps: await page.getByTestId('beo-steps').isVisible().catch(() => false), kicker: await txt('beo-steps-kicker') };
r.sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
st.reads.widths = r; save();
return r;
