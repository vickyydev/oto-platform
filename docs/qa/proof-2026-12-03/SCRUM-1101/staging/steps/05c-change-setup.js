// From Review, Food & Drinks' Change link: the setup part given a "Ready by" time (the existing rule,
// story A and today's editor: a party's setup counts as needed once it has a task or a ready-by
// time; decoration and setup notes alone are stored but the record says "No setup for this party").
// The primary action reads "Back to Review" and saves the part; Review shows the setup rows.
const { A, st, save, shot } = S;
st.phase = '05c-change-setup';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
await page.getByTestId('beo-steps-change-food').click();
await page.getByTestId('beo-steps-title').waitFor({ timeout: 30000 });
await S.sleep(1500);
r.changeLanded = { kicker: await txt('beo-steps-kicker'), primary: await txt('beo-steps-next') };
const k = await txt('beo-steps-kicker');
await page.getByTestId('beo-steps-sub-food.setup').click();
for (let i = 0; i < 40; i++) { if ((await txt('beo-steps-kicker')) !== k) break; await S.sleep(400); }
await S.sleep(1200);
r.onSetup = { kicker: await txt('beo-steps-kicker'), primary: await txt('beo-steps-next') };
await page.getByTestId('fw-ready-by').fill('14:30');
await page.getByTestId('fw-ready-by').press('Tab');
await S.sleep(500);
await shot(page, 'p16b-change-setup-ready-by-1440.png', { what: 'Review\'s Change link: the setup part with Ready by 14:30, the primary action "Back to Review"' });
const before = st.writes.length;
await page.getByTestId('beo-steps-next').click();
await page.getByTestId('beo-steps-review').waitFor({ timeout: 60000 });
await S.sleep(2500);
r.sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
r.reviewFood = (await txt('beo-steps-review-food')).slice(0, 900);
r.progress = await txt('beo-steps-progress');
await page.getByTestId('beo-steps-review-food').scrollIntoViewIfNeeded();
await S.sleep(600);
await shot(page, 'p16c-review-food-after-change-1440.png', { what: 'Back on Review: Food & Drinks with the setup rows' });
st.reads.changeSetup = r; save();
return r;
