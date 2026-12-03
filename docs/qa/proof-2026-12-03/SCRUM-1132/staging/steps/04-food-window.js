// The record's Food & Drinks window (story C's window), one Save. S.windowMode 'own': Pad Thai from
// the park's POS menu on the kids' menu counted S.kidsCount, and on the adults' own menu counted
// S.adultsCount, served 15:30 (each list's row added once, its count set on later rounds); 'same' or
// 'none': only the adults' food changed. S.windowPic keeps a picture of the window before Save. At
// 1440, signed in as the admin. What was sent and what the BEO then holds are recorded.
const { A, st, save, APP, shot, raw } = S;
const mode = S.windowMode;
S.assert.ok(['own', 'same', 'none'].includes(mode), 'S.windowMode');
st.phase = `04-window-${mode}-${S.kidsCount ?? ''}-${S.adultsCount ?? ''}`;
const id = st.party.id;
const code = st.tillMenu?.padThai?.[0]?.code ?? null;
S.assert.ok(code, 'Pad Thai is on the park POS menu');
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
const kidsBox = page.getByTestId('fw-kids');
const adults = page.getByTestId('fw-adults');
await adults.waitFor({ timeout: 30000 });
const before = await adults.getAttribute('data-mode');
const added = [];
/** Pad Thai on one list, added from the POS menu if the list has none, counted `count`. */
const padThaiOn = async (list, box, count) => {
  const rows = box.locator(`[data-testid="fw-dish"][data-list="${list}"]`);
  if ((await rows.filter({ hasText: /Pad Thai/i }).count()) === 0) {
    await page.getByTestId(`fw-add-${list}`).click();
    await page.getByTestId(`fw-add-${list}-search`).fill('Pad Thai');
    const match = page.getByTestId(`fw-add-${list}-found`).locator(`[data-testid="fw-add-match"][data-code="${code}"]`);
    await match.waitFor({ timeout: 60000 });
    added.push({ list, from: 'POS menu', code, text: (await match.innerText()).replace(/\s+/g, ' ').trim() });
    await match.click();
  }
  const row = rows.filter({ hasText: /Pad Thai/i }).first();
  await row.waitFor({ timeout: 30000 });
  await row.getByTestId('fw-dish-count').fill(String(count));
  await row.getByTestId('fw-dish-count').blur();
};
if (mode === 'own') {
  S.assert.ok(Number.isInteger(S.kidsCount) && Number.isInteger(S.adultsCount), 'S.kidsCount and S.adultsCount');
  await padThaiOn('kids', kidsBox, S.kidsCount);
  await page.getByTestId('fw-adults-own').click();
  await S.sleep(400);
  await padThaiOn('adults', adults, S.adultsCount);
  await page.getByTestId('fw-adults-time').fill('15:30');
  await page.getByTestId('fw-adults-time').blur();
} else {
  await page.getByTestId(`fw-adults-${mode}`).click();
}
await S.sleep(800);
await kidsBox.scrollIntoViewIfNeeded();
const windowText = { kids: (await kidsBox.innerText().catch(() => '')).replace(/\s+/g, ' ').trim(), adults: (await adults.innerText().catch(() => '')).replace(/\s+/g, ' ').trim() };
if (S.windowPic) await shot(page, S.windowPic, { what: `the Food & Drinks window: ${mode === 'own' ? `Pad Thai from the POS menu, kids ${S.kidsCount}, adults' own menu ${S.adultsCount}` : `adults' food ${mode}`}, before Save` });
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
const strip = (l) => ({ id: l.id ?? null, itemName: l.itemName, quantity: l.quantity, source: l.source ?? null, productCode: l.productCode ?? null, price: l.price ?? null, included: l.included ?? null, chargeApproved: l.chargeApproved ?? null });
const out = {
  at: new Date().toISOString(),
  modeBefore: before,
  added,
  sentKids: sent.kids ?? null,
  sentAdults: sent.adults ?? null,
  changed: body?.changed ?? null,
  windowText: { kids: windowText.kids.slice(0, 400), adults: windowText.adults.slice(0, 400) },
  stored: { adultsMode: kp.menus?.adultsMode ?? null, adultsDiffer: kp.menus?.adultsDiffer ?? null, adults: (kp.menus?.adults ?? []).map(strip), kids: (kp.menus?.kids ?? []).map(strip), adultsFoodTime: kp.adultsFoodTime ?? null },
  partVersions: beo.body.partVersions,
};
st.windows = { ...(st.windows ?? {}), [`${mode}-${S.kidsCount ?? ''}-${S.adultsCount ?? ''}`]: out };
save();
return out;
