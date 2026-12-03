// 3c. The Food & Drinks window on party A: the kids' Pad Thai 3 -> 5 with + (a count change), and
// the set menu's open choices chosen on the family's behalf (Pizza: Margherita, Hot dish: Chicken
// schnitzel, Waffles or pancakes: Pancakes, Fried rice: Chicken, Drinks pitcher: Juice). One Save of
// Food only; what the record and the POS's reading then say.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '12-food-window';
const page = A.page;
const id = st.party.id;
const r = { at: new Date().toISOString() };
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await S.sleep(1000);
const kidsRow = page.locator('[data-testid="fw-dish"][data-list="kids"]').filter({ hasText: /Pad Thai/i }).first();
await kidsRow.getByTestId('fw-dish-more').click();
await kidsRow.getByTestId('fw-dish-more').click();
r.kidsCount = await kidsRow.getByTestId('fw-dish-count').inputValue();
const wanted = { Pizza: 'Margherita', 'Hot dish': 'Chicken schnitzel', 'Waffles or pancakes': 'Pancakes', 'Fried rice': 'Chicken', 'Drinks pitcher': 'Juice' };
r.chosen = [];
const picks = page.getByTestId('fw-open-choice');
const n = await picks.count();
for (let i = 0; i < n; i++) {
  const box = picks.nth(0);
  if (!(await box.count())) break;
  const label = (await box.innerText()).replace(/\s+/g, ' ').trim();
  const key = Object.keys(wanted).find((k) => label.startsWith(k));
  const sel = box.getByTestId('fw-open-choice-pick');
  const opts = await sel.locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent?.trim() })));
  const opt = opts.find((o) => o.text === wanted[key]) ?? opts.find((o) => o.value);
  if (!opt) break;
  await sel.selectOption(opt.value);
  r.chosen.push(`${key ?? label.slice(0, 20)}: ${opt.text}`);
  await S.sleep(400);
}
await S.sleep(600);
r.kidsText = (await page.getByTestId('fw-kids').innerText()).replace(/\s+/g, ' ').slice(0, 900);
await shot(page, 'a13-food-window-count.png', { what: 'Food & Drinks window: kids\' Pad Thai raised to 5, the set menu\'s choices chosen, before Save', hideList: true });
const before = st.writes.length;
await page.getByTestId('beo-window-save').click();
await S.sleep(1500);
r.question = await page.getByTestId('beo-record-question').isVisible().catch(() => false);
if (r.question) r.questionWords = (await page.getByTestId('beo-record-question').innerText()).replace(/\s+/g, ' ').trim();
await page.getByTestId('beo-window-food-fields').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
await S.sleep(3000);
r.sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
r.toast = (await page.locator('li[data-state="open"], [role="status"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 4);
r.pane = (await page.getByTestId('beo-record-pane-food').innerText()).replace(/\s+/g, ' ').slice(0, 1200);
const bill = await A.call('GET', `/events/${id}/beo/till-billing`);
r.posLines = (bill.body?.billing?.beoLines ?? []).map((l) => `${l.itemName ?? l.name} ${l.audience ?? l.list ?? ''} × ${l.quantity ?? l.billedQuantity ?? ''}`);
r.posState = bill.body?.billing?.state ?? null;
st.foodWindow = r; save();
return r;
