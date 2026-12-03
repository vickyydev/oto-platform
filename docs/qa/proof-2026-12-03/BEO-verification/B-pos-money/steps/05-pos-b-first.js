// Story step 2 (POS, reception, "ZZ TEST SCRUM-718 path", 1440): party B's page as reception sees
// it: the Party bill (package, add-ons and extras), the Kitchen plan card (kids only / adults lines,
// the allergy), the programme in Event info with its outside-company mark; the kitchen and bar
// slips drawn on this laptop from the plan the POS read (nothing printed); the billing answer the
// HR app reads for the same party (its lines by source). Read only.
const { st, save, raw, slipPreview } = S;
st.phase = '05-pos-b-first';
const { till, page } = await S.posParty('rec', st.B);
const plan = page.read?.plan;
S.assert.ok(plan, 'the POS read a kitchen plan');
const slips = slipPreview('b-first', plan, st.B.title, st.B.location);
// The bill's lines as the platform prices them (the HR app's read of the POS's answer: the record's read).
const tb = await S.A.call('GET', `/events/${st.B.id}/beo/till-billing`);
const q = tb.body?.billing?.quote ?? null;
const lines = (q?.lines ?? []).map((l) => ({ role: l.role, label: l.label, qty: l.quantity, unit: l.unitSatang, total: l.totalSatang, source: l.source?.kind ?? null, beoLines: (l.source?.beoLines ?? []).map((b) => `${b.area}:${b.audience ?? ''}:${b.qty}`) }));
await till.getByText('Kitchen plan', { exact: true }).first().scrollIntoViewIfNeeded();
await raw(till, 'b-pos-first-kitchen.png');
await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded();
await raw(till, 'b-pos-first-bill.png');
const lineOf = (planLines) => (planLines ?? []).map((l) => `${l.qty ?? ''}× ${l.name}${l.audience ? ` [${l.audience}]` : ''}${l.productCode ? ` {${l.productCode}}` : ''}${l.serviceTime ? ` @${l.serviceTime}` : ''}`);
st.B.posFirst = { ...page, read: undefined, planLines: lineOf(plan.setMenu), barLines: lineOf(plan.barItems), adultsMode: plan.adultsMode ?? null, programme: page.read?.programme ?? null, slips: { kitchen: slips.kitchen, bar: slips.bar, composer: slips.composer }, billing: { status: tb.status, state: tb.body?.billing?.state ?? null, total: q?.totalSatang ?? null, deposit: q?.depositSatang ?? null, balance: q?.balanceSatang ?? null, adultsPreorder: tb.body?.billing?.adultsPreorder ?? tb.body?.adultsPreorder ?? null, lines } };
save();
return st.B.posFirst;
