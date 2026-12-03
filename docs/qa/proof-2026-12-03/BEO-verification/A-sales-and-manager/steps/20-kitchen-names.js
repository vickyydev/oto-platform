// 3j. Kitchen names on the papers: the park's set menu has no kitchen names yet (Q18, it prints with
// its group labels as before, R6). In party A's Food & Drinks window, ⋯ -> Set menu: the earlier
// proof's "ZZ TEST Set Central (kitchen names)", its open choices chosen, Save; both papers fetched
// again (turned into pictures outside the harness).
const { st, save, APP, WORK } = S;
const A = S.A;
st.phase = '20-kitchen-names';
const page = A.page;
const id = st.party.id;
const r = { at: new Date().toISOString() };
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-part-food').click();
await page.getByTestId('beo-record-edit-food').click();
await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
await S.sleep(800);
await page.getByTestId('fw-options').click();
await page.getByTestId('fw-options-menu').waitFor({ timeout: 10000 });
const sel = page.getByTestId('fw-set-menu');
const opts = await sel.locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent?.trim() })));
r.setMenus = opts.map((o) => o.text);
const zz = opts.find((o) => /ZZ TEST Set Central \(kitchen names\)/.test(o.text ?? ''));
S.assert.ok(zz, 'the ZZ TEST set menu with kitchen names is offered');
await sel.selectOption(zz.value);
await S.sleep(1000);
if (await page.getByTestId('beo-window-question').isVisible().catch(() => false)) { r.asked = (await page.getByTestId('beo-window-question').innerText()).replace(/\s+/g, ' ').trim(); await page.getByTestId('beo-window-question-yes').click(); await S.sleep(800); }
await page.getByTestId('fw-options').click().catch(() => {});
r.chosen = [];
for (let i = 0; i < 12; i++) {
  const box = page.getByTestId('fw-open-choice').first();
  if (!(await box.count())) break;
  const pick = box.getByTestId('fw-open-choice-pick');
  const o = await pick.locator('option').evaluateAll((os) => os.map((x) => ({ value: x.value, text: x.textContent?.trim() })).filter((x) => x.value));
  if (!o.length) break;
  await pick.selectOption(o[0].value);
  r.chosen.push(o[0].text);
  await S.sleep(400);
}
r.kidsText = (await page.getByTestId('fw-kids').innerText()).replace(/\s+/g, ' ').slice(0, 900);
const before = st.writes.length;
await page.getByTestId('beo-window-save').click();
await S.sleep(1500);
if (await page.getByTestId('beo-window-question').isVisible().catch(() => false)) { r.saveAsked = (await page.getByTestId('beo-window-question').innerText()).replace(/\s+/g, ' ').trim(); await page.getByTestId('beo-window-question-yes').click(); }
await page.getByTestId('beo-window-food-fields').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
await S.sleep(2500);
r.sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
for (const [tag, path] of [['staff-beo-names', `/api/events/${id}/beo/pdf`], ['kitchen-sheet-names', `/api/events/${id}/beo/kitchen-pdf`]]) {
  const res = await A.ctx.request.fetch(`${APP}${path}`, { method: 'GET', timeout: 180000 });
  S.fs.writeFileSync(`${WORK}/${tag}.pdf`, await res.body());
  r[tag] = res.status();
}
st.kitchenNames = r; save();
return r;
