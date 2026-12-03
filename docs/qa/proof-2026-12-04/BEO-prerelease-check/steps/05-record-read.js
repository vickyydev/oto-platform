// b. The record at 1440 after Finish: the header, the five facts with their tones, the part list and
// markers, then each part read (Event, Food & Drinks, Programme, Notes, Money, Family links). Every
// sentence naming the POS or a till is collected (item d). Raw pictures: the record on Money.
const { A, st, save, raw, APP } = S;
st.phase = '05-record-read';
const page = A.page;
const id = st.p1.id;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(5000);
const txt = async (loc) => (await loc.innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const toneOf = async (loc) => loc.evaluate((el) => { const t = el.closest('[data-tone]') ?? el.querySelector('[data-tone]'); return t ? t.getAttribute('data-tone') : null; }).catch(() => null);
S.cells = async () => {
  const c = {};
  for (const k of ['when', 'guests', 'allergy', 'deposit', 'still']) {
    const loc = page.getByTestId(`beo-record-cell-${k}`);
    c[k] = { text: await txt(loc), tone: await toneOf(loc) };
  }
  return c;
};
const r = { at: new Date().toISOString() };
r.title = await txt(page.getByTestId('beo-record-title'));
r.when = await txt(page.getByTestId('beo-record-when'));
r.status = await txt(page.getByTestId('beo-record-status'));
r.statusChips = await page.getByTestId('beo-record-status').locator('[data-tone]').evaluateAll((els) => els.map((e) => ({ tone: e.getAttribute('data-tone'), text: e.textContent?.trim() })));
r.headerButtons = await page.locator('[data-testid^="beo-record-print"], [data-testid="beo-record-more"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
r.cells = await S.cells();
r.partList = await page.locator('[data-testid^="beo-record-part-"]').evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-testid'), text: e.textContent?.replace(/\s+/g, ' ').trim(), tones: [...e.querySelectorAll('[data-tone]')].map((x) => x.getAttribute('data-tone')) })));
r.headerWords = await S.posWords(page, 'Record header and five facts', page.getByTestId('beo-record-summary'));
r.parts = {};
for (const part of ['event', 'food', 'programme', 'notes', 'money', 'family']) {
  const item = page.getByTestId(`beo-record-part-${part}`);
  if (!(await item.count())) { r.parts[part] = 'no such part item'; continue; }
  await item.click();
  await S.sleep(2000);
  const pane = page.getByTestId(`beo-record-pane-${part}`);
  r.parts[part] = { text: (await txt(pane)).slice(0, 1600), tones: await pane.locator('[data-tone]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-tone')}:${e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 50)}`)).catch(() => []), posWords: await S.posWords(page, `Record, ${part} part`, pane) };
}
// The Money part as the OFF state draws it.
await page.getByTestId('beo-record-part-money').click();
await S.sleep(1500);
r.money = {
  typedBlock: await page.getByTestId('beo-record-money-typed-deposit').isVisible().catch(() => false),
  typedOpen: (await page.getByTestId('beo-record-money-typed-open').innerText().catch(() => '')).trim() || null,
  atThePos: await page.getByTestId('beo-record-money-at-the-pos').count(),
  managersOnly: await page.getByTestId('beo-record-money-typed-managers-only').count(),
  noChat: (await page.getByTestId('beo-record-money-no-chat').innerText().catch(() => '')).trim() || null,
  ask: await page.getByTestId('beo-record-money-ask').isVisible().catch(() => false),
};
r.pic = await raw(page, 'r06-record-money-off.png');
st.recordRead = r; save();
return r;
