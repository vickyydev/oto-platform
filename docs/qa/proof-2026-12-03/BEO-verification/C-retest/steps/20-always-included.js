// Read only: the park's birthday set menu's items by kind (which are always included), and party 1's
// record Food & Drinks part as it reads them (does the record list the always-included dishes that
// the two papers leave out?).
const { st, save, A, APP, raw } = S;
st.phase = '20-always-included';
const t = (await A.call('GET', '/beo/set-menu-templates')).body.find((x) => x.name === 'Birthday set menu, Central Floresta');
const items = (t.items ?? []).map((i) => `${i.type}: ${i.label}${i.qty ? ` x${i.qty}` : ''}`);
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${st.P1.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-part-food').click();
await S.sleep(1500);
const pane = (await page.getByTestId('beo-record-pane-food').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
await raw(page, 'p1-record-food-part.png');
const out = { templateItems: items, recordFoodPane: pane.slice(0, 1400), paneHasFries: /French fries/i.test(pane), sheetHadFries: /French fries/i.test(S.fs.readFileSync(`${S.WORK}/p1-kitchen-sheet-2.txt`, 'utf8')), staffHadFries: /French fries/i.test(S.fs.readFileSync(`${S.WORK}/p1-staff-beo-2.txt`, 'utf8')) };
st.alwaysIncluded = out; save();
return out;
