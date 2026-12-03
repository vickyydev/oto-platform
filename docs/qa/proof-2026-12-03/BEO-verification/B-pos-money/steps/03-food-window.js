// The record's Food & Drinks window (HR app, administrator, 1440), one Save, as a person does it:
// each dish from the park's POS menu by its search ("+ Add a dish" / "+ Add a drink"), its count
// typed. S.foodEdit = { party, kids: [{ code, count }], adultsMode, adults: [{ code, count }],
// adultsTime, bar: [{ code, count }], pic }. A dish the list already holds only gets its count.
// What was sent, what the answer said and what the BEO then holds are recorded. Returns the
// answer even when the Save is refused or asks a question (step 9 reads those).
const { A, st, save, APP, raw } = S;
const fe = S.foodEdit;
S.assert.ok(fe?.party?.id, 'S.foodEdit.party');
st.phase = `03-food-window-${fe.tag ?? ''}`;
const id = fe.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await S.sleep(1500);
const added = [];
const dishOn = async (list, box, code, count) => {
  const item = S.tillMenu.find((i) => i.code === code);
  S.assert.ok(item, `${code} on the park menu`);
  const short = item.name.replace(/[^\w\s&]/g, ' ').trim().split(/\s+/).slice(0, 2).join(' ');
  const rows = box.locator(`[data-testid="fw-dish"][data-list="${list}"]`).filter({ hasText: new RegExp(item.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).filter({ hasNot: page.getByTestId('fw-dish-set') });
  if ((await rows.count()) === 0) {
    await page.getByTestId(`fw-add-${list}`).click();
    await page.getByTestId(`fw-add-${list}-search`).fill(short);
    const match = page.getByTestId(`fw-add-${list}-found`).locator(`[data-testid="fw-add-match"][data-code="${code}"]`);
    await match.waitFor({ timeout: 60000 });
    added.push({ list, code, text: (await match.innerText()).replace(/\s+/g, ' ').trim() });
    await match.click();
    await S.sleep(400);
  }
  const row = rows.first();
  await row.waitFor({ timeout: 30000 });
  await row.getByTestId('fw-dish-count').fill(String(count));
  await row.getByTestId('fw-dish-count').blur();
  await S.sleep(250);
};
const kidsBox = page.getByTestId('fw-kids');
const adultsBox = page.getByTestId('fw-adults');
const barBox = page.getByTestId('fw-bar');
for (const d of fe.kids ?? []) await dishOn('kids', kidsBox, d.code, d.count);
if (fe.adultsMode) {
  await page.getByTestId(`fw-adults-${fe.adultsMode}`).click();
  await S.sleep(400);
}
for (const d of fe.adults ?? []) await dishOn('adults', adultsBox, d.code, d.count);
if (fe.adultsTime) { await page.getByTestId('fw-adults-time').fill(fe.adultsTime); await page.getByTestId('fw-adults-time').blur(); }
for (const d of fe.bar ?? []) await dishOn('bar', barBox, d.code, d.count);
await S.sleep(800);
const windowText = { kids: (await kidsBox.innerText().catch(() => '')).replace(/\s+/g, ' ').trim(), adults: (await adultsBox.innerText().catch(() => '')).replace(/\s+/g, ' ').trim(), bar: (await barBox.innerText().catch(() => '')).replace(/\s+/g, ' ').trim() };
if (fe.pic) await raw(page, fe.pic);
const put = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 60000 }).catch(() => null);
await page.getByTestId('beo-window-save').click();
const res = await put;
let answer = null;
if (res) {
  const body = await res.json().catch(() => null);
  answer = { status: res.status(), changed: body?.changed ?? null, paidLinesKept: body?.paidLinesKept ?? null, error: body?.error ?? body?.message ?? null };
}
await S.sleep(3000);
const stillOpen = await page.getByTestId('beo-window-food-fields').isVisible().catch(() => false);
const dialogText = (await page.getByRole('alertdialog').or(page.getByRole('dialog')).allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 600));
const beo = await A.call('GET', `/events/${id}/beo`);
const kp = beo.body.kitchenPlan ?? {};
const strip = (l) => `${l.itemName}×${l.quantity}${l.groupId ? ' (set)' : ''}${l.productCode ? ` [${l.productCode}]` : ''}`;
const out = { at: new Date().toISOString(), added, answer, stillOpen, dialogText, windowText: { kids: windowText.kids.slice(0, 500), adults: windowText.adults.slice(0, 500), bar: windowText.bar.slice(0, 300) },
  stored: { adultsMode: kp.menus?.adultsMode ?? null, kids: (kp.menus?.kids ?? []).map(strip), adults: (kp.menus?.adults ?? []).map(strip), bar: (beo.body.barPlan?.items ?? kp.bar?.items ?? []).map(strip), adultsFoodTime: kp.adultsFoodTime ?? null } };
st.foodWindows = [...(st.foodWindows ?? []), { tag: fe.tag, ...out }];
save();
return out;
