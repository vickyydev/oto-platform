// (b) The BEO record of a party in the HR app (the record view is ON at Central Floresta): the
// Deposit cell, the Still to pay cell, the Money part's rows, beside the POS party page read the
// same minute. S.recordOf(party, picture) is reused by the later steps.
const { A, st, save, APP } = S;
S.recordOf = async (party, picture, what) => {
  const page = A.page;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  const cell = async (c) => (await page.getByTestId(`beo-record-cell-${c}`).innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 40; i++) { if (!/Reading the POS/.test(await cell('still')) && !/Reading the POS/.test(await cell('deposit'))) break; await S.sleep(1000); }
  await page.getByTestId('beo-record-part-money').click();
  await S.sleep(2500);
  const out = { at: new Date().toISOString(), deposit: await cell('deposit'), still: await cell('still') };
  out.moneyRows = (await page.getByTestId('beo-record-money-rows').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  const tb = await A.call('GET', `/events/${party.id}/beo/till-billing`);
  const q = tb.body?.billing?.quote;
  out.tillBilling = { status: tb.status, reading: tb.body?.status ?? null, state: tb.body?.billing?.state ?? null, quote: q ? { totalSatang: q.totalSatang, depositSatang: q.depositSatang, balanceSatang: q.balanceSatang, lineSources: (q.lines ?? []).map((l) => l.source?.kind ?? l.source ?? null) } : null };
  const dr = await A.call('GET', `/events/${party.id}/beo/deposit-request`);
  out.depositReading = { status: dr.status, reading: dr.body?.status ?? null, posDeposits: (dr.body?.answer?.posDeposits ?? dr.body?.posDeposits ?? []).map((d) => ({ amountSatang: d.amountSatang, methodCode: d.methodCode, businessDate: d.businessDate, sync: d.writeBack?.syncState ?? null })) };
  const ev = await A.call('GET', `/admin/events/${party.id}`);
  out.event = { depositPaid: ev.body?.depositPaid ?? ev.body?.deposit ?? null, depositDate: ev.body?.depositDate ?? null };
  if (picture) await S.shot(page, picture, { fullPage: true, what });
  return out;
};
st.phase = '06-beo-record';
const record = await S.recordOf(st.p1, 'p04-beo-record-after-deposit.png', 'the BEO record of the deposit party on its Money part: Deposit ฿3,000 paid at the POS with the date; Still to pay');
st.p1.recordAfterDeposit = record;
// The POS party page again, the same minute, for the comparison.
await S.openParty('rec', st.p1);
const pos = await S.partyRows('rec');
st.p1.posBesideRecord = pos;
const cmp = {
  recordDeposit: S.baht(record.deposit), posDeposit: S.baht(pos.depositPaid) === null ? null : Math.abs(S.baht(pos.depositPaid)),
  recordStill: S.baht(record.still), posOutstanding: S.baht(pos.outstanding),
  stillBefore: S.baht(st.p1.posBefore.outstanding),
};
cmp.depositEqual = cmp.recordDeposit === cmp.posDeposit;
cmp.stillEqual = cmp.recordStill === cmp.posOutstanding;
cmp.stillDownBy = cmp.stillBefore - cmp.recordStill;
st.p1.compareAfterDeposit = cmp; save();
return { record, pos, cmp };
