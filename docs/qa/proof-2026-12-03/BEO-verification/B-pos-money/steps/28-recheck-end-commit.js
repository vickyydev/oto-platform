// Read only, after the tills and the platform moved to a09a7d71 during the pass: the two BROKEN
// readings checked again on the end commit, with no picture of a park's own party:
//   (1) the park's own upcoming parties with no package (the record says No quote from the POS):
//       what the POS party page's bill and balance button say (counts only);
//   (2) a settled invented party ("ZZ TEST SCRUM-1100 deposit", settled at the POS on 2 Dec with a
//       ฿3,000 deposit taken at the POS): the POS party page's bill beside the record's cells.
const { st, save, A } = S;
st.phase = '28-recheck-end-commit';
await S.posSession('adm');
const figs = JSON.parse(S.fs.readFileSync(`${S.WORK}/park-parties-figures.json`, 'utf8'));
const fl = (await A.call('GET', '/branches')).body.find((b) => /Floresta/.test(b.name ?? ''));
st.floresta = { id: fl.id, name: fl.name };
const mine = figs.upcoming.filter((u) => u.park.trim() === fl.name.trim());
const rows = [];
for (const u of mine) {
  const { till, page } = await S.posParty('rec', { id: u.id, title: u.title, eventDate: u.eventDate }, { noQuote: true });
  const all = (await till.getByRole('button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  const rec = await S.recordMoney({ id: u.id }, null);
  rows.push({ loaded: page.figuresMs !== null, posOutstandingZero: /฿0$/.test(page.rows.outstanding), fullyPaid: all.some((b) => /^Fully paid$/i.test(b)), takeBalance: all.some((b) => /^Take balance/i.test(b)), recordNoQuote: /No quote/.test(rec.still) });
}
const list = (await A.call('GET', `/admin/events?range=all&branchId=${fl.id}`)).body;
const old = list.find((e) => e.title === 'ZZ TEST SCRUM-1100 deposit');
let settled = null;
if (old) {
  const { page } = await S.posParty('rec', { id: old.id, title: old.title, eventDate: old.eventDate });
  const rec = await S.recordMoney({ id: old.id }, null);
  settled = { pos: { bill: page.bill, buttons: page.buttons }, record: { deposit: rec.deposit, still: rec.still } };
}
st.recheck = { parties: rows.length, loaded: rows.filter((r) => r.loaded).length, posOutstandingZero: rows.filter((r) => r.posOutstandingZero).length, fullyPaid: rows.filter((r) => r.fullyPaid).length, takeBalance: rows.filter((r) => r.takeBalance).length, recordNoQuote: rows.filter((r) => r.recordNoQuote).length, settled };
save();
return st.recheck;
