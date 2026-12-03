// Story step 5, continued (POS, reception): party B's page after the HR app's food change: the
// Kitchen plan card, the bill and the slips drawn from the plan the POS read. Read only.
const { st, save, raw, slipPreview } = S;
st.phase = '13-pos-b-after-change';
const { till, page } = await S.posParty('rec', st.B);
const plan = page.read?.plan;
S.assert.ok(plan, 'the POS read a kitchen plan');
const slips = slipPreview('b-change', plan, st.B.title, st.B.location);
const tb = await S.A.call('GET', `/events/${st.B.id}/beo/till-billing`);
const q = tb.body?.billing?.quote ?? null;
await till.getByText('Kitchen plan', { exact: true }).first().scrollIntoViewIfNeeded();
await raw(till, 'b-pos-change-kitchen.png');
const lineOf = (planLines) => (planLines ?? []).map((l) => `${l.qty ?? ''}× ${l.name}${l.audience ? ` [${l.audience}]` : ''}${l.productCode ? ` {${l.productCode}}` : ''}`);
st.B.posAfterChange = { ...page, read: undefined, planLines: lineOf(plan.setMenu), slips: { kitchen: slips.kitchen?.lines, bar: slips.bar?.lines }, billing: { total: q?.totalSatang ?? null, deposit: q?.depositSatang ?? null, balance: q?.balanceSatang ?? null, adultsPreorder: tb.body?.billing?.adultsPreorder ?? null, lines: (q?.lines ?? []).filter((l) => l.role === 'add_on').map((l) => `${l.label}×${l.quantity}=${l.totalSatang}`) } };
save();
return st.B.posAfterChange;
