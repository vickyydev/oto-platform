// A's observation O1, repeated on party 2 (no money): a set menu chosen and one of its choices made,
// then the set menu CHANGED in the Food & Drinks window (its ⋯, "Set menu"), one Save each, as a
// person does it. What the kitchen is then told: the stored kids' list, the Kitchen sheet, the POS's
// Kitchen plan card and the slip drawn from the plan the till read. Does the old set's choice stay?
const { st, save, A, APP, raw, slipPreview } = S;
st.phase = '19-p2-set-menu-change';
const id = st.P2.id;
const page = A.page;
const templates = (await A.call('GET', '/beo/set-menu-templates')).body;
const first = templates.find((t) => t.name === 'Birthday set menu, Central Floresta');
const second = templates.find((t) => t.name === 'Set Central');
S.assert.ok(first && second, 'the two set menus');
const openWindow = async () => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(1500);
  await page.getByTestId('beo-record-part-food').click();
  await page.getByTestId('beo-record-edit-food').click();
  await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
  await S.sleep(1200);
  if (!(await page.getByTestId('fw-set-menu').isVisible().catch(() => false))) { await page.getByTestId('fw-options').click(); await S.sleep(600); }
};
const saveWindow = async () => {
  const put = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 60000 }).catch(() => null);
  await page.getByTestId('beo-window-save').click();
  const res = await put;
  await S.sleep(2500);
  return res ? res.status() : null;
};
const kidsStored = async () => ((await A.call('GET', `/events/${id}/beo`)).body?.kitchenPlan?.menus?.kids ?? []).map((l) => `${l.itemName}×${l.quantity}${l.groupId ? ` (set ${l.groupId.slice(0, 18)})` : ''}`);
const out = {};
// (attempt 2 of this step: Escape asked "Leave with unsaved changes?"; Stay pressed, the window
// reopened fresh with Close without saving if still open; no Escape is pressed now.)
const stay = page.getByRole('button', { name: 'Close without saving' });
if (await stay.isVisible().catch(() => false)) { await stay.click(); await S.sleep(1000); }
// 1. The first set menu, and its Pizza chosen.
await openWindow();
const on = page.getByTestId('fw-set-menu-on');
if (await on.isVisible().catch(() => false)) { const checked = await on.isChecked().catch(() => null); if (checked === false) { await on.click(); await S.sleep(400); } }
await page.getByTestId('fw-set-menu').selectOption(first.id);
await S.sleep(800);
const pizza = page.getByTestId('fw-open-choice').filter({ hasText: /^Pizza/ }).first();
await pizza.getByTestId('fw-open-choice-pick').selectOption('Margherita');
await S.sleep(500);
out.first = { save: await saveWindow(), kids: await kidsStored() };
// 2. The set menu changed to the second.
await openWindow();
await page.getByTestId('fw-set-menu').selectOption(second.id);
await S.sleep(800);
out.windowAfterChange = (await page.getByTestId('fw-kids').innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 700);
await raw(page, 'p2-food-window-set-changed.png');
out.second = { save: await saveWindow(), kids: await kidsStored() };
// What the kitchen is told.
const sheet = await S.paper(id, 'kitchen', 'p2-kitchen-sheet-set-changed');
out.kitchenSheet = sheet.text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => /Margherita|Mac|Pizza|Hawaii|Peperoni|Margharita|not chosen|×|�/i.test(l)).slice(0, 20);
const { till, page: pos } = await S.posParty('rec', st.P2, { noQuote: true });
out.posCard = pos.kitchen;
if (pos.read?.plan) { const sl = slipPreview('p2-set-changed', pos.read.plan, st.P2.title, st.P2.location); out.slip = sl.kitchen; }
await till.getByText('Kitchen plan', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
await raw(till, 'p2-pos-kitchen-set-changed.png');
st.P2.setMenuChange = out; save();
return out;
