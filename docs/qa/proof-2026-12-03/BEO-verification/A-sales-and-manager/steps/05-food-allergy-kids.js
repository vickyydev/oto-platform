// 2c. Food & Drinks part 1 (allergy and kitchen notes) and part 2 (kids' set menu): an invented
// allergy and kitchen notes; on the kids' menu, the set menu as the package gives it, the kids'
// time 14:45, and Pad Thai from the park's POS menu added as a dish, counted 3. Next saves Food.
const { st, save, shot } = S;
const A = S.A;
st.phase = '05-food-allergy-kids';
const page = A.page;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
await page.getByTestId('fw-allergy').waitFor({ timeout: 30000 });
await page.getByTestId('fw-allergy').fill('ZZ TEST one child allergic to peanuts (invented)');
await page.getByTestId('fw-kitchen-notes').fill('ZZ TEST cut the grapes in half; no chilli in the kids\' food (invented)');
await page.getByTestId('fw-kitchen-notes').press('Tab');
await S.sleep(600);
r.allergyHelp = await txt('fw-allergy-elsewhere');
r.part1 = await S.nextAndWait('parts/food');
r.summaryAllergy = await txt('beo-steps-fact-allergy');
await page.getByTestId('fw-kids').waitFor({ timeout: 30000 });
r.kidsBefore = (await page.getByTestId('fw-kids').innerText()).replace(/\s+/g, ' ').slice(0, 900);
await page.getByTestId('fw-kids-time').fill('14:45');
const rows = page.locator('[data-testid="fw-dish"][data-list="kids"]');
if ((await rows.filter({ hasText: /Pad Thai/i }).count()) === 0) {
  await page.getByTestId('fw-add-kids').click();
  await page.getByTestId('fw-add-kids-search').fill('Pad Thai');
  const match = page.getByTestId('fw-add-kids-found').getByTestId('fw-add-match').first();
  await match.waitFor({ timeout: 60000 });
  r.kidsMatch = (await match.innerText()).replace(/\s+/g, ' ').trim();
  r.kidsMatchCode = await match.getAttribute('data-code');
  await match.click();
}
const row = rows.filter({ hasText: /Pad Thai/i }).first();
await row.waitFor({ timeout: 30000 });
await row.getByTestId('fw-dish-count').fill('3');
await row.getByTestId('fw-dish-count').blur();
await S.sleep(600);
r.kidsAfter = (await page.getByTestId('fw-kids').innerText()).replace(/\s+/g, ' ').slice(0, 1200);
await shot(page, 'a05-step-kids-menu.png', { what: 'Food & Drinks part 2: kids\' set menu from the package, served 14:45, Pad Thai × 3 added from the POS menu' });
r.part2 = await S.nextAndWait('parts/food');
st.padThaiCode = r.kidsMatchCode ?? st.padThaiCode;
st.foodKids = r; save();
return r;
