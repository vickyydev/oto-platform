// Story step 6, continued (HR app, administrator, 1440), on the SETTLED party 1:
//   (a) a dish added after settlement (Ice cream × 2 from the POS menu, CF-56) and Save: the
//       window's bill question; answered Cancel (nothing billed, nothing saved); the window then
//       closed with Cancel.
//   (b) a paid line lowered (the adults' Pad Thai, 4 paid, typed 3) and Save: what the window and
//       the route say; any question answered Cancel; the window closed with Cancel.
// The BEO and the POS's bill are read before and after: nothing may change.
const { st, save, A, APP, raw } = S;
st.phase = '14-after-settle-food';
const id = st.P1.id;
const page = A.page;
const snapshot = async () => {
  const beo = await A.call('GET', `/events/${id}/beo`);
  const kp = beo.body.kitchenPlan ?? {};
  const tb = await A.call('GET', `/events/${id}/beo/till-billing`);
  return { kids: (kp.menus?.kids ?? []).map((l) => `${l.itemName}×${l.quantity}`).join(', '), adults: (kp.menus?.adults ?? []).map((l) => `${l.itemName}×${l.quantity}`).join(', '), state: tb.body?.billing?.state ?? null, additionalBills: (tb.body?.billing?.additionalBills ?? tb.body?.additionalBills ?? []).length };
};
const openWindow = async () => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(2500);
  await page.getByTestId('beo-record-part-food').click();
  await page.getByTestId('beo-record-edit-food').click();
  await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
  await S.sleep(2000);
};
const puts = [];
const onResponse = async (r) => { if (r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT') { let b = null; try { b = await r.json(); } catch {} puts.push({ status: r.status(), body: JSON.stringify(b).slice(0, 400) }); } };
page.on('response', onResponse);
const afterSave = async (pic) => {
  await S.sleep(3500);
  const q = page.getByTestId('beo-window-question');
  const out = { question: (await q.count()) ? (await q.first().innerText()).replace(/\s+/g, ' ').trim() : null, banner: (await page.getByTestId('beo-window-banner').count()) ? (await page.getByTestId('beo-window-banner').first().innerText()).replace(/\s+/g, ' ').trim().slice(0, 500) : null };
  out.windowWords = (await page.getByTestId('beo-window-food-fields').innerText().catch(() => '')).split('\n').filter((l) => /paid|billed|cannot|settled/i.test(l)).slice(0, 8);
  await raw(page, pic);
  if (out.question) { await page.getByTestId('beo-window-question-no').click(); await S.sleep(1500); out.answered = 'Cancel'; }
  out.putsSoFar = puts.length;
  if (await page.getByTestId('beo-window-food-fields').isVisible().catch(() => false)) {
    await page.getByTestId('beo-window-cancel').click();
    await S.sleep(1200);
    // A "discard your changes?" question, if the window asks one, is answered to discard.
    const discard = page.getByRole('button', { name: /Discard|Leave without saving|Close without saving/i });
    if (await discard.count()) { await discard.first().click(); await S.sleep(800); out.discarded = true; }
  }
  out.windowClosed = !(await page.getByTestId('beo-window-food-fields').isVisible().catch(() => false));
  return out;
};
const before = await snapshot();
// (a)
await openWindow();
const kidsBox = page.getByTestId('fw-kids');
await page.getByTestId('fw-add-kids').click();
await page.getByTestId('fw-add-kids-search').fill('Ice cream');
const match = page.getByTestId('fw-add-kids-found').locator('[data-testid="fw-add-match"][data-code="CF-56"]');
await match.waitFor({ timeout: 60000 });
await match.click();
await S.sleep(500);
const row = kidsBox.locator('[data-testid="fw-dish"][data-list="kids"]').filter({ hasText: /Ice cream/i }).first();
await row.getByTestId('fw-dish-count').fill('2');
await row.getByTestId('fw-dish-count').blur();
await S.sleep(500);
await page.getByTestId('beo-window-save').click();
const a = await afterSave('p1-after-settle-add-dish-question.png');
const mid = await snapshot();
// (b)
await openWindow();
const adults = page.getByTestId('fw-adults');
const pad = adults.locator('[data-testid="fw-dish"][data-list="adults"]').filter({ hasText: /Pad Thai/i }).first();
const countBefore = await pad.getByTestId('fw-dish-count').inputValue().catch(() => null);
const countDisabled = await pad.getByTestId('fw-dish-count').isDisabled().catch(() => null);
const lessDisabled = await pad.getByTestId('fw-dish-less').isDisabled().catch(() => null);
const removeVisible = await pad.getByTestId('fw-dish-remove').isVisible().catch(() => false);
const padText = (await pad.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
let typed = null;
if (!countDisabled) { await pad.getByTestId('fw-dish-count').fill('3'); await pad.getByTestId('fw-dish-count').blur(); await S.sleep(600); typed = await pad.getByTestId('fw-dish-count').inputValue().catch(() => null); }
const padTextAfterTyping = (await pad.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
await page.getByTestId('beo-window-save').click();
const b = await afterSave('p1-after-settle-lower-paid.png');
page.off('response', onResponse);
const after = await snapshot();
st.P1.afterSettleFood = { before, a, mid, b: { countBefore, countDisabled, lessDisabled, removeVisible, padText, typed, padTextAfterTyping, ...b }, after, puts };
save();
return st.P1.afterSettleFood;
