// 3k. More of the Food & Drinks window on party A, as a sales host fills a real order: a dish not on
// the POS menu added with its typed price ("Not on the menu? Add it with its price"), counted 12; the
// kids' Pad Thai's details: its own serving time and a note for the kitchen; the ⋯ "No food for this
// party" ticked (what the window then shows) and unticked again; one Save. Then Money's "See the POS
// breakdown" read (the BEO's lines as the POS prices them), and the Staff BEO fetched again.
const { st, save, APP, WORK, shot } = S;
const A = S.A;
st.phase = '30-food-extras';
const page = A.page;
const id = st.party.id;
const r = { at: new Date().toISOString() };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await S.sleep(1000);
// A dish not on the POS menu, with its price.
await page.getByTestId('fw-add-kids').click();
await page.getByTestId('fw-add-kids-with-price').click();
const typedBox = page.getByTestId('fw-add-kids-box');
await typedBox.locator('input').first().fill('ZZ TEST unicorn cupcakes');
await page.getByTestId('fw-add-kids-price').fill('120').catch(async () => typedBox.locator('input[inputmode="decimal"]').first().fill('120'));
await page.getByTestId('fw-add-kids-typed').click();
await S.sleep(800);
const cup = page.locator('[data-testid="fw-dish"][data-list="kids"]').filter({ hasText: /unicorn cupcakes/ }).first();
r.typedDishAdded = await cup.count();
if (r.typedDishAdded) { await cup.getByTestId('fw-dish-count').fill('12'); await cup.getByTestId('fw-dish-count').blur(); r.typedDishSub = (await cup.getByTestId('fw-dish-sub').innerText().catch(() => '')).trim(); }
// Pad Thai's details: serve at and a note for the kitchen.
const pad = page.locator('[data-testid="fw-dish"][data-list="kids"]').filter({ hasText: /Pad Thai/ }).first();
await pad.getByTestId('fw-dish-open').click();
await S.sleep(500);
await pad.getByTestId('fw-dish-at').fill('16:15').catch(async () => pad.getByTestId('fw-dish-at').locator('input').fill('16:15'));
await pad.getByTestId('fw-dish-note').fill('ZZ TEST 2 of them: no peanuts (invented)');
r.padDetails = (await pad.getByTestId('fw-dish-details').innerText()).replace(/\s+/g, ' ').slice(0, 300);
await shot(page, 'a49-food-window-extras.png', { what: 'Food & Drinks window: a dish not on the POS menu with its typed price; Pad Thai\'s own time and kitchen note', hideList: true });
// No food for this party, ticked then unticked.
await page.getByTestId('fw-options').click();
await page.getByTestId('fw-no-food').check();
await S.sleep(600);
r.noFood = { offShown: await page.getByTestId('fw-food-off').isVisible().catch(() => false), words: (await page.getByTestId('fw-food-off').innerText().catch(() => '')).replace(/\s+/g, ' ').trim() };
await page.getByTestId('fw-food-on').click().catch(async () => { await page.getByTestId('fw-options').click(); await page.getByTestId('fw-no-food').uncheck(); });
await S.sleep(600);
r.noFood.backOn = !(await page.getByTestId('fw-food-off').isVisible().catch(() => false));
if (await page.getByTestId('fw-options-menu').isVisible().catch(() => false)) await page.getByTestId('fw-options').click();
const w0 = st.writes.length;
await page.getByTestId('beo-window-save').click();
await S.sleep(1500);
if (await page.getByTestId('beo-window-question').isVisible().catch(() => false)) { r.question = (await page.getByTestId('beo-window-question').innerText()).replace(/\s+/g, ' ').trim(); }
await page.getByTestId('beo-window-food-fields').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
await S.sleep(3000);
r.sent = st.writes.slice(w0).map((w) => `${w.method} ${w.path} ${w.status}`);
r.pane = (await page.getByTestId('beo-record-pane-food').innerText()).replace(/\s+/g, ' ').slice(0, 700);
// Money: the POS breakdown.
await page.getByTestId('beo-record-part-money').click();
await S.sleep(1500);
await page.getByTestId('beo-record-money-refresh').click().catch(() => {});
await S.sleep(4000);
await page.getByTestId('beo-record-money-breakdown-toggle').click().catch(() => {});
await S.sleep(1500);
r.breakdown = (await page.getByTestId('beo-record-money-breakdown-row').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
r.moneyCells = { still: (await page.getByTestId('beo-record-cell-still').innerText()).replace(/\s+/g, ' ').trim() };
await shot(page, 'a50-money-pos-breakdown.png', { what: 'Money: the POS breakdown of party A, the BEO\'s lines as the POS prices them', hideList: true });
const res = await A.ctx.request.fetch(`${APP}/api/events/${id}/beo/pdf`, { method: 'GET', timeout: 180000 });
S.fs.writeFileSync(`${WORK}/staff-beo-extras.pdf`, await res.body());
r.pdf = res.status();
st.foodExtras = r; save();
return r;
