// P14 / R-02 (HR app window, then the POS): a dish not on the POS menu added with its typed price
// ("Not on the menu? Add it with its price"): "ZZ TEST cupcake" at ฿50 on the kids' menu, count 10,
// one Save; then the POS's billing answer and the POS party page: charged at the typed price?
// No money is taken here.
const { st, save, A, APP, raw } = S;
st.phase = '25-typed-price-dish';
const id = st.B.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await S.sleep(2000);
await page.getByTestId('fw-add-kids').click();
await page.getByTestId('fw-add-kids-search').fill('ZZ TEST cupcake');
await page.getByTestId('fw-add-kids-with-price').click();
await page.getByTestId('fw-add-kids-price').fill('50');
await page.getByTestId('fw-add-kids-typed').click();
await S.sleep(500);
const row = page.getByTestId('fw-kids').locator('[data-testid="fw-dish"][data-list="kids"]').filter({ hasText: /ZZ TEST cupcake/i }).first();
await row.getByTestId('fw-dish-count').fill('10');
await row.getByTestId('fw-dish-count').blur();
await S.sleep(500);
const rowText = (await row.innerText()).replace(/\s+/g, ' ').trim();
const put = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 60000 }).catch(() => null);
await page.getByTestId('beo-window-save').click();
await S.sleep(2500);
let question = null;
if (await page.getByTestId('beo-window-question').count()) { question = (await page.getByTestId('beo-window-question').innerText()).replace(/\s+/g, ' ').trim(); await page.getByTestId('beo-window-question-yes').click(); }
const res = await put;
const answer = res ? { status: res.status(), body: JSON.stringify(await res.json().catch(() => null)).slice(0, 300) } : null;
await S.sleep(3000);
const tb = await A.call('GET', `/events/${id}/beo/till-billing`);
const q = tb.body?.billing?.quote;
const cup = (q?.lines ?? []).filter((l) => /cupcake/i.test(l.label ?? '')).map((l) => ({ role: l.role, label: l.label, qty: l.quantity, unit: l.unitSatang, total: l.totalSatang }));
const { till, page: pos } = await S.posParty('rec', st.B);
const kitchenLine = (pos.kitchen ?? '').split('\n').filter((l, i, a) => /cupcake/i.test(l) || /cupcake/i.test(a[i - 1] ?? '')).join(' ');
st.B.typedDish = { rowText, question, answer, billingState: tb.body?.billing?.state ?? null, cup, total: q?.totalSatang ?? null, pos: { bill: pos.bill, kitchenLine } };
save();
return st.B.typedDish;
