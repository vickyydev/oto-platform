// (e) The refund party, settled in cash in steps 09a-09c (S.settleTarget = the refund party), is
// refunded the SAME DAY, whole, by the manager at "ZZ TEST SCRUM-718 path" (a refund needs
// pos:refund:approve; reception does not hold it). This is the party deposit's refund path
// (party-deposit-balance.ts, SCRUM-910 ruling "the deposit stays with the party"): the till's cash
// is handed back, the ฿500 deposit is kept with the party for its next settlement and is never
// counted twice. Then the party page, the BEO record and End of Day are read: they agree.
const { st, save } = S;
st.phase = '12-refund';
const p2 = st.p2;
S.assert.ok(p2.settled?.saleId, 'the refund party was settled in steps 09a-09c');
const eodBefore = await S.eod('before the refund of the refund party');
// The manager's till session is unlocked first (it locks when idle; the platform answers 423 then).
await S.pos.mgr.page.goto(`${S.POS}/history`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await S.pos.mgr.page.waitForTimeout(1500);
await S.unlockIfLocked('mgr');
const actionId = S.randomUUID();
const r = await S.pos.mgr.api('POST', `/sales/${p2.settled.saleId}/refunds`, { mode: 'whole', reason: 'ZZ TEST SCRUM-1100 refund proof', actionId }, { 'idempotency-key': S.randomUUID(), 'x-oto-action-id': actionId });
const rf = r.body?.refund ?? null;
p2.refund = { status: r.status, refundId: rf?.id ?? null, amountSatang: rf?.amountSatang ?? null, retainedPartyDepositSatang: rf?.retainedPartyDepositSatang ?? null, allocation: (rf?.tenderAllocation ?? []).map((s) => ({ amountSatang: s.amountSatang, route: s.route ?? null, status: s.status ?? null })), printingNotes: r.body?.printing?.notes ?? [], error: r.body?.error ?? null };
st.money.push({ at: new Date().toISOString(), party: p2.title, what: 'settlement refunded whole (cash handed back)', tender: 'cash', satang: -(rf?.amountSatang ?? 0), station: S.STATION });
save();
S.assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 400));
const eodAfter = await S.eod('after the refund of the refund party');
await S.openParty('rec', p2);
const pos = await S.partyRows('rec');
p2.posAfterRefund = pos;
await S.pos.rec.page.getByText('Deposit paid', { exact: true }).first().scrollIntoViewIfNeeded();
await S.shot(S.pos.rec.page, 'p11-refund-party-after-refund.png', { what: 'the refund party on the POS after its settlement was refunded: the ฿500 deposit kept with the party' });
const record = await S.recordOf(p2, 'p12-beo-record-after-refund.png', 'the BEO record of the refund party after the refund: Deposit ฿500 at the POS, Still to pay as the POS');
p2.recordAfterRefund = record;
const screen = await S.eodShot('p13-eod-after-refund.png', 'End of Day (read only) after the refund: Party prepayments still counts the ฿500 once; the cash taken at settlement and handed back cancel');
const delta = { partyPrepaySatang: eodAfter.partyPrepaySatang - eodBefore.partyPrepaySatang, cashSatang: eodAfter.cashSatang - eodBefore.cashSatang };
p2.refundDelta = delta; save();
const cmp = { recordDeposit: S.baht(record.deposit), posDeposit: Math.abs(S.baht(pos.depositPaid) ?? 0), recordStill: S.baht(record.still), posOutstanding: S.baht(pos.outstanding) };
cmp.depositEqual = cmp.recordDeposit === cmp.posDeposit;
cmp.stillEqual = cmp.recordStill === cmp.posOutstanding;
p2.compareAfterRefund = cmp; save();
return { refund: p2.refund, delta, pos, record: { deposit: record.deposit, still: record.still, moneyRows: record.moneyRows.slice(0, 700), posDeposits: record.depositReading.posDeposits }, cmp, screen };
