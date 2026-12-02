// (e) Money, first part: an extra dish taken from the POS menu in the Food & Drinks window ("+ Add
// a dish", a tap on the match), with the POS's own name, code and price, Save. Before the party is
// settled the POS bills nothing at a Save, so no bill question is asked. The POS's money reading
// for the party is read before and after (read only).
const { A, st, save, APP, shot } = S;
st.phase = '07a-e-extra';
const id = st.party.id;
const search = S.extraSearch ?? 'fries';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
const readingBefore = (await A.call('GET', `/events/${id}/beo/till-billing`)).body;
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await page.getByTestId('fw-add-kids').click();
await page.getByTestId('fw-add-kids-search').fill(search);
await page.getByTestId('fw-add-kids-found').waitFor({ timeout: 30000 });
const matches = await page.getByTestId('fw-add-match').allInnerTexts();
await page.getByTestId('fw-add-match').first().click();
await S.sleep(600);
const added = page.locator('[data-testid="fw-dish"][data-list="kids"]').last();
const addedName = (await added.getByTestId('fw-dish-open').innerText()).replace(/\s+/g, ' ').trim();
// Two of it, so a lower count can be tried once it is paid.
await added.getByTestId('fw-dish-more').click();
await S.sleep(400);
await added.scrollIntoViewIfNeeded();
await shot(page, 'p14-food-window-extra-added.png', { what: 'an extra dish picked from the POS menu in the Food & Drinks window, with its POS price, before Save' });
const asked = page.getByTestId('beo-window-question');
const put = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 120000 });
await page.getByTestId('beo-window-save').click();
const questionShown = await asked.isVisible().catch(() => false);
const res = await put;
const body = await res.json().catch(() => null);
await page.getByTestId('beo-window-food-fields').waitFor({ state: 'detached', timeout: 60000 });
await S.sleep(1500);
const beo = (await A.call('GET', `/events/${id}/beo`)).body;
const extra = (beo.kitchenPlan?.menus?.kids ?? []).filter((l) => l.source !== 'set_menu').map((l) => ({ id: l.id, itemName: l.itemName, quantity: l.quantity, price: l.price, productCode: l.productCode, chargeApproved: l.chargeApproved, included: l.included }));
const readingAfter = (await A.call('GET', `/events/${id}/beo/till-billing`)).body;
const brief = (r) => ({ status: r?.status ?? null, state: r?.billing?.state ?? null, quoteTotal: r?.billing?.quote?.totalSatang ?? null, beoLines: r?.billing?.beoLines ?? null, noQuote: r?.billing?.noQuote ?? null });
st.extra = extra[0] ?? null;
st.e1 = { at: new Date().toISOString(), search, matches: matches.slice(0, 6), addedName, questionShown, status: res.status(), changed: body?.changed ?? null, additionalBilling: body?.additionalBilling ?? null, extra, readingBefore: brief(readingBefore), readingAfter: brief(readingAfter) };
save();
return st.e1;
