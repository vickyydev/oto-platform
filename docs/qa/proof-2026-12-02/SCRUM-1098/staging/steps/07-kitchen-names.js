// F5 for this proof only (the real names and portions wait for the operations lead, Q18): the
// ZZ TEST set menu opened in Settings > Event settings > Set menus, the warning read, a kitchen
// name and portions typed under each item and option through the screen, and saved with its Save.
const { A, st, save, APP, shot } = S;
st.phase = '07-kitchen-names';
const zz = st.zzTemplate;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/event-settings`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('tab-set-menus').click();
await page.getByTestId(`edit-template-${zz.id}`).waitFor({ timeout: 60000 });
await page.getByTestId(`edit-template-${zz.id}`).click();
await page.getByTestId('input-set-menu-template-name').waitFor({ timeout: 30000 });
await S.sleep(1000);
const warningBefore = (await page.getByTestId('text-kitchen-names-missing-form').innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
const dialog = page.getByRole('dialog').first();
const hasDialog = await dialog.isVisible().catch(() => false);
await shot(page, 'p02-set-menu-form-names-missing.png', { what: 'the ZZ TEST set menu opened in Settings before any kitchen name: the warning in its form' });
const typed = [];
for (const [testId, v] of Object.entries(S.kitchenNames)) {
  const nameBox = page.getByTestId(`input-set-menu-kitchen-name-${testId}`);
  await nameBox.scrollIntoViewIfNeeded();
  await nameBox.fill(v.name);
  if (v.portions != null) await page.getByTestId(`input-set-menu-kitchen-portions-${testId}`).fill(String(v.portions));
  typed.push(testId);
}
await S.sleep(500);
const warningAfterTyping = (await page.getByTestId('text-kitchen-names-missing-form').innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
// The form, scrolled through, in pictures.
const shots = [];
const scroller = hasDialog ? dialog : page;
const rows = page.locator('[data-testid^="row-set-menu-kitchen-"]');
const n = await rows.count();
for (let i = 0; i < n; i += 6) {
  await rows.nth(i).scrollIntoViewIfNeeded();
  const name = `p05-set-menu-form-names-typed-${String(shots.length + 1)}.png`;
  await shot(page, name, { what: 'the ZZ TEST set menu form with the kitchen names and portions typed, before Save' });
  shots.push(name);
}
const saved = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/beo/set-menu-templates/${zz.id}` && r.request().method() === 'PUT', { timeout: 60000 });
await page.getByTestId('button-save-set-menu-template').click();
const res = await saved;
S.assert.equal(res.status(), 200, `Save: ${res.status()}`);
await S.sleep(1500);
const t = await A.call('GET', '/beo/set-menu-templates');
const now = t.body.find((x) => x.id === zz.id);
st.kitchenNamesSaved = { at: new Date().toISOString(), typed: typed.length, warningBefore, warningAfterTyping, items: now.items.map((i) => ({ id: i.id, type: i.type, label: i.label, kitchenName: i.kitchenName ?? null, portions: i.portions ?? null, optionKitchenNames: i.optionKitchenNames ?? null, optionPortions: i.optionPortions ?? null })) };
save();
return { hasDialog, warningBefore, warningAfterTyping, shots, items: st.kitchenNamesSaved.items };
