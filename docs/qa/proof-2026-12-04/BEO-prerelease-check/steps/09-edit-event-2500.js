// c. The Events page's Edit Event on party 1 (opened from Recent Updates): Payment Details typed as
// before; Prepayment Amount read (the ฿2,000 typed in the record), changed to 2,500, Update (the
// page's own Save; what it sent and answered is read). Then every home read again.
const { A, st, save, raw, APP } = S;
st.phase = '09-edit-event-2500';
const page = A.page;
const id = st.p1.id;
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
r.before = { total: await page.getByTestId('input-total-value').inputValue(), prepayment: await page.getByTestId('input-prepayment-amount').inputValue(), editable: await page.getByTestId('input-prepayment-amount').isEditable() };
await page.getByTestId('input-prepayment-amount').fill('2500');
await S.sleep(500);
r.pic = await raw(page, 'r16-edit-event-2500-typed.png', { locator: money });
const patched = page.waitForResponse((x) => new URL(x.url()).pathname === `/api/admin/events/${id}` && x.request().method() === 'PATCH', { timeout: 90000 });
await page.getByTestId('button-submit-event').click();
const resp = await patched;
let body = null; try { body = await resp.json(); } catch { body = null; }
const sent = resp.request().postDataJSON?.() ?? null;
r.save = { status: resp.status(), sentMoney: sent ? { totalValue: sent.totalValue ?? null, prepaymentAmount: sent.prepaymentAmount ?? null, prepaymentDate: sent.prepaymentDate ?? null, prepaymentMethod: sent.prepaymentMethod ?? null, expectedPrepayment: sent.expectedPrepayment ?? null } : null, depositSave: body?.depositSave ?? null, moneyKept: body?.moneyKept ?? null };
await S.sleep(2500);
r.toast = (await page.locator('li[data-state="open"], [role="status"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3);
r.homes = await S.readEveryHome(id, 'p1-2500');
st.edit2500 = r; save();
return r;
