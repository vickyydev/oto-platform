// Read only (HR app, administrator, 1440): party B's record, Food & Drinks part: the adults'
// preorder line with the POS's figure (E4, D7: 5 × ฿280 + 2 × ฿240 = ฿1,880 by the POS's prices);
// the Programme part: the outside company's show, and the package's paid show on the POS bill
// ("Bracelet Making" × 10) as a read-only row "On the POS bill" (D26 B).
const { st, save, A, APP, raw } = S;
st.phase = '23-record-food-programme';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${APP}/studio/events/list?beo=${st.B.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-food').click();
const line = page.getByTestId('beo-record-food-preorder');
let pre = '';
for (let i = 0; i < 60; i++) { pre = (await line.innerText({ timeout: 2000 }).catch(() => '')).replace(/\s+/g, ' ').trim(); if (/฿/.test(pre)) break; await S.sleep(1000); }
await line.scrollIntoViewIfNeeded().catch(() => {});
await raw(page, 'b-record-food-preorder.png');
const tb = await A.call('GET', `/events/${st.B.id}/beo/till-billing`);
await page.getByTestId('beo-record-part-programme').click();
await S.sleep(2500);
const rows = (await page.getByTestId('beo-record-programme-row').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
await raw(page, 'b-record-programme.png');
const prog = await A.call('GET', `/events/${st.B.id}/beo/programme`);
const out = { preorderLine: pre, posPreorder: tb.body?.billing?.adultsPreorder ?? null, programmeRows: rows, billedShows: (prog.body?.programme?.rows ?? []).concat(prog.body?.programme?.untimed ?? []).filter((r) => r.origin === 'billed_show' || r.billedShow).map((r) => ({ label: r.label, time: r.time, origin: r.origin, billedShow: r.billedShow ? { billable: r.billedShow.billable } : null })) };
st.B.recordFoodProgramme = out; save();
return out;
