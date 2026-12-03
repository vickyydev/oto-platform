// c. MONEY WITH DEPOSITS OFF. On party 1 (no package, so no quote), in the record's Money part, as a
// manager: "Record a deposit paid", ฿2,000 paid on 2 December 2026, Save (the one write it makes is
// read). Then every home read (S.readEveryHome): the five facts, the Money part, the older form's
// Party Details and Billing section, Edit Event, the Events card and the calendar preview.
const { A, st, save, raw, APP } = S;
st.phase = '08-type-2000';
const page = A.page;
const id = st.p1.id;
const r = { at: new Date().toISOString(), before: await S.homes(id) };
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
await page.getByTestId('beo-record-money-typed-amount').fill('2000');
await page.getByTestId('beo-record-money-typed-day').fill('2026-12-02');
await S.sleep(400);
r.dialogPic = await raw(page, 'r09-typed-dialog-2000.png');
const before = st.writes.length;
const put = page.waitForResponse((x) => new URL(x.url()).pathname === `/api/events/${id}/beo/billing` && x.request().method() === 'PUT', { timeout: 60000 });
await page.getByTestId('beo-record-money-typed-save').click();
const resp = await put;
let body = null; try { body = await resp.json(); } catch { body = null; }
r.save = { status: resp.status(), sent: resp.request().postDataJSON?.() ?? null, depositSave: body?.depositSave ?? null };
await S.sleep(3000);
r.dialogStillOpen = await dlg.isVisible().catch(() => false);
r.refused = (await page.getByTestId('beo-record-money-typed-refused').innerText().catch(() => '')).trim() || null;
r.toast = (await page.locator('li[data-state="open"], [role="status"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3);
r.sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
r.homes = await S.readEveryHome(id, 'p1-2000', { olderWords: true });
st.typed2000 = r; save();
return r;
