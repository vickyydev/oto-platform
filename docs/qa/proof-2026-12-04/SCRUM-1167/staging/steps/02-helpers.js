// The helpers the reading steps share (they change nothing; S.readOnly is on while they read, so any
// write a screen tried would be aborted and logged):
//  - S.readRecord(id, tag, width): the record at 1440, 820 (upright tablet) or 390 (phone): the
//    Deposit and Still to pay facts with their tones and whether either is cut, the Money part's
//    words (its title line, the intro, the rows and their tones, the note), sideways scroll, and a
//    picture; on the phone the overview and the Money page.
//  - S.readTotals(park, tag): the Events calendar's month totals for December 2026 at one park.
const { A, st, save, raw, APP } = S;
const txt = async (loc) => (await loc.innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const toneOf = (loc) => loc.evaluate((el) => (el.getAttribute('data-tone') ?? el.closest('[data-tone]')?.getAttribute('data-tone') ?? el.querySelector('[data-tone]')?.getAttribute('data-tone')) ?? null).catch(() => null);
const scrollX = async (page) => page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
S.readRecord = async (id, tag, width) => {
  const page = A.page;
  const height = width === 1440 ? 1000 : width === 820 ? 1180 : 844;
  const out = { tag, width, at: new Date().toISOString(), blocked0: st.blocked.length };
  S.readOnly = true;
  try {
    await page.setViewportSize({ width, height });
    await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
    for (let i = 0; i < 60; i++) { const t = await txt(page.getByTestId('beo-record-cell-deposit')); if (t && !/Reading the POS/.test(t)) break; await S.sleep(500); }
    await S.sleep(2500);
    out.scroll = await scrollX(page);
    out.cells = {};
    for (const c of ['deposit', 'still']) {
      const loc = page.getByTestId(`beo-record-cell-${c}`);
      out.cells[c] = { text: await txt(loc), tone: await toneOf(loc), cut: await loc.evaluate((el) => [el, ...el.querySelectorAll('*')].some((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflow !== 'visible')).catch(() => null) };
    }
    if (width === 390) {
      out.phoneHome = (await txt(page.getByTestId('beo-record'))).slice(0, 900);
      out.pics = { home: await raw(page, `r-${tag}-phone-home.png`) };
      const item = page.getByRole('button', { name: /^Money/ }).first();
      if (await item.count()) {
        await item.click();
        await S.sleep(2000);
        out.money = (await txt(page.getByTestId('beo-record'))).slice(0, 1400);
        out.intro = await txt(page.getByTestId('beo-record-money-intro'));
        out.moneyScroll = await scrollX(page);
        out.rows = await page.locator('[data-testid^="beo-record-money-"][data-tone]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-testid')}:${e.getAttribute('data-tone')}:${e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 90)}`)).catch(() => []);
        out.pics.money = await raw(page, `r-${tag}-phone-money.png`);
      } else out.money = 'no Money item on the phone overview';
    } else {
      await page.getByTestId('beo-record-part-money').click();
      await S.sleep(1800);
      const pane = page.getByTestId('beo-record-pane-money');
      out.money = (await txt(pane)).slice(0, 1600);
      out.intro = await txt(page.getByTestId('beo-record-money-intro'));
      out.rows = await page.locator('[data-testid^="beo-record-money-"][data-tone]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-testid')}:${e.getAttribute('data-tone')}:${e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 90)}`)).catch(() => []);
      out.typedOpen = (await txt(page.getByTestId('beo-record-money-typed-open'))) || null;
      out.scrollAfter = await scrollX(page);
      out.pics = { record: await raw(page, `r-${tag}-record-${width}.png`) };
      out.pics.pane = await raw(page, `r-${tag}-pane-${width}.png`, { locator: pane });
      out.pics.summary = await raw(page, `r-${tag}-summary-${width}.png`, { locator: page.getByTestId('beo-record-summary') });
    }
  } finally {
    S.readOnly = false;
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  out.blocked = st.blocked.slice(out.blocked0).map((b) => `${b.method} ${b.path} (${b.why})`);
  delete out.blocked0;
  st.reads = { ...(st.reads ?? {}), [`${tag}-${width}`]: out }; save();
  return out;
};
S.readTotals = async (park, tag) => {
  const page = A.page;
  const out = { tag, park: park.name, at: new Date().toISOString(), blocked0: st.blocked.length };
  S.readOnly = true;
  try {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`${APP}/studio/events/calendar`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.getByTestId('stat-revenue').waitFor({ timeout: 90000 });
    const trigger = page.getByTestId('select-branch-filter');
    if (await trigger.isVisible().catch(() => false)) { await trigger.click(); await page.getByRole('option', { name: new RegExp(park.name.split(', ').pop()) }).click(); }
    for (let i = 0; i < 120; i++) { const t = await txt(page.getByTestId('stat-deposits')); if (t && !/Reading the POS/i.test(t)) break; await S.sleep(500); }
    await S.sleep(2000);
    out.filter = await txt(trigger);
    out.month = (await page.getByText(/December 2026/).first().innerText().catch(() => '')).trim();
    for (const k of ['events', 'revenue', 'deposits', 'confirmed']) out[k] = await txt(page.getByTestId(`stat-${k}`));
    out.pic = await raw(page, `r-${tag}-totals.png`, { locator: page.getByTestId('stat-events').locator('..') });
    out.picWide = await raw(page, `r-${tag}-calendar.png`);
  } finally {
    S.readOnly = false;
  }
  out.blocked = st.blocked.slice(out.blocked0).map((b) => `${b.method} ${b.path} (${b.why})`);
  delete out.blocked0;
  st.totals = { ...(st.totals ?? {}), [tag]: out }; save();
  return out;
};
return { defined: true };
