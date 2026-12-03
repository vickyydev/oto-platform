// In the record's Money part, as the administrator (a manager for the deposit): "Record a deposit
// paid", ฿2,000 paid on 3 December 2026, Save (the one write it makes is read). Then the record read
// at 1440, 820 and 390, and the December totals.
const { A, st, save, raw, APP } = S;
st.phase = '04-type-2000';
const page = A.page;
const id = st.p.id;
const r = { at: new Date().toISOString() };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(3000);
await page.getByTestId('beo-record-part-money').click();
await S.sleep(1200);
await page.getByTestId('beo-record-money-typed-open').click();
const dlg = page.getByTestId('beo-record-money-typed-dialog');
await dlg.waitFor({ timeout: 15000 });
await page.getByTestId('beo-record-money-typed-amount').fill('2000');
await page.getByTestId('beo-record-money-typed-day').fill('2026-12-03');
await S.sleep(400);
r.dialogPic = await raw(page, 'r-typed-dialog-2000.png');
const before = st.writes.length;
const put = page.waitForResponse((x) => new URL(x.url()).pathname === `/api/events/${id}/beo/billing` && x.request().method() === 'PUT', { timeout: 60000 });
await page.getByTestId('beo-record-money-typed-save').click();
const resp = await put;
let body = null; try { body = await resp.json(); } catch { body = null; }
r.save = { status: resp.status(), depositSave: body?.depositSave ?? null };
await S.sleep(3000);
r.refused = (await page.getByTestId('beo-record-money-typed-refused').innerText().catch(() => '')).trim() || null;
r.sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
r.homes = await S.homes(id);
save();
const wide = await S.readRecord(id, 'typed-2000', 1440);
const tablet = await S.readRecord(id, 'typed-2000', 820);
const phone = await S.readRecord(id, 'typed-2000', 390);
const totals = await S.readTotals(st.chalong, 'chalong-2000');
const brief = (x) => ({ cells: x.cells, intro: x.intro, rows: x.rows, money: x.money, typedOpen: x.typedOpen, scroll: x.scroll, moneyScroll: x.moneyScroll, phoneHome: x.phoneHome, blocked: x.blocked });
st.typed2000 = r; save();
return { save: r.save, refused: r.refused, sent: r.sent, homes: r.homes, wide: brief(wide), tablet: brief(tablet), phone: brief(phone), totals };
