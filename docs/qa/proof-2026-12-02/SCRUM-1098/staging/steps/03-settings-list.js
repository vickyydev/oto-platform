// Settings > Event settings > Set menus, as a manager sees it: every set menu of the park group
// with the "Kitchen names missing" mark where a choice has no kitchen name yet. Read only.
const { A, st, save, APP, shot } = S;
st.phase = S.settingsPhase ?? '03-settings-list';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/event-settings`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('tab-set-menus').click();
await page.getByTestId('button-add-set-menu-template').waitFor({ timeout: 60000 });
await S.sleep(1500);
const rows = await page.locator('[data-testid^="set-menu-template-"]').evaluateAll((els) => els.map((el) => ({
  id: el.getAttribute('data-testid').replace('set-menu-template-', ''),
  text: el.innerText.replace(/\s+/g, ' ').trim().slice(0, 300),
  missing: !!el.querySelector('[data-testid^="badge-kitchen-names-missing-"]'),
})));
const tag = S.settingsTag ?? 'before';
await shot(page, `p01-settings-set-menus-${tag}.png`, { fullPage: true, what: `Event settings, Set menus (${tag}): the Kitchen names missing mark per set menu` });
st.settings = st.settings ?? {}; st.settings[tag] = rows; save();
return rows;
