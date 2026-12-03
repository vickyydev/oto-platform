// 2d. Leaving half way and coming back, then a reload with unsaved typing. (a) To the events list
// and back through the party's link: the steps come back at the first step not done (adults' food).
// (b) On the adults' food: Own menu, Pad Thai from the POS menu counted 4 (the kids have 3), served
// 15:30; the page reloaded before any Save: "Restore your unsaved changes" is offered; Restore puts
// the typing back; Next saves Food.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '06-leave-reload-adults';
const page = A.page;
const id = st.party.id;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
r.before = `${await txt('beo-steps-kicker')} ${await txt('beo-steps-title')}`;
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(1500);
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-steps-title').waitFor({ timeout: 90000 });
await S.sleep(2500);
r.cameBack = `${await txt('beo-steps-kicker')} ${await txt('beo-steps-title')}`;
r.progress = await txt('beo-steps-progress');
// (b) the adults' own menu.
await page.getByTestId('fw-adults-own').click();
await S.sleep(400);
const adults = page.getByTestId('fw-adults');
const rows = adults.locator('[data-testid="fw-dish"][data-list="adults"]');
r.adultsOwnStartsWith = (await adults.innerText()).replace(/\s+/g, ' ').slice(0, 400);
await page.getByTestId('fw-add-adults').click();
await page.getByTestId('fw-add-adults-search').fill('Pad Thai');
const match = page.getByTestId('fw-add-adults-found').getByTestId('fw-add-match').first();
await match.waitFor({ timeout: 60000 });
await match.click();
const row = rows.filter({ hasText: /Pad Thai/i }).first();
await row.waitFor({ timeout: 30000 });
await row.getByTestId('fw-dish-count').fill('4');
await row.getByTestId('fw-dish-count').blur();
await page.getByTestId('fw-adults-time').fill('15:30');
await page.getByTestId('fw-adults-time').blur();
await S.sleep(1200);
r.typed = (await adults.innerText()).replace(/\s+/g, ' ').slice(0, 600);
const before = st.writes.length;
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-steps-title').waitFor({ timeout: 90000 });
await S.sleep(3000);
r.afterReload = {
  at: `${await txt('beo-steps-kicker')} ${await txt('beo-steps-title')}`,
  restoreShown: await page.getByTestId('beo-window-restore').isVisible().catch(() => false),
  restoreWords: await txt('beo-window-restore'),
  sentByReload: st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`),
};
await shot(page, 'a06-reload-restore-offered.png', { what: 'reloaded with unsaved typing on the adults\' food: Restore your unsaved changes offered' });
if (r.afterReload.restoreShown) {
  await page.getByTestId('beo-window-restore-yes').click();
  await S.sleep(1500);
}
r.restored = { mode: await page.getByTestId('fw-adults').getAttribute('data-mode'), text: (await page.getByTestId('fw-adults').innerText()).replace(/\s+/g, ' ').slice(0, 500) };
r.next = await S.nextAndWait('parts/food');
const beo = await A.call('GET', `/events/${id}/beo`);
const kp = beo.body.kitchenPlan ?? {};
r.stored = { adultsMode: kp.menus?.adultsMode ?? null, adults: (kp.menus?.adults ?? []).map((l) => `${l.itemName} × ${l.quantity}`), kids: (kp.menus?.kids ?? []).filter((l) => /Pad Thai/i.test(l.itemName ?? '')).map((l) => `${l.itemName} × ${l.quantity}`), adultsFoodTime: kp.adultsFoodTime ?? null };
st.leaveReload = r; save();
return r;
