// (d) After the deposit party is settled: End of Day (read only) counts the rest once on the cash
// line and the deposit NOT a second time (party prepayments unchanged since step 07); the BEO
// record's Money part shows the settlement's payments ("Deposit paid in advance" and the cash);
// the POS party page says settled.
const { st, save } = S;
st.phase = '11-after-settle';
const prev = st.eodReads.filter((r) => /after the ฿3,000 deposit/.test(r.label)).at(-1);
const now = await S.eod('after the deposit party was settled');
const rest = st.p1.settled?.sale?.payments?.filter((p) => !/deposit/i.test(p.method ?? '')).reduce((n, p) => n + (p.amountSatang ?? 0), 0) ?? null;
const delta = { partyPrepaySatang: now.partyPrepaySatang - prev.partyPrepaySatang, cashSatang: now.cashSatang - prev.cashSatang, restTakenSatang: rest };
st.eodDeltaSettle = delta; save();
const screen = await S.eodShot('p09-eod-after-settlement.png', 'End of Day (read only) after the deposit party was settled: the rest on Cash once, Party prepayments not counted again');
const record = await S.recordOf(st.p1, 'p10-beo-record-settled.png', 'the BEO record of the settled deposit party: Money part with Deposit paid in advance ฿3,000 and the cash');
st.p1.recordAfterSettle = record;
await S.openParty('rec', st.p1);
const pos = await S.partyRows('rec');
st.p1.posAfterSettle = pos; save();
return { delta, eod: now, screen, record: { deposit: record.deposit, still: record.still, moneyRows: record.moneyRows.slice(0, 900) }, pos };
