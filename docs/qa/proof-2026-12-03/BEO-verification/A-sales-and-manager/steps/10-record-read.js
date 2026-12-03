// 3a. The record at 1440 as it opens after Finish: the header chip, the five facts and their tones,
// the part list with its markers, then each part (Event, Food & Drinks, Programme, Notes, Money,
// Family links) read and pictured.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '10-record-read';
const page = A.page;
const id = st.party.id;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(4000);
const txt = async (loc) => (await loc.innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const toneOf = async (loc) => loc.evaluate((el) => { const t = el.closest('[data-tone]') ?? el.querySelector('[data-tone]'); return t ? t.getAttribute('data-tone') : null; }).catch(() => null);
const r = { at: new Date().toISOString() };
r.title = await txt(page.getByTestId('beo-record-title'));
r.when = await txt(page.getByTestId('beo-record-when'));
r.status = await txt(page.getByTestId('beo-record-status'));
r.statusChips = await page.getByTestId('beo-record-status').locator('[data-tone]').evaluateAll((els) => els.map((e) => ({ tone: e.getAttribute('data-tone'), text: e.textContent?.trim() })));
r.cells = {};
for (const c of ['when', 'guests', 'allergy', 'deposit', 'still']) {
  const loc = page.getByTestId(`beo-record-cell-${c}`);
  r.cells[c] = { text: await txt(loc), tone: await toneOf(loc), inner: await loc.locator('[data-tone]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tone'))).catch(() => []) };
}
r.partList = await page.locator('[data-testid^="beo-record-part-"]').evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-testid'), text: e.textContent?.replace(/\s+/g, ' ').trim(), tones: [...e.querySelectorAll('[data-tone]')].map((x) => x.getAttribute('data-tone')) })));
r.openedOn = await page.locator('[data-testid^="beo-record-pane-"]').first().getAttribute('data-testid').catch(() => null);
await shot(page, 'a10-record-1440.png', { what: 'the record at 1440 after Finish: header chip, five facts, part list with markers', hideList: true });
r.parts = {};
for (const part of ['event', 'food', 'programme', 'notes', 'money', 'family']) {
  const item = page.getByTestId(`beo-record-part-${part}`);
  if (!(await item.count())) { r.parts[part] = 'no such part item'; continue; }
  await item.click();
  await S.sleep(2000);
  const pane = page.getByTestId(`beo-record-pane-${part}`);
  r.parts[part] = { text: (await txt(pane)).slice(0, 1500), tones: await pane.locator('[data-tone]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-tone')}:${e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 40)}`)).catch(() => []) };
  await shot(page, `a11-record-${part}-1440.png`, { what: `the record's ${part} part at 1440`, hideList: true });
}
st.recordRead = r; save();
return r;
