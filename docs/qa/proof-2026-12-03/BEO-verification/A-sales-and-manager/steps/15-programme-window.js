// 3e. The Programme window on party A. Setup first (the way an older party has one): a typed row
// "Drinks" at the bar's minute (15:30) through today's timeline route, as the older side sheet
// stored them; the Programme part marks it a likely repeat. In the window: the repeat's Keep both /
// Remove this one, "Remove this one" chosen; a typed "Cake" at 17:00 offered as words on the Cake
// moment, accepted; one Save of the programme.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '15-programme-window';
const page = A.page;
const id = st.party.id;
const r = { at: new Date().toISOString() };
const made = await A.call('POST', `/events/${id}/beo/timeline`, { label: 'Drinks', offsetFromStartMinutes: 30 });
r.setupRow = made.status;
const p0 = await A.call('GET', `/events/${id}/beo/programme`);
r.repeatRows = p0.body.programme.rows.filter((x) => x.repeatOf).map((x) => `${x.time} ${x.label} ~ ${x.repeatOf}`);
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(2500);
await page.getByTestId('beo-record-part-programme').click();
await S.sleep(1500);
r.partRows = (await page.getByTestId('beo-record-programme-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
r.partTones = await page.getByTestId('beo-record-pane-programme').locator('[data-tone]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-tone')}:${e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 50)}`));
await shot(page, 'a17-programme-part-repeat.png', { what: 'the Programme part: the typed "Drinks" marked as a likely repeat', hideList: true });
await page.getByTestId('beo-record-edit-programme').click();
await page.getByTestId('pw-rows').waitFor({ timeout: 60000 });
await S.sleep(1000);
r.windowRows = (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
const rep = page.getByTestId('pw-repeat').first();
r.repeatShown = await rep.isVisible().catch(() => false);
if (!r.repeatShown) {
  const rowWithRepeat = page.getByTestId('pw-row').filter({ hasText: /repeat/i }).first();
  if (await rowWithRepeat.count()) { await rowWithRepeat.getByTestId('pw-row-pick').click().catch(async () => rowWithRepeat.click()); await S.sleep(600); }
  r.repeatShown = await rep.isVisible().catch(() => false);
}
r.repeatWords = r.repeatShown ? (await rep.innerText()).replace(/\s+/g, ' ').trim() : null;
if (r.repeatShown) {
  await rep.scrollIntoViewIfNeeded();
  await shot(page, 'a18-programme-window-repeat.png', { what: 'the Programme window: "Looks like a repeat" with Keep both / Remove this one', hideList: true });
  await page.getByTestId('pw-repeat-remove').click();
  await S.sleep(600);
}
await page.getByTestId('pw-add-time').fill('17:00');
await page.getByTestId('pw-add-name').fill('Cake');
await page.getByTestId('pw-add').click();
const same = page.getByTestId('pw-add-same');
r.sameShown = await same.waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
r.sameWords = r.sameShown ? (await same.innerText()).replace(/\s+/g, ' ').trim() : null;
r.sameTone = r.sameShown ? await same.evaluate((el) => el.closest('[data-tone]')?.getAttribute('data-tone') ?? el.getAttribute('data-tone')) : null;
if (r.sameShown) await page.getByTestId('pw-add-same-words').click();
await S.sleep(600);
r.windowRowsBeforeSave = (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
const before = st.writes.length;
await page.getByTestId('beo-window-save').click();
await page.getByTestId('pw-rows').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
await S.sleep(3000);
r.sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
const p1 = await A.call('GET', `/events/${id}/beo/programme`);
r.rowsAfter = p1.body.programme.rows.map((x) => `${x.time} ${x.label}${x.words ? ` [${x.words}]` : ''}${x.repeatOf ? ' ~repeat' : ''}`);
st.programmeWindow = r; save();
return r;
