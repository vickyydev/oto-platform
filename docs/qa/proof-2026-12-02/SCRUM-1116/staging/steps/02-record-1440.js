// (a) The Mila party's record at 1440 wide: the header's status chip, the five facts in their
// tints, the list's marks; then its Money part and its Family links part. Each cell's tone and
// words are read from the page (data-tone) as well as pictured. Nothing is edited or sent.
const { A, st, save, APP, shot } = S;
st.phase = '02-record-1440';
const id = st.mila.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const rec = page.getByTestId('beo-record');
await rec.waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 60000 });
for (let i = 0; i < 40; i++) {
  const t = await page.getByTestId('beo-record-cell-still').innerText().catch(() => '');
  if (t && !/Reading the POS/.test(t)) break;
  await S.sleep(1000);
}
await S.sleep(1500);
const text = async (loc) => (await loc.innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
const toneOf = (loc) => loc.getAttribute('data-tone').catch(() => null);
const r = { title: await text(page.getByTestId('beo-record-title')), status: await text(page.getByTestId('beo-record-status')), cells: {}, chips: [] };
for (const c of ['when', 'guests', 'allergy', 'deposit', 'still']) {
  const cell = page.getByTestId(`beo-record-cell-${c}`);
  r.cells[c] = { words: await text(cell), tone: await toneOf(cell), cut: await cell.evaluate((el) => [...el.querySelectorAll('*')].some((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).textOverflow === 'ellipsis')).catch(() => null) };
}
// Every chip on the page with its tone (the header's status chip among them).
r.chips = await page.locator('.br-chip').evaluateAll((els) => els.map((e) => ({ words: e.textContent?.replace(/\s+/g, ' ').trim(), tone: e.getAttribute('data-tone') ?? [...e.classList].find((c) => c.startsWith('br-tone-')) ?? null })));
r.parts = await text(page.getByTestId('beo-record-parts'));
r.partMarks = await page.locator('[data-testid^="beo-record-part-"]').evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-testid'), words: e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 60), tones: [...e.querySelectorAll('[data-tone]')].map((n) => n.getAttribute('data-tone')) })));
st.reads.record1440 = r; save();
await shot(page, 'p01-record-1440.png', { what: 'the record at 1440 as it opens: the status chip, the five facts in their tints, the list marks' });
await page.getByTestId('beo-record-part-money').click();
await S.sleep(1800);
r.money = await text(page.getByTestId('beo-record-money-rows'));
r.moneyRows = await page.locator('[data-testid^="beo-record-money-"][data-tone]').evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-testid'), tone: e.getAttribute('data-tone'), words: e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 120) })));
r.moneyNotes = await page.locator('.br-note').evaluateAll((els) => els.map((e) => ({ tone: e.getAttribute('data-tone'), words: e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 200) })));
await shot(page, 'p02-money-1440.png', { fullPage: true, what: 'the Money part at 1440: chips, amounts in strong ink, the no-quote reason whole in a note box' });
await page.getByTestId('beo-record-part-family').click();
await S.sleep(1800);
r.family = await text(rec);
r.familyGroups = { copy: await text(page.getByTestId('beo-record-family-copy-group')), send: await text(page.getByTestId('beo-record-family-send-group')) };
r.menuLinkEnabled = await page.getByTestId('beo-record-family-menu-link').isEnabled().catch(() => null);
await shot(page, 'p03-family-links-1440.png', { fullPage: true, what: 'Family links at 1440: "Copy · nothing is sent" and "Send to the family\'s chat"' });
st.reads.record1440 = r; save();
return { ...r, family: r.family?.slice(0, 900) };
