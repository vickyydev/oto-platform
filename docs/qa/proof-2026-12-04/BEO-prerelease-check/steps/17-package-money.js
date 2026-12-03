// 4 (repeat of c WITH a quote). On party 2 (the invented package; the POS quotes ฿14,000):
//  (1) the record's Money part: "Record a deposit paid" ฿2,000 on 2 Dec; every home read;
//  (2) the Events page's Edit Event: Prepayment Amount 2,500, Update; every home read;
//  (3) the record: lowered to ฿1,500; every home read;
//  (4) the Events page: Prepayment Amount emptied, Update; every home read.
const { A, st, save, raw, APP } = S;
st.phase = '17-package-money';
const page = A.page;
const id = st.p2.id;
const r = { at: new Date().toISOString(), before: await S.homes(id) };
const inRecord = async (amount, day) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
  await S.sleep(3000);
  await page.getByTestId('beo-record-part-money').click();
  await S.sleep(1200);
  await page.getByTestId('beo-record-money-typed-open').click();
  const dlg = page.getByTestId('beo-record-money-typed-dialog');
  await dlg.waitFor({ timeout: 15000 });
  const opened = (await dlg.innerText()).replace(/\s+/g, ' ').trim();
  await page.getByTestId('beo-record-money-typed-amount').fill(String(amount));
  if (day) await page.getByTestId('beo-record-money-typed-day').fill(day);
  const put = page.waitForResponse((x) => new URL(x.url()).pathname === `/api/events/${id}/beo/billing` && x.request().method() === 'PUT', { timeout: 60000 });
  await page.getByTestId('beo-record-money-typed-save').click();
  const resp = await put;
  let body = null; try { body = await resp.json(); } catch { body = null; }
  await S.sleep(2500);
  const refused = (await page.getByTestId('beo-record-money-typed-refused').innerText().catch(() => '')).trim() || null;
  if (await dlg.isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await S.sleep(600); }
  return { opened, status: resp.status(), sent: resp.request().postDataJSON?.() ?? null, depositSave: body?.depositSave ?? null, refused };
};
const onEventsPage = async (value) => {
  await page.goto(`${APP}/studio/events/kanban`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
  await S.sleep(3000);
  await page.getByTestId(`events-activity-${id}`).first().click();
  await page.getByTestId('button-submit-event').waitFor({ timeout: 30000 });
  await S.sleep(1500);
  const before = { total: await page.getByTestId('input-total-value').inputValue(), prepayment: await page.getByTestId('input-prepayment-amount').inputValue() };
  await page.getByTestId('input-prepayment-amount').fill(value);
  await S.sleep(400);
  const patched = page.waitForResponse((x) => new URL(x.url()).pathname === `/api/admin/events/${id}` && x.request().method() === 'PATCH', { timeout: 90000 });
  await page.getByTestId('button-submit-event').click();
  const p = await patched;
  let b = null; try { b = await p.json(); } catch { b = null; }
  const sent = p.request().postDataJSON?.() ?? null;
  await S.sleep(2500);
  return { before, status: p.status(), sentMoney: sent ? { totalValue: sent.totalValue ?? null, prepaymentAmount: sent.prepaymentAmount ?? null, prepaymentDate: sent.prepaymentDate ?? null } : null, depositSave: b?.depositSave ?? null, moneyKept: b?.moneyKept ?? null };
};
r.type2000 = await inRecord(2000, '2026-12-02');
r.homes2000 = await S.readEveryHome(id, 'p2-2000', { search: 'ZZ TEST PRERELEASE party 2' });
r.edit2500 = await onEventsPage('2500');
r.homes2500 = await S.readEveryHome(id, 'p2-2500', { search: 'ZZ TEST PRERELEASE party 2' });
r.lower1500 = await inRecord(1500, null);
r.homes1500 = await S.readEveryHome(id, 'p2-1500', { search: 'ZZ TEST PRERELEASE party 2' });
r.clear = await onEventsPage('');
r.homesClear = await S.readEveryHome(id, 'p2-clear', { search: 'ZZ TEST PRERELEASE party 2' });
st.packageMoney = r; save();
const brief = (h) => ({ cells: h.cells, tones: h.cellTones, moneyRows: h.moneyRows, billing: h.billing && { amount: h.billing.amount, day: h.billing.day }, pd: h.partyDetails?.tile, edit: h.editEvent && { total: h.editEvent.total, p: h.editEvent.prepayment, d: h.editEvent.day }, card: h.card, preview: (h.preview?.text ?? '').match(/Deposit:.*?Still to pay:[^0-9]*?(฿[\d,]+|No quote from the POS|Paid|POS not reachable)/)?.[0] ?? null, routes: { event: h.routes.event, oneDeposit: h.routes.oneDeposit, billingRow: h.routes.billingRow, pos: h.routes.pos.quote ?? h.routes.pos.state }, blocked: h.blockedDuring });
return { before: r.before.pos, type2000: r.type2000, h2000: brief(r.homes2000), edit2500: r.edit2500, h2500: brief(r.homes2500), lower1500: r.lower1500, h1500: brief(r.homes1500), clear: r.clear, hClear: brief(r.homesClear) };
