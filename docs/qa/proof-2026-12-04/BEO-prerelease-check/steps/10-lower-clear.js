// c. Lowering and clearing. (1) In the record's Money part: "Change the deposit paid" (its words read:
// the only place on the record a typed figure appears), lowered to ฿1,500, same day, Save; every home
// read. (2) On the Events page's Edit Event: the Prepayment Amount emptied, Update; every home read.
const { A, st, save, raw, APP } = S;
st.phase = '10-lower-clear';
const page = A.page;
const id = st.p1.id;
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
r.dialogOpened = { amount: await page.getByTestId('beo-record-money-typed-amount').inputValue(), day: await page.getByTestId('beo-record-money-typed-day').inputValue(), text: (await dlg.innerText()).replace(/\s+/g, ' ').trim() };
await page.getByTestId('beo-record-money-typed-amount').fill('1500');
r.lowerPic = await raw(page, 'r17-lower-dialog.png');
const put = page.waitForResponse((x) => new URL(x.url()).pathname === `/api/events/${id}/beo/billing` && x.request().method() === 'PUT', { timeout: 60000 });
await page.getByTestId('beo-record-money-typed-save').click();
const resp = await put;
let body = null; try { body = await resp.json(); } catch { body = null; }
r.lowerSave = { status: resp.status(), sent: resp.request().postDataJSON?.() ?? null, depositSave: body?.depositSave ?? null };
await S.sleep(2500);
r.lowerDialogStillOpen = await dlg.isVisible().catch(() => false);
r.lowerRefused = (await page.getByTestId('beo-record-money-typed-refused').innerText().catch(() => '')).trim() || null;
r.footToast = (await page.locator('[data-testid="beo-record-toast"], .br-toast').allInnerTexts().catch(() => [])).map((t) => t.trim()).filter(Boolean);
if (r.lowerDialogStillOpen) { await page.keyboard.press('Escape'); await S.sleep(800); }
r.after1500 = await S.readEveryHome(id, 'p1-1500');
// (2) Clear on the Events page.
await page.goto(`${APP}/studio/events/kanban`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
await S.sleep(3000);
await page.getByTestId(`events-activity-${id}`).first().click();
await page.getByTestId('button-submit-event').waitFor({ timeout: 30000 });
await S.sleep(1500);
r.clearBefore = await page.getByTestId('input-prepayment-amount').inputValue();
await page.getByTestId('input-prepayment-amount').fill('');
await S.sleep(400);
const patched = page.waitForResponse((x) => new URL(x.url()).pathname === `/api/admin/events/${id}` && x.request().method() === 'PATCH', { timeout: 90000 });
await page.getByTestId('button-submit-event').click();
const p2 = await patched;
let b2 = null; try { b2 = await p2.json(); } catch { b2 = null; }
const sent2 = p2.request().postDataJSON?.() ?? null;
r.clearSave = { status: p2.status(), sentMoney: sent2 ? { prepaymentAmount: sent2.prepaymentAmount ?? null, prepaymentDate: sent2.prepaymentDate ?? null, expectedPrepayment: sent2.expectedPrepayment ?? null } : null, depositSave: b2?.depositSave ?? null, moneyKept: b2?.moneyKept ?? null };
await S.sleep(2500);
r.clearToast = (await page.locator('li[data-state="open"], [role="status"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3);
r.afterClear = await S.readEveryHome(id, 'p1-clear');
st.lowerClear = r; save();
return r;
