// Helpers, run first in every driver session (before and after the release). Read-only.
// S.recordRead(party, picture): opens a party's BEO record (the record view is ON at Central
// Floresta), waits for the POS's answer, chooses the Money part, reads the Deposit and Still to pay
// cells and the Money part's words, and (when a picture is named) photographs ONLY the summary bar
// and the Money part, every name met masked. Also reads the POS's billing answer the record reads.
// S.openParty / S.partyRows: the till's party page, as in part 1.
const { A, st, save, APP, POS } = S;
S.cells = async (page) => {
  const cell = async (c) => (await page.getByTestId(`beo-record-cell-${c}`).innerText({ timeout: 1500 }).catch(() => '')).replace(/\s+/g, ' ').trim();
  return { deposit: await cell('deposit'), still: await cell('still') };
};
S.recordRead = async (party, picture, what) => {
  const page = A.page;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  for (let i = 0; i < 45; i++) { const c = await S.cells(page); if (!/Reading the POS/.test(c.still + c.deposit) && c.still) break; await S.sleep(1000); }
  await page.getByTestId('beo-record-part-money').click();
  await page.getByTestId('beo-record-pane-money').waitFor({ timeout: 30000 });
  await S.sleep(2500);
  const out = { at: new Date().toISOString(), ...(await S.cells(page)) };
  out.moneyPane = (await page.getByTestId('beo-record-pane-money').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  out.hasFromTheTill = /From the till/i.test(out.moneyPane);
  out.hasFamilyChat = /Deposit from the family chat/i.test(out.moneyPane);
  out.depositInputs = await page.getByTestId('beo-record-pane-money').locator('input').count();
  out.changeDeposit = await page.getByText(/Change the deposit/i).count();
  const tb = await A.call('GET', `/events/${party.id}/beo/till-billing`);
  const q = tb.body?.billing?.quote;
  out.tillBilling = { status: tb.status, reading: tb.body?.status ?? null, state: tb.body?.billing?.state ?? null, quote: q ? { totalSatang: q.totalSatang, depositSatang: q.depositSatang, balanceSatang: q.balanceSatang } : null };
  if (picture) {
    const sum = page.getByTestId('beo-record-summary');
    const pane = page.getByTestId('beo-record-pane-money');
    const box = async (l) => l.boundingBox();
    const a = await box(sum); const b = await box(pane);
    const x = Math.max(0, Math.min(a.x, b.x) - 8); const y = Math.max(0, Math.min(a.y, b.y) - 8);
    const w = Math.min(1440 - x, Math.max(a.x + a.width, b.x + b.width) - x + 16);
    const h = Math.min(4000, Math.max(a.y + a.height, b.y + b.height) - y + 16);
    await page.addStyleTag({ content: '[data-testid^="card-event-"],[data-testid^="button-user-menu"]{visibility:hidden !important}' }).catch(() => {});
    const masks = [page.locator('[data-proof-mask]'), ...S.needles().map((n) => page.getByText(n, { exact: false }).filter({ visible: true }))];
    // A party of the park's own: every key fact but the two money cells is masked (its day, guests
    // and a child's allergy are the family's).
    if (party.maskFacts) masks.push(page.locator('[data-testid^="beo-record-cell-"]:not([data-testid="beo-record-cell-deposit"]):not([data-testid="beo-record-cell-still"])'));
    await page.screenshot({ path: `${S.OUT}/${picture}`, clip: { x, y, width: w, height: h }, fullPage: true, mask: masks, maskColor: '#111827', animations: 'disabled' });
    st.images.push({ name: picture, at: new Date().toISOString(), what: what ?? null }); save();
  }
  return out;
};
S.openParty = async (tag, party) => {
  const till = S.pos[tag].page;
  await till.goto(`${POS}/parties?party=${party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await till.getByRole('button', { name: 'Next day' }).waitFor({ timeout: 60000 });
  const todayBkk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const days = Math.round((Date.parse(`${party.eventDate}T00:00:00Z`) - Date.parse(`${todayBkk}T00:00:00Z`)) / 86400000);
  S.assert.ok(Math.abs(days) < 60, `days away ${days}`);
  const button = days < 0 ? 'Previous day' : 'Next day';
  for (let i = 0; i < Math.abs(days); i++) { await till.getByRole('button', { name: button }).click(); await till.waitForTimeout(300); }
  await till.getByText(party.title, { exact: false }).first().waitFor({ timeout: 60000 });
  await till.getByText('Deposit paid', { exact: true }).first().waitFor({ timeout: 90000 });
  for (let i = 0; i < 40; i++) {
    const t = await till.getByText('Outstanding', { exact: true }).first().locator('..').innerText().catch(() => '');
    if (/฿/.test(t)) break;
    await till.waitForTimeout(1000);
  }
  await till.waitForTimeout(1500);
  return till;
};
S.partyRows = async (tag) => {
  const till = S.pos[tag].page;
  const rowText = async (label) => (await till.getByText(label, { exact: true }).first().locator('..').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  return { at: new Date().toISOString(), total: await rowText('Total'), depositPaid: await rowText('Deposit paid'), outstanding: await rowText('Outstanding') };
};
S.baht = (s) => { const m = /(-|−)?฿([\d,]+(?:\.\d+)?)/.exec(s ?? ''); return m ? Number(m[2].replace(/,/g, '')) * (m[1] ? -1 : 1) : null; };
st.phase = '00-helpers'; save();
return { ok: true, runtime: st.runtimeAtAuth };
