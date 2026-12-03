// Party 1's kids' set menu choices made in the Food & Drinks window as staff do it when the family
// answers by phone (B11, M3b): each "not chosen yet" choice picked from its list, one Save. Then the
// Kitchen sheet and the Staff BEO read again, and the POS's plan and slip preview: what the kitchen
// is told to cook for the set menu (its choices AND its fixed dishes: French fries, Veggie sticks,
// Fruit skewers, which the POS's kitchen card lists).
const { st, save, A, APP, raw, slipPreview } = S;
st.phase = '09-set-choices';
const id = st.P1.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await S.sleep(1500);
const want = { Pizza: 'Margherita', 'Hot dish': 'Chicken schnitzel', 'Waffles or pancakes': 'Waffles', 'Fried rice': 'Chicken', 'Drinks pitcher': 'Juice' };
const picked = [];
for (let i = 0; i < 8; i++) {
  const open = page.getByTestId('fw-open-choice');
  if ((await open.count()) === 0) break;
  const first = open.first();
  const label = (await first.innerText()).split(':')[0].trim();
  const option = want[label] ?? null;
  const sel = first.getByTestId('fw-open-choice-pick');
  if (option) await sel.selectOption(option); else await sel.selectOption({ index: 1 });
  picked.push(`${label}: ${option ?? '(first)'}`);
  await S.sleep(500);
}
await raw(page, 'p1-food-window-choices.png');
const put = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 60000 }).catch(() => null);
await page.getByTestId('beo-window-save').click();
const res = await put;
await S.sleep(2500);
const beo = await A.call('GET', `/events/${id}/beo`);
const kp = beo.body.kitchenPlan ?? {};
const kids = (kp.menus?.kids ?? []).map((l) => `${l.itemName}×${l.quantity}${l.groupId ? ' (set)' : ''}`);
const staff = await S.paper(id, 'staff', 'p1-staff-beo-2');
const kitchen = await S.paper(id, 'kitchen', 'p1-kitchen-sheet-2');
S.fs.writeFileSync(`${S.WORK}/p1-staff-beo-2.txt`, staff.text);
S.fs.writeFileSync(`${S.WORK}/p1-kitchen-sheet-2.txt`, kitchen.text);
const lines = (t) => t.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
const { page: pos } = await S.posParty('rec', st.P1);
let slips = null;
if (pos.read?.plan) { const sl = slipPreview('p1-2', pos.read.plan, st.P1.title, st.P1.location); slips = { kitchen: sl.kitchen, kitchenPng: sl.kitchenPng }; }
const out = { picked, save: res ? res.status() : null, storedKids: kids, kitchenSheet: lines(kitchen.text).filter((l) => /×|�|served|fries|Veggie|Fruit|Margherita|schnitzel|Waffles|Chicken|Juice/i.test(l)).slice(0, 30), staffKitchen: lines(staff.text).filter((l) => /×|�|fries|Veggie|Fruit|Margherita|schnitzel|Waffles|Chicken|Juice/i.test(l)).slice(0, 30), posKitchenCard: pos.kitchen, posRows: pos.rows, slips };
st.P1.choices = out; save();
return out;
