// The record's Food & Drinks window, one Save. S.windowMode:
//   'set'    the options menu: Set menu on, the set menu S.setMenuId chosen (no choice made);
//   'choose' every open choice of the set chosen here (its first option, or S.choices[label]);
//   'change' the options menu: the set menu changed to S.setMenuId (the window says what goes);
//   'off'    the options menu: Set menu off.
// S.windowPic keeps a picture of the window before Save (S.windowWhat says what it shows). At 1440,
// signed in as the admin. What the window showed, what was sent and what the BEO then holds are
// recorded.
const { A, st, save, APP, shot, raw } = S;
const mode = S.windowMode;
S.assert.ok(['set', 'choose', 'change', 'off'].includes(mode), 'S.windowMode');
st.phase = `04-window-${mode}`;
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
const kidsBox = page.getByTestId('fw-kids');
await kidsBox.waitFor({ timeout: 30000 });
await S.sleep(1500);
const openOptions = async () => {
  if (!(await page.getByTestId('fw-options-menu').isVisible().catch(() => false))) await page.getByTestId('fw-options').click();
  await page.getByTestId('fw-options-menu').waitFor({ timeout: 15000 });
};
const chosen = [];
let changeWords = null;
if (mode === 'set' || mode === 'change') {
  S.assert.match(S.setMenuId ?? '', /^[0-9a-f-]{36}$/, 'S.setMenuId');
  await openOptions();
  const on = page.getByTestId('fw-set-menu-on');
  if (!(await on.isChecked())) await on.check();
  await page.getByTestId('fw-set-menu').selectOption(S.setMenuId);
} else if (mode === 'off') {
  await openOptions();
  await page.getByTestId('fw-set-menu-on').uncheck();
} else {
  for (let round = 0; round < 12; round += 1) {
    const open = page.getByTestId('fw-open-choice');
    if ((await open.count()) === 0) break;
    const first = open.first();
    const label = ((await first.locator('.br-choice-open').innerText()).split(':')[0] ?? '').trim();
    const pick = first.getByTestId('fw-open-choice-pick');
    const options = (await pick.locator('option').allInnerTexts()).map((o) => o.trim()).filter((o) => o && o !== 'Choose…');
    const option = S.choices?.[label] ?? options[0];
    S.assert.ok(option, `an option for ${label}`);
    await pick.selectOption(option);
    chosen.push({ label, option });
    await S.sleep(400);
  }
}
await S.sleep(800);
if (mode === 'change' || mode === 'off') {
  const words = page.getByTestId('fw-set-menu-change');
  await words.waitFor({ timeout: 15000 });
  changeWords = (await words.innerText()).trim();
}
const hint = (await page.locator('[role="dialog"]').first().innerText().catch(() => '')).split('\n').slice(0, 4).join(' | ');
// The options menu stays open in the picture for a set menu change (its words sit under the picker).
// (Escape would close the window itself: the options button closes its menu.)
if ((mode === 'set' || mode === 'choose') && (await page.getByTestId('fw-options-menu').isVisible().catch(() => false))) await page.getByTestId('fw-options').click();
await kidsBox.scrollIntoViewIfNeeded();
const text = {
  kids: (await kidsBox.innerText().catch(() => '')).replace(/\s+/g, ' ').trim(),
  included: (await page.getByTestId('fw-included').innerText().catch(() => '')).replace(/\s+/g, ' ').trim(),
};
if (S.windowPic) await shot(page, S.windowPic, { what: S.windowWhat ?? `the Food & Drinks window (${mode}), before Save` });
else await raw(page, `window-${mode}.png`);
const put = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 120000 });
await page.getByTestId('beo-window-save').click();
const res = await put;
const body = await res.json().catch(() => null);
const sent = JSON.parse(res.request().postData() ?? '{}');
S.assert.equal(res.status(), 200, `Save answered ${res.status()} ${JSON.stringify(body).slice(0, 300)}`);
await page.getByTestId('beo-window-food-fields').waitFor({ state: 'detached', timeout: 60000 });
await S.sleep(2500);
const beo = await A.call('GET', `/events/${id}/beo`);
const kp = beo.body.kitchenPlan ?? {};
const strip = (l) => ({ itemName: l.itemName, quantity: l.quantity, source: l.source ?? null, groupId: l.groupId ?? null, notes: l.notes ?? null, included: l.included ?? null, price: l.price ?? null });
const out = {
  at: new Date().toISOString(),
  mode,
  chosen,
  changeWords,
  hint,
  windowText: { kids: text.kids.slice(0, 600), included: text.included.slice(0, 300) },
  sentSetMenu: sent.setMenu ?? null,
  sentKids: (sent.kids?.lines ?? sent.kids?.dishes ?? null),
  changed: body?.changed ?? null,
  stored: { setMenuEnabled: kp.setMenuEnabled ?? null, setMenuTemplateId: kp.setMenuTemplateId ?? null, kids: (kp.menus?.kids ?? []).map(strip), adults: (kp.menus?.adults ?? []).map(strip) },
};
st.windows = { ...(st.windows ?? {}), [mode]: out };
save();
return out;
