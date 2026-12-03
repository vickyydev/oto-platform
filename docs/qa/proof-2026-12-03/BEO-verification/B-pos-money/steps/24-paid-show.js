// The park's paid show from its show list, "Bubble show" (฿5,500, billable), put on party B through
// the HR app's own selection route (the route the side-sheet editor and AI Fill's approval write
// shows with; the record's windows do not add shows: D26 B). Then: the POS's billing answer and
// the POS party page (reception) — is it on the POS bill? — and the record's Programme part — a
// read-only row "On the POS bill"? No money is taken here.
const { st, save, A, APP, raw } = S;
st.phase = '24-paid-show';
const before = await A.call('GET', `/events/${st.B.id}/beo/till-billing`);
const sel = await A.call('POST', `/beo/events/${st.B.id}/entertainment-selections`, { templateId: 'e6558131-d972-4bda-a4ff-edcff35d4110' });
S.assert.equal(sel.status, 201, `selection ${sel.status}`);
st.B.showSelectionId = sel.body.id;
save();
await S.sleep(2000);
const after = await A.call('GET', `/events/${st.B.id}/beo/till-billing`);
const lines = (q) => (q?.lines ?? []).filter((l) => !['included', 'guests', 'socks', 'package'].includes(l.role)).map((l) => `${l.role}:${l.label}×${l.quantity}=${l.totalSatang}`);
const { till, page } = await S.posParty('rec', st.B);
const page2 = A.page;
await page2.goto(`${APP}/studio/events/list?beo=${st.B.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page2.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page2.getByTestId('beo-record-part-programme').click();
await S.sleep(3000);
const rows = (await page2.getByTestId('beo-record-programme-row').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
const allText = (await page2.getByTestId('beo-record').innerText().catch(() => '')).split('\n').filter((l) => /Bubble/i.test(l)).slice(0, 6);
await raw(page2, 'b-record-programme-show.png', { fullPage: true });
const out = { before: { total: before.body?.billing?.quote?.totalSatang ?? null, lines: lines(before.body?.billing?.quote) }, after: { total: after.body?.billing?.quote?.totalSatang ?? null, lines: lines(after.body?.billing?.quote) }, pos: { bill: page.bill, rows: page.rows }, programmeRows: rows, bubbleLines: allText };
st.B.paidShow = out; save();
return out;
