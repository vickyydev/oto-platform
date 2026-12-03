// d and f. Party 1's two papers, opened as the record's own buttons open them (Print in the header for
// the Staff BEO, More "Print the kitchen sheet"; the tabs they open are closed at once), then read with
// the same session as PDF files on this laptop (GET only) and turned into pictures here, every name met
// blacked out. Nothing goes to a printer. Read: the programme, the allergy, the food; every line naming
// the POS or a till (item d).
const { A, st, save, APP } = S;
st.phase = '11-papers';
const id = st.p1.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-print').waitFor({ timeout: 90000 });
await S.sleep(2000);
const routes = [];
const onReq = (q) => { const p = new URL(q.url()).pathname; if (/\/beo\/(pdf|kitchen-pdf)$/.test(p)) routes.push(S.idless(p)); };
A.ctx.on('request', onReq);
const popup1 = A.ctx.waitForEvent('page', { timeout: 30000 }).catch(() => null);
await page.getByTestId('beo-record-print').click();
const t1 = await popup1; await S.sleep(2500); if (t1) await t1.close().catch(() => {});
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-kitchen-sheet').waitFor({ timeout: 30000 });
const popup2 = A.ctx.waitForEvent('page', { timeout: 30000 }).catch(() => null);
await page.getByTestId('beo-record-more-kitchen-sheet').click();
const t2 = await popup2; await S.sleep(2500); if (t2) await t2.close().catch(() => {});
A.ctx.off('request', onReq);
await page.keyboard.press('Escape').catch(() => {});
const staff = await S.paper(id, 'staff', 'p1-staff-beo');
const kitchen = await S.paper(id, 'kitchen', 'p1-kitchen-sheet');
const lines = (t) => t.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
const sl = lines(staff.text);
const kl = lines(kitchen.text);
const pos = (ls, where) => { const f = ls.filter((l) => /\bPOS\b|\btill\b|deposit|Take a deposit/i.test(l)); for (const w of f) st.words.push({ where, words: S.scrub(w), step: st.phase }); return f.map(S.scrub); };
const out = {
  buttonsOpened: routes,
  staff: { status: staff.status, pdf: staff.pdf, bytes: staff.bytes, lines: sl.length },
  kitchen: { status: kitchen.status, pdf: kitchen.pdf, bytes: kitchen.bytes, lines: kl.length },
  staffText: S.scrub(sl.join(' | ')).slice(0, 4000),
  kitchenText: S.scrub(kl.join(' | ')).slice(0, 3000),
  staffPosLines: pos(sl, 'Staff BEO (PDF)'),
  kitchenPosLines: pos(kl, 'Kitchen sheet (PDF)'),
};
out.staffPictures = S.pdfPictures(staff.file, `${S.WORK}/paper-staff`);
out.kitchenPictures = S.pdfPictures(kitchen.file, `${S.WORK}/paper-kitchen`);
st.papers = out; save();
return out;
