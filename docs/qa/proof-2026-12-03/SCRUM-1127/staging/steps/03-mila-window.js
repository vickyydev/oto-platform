// (a) The Mila party's Programme part and its Edit Programme window, at 1440, 820 and 390 wide, as a
// sales host would type: "ZZ TEST Magician" at 15:00 run by an outside company, then "Welcome
// balloons" at 14:00, which the window answers with the same-moment offer (Guests arrive at 14:00).
// Pictured, then CANCEL and Discard at the leave question: nothing is saved (the safety net aborts
// any write of the page; none is allowed in this step). The tones are read from the page
// (data-tone) beside the words; the window's body and rows are measured at each width.
const { A, st, save, APP, shot } = S;
st.phase = '03-mila-window';
const id = st.mila.id;
const page = A.page;
S.allow.length = 0;
const norm = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
const out = {};
for (const [w, h] of [[1440, 1000], [820, 1180], [390, 844]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(2000);
  await page.getByTestId('beo-record-part-programme').first().click();
  await page.getByTestId('beo-record-programme-rows').first().waitFor({ timeout: 60000 });
  await S.sleep(1200);
  const r = { part: (await page.getByTestId('beo-record-programme-row').allInnerTexts()).map(norm) };
  r.partTones = await page.locator('[data-testid="beo-record-programme-rows"] [data-tone]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-tone')}:${e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 60)}`));
  if (w === 1440) await shot(page, 'p00-mila-programme-part-1440.png', { what: 'the Mila party\'s Programme part as found' });
  await page.getByTestId('beo-record-edit-programme').first().click();
  await page.getByTestId('beo-window-programme').waitFor({ timeout: 60000 });
  await page.getByTestId('pw-rows').waitFor({ timeout: 30000 });
  await S.sleep(800);
  r.windowOpen = (await page.getByTestId('pw-row').allInnerTexts()).map(norm);
  // 1. ZZ TEST Magician at 15:00, an outside company.
  await page.getByTestId('pw-add-time').fill('15:00');
  await page.getByTestId('pw-add-name').fill('ZZ TEST Magician');
  await page.getByTestId('pw-add-who').selectOption('outside');
  await page.getByTestId('pw-add').click();
  await page.getByTestId('pw-chosen').waitFor({ timeout: 15000 });
  r.chosen = norm(await page.getByTestId('pw-chosen-title').innerText());
  // 2. "Welcome balloons" at 14:00: the same moment as Guests arrive.
  await page.getByTestId('pw-add-time').fill('14:00');
  await page.getByTestId('pw-add-name').fill('Welcome balloons');
  await page.getByTestId('pw-add-who').selectOption('');
  await page.getByTestId('pw-add').click();
  const same = page.getByTestId('pw-add-same');
  await same.waitFor({ timeout: 15000 });
  r.sameMoment = { words: norm(await same.innerText()), tone: await same.getAttribute('data-tone') };
  S.assert.match(r.sameMoment.words, /already .Guests arrive. at 14:00/);
  r.rows = (await page.getByTestId('pw-row').allInnerTexts()).map(norm);
  r.rowTones = await page.locator('[data-testid="pw-row"]').evaluateAll((els) => els.map((e) => ({ row: e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 70), tones: [...e.querySelectorAll('[data-tone]')].map((n) => `${n.getAttribute('data-tone')}:${n.textContent?.replace(/\s+/g, ' ').trim().slice(0, 50)}`) })));
  r.measure = await page.evaluate(() => {
    const body = document.querySelector('[data-testid="beo-window-body"]');
    const rows = [...document.querySelectorAll('[data-testid="pw-row"]')].map((e) => Math.round(e.getBoundingClientRect().height));
    const cut = [...document.querySelectorAll('[data-testid="beo-window-programme"] .br-chip')].filter((c) => c.scrollWidth > c.clientWidth + 1).length;
    return { bodyScrolls: body ? body.scrollHeight > body.clientHeight + 1 : null, rowHeights: [...new Set(rows)], chipsCutByTheirBox: cut, pageWider: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
  });
  await same.scrollIntoViewIfNeeded();
  await S.sleep(400);
  await shot(page, `p01-mila-window-${w}.png`, { what: `the Programme window at ${w}: an outside company's activity typed (neutral "Outside company · not on the POS bill"), the same-moment offer as an amber note box` });
  // Cancel, then Discard at the leave question: nothing is saved.
  await page.getByTestId('beo-window-cancel').click();
  const leave = page.getByTestId('beo-record-leave-discard');
  if (await leave.isVisible({ timeout: 5000 }).catch(() => false)) await leave.click();
  await page.getByTestId('beo-window-programme').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  r.windowClosed = !(await page.getByTestId('beo-window-programme').isVisible().catch(() => false));
  out[w] = r;
  st.reads.milaWindow = out; save();
}
await page.setViewportSize({ width: 1440, height: 1000 });
const beo = await A.call('GET', `/events/${id}/beo`);
out.versionsSame = JSON.stringify(beo.body.partVersions) === JSON.stringify(st.mila.partVersions);
out.blockedWrites = st.blockedWrites.filter((b) => b.step === st.phase);
st.reads.milaWindow = out; save();
S.assert.ok(out.versionsSame, 'the Mila party is as found');
return out;
