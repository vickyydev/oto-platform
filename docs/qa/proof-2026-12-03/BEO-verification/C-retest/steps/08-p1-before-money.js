// Party 1 before any money (read only): the POS party page (reception at the invented till): its
// bill rows, its Kitchen plan card, the slips drawn on this laptop from the plan the till read; the
// POS's billing answer as the HR app reads it (each line and who it is for); the BEO record's two
// money cells and Money part; End of Day (read only). Checked: the same dish for the kids and the
// adults as two lines and two charges (SCRUM-1132), the typed dish at its typed price (P14), the
// reminders never charged (A43's other half), the two sides equal (B28, BUILD_PLAN row B).
const { st, save, raw, slipPreview, A } = S;
st.phase = '08-p1-before-money';
const out = {};
out.eod = await S.eod('before party 1 money');
const tb = await A.call('GET', `/events/${st.P1.id}/beo/till-billing`);
const q = tb.body?.billing?.quote;
out.billing = { state: tb.body?.billing?.state ?? null, total: q?.totalSatang ?? null, deposit: q?.depositSatang ?? null, balance: q?.balanceSatang ?? null, lines: (q?.lines ?? []).map((l) => `${l.role ?? ''}:${l.label}${l.audience ? ` (${l.audience})` : ''}×${l.quantity}=${l.totalSatang}`) };
const { till, page } = await S.posParty('rec', st.P1);
out.pos = { figuresMs: page.figuresMs, rows: page.rows, bill: page.bill, kitchen: page.kitchen, buttons: page.buttons };
await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
await raw(till, 'p1-pos-before-money.png');
if (page.read?.plan) {
  const sl = slipPreview('p1', page.read.plan, st.P1.title, st.P1.location);
  out.slips = { kitchen: sl.kitchen, bar: sl.bar, kitchenPng: sl.kitchenPng };
}
out.record = await S.recordMoney(st.P1, 'p1-record-before-money.png');
st.P1.beforeMoney = out; save();
return out;
