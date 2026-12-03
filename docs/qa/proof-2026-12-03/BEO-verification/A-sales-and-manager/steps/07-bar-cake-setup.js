// 2e. Food & Drinks part 4 (bar and cake) and part 5 (setup and table): the bar served 14:30 with a
// drink from the POS menu counted 6; the family's own cake at 16:00 with a note; setup ready by
// 13:30, who sets up (a department, not a person), decoration, one task and setup notes.
const { st, save, shot } = S;
const A = S.A;
st.phase = '07-bar-cake-setup';
const page = A.page;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
await page.getByTestId('fw-bar').waitFor({ timeout: 30000 });
await page.getByTestId('fw-bar-time').fill('14:30');
const barAdd = page.locator('[data-testid^="fw-add-"]').filter({ hasText: /Add a drink/i }).first();
r.barAddId = await barAdd.getAttribute('data-testid');
await barAdd.click();
const list = r.barAddId.replace(/^fw-add-/, '');
for (const q of ['Lemonade', 'Orange', 'Juice']) {
  await page.getByTestId(`fw-add-${list}-search`).fill(q);
  const m = page.getByTestId(`fw-add-${list}-found`).getByTestId('fw-add-match').first();
  if (await m.waitFor({ timeout: 20000 }).then(() => true).catch(() => false)) { r.drink = (await m.innerText()).replace(/\s+/g, ' ').trim(); await m.click(); break; }
}
const drinkRow = page.locator(`[data-testid="fw-dish"][data-list="${list}"]`).first();
await drinkRow.waitFor({ timeout: 30000 });
await drinkRow.getByTestId('fw-dish-count').fill('6');
await drinkRow.getByTestId('fw-dish-count').blur();
await page.getByTestId('fw-cake-mode').getByRole('button', { name: /Own cake/ }).click();
await S.sleep(400);
await page.getByTestId('fw-cake-time').fill('16:00');
await page.getByTestId('fw-cake-note').fill('ZZ TEST the family brings a chocolate cake; candles "6" (invented)');
await page.getByTestId('fw-cake-note').press('Tab');
await S.sleep(600);
r.barCake = { bar: (await page.getByTestId('fw-bar').innerText()).replace(/\s+/g, ' ').slice(0, 400), cake: (await page.getByTestId('fw-cake').innerText()).replace(/\s+/g, ' ').slice(0, 400) };
await shot(page, 'a07-step-bar-cake.png', { what: 'Food & Drinks part 4: bar 14:30 with a drink × 6, own cake 16:00 with a note' });
r.part4 = await S.nextAndWait('parts/food');
// Setup and table.
await page.getByTestId('fw-setup').waitFor({ timeout: 30000 });
await page.getByTestId('fw-ready-by').fill('13:30');
const who = page.getByTestId('fw-who');
if (await who.count()) {
  const opts = await who.locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent, group: o.parentElement?.getAttribute('label') ?? null })));
  r.whoGroups = [...new Set(opts.map((o) => o.group))];
  const dept = opts.find((o) => o.value && /depart|team/i.test(o.group ?? '')) ?? opts.find((o) => o.value && /^(dept|department|role)/i.test(o.value));
  if (dept) { await who.selectOption(dept.value); r.who = `${dept.group}: ${dept.text}`; }
}
await page.getByTestId('fw-decoration').fill('ZZ TEST pink and gold balloons, unicorn theme (invented)');
await page.getByTestId('fw-task-on').click();
await page.getByTestId('fw-task-words').fill('ZZ TEST set the long table by the window (invented)');
await page.getByTestId('fw-task-add').click();
await page.getByTestId('fw-setup-notes').fill('ZZ TEST grandparents need two chairs with backs (invented)');
await page.getByTestId('fw-setup-notes').press('Tab');
await S.sleep(600);
r.setup = (await page.getByTestId('fw-setup').innerText()).replace(/\s+/g, ' ').slice(0, 600);
r.part5 = await S.nextAndWait('parts/food');
const beo = await A.call('GET', `/events/${st.party.id}/beo`);
const kp = beo.body.kitchenPlan ?? {};
r.stored = { cakeMode: kp.cakeMode, cakeTime: kp.cakeTime, readyOffset: kp.kitchenReadyOffsetMinutes, responsible: kp.kitchenResponsibleType ?? null, serviceSchedule: kp.serviceSchedule ?? null };
st.barCakeSetup = r; save();
return r;
