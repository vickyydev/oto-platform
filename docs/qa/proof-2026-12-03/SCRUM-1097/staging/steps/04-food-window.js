// The adults' food set in the record's Food & Drinks window (story C's window, on staging), one Save:
// S.windowMode is 'own' (then Pad Thai from the park's POS menu is added to the adults' list and
// counted 4, served 15:30), 'same' or 'none'. S.windowPic keeps a picture of the window before Save.
// At 1440, signed in as the admin. What was sent and what the BEO then holds are recorded.
const { A, st, save, APP, shot, raw } = S;
const mode = S.windowMode;
S.assert.ok(['own', 'same', 'none'].includes(mode), 'S.windowMode');
st.phase = `04-window-${mode}`;
const id = (S.windowParty ?? st.party).id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
const adults = page.getByTestId('fw-adults');
await adults.waitFor({ timeout: 30000 });
const before = await adults.getAttribute('data-mode');
await page.getByTestId(`fw-adults-${mode}`).click();
await S.sleep(400);
let added = null;
if (mode === 'own') {
  const rows = adults.locator('[data-testid="fw-dish"][data-list="adults"]');
  if ((await rows.filter({ hasText: /Pad Thai/i }).count()) === 0) {
    await page.getByTestId('fw-add-adults').click();
    await page.getByTestId('fw-add-adults-search').fill('Pad Thai');
    const code = st.tillMenu?.padThai?.[0]?.code ?? null;
    if (code) {
      const match = page.getByTestId('fw-add-adults-found').locator(`[data-testid="fw-add-match"][data-code="${code}"]`);
      await match.waitFor({ timeout: 60000 });
      added = { from: 'POS menu', code, text: (await match.innerText()).replace(/\s+/g, ' ').trim() };
      await match.click();
    } else {
      await page.getByTestId('fw-add-adults-with-price').click();
      await page.getByTestId('fw-add-adults-price').fill('150');
      await page.getByTestId('fw-add-adults-typed').click();
      added = { from: 'typed with its price', price: 150 };
    }
  }
  const row = rows.filter({ hasText: /Pad Thai/i }).first();
  await row.waitFor({ timeout: 30000 });
  await row.getByTestId('fw-dish-count').fill('4');
  await row.getByTestId('fw-dish-count').blur();
  await page.getByTestId('fw-adults-time').fill('15:30');
  await page.getByTestId('fw-adults-time').blur();
}
await S.sleep(600);
await adults.scrollIntoViewIfNeeded();
const windowText = (await adults.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
if (S.windowPic) await shot(page, S.windowPic, { what: `the Food & Drinks window: adults' food ${mode}${mode === 'own' ? ', Pad Thai from the POS menu, 4, served 15:30' : ''}, before Save` });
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
const strip = (l) => ({ itemName: l.itemName, quantity: l.quantity, source: l.source ?? null, productCode: l.productCode ?? null, groupId: l.groupId ?? null, price: l.price ?? null, time: l.time ?? l.serviceTime ?? null });
const out = {
  at: new Date().toISOString(),
  modeBefore: before,
  added,
  sentAdults: sent.adults ?? null,
  changed: body?.changed ?? null,
  windowText: windowText.slice(0, 400),
  stored: { adultsMode: kp.menus?.adultsMode ?? null, adultsDiffer: kp.menus?.adultsDiffer ?? null, adults: (kp.menus?.adults ?? []).map(strip), kids: (kp.menus?.kids ?? []).map(strip), adultsFoodTime: kp.adultsFoodTime ?? null },
  partVersions: beo.body.partVersions,
};
st.windows = { ...(st.windows ?? {}), [mode]: out };
save();
return out;
