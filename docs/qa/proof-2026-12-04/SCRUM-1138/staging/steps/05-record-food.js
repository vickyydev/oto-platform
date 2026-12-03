// The record's Food & Drinks part as it reads now (S.stateTag): the kids' column (its dishes, its
// open choices, its "Always included" list), each of the set menu's always-included dishes counted
// where it appears, and a raw picture of the columns (looked at before it is used). Read only.
const { A, st, save, APP, raw } = S;
const tag = S.stateTag;
S.assert.match(tag ?? '', /^[a-z0-9-]+$/);
st.phase = `05-record-${tag}`;
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-food').click();
const cols = page.getByTestId('beo-record-food-columns');
await cols.waitFor({ timeout: 60000 });
await S.sleep(2000);
await cols.scrollIntoViewIfNeeded();
const kids = page.getByTestId('beo-record-food-kids');
const kidsText = (await kids.innerText().catch(() => '')).trim();
const dishes = (await page.getByTestId('beo-record-food-kids-dishes').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const included = (await page.getByTestId('beo-record-food-included').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const open = await page.getByTestId('beo-record-food-open-choice').allInnerTexts().catch(() => []);
const always = (S.alwaysNames ?? st.setMenuUsed.always.map((a) => a.label));
const countIn = (text, name) => (text.toLowerCase().match(new RegExp(name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? []).length;
const counts = Object.fromEntries(always.map((n) => [n, countIn(kidsText, n)]));
const pic = await raw(page, `record-food-${tag}.png`, { locator: cols });
st.records = st.records ?? {};
st.records[tag] = { at: new Date().toISOString(), dishes: dishes.slice(0, 500), included: included.slice(0, 300), open, alwaysCounts: counts };
save();
if (S.expectOnce !== false) for (const [n, c] of Object.entries(counts)) S.assert.equal(c, S.expectAlways ?? 1, `the record lists ${n} ${c} times`);
return { ...st.records[tag], pic };
