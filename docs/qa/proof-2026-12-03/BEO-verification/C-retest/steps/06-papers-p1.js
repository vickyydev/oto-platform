// Party 1's two papers, opened as the record's buttons open them (Print in the header for the Staff
// BEO, More "Print the kitchen sheet"), saved as PDFs on this laptop and read as text. Nothing goes
// to a printer. Checked: where the reminders print (A43), the same dish in both sections as two
// lines with their own counts (SCRUM-1132), the allergy band, no prices.
const { st, save, A, APP } = S;
st.phase = '06-papers-p1';
const id = st.P1.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-print').waitFor({ timeout: 90000 });
await S.sleep(1500);
// The header's Print opens the Staff BEO route; the kitchen sheet is in More.
const routes = [];
const onReq = (q) => { const p = new URL(q.url()).pathname; if (/\/beo\/(pdf|kitchen-pdf)$/.test(p)) routes.push(S.idless(p)); };
A.ctx.on('request', onReq);
const popup1 = A.ctx.waitForEvent('page', { timeout: 30000 }).catch(() => null);
await page.getByTestId('beo-record-print').click();
const t1 = await popup1; await S.sleep(2000); if (t1) await t1.close().catch(() => {});
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-kitchen-sheet').waitFor({ timeout: 30000 });
const popup2 = A.ctx.waitForEvent('page', { timeout: 30000 }).catch(() => null);
await page.getByTestId('beo-record-more-kitchen-sheet').click();
const t2 = await popup2; await S.sleep(2000); if (t2) await t2.close().catch(() => {});
A.ctx.off('request', onReq);
await page.keyboard.press('Escape').catch(() => {});
const staff = await S.paper(id, 'staff', 'p1-staff-beo');
const kitchen = await S.paper(id, 'kitchen', 'p1-kitchen-sheet');
const lines = (t) => t.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
const sl = lines(staff.text);
const kl = lines(kitchen.text);
const out = {
  buttonsOpened: routes,
  staff: { status: staff.status, pdf: staff.pdf, bytes: staff.bytes },
  kitchen: { status: kitchen.status, pdf: kitchen.pdf, bytes: kitchen.bytes },
  staffExtrasLine: sl.filter((l) => /Extras on the bill|Reminder|goodie|review card/i.test(l)),
  staffPadThai: sl.filter((l) => /Pad Thai|served|Kids|Adults/i.test(l)).slice(0, 20),
  staffAllergy: sl.filter((l) => /allerg|peanut/i.test(l)),
  staffMoney: sl.filter((l) => /฿|THB|\bbaht\b/i.test(l)),
  kitchenPadThai: kl.filter((l) => /Pad Thai|served|Kids|Adults|cupcake|Fried rice/i.test(l)).slice(0, 20),
  kitchenAllergy: kl.filter((l) => /allerg|peanut/i.test(l)),
  kitchenMoney: kl.filter((l) => /฿|THB/i.test(l)),
};
S.fs.writeFileSync(`${S.WORK}/p1-staff-beo.txt`, staff.text);
S.fs.writeFileSync(`${S.WORK}/p1-kitchen-sheet.txt`, kitchen.text);
st.P1.papers = out; save();
return out;
