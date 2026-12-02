// (e) Money, last part, in the HR app after the cash settlement: the extra the POS billed and was
// paid for shows "paid at the POS"; typing a lower count is refused under the row in today's words
// and the count goes back; Remove is refused the same way. Then food is added (one more of the
// extra) and Save asks today's additional-bill question first; Cancel sends nothing.
const { A, st, save, APP, shot } = S;
st.phase = '07d-e-paid-line';
const id = st.party.id;
const extraId = st.extra?.id;
S.assert.ok(extraId, 'the extra line');
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(3000);
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await S.sleep(1500);
const row = page.locator(`[data-testid="fw-dish"][data-id="${extraId}"]`);
await row.waitFor({ timeout: 30000 });
const sub = (await row.getByTestId('fw-dish-sub').innerText()).replace(/\s+/g, ' ').trim();
const countBefore = await row.getByTestId('fw-dish-count').inputValue();
// Lower it: the count typed below what was paid.
const lower = Math.max(0, Number(countBefore) - 1);
await row.getByTestId('fw-dish-count').fill(String(lower === 0 ? '' : lower));
if (lower === 0) await row.getByTestId('fw-dish-count').fill('0');
await S.sleep(800);
let refusal = (await page.getByTestId('fw-paid-said').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const countAfterTry = await row.getByTestId('fw-dish-count').inputValue();
// Remove it: refused the same way.
let removeRefusal = null;
if (!refusal || lower === 0) {
  await row.getByTestId('fw-dish-open').click();
  await row.getByTestId('fw-dish-remove').click();
  await S.sleep(800);
  removeRefusal = (await page.getByTestId('fw-paid-said').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  refusal = refusal || removeRefusal;
}
await row.scrollIntoViewIfNeeded();
await shot(page, 'p18-food-window-paid-line-refused.png', { what: 'the paid extra: "paid at the POS" under it; a lower count (or Remove) refused under the row in today\'s words, the count kept' });
const stillThere = await row.isVisible();
// Food added: one more of the extra, then Save asks the additional-bill question.
await row.getByTestId('fw-dish-more').click();
await S.sleep(600);
const countRaised = await row.getByTestId('fw-dish-count').inputValue();
await page.getByTestId('beo-window-save').click();
const q = page.getByTestId('beo-window-question');
await q.waitFor({ timeout: 30000 });
await S.sleep(500);
const question = (await q.innerText()).replace(/\s+/g, ' ').trim();
await q.scrollIntoViewIfNeeded().catch(() => {});
await shot(page, 'p19-food-window-bill-question.png', { what: 'food added on the settled party: Save asks today\'s additional-bill question first (Save and bill / Cancel), nothing sent yet' });
let puts = 0;
page.on('request', (r) => { if (r.url().includes(`/api/events/${id}/beo/parts/food`) && r.method() === 'PUT') puts += 1; });
await page.getByTestId('beo-window-question-no').click();
await S.sleep(1500);
const banner = (await page.getByTestId('beo-window-banner').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
await shot(page, 'p20-food-window-bill-cancelled.png', { what: 'Cancel: nothing sent, "Save cancelled before billing. Your changes are still here."' });
const stored = (await A.call('GET', `/events/${id}/beo`)).body;
const storedExtra = (stored.kitchenPlan?.menus?.kids ?? []).find((l) => l.id === extraId);
const reading = (await A.call('GET', `/events/${id}/beo/till-billing`)).body;
st.e4 = { at: new Date().toISOString(), sub, countBefore, triedLower: lower, refusal, removeRefusal, countAfterTry, stillThere, countRaised, question, putsAfterCancel: puts, banner, storedQuantity: storedExtra?.quantity ?? null, beoLines: reading?.billing?.beoLines ?? null, state: reading?.billing?.state ?? null };
save();
return st.e4;
