// The Events page's Edit Event (opened from Recent Updates): Prepayment Amount read (the ฿2,000 typed
// in the record), changed to 2,500, Update (what it sent and answered is read). Then the record read
// again at 1440 and the December totals.
const { A, st, save, raw, APP } = S;
st.phase = '05-edit-2500';
const page = A.page;
const id = st.p.id;
const r = { at: new Date().toISOString() };
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/kanban`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
await S.sleep(3000);
await page.getByTestId(`events-activity-${id}`).first().click();
await page.getByTestId('button-submit-event').waitFor({ timeout: 30000 });
await S.sleep(1500);
const money = page.getByTestId('event-money-typed');
await money.waitFor({ timeout: 30000 });
await money.scrollIntoViewIfNeeded();
r.before = { prepayment: await page.getByTestId('input-prepayment-amount').inputValue(), day: (await page.getByTestId('input-prepayment-date').innerText().catch(() => '')).trim() };
await page.getByTestId('input-prepayment-amount').fill('2500');
await S.sleep(500);
r.pic = await raw(page, 'r-edit-event-2500.png', { locator: money });
const patched = page.waitForResponse((x) => new URL(x.url()).pathname === `/api/admin/events/${id}` && x.request().method() === 'PATCH', { timeout: 90000 });
await page.getByTestId('button-submit-event').click();
const resp = await patched;
let body = null; try { body = await resp.json(); } catch { body = null; }
const sent = resp.request().postDataJSON?.() ?? null;
r.save = { status: resp.status(), sentMoney: sent ? { prepaymentAmount: sent.prepaymentAmount ?? null, prepaymentDate: sent.prepaymentDate ?? null } : null, depositSave: body?.depositSave ?? null, moneyKept: body?.moneyKept ?? null };
await S.sleep(2500);
r.homes = await S.homes(id);
save();
const wide = await S.readRecord(id, 'edited-2500', 1440);
const totals = await S.readTotals(st.chalong, 'chalong-2500');
st.edit2500 = r; save();
return { before: r.before, save: r.save, homes: r.homes, wide: { cells: wide.cells, intro: wide.intro, rows: wide.rows, money: wide.money, blocked: wide.blocked }, totals };
