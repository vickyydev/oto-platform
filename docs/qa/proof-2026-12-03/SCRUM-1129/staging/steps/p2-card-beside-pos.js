// SCRUM-1129 (c) continued, after the release, read-only (the SCRUM-1100 step 05 for one card). The
// Events list at Central Floresta, searched for "ZZ TEST": the first invented party with an open bill
// the step before named, its card's figure; then its page on the POS at "ZZ TEST SCRUM-718 path"
// (reception): Total, Deposit paid and Outstanding. One picture: the card beside its POS page (every
// name met masked). Nothing is pressed on the POS but the day arrows.
const { st, save, A, APP } = S;
st.phase = 'p2-card-beside-pos';
const page = A.page;
const picks = (st.cardPicks ?? []).slice(0, 1);
S.assert.ok(picks.length === 1, 'one party named by the step before');
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
await page.getByTestId('select-branch-filter').click();
await page.getByRole('option', { name: /Central Floresta/ }).click();
await page.getByTestId('input-search-events').fill('ZZ TEST');
await S.sleep(2000);
for (let i = 0; i < 120; i++) {
  if ((await page.getByText('Reading the POS', { exact: false }).count()) === 0 && (await page.getByTestId(`card-money-${picks[0].id}`).count()) > 0 && (await page.getByTestId(`card-money-estimate-${picks[0].id}`).count()) === 0) break;
  await S.sleep(1000);
}
await S.sleep(1500);
await page.addStyleTag({ content: picks.map((p) => `[data-testid="card-event-${p.id}"]{visibility:visible !important}`).join('') });
const cards = [];
for (const p of picks) {
  const card = page.getByTestId(`card-event-${p.id}`);
  await card.waitFor({ timeout: 60000 });
  await card.scrollIntoViewIfNeeded();
  const money = (await page.getByTestId(`card-money-${p.id}`).innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  const shot = await card.screenshot({ animations: 'disabled', mask: S.needles().map((x) => page.getByText(x, { exact: false })), maskColor: '#111827' });
  cards.push({ p, money, shot });
}
await S.posSession('rec', 'RECEPTION');
if (S.unlockIfLocked) await S.unlockIfLocked('rec');
const out = [];
let n = 0;
for (const c of cards) {
  n += 1;
  const till = await S.openParty('rec', c.p);
  await S.sleep(2500);
  const rows = await S.partyRows('rec');
  await till.getByText('Deposit paid', { exact: true }).first().scrollIntoViewIfNeeded();
  const masks = [till.locator('[data-proof-mask]'), ...S.needles().map((x) => till.getByText(x, { exact: false }).filter({ visible: true }))];
  const pos = await till.screenshot({ animations: 'disabled', mask: masks, maskColor: '#111827', clip: { x: 190, y: 160, width: 1060, height: 700 } });
  // The card beside the POS page, in one picture.
  const sheet = await S.A.ctx.newPage();
  await sheet.setViewportSize({ width: 1500, height: 760 });
  const img = (b) => `data:image/png;base64,${b.toString('base64')}`;
  await sheet.setContent(`<!doctype html><html><body style="margin:0;background:#eef0f3;font:14px Inter,Arial,sans-serif;color:#111">
    <div style="display:flex;gap:24px;padding:20px;align-items:flex-start">
      <div style="width:360px"><div style="font-weight:600;margin-bottom:8px">The HR app: Events, the card</div><img src="${img(c.shot)}" style="max-width:360px;border:1px solid #ccd"></div>
      <div><div style="font-weight:600;margin-bottom:8px">The POS at ZZ TEST SCRUM-718 path: the party's page</div><img src="${img(pos)}" style="width:1060px;border:1px solid #ccd"></div>
    </div></body></html>`);
  await sheet.screenshot({ path: `${S.OUT}/${S.ATTEMPT}-card-beside-pos.png`, fullPage: true });
  await sheet.close();
  st.images.push({ name: `${S.ATTEMPT}-card-beside-pos.png`, what: `${c.p.title}: the Events card beside its POS party page` });
  out.push({ title: c.p.title, day: c.p.eventDate, card: c.money, pos: [rows.total, rows.depositPaid, rows.outstanding], equal: S.baht(c.money) === S.baht(rows.total) });
}
st.cards = out; save();
return out;
