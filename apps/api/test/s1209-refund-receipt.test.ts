import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, box, boxCommand, branch, member, partySettlement, printJob, product, refund, sale, saleLine, station, stationDevice } from '@oto/db';
import { formatTHB, newId, refundReceiptDocument, refundSliceLabel } from '@oto/shared';
import { REFUND_RECEIPT_NO_PRINTER, refundGivesCash } from '../src/services/refund-receipt';
import { buildPrintDocument } from '../src/services/sale-printing';
import { BRANCH_MANAGER, RECEPTION, createTestContext, leaveTestStation, signInAs, takeStation, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1209 — A REFUND PRINTS ITS OWN RECEIPT AT THE TILL THAT MADE IT.
 *
 * Driven through the routes: a food sale rung up and closed in cash at
 * Reception Till 1 (its kitchen and bar printers given for the run, so the
 * refund's prep slips all go), refunded by the branch manager. The refund's
 * receipt is one `receipt` job naming the refund, and the paper the box would
 * fetch for it is read back through `buildPrintDocument`.
 */

let ctx: TestContext;
let reception: string;
let manager: string;
let stationless: string;
let tillId: string;
let receiptPrinterId: string;
let counterTwoId: string;
let maliId: string;
let operatorId: string;
const productByCode = new Map<string, string>();

beforeAll(async () => {
  ctx = await createTestContext();
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  stationless = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  operatorId = hkt!.operatorId;
  const [till] = await ctx.db.select().from(station).where(and(eq(station.branchId, hkt!.id), eq(station.codePrefix, 'T1')));
  tillId = till!.id;
  const [counterTwo] = await ctx.db.select().from(station).where(and(eq(station.branchId, hkt!.id), eq(station.codePrefix, 'T2')));
  counterTwoId = counterTwo!.id;
  const [receipt] = await ctx.db
    .select({ deviceId: stationDevice.deviceId })
    .from(stationDevice)
    .where(and(eq(stationDevice.stationId, tillId), eq(stationDevice.role, 'receipt')));
  receiptPrinterId = receipt!.deviceId;
  // The manager makes refunds standing at Reception Till 1, as at the counter.
  await takeStation(ctx.app, manager, tillId);
  await ctx.db.insert(stationDevice).values({ id: newId(), stationId: tillId, role: 'bar', deviceId: receiptPrinterId });
  const [mali] = await ctx.db.select().from(member).where(eq(member.phone, '+66811111111'));
  maliId = mali!.id;
  for (const row of await ctx.db.select().from(product).where(eq(product.operatorId, operatorId))) {
    if (row.code) productByCode.set(row.code, row.id);
  }
}, 180_000);

afterAll(async () => {
  await ctx.db.delete(stationDevice).where(and(eq(stationDevice.stationId, tillId), eq(stationDevice.role, 'bar')));
  await ctx.close();
  await teardownAll();
});

/** Two hot dogs and a juice, rung up at Reception Till 1 and closed in cash. */
async function cashSale(): Promise<string> {
  const saleId = newId();
  const rung = await ctx.app.inject({
    method: 'POST',
    url: '/sales',
    headers: { cookie: reception },
    payload: {
      id: saleId,
      stationId: tillId,
      memberId: maliId,
      channel: 'fnb',
      pickupCode: '91',
      items: [
        { id: newId(), productId: productByCode.get('FB-HOTDOG')!, quantity: 2 },
        { id: newId(), productId: productByCode.get('FB-JUICE')!, quantity: 1 },
      ],
    },
  });
  expect(rung.statusCode, rung.body).toBe(200);
  const done = await ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: reception }, payload: {} });
  expect(done.statusCode, done.body).toBe(200);
  return saleId;
}

const refundOf = (saleId: string, body: Record<string, unknown>, cookie = manager) =>
  ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/refunds`, headers: { cookie }, payload: body });

const receiptJobsOf = (refundId: string) =>
  ctx.db
    .select()
    .from(printJob)
    .where(and(eq(printJob.subjectType, 'refund'), eq(printJob.subjectId, refundId)))
    .orderBy(asc(printJob.queuedAt));

async function paperOf(jobId: string) {
  const [job] = await ctx.db.select().from(printJob).where(eq(printJob.id, jobId));
  const view = await buildPrintDocument(ctx.db, { boxId: job!.boxId, operatorId }, jobId);
  return view.job as unknown as { kind: string; data: Record<string, any> };
}

describe('SCRUM-1209 — the refund receipt is queued with the refund', () => {
  it('a whole-sale cash refund queues one receipt: REFUND, the sale’s lines, the total, cash, nothing left', async () => {
    const saleId = await cashSale();
    const [saleRow] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId)).orderBy(asc(saleLine.lineNo));
    const res = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId: newId() });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().printing).toEqual({ notes: [] });
    const refundId = res.json().refund.id as string;

    const jobs = await receiptJobsOf(refundId);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: 'receipt', role: 'receipt', status: 'queued', stationId: tillId, deviceId: receiptPrinterId, reprintOf: null });
    // The sale's own receipt is not touched: still its one first print.
    const saleReceipts = await ctx.db.select().from(printJob)
      .where(and(eq(printJob.subjectType, 'sale'), eq(printJob.subjectId, saleId), eq(printJob.kind, 'receipt')));
    expect(saleReceipts).toHaveLength(1);
    // The audit row of the refund names the job.
    const [row] = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'sale.refund'), eq(auditLog.entityId, saleId)));
    expect((row!.after as Record<string, unknown>).receiptPrintJobId).toBe(jobs[0]!.id);

    const paper = await paperOf(jobs[0]!.id);
    expect(paper.kind).toBe('receipt');
    expect(paper.data.title).toBe('REFUND');
    expect(paper.data.receiptNumber).toBe(`Receipt ${saleRow!.receiptNumber}`);
    expect(paper.data.taxInvoiceLines).toContain(`Refund no. ${res.json().refund.number}`);
    expect(paper.data.lines).toEqual(lines.map((l) => ({ qty: l.quantity, name: l.label, price: formatTHB(l.grossSatang) })));
    expect(paper.data.total).toBe(formatTHB(saleRow!.grossSatang));
    expect(paper.data.tenders).toEqual([
      { label: 'Cash', amount: formatTHB(saleRow!.grossSatang) },
      { label: 'Sale paid', amount: formatTHB(saleRow!.grossSatang) },
      { label: 'Refunded so far', amount: formatTHB(saleRow!.grossSatang) },
      { label: 'Left on this sale', amount: formatTHB(0) },
    ]);
    expect(paper.data.orderNote).toBe('Reason: Guest left');
    expect(paper.data.dateTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  it('an item refund lists only that item and what is left of the sale', async () => {
    const saleId = await cashSale();
    const [saleRow] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId)).orderBy(asc(saleLine.lineNo));
    const juice = lines.find((l) => l.productId === productByCode.get('FB-JUICE'))!;
    const res = await refundOf(saleId, { mode: 'items', lineIds: [juice.id], reason: 'Spilt', actionId: newId() });
    expect(res.statusCode, res.body).toBe(200);
    const jobs = await receiptJobsOf(res.json().refund.id);
    expect(jobs).toHaveLength(1);
    const paper = await paperOf(jobs[0]!.id);
    expect(paper.data.lines).toEqual([{ qty: juice.quantity, name: juice.label, price: formatTHB(juice.grossSatang) }]);
    expect(paper.data.total).toBe(formatTHB(juice.grossSatang));
    expect(paper.data.tenders.slice(-3)).toEqual([
      { label: 'Sale paid', amount: formatTHB(saleRow!.grossSatang) },
      { label: 'Refunded so far', amount: formatTHB(juice.grossSatang) },
      { label: 'Left on this sale', amount: formatTHB(saleRow!.grossSatang - juice.grossSatang) },
    ]);
  });

  it('a refund made at another till prints at that till, not the one that sold', async () => {
    const saleId = await cashSale();
    const elsewhere = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
    await takeStation(ctx.app, elsewhere, counterTwoId);
    const res = await refundOf(saleId, { mode: 'whole', reason: 'Wrong order', actionId: newId() }, elsewhere);
    expect(res.statusCode, res.body).toBe(200);
    const jobs = await receiptJobsOf(res.json().refund.id);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.stationId).toBe(counterTwoId);
    await leaveTestStation(ctx.app, elsewhere);
  });

  it('a refund from a session at no till records the refund and queues no paper anywhere', async () => {
    const saleId = await cashSale();
    const res = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId: newId() }, stationless);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().refundStatus).toBe('refunded');
    expect(res.json().printing).toEqual({ notes: [] });
    expect(await receiptJobsOf(res.json().refund.id)).toEqual([]);
  });

  it('the same press again, by its action id, answers the refund and queues no second receipt', async () => {
    const saleId = await cashSale();
    const actionId = newId();
    const first = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId });
    expect(first.statusCode, first.body).toBe(200);
    const again = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId });
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json().replay).toBe(true);
    expect(await receiptJobsOf(first.json().refund.id)).toHaveLength(1);
    expect(await ctx.db.select().from(refund).where(eq(refund.saleId, saleId))).toHaveLength(1);
  });

  it('a till with no receipt printer: the refund stands, the job is skipped, and the answer says so (and a replay too)', async () => {
    const saleId = await cashSale();
    const [held] = await ctx.db.select().from(stationDevice)
      .where(and(eq(stationDevice.stationId, tillId), eq(stationDevice.role, 'receipt')));
    await ctx.db.delete(stationDevice).where(eq(stationDevice.id, held!.id));
    try {
      const actionId = newId();
      const res = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().refundStatus).toBe('refunded');
      expect(res.json().printing.notes).toContain(REFUND_RECEIPT_NO_PRINTER);
      const jobs = await receiptJobsOf(res.json().refund.id);
      expect(jobs.map((j) => j.status)).toEqual(['skipped']);
      const again = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId });
      expect(again.json().printing.notes).toContain(REFUND_RECEIPT_NO_PRINTER);
    } finally {
      await ctx.db.insert(stationDevice).values(held!);
    }
  });

  it('Print again makes one copy per press, named (copy), and the same press twice makes one', async () => {
    const saleId = await cashSale();
    const res = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId: newId() });
    const [original] = await receiptJobsOf(res.json().refund.id);
    // The till's box as the park's are: registered, so it takes commands.
    await ctx.db.update(box).set({ registeredAt: new Date() }).where(eq(box.id, original!.boxId));
    const key = `zz-s1209-${newId()}`;
    const press = () =>
      ctx.app.inject({
        method: 'POST',
        url: `/print-jobs/${original!.id}/reprint`,
        headers: { cookie: manager, 'idempotency-key': key },
        payload: { reason: 'Print refund receipt again' },
      });
    const one = await press();
    expect(one.statusCode, one.body).toBe(200);
    const two = await press();
    expect(two.statusCode, two.body).toBe(200);
    expect(two.json().printJob.id).toBe(one.json().printJob.id);
    const jobs = await receiptJobsOf(res.json().refund.id);
    expect(jobs).toHaveLength(2);
    expect(jobs[1]!.reprintOf).toBe(original!.id);
    const paper = await paperOf(jobs[1]!.id);
    expect(paper.data.title).toBe('REFUND (copy)');
    // History's sale read lists the refund's receipt and its copy beside the sale's paper.
    const detail = await ctx.app.inject({ method: 'GET', url: `/sales/${saleId}`, headers: { cookie: manager } });
    const listed = (detail.json().printJobs as Array<{ id: string; subjectType: string }>).filter((j) => j.subjectType === 'refund');
    expect(listed.map((j) => j.id).sort()).toEqual(jobs.map((j) => j.id).sort());
  });

  it('SCRUM-1208 — Print again at another till prints the copy at that till, and says so when it has no receipt printer', async () => {
    const saleId = await cashSale();
    const res = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId: newId() });
    expect(res.statusCode, res.body).toBe(200);
    const [original] = await receiptJobsOf(res.json().refund.id);
    expect(original!.stationId).toBe(tillId);
    const [counterTwo] = await ctx.db.select().from(station).where(eq(station.id, counterTwoId));
    await ctx.db.update(box).set({ registeredAt: new Date() }).where(eq(box.id, counterTwo!.boxId!));
    const [twoReceipt] = await ctx.db
      .select()
      .from(stationDevice)
      .where(and(eq(stationDevice.stationId, counterTwoId), eq(stationDevice.role, 'receipt')));
    expect(twoReceipt, 'the seed gives Till 2 a receipt printer').toBeTruthy();
    const atTwo = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
    await takeStation(ctx.app, atTwo, counterTwoId);
    const press = () =>
      ctx.app.inject({
        method: 'POST',
        url: `/print-jobs/${original!.id}/reprint`,
        headers: { cookie: atTwo, 'idempotency-key': newId() },
        payload: { reason: 'Print refund receipt again' },
      });

    const copy = await press();
    expect(copy.statusCode, copy.body).toBe(200);
    expect(copy.json().printJob).toMatchObject({
      stationId: counterTwoId,
      deviceId: twoReceipt!.deviceId,
      boxId: counterTwo!.boxId,
      status: 'queued',
      reprintOf: original!.id,
    });
    const [command] = await ctx.db.select().from(boxCommand).where(eq(boxCommand.id, copy.json().commandId));
    expect(command).toMatchObject({ boxId: counterTwo!.boxId, kind: 'test_print' });
    expect(command!.payload).toMatchObject({ printJobId: copy.json().printJob.id, stationId: counterTwoId, deviceId: twoReceipt!.deviceId });

    await ctx.db.delete(stationDevice).where(eq(stationDevice.id, twoReceipt!.id));
    try {
      const none = await press();
      expect(none.statusCode, none.body).toBe(200);
      expect(none.json().printJob).toMatchObject({ stationId: counterTwoId, status: 'skipped', errorCode: 'NO_DEVICE_FOR_ROLE' });
      expect(none.json().commandId).toBe('');
    } finally {
      await ctx.db.insert(stationDevice).values(twoReceipt!);
    }
  });

  it('SCRUM-1208 — a whole refund after a custom amount prints the one amount it gave back, and the paper adds up', async () => {
    const saleId = await cashSale();
    const [saleRow] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const custom = await refundOf(saleId, { mode: 'custom', amountSatang: 2_000, reason: 'Goodwill', actionId: newId() });
    expect(custom.statusCode, custom.body).toBe(200);
    const whole = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId: newId() });
    expect(whole.statusCode, whole.body).toBe(200);
    const left = saleRow!.grossSatang - 2_000;
    expect(whole.json().refund.amountSatang).toBe(left);
    const [job] = await receiptJobsOf(whole.json().refund.id);
    const paper = await paperOf(job!.id);
    expect(paper.data.lines).toEqual([{ qty: 1, name: 'Amount refunded', price: formatTHB(left) }]);
    expect(paper.data.total).toBe(formatTHB(left));
    expect(paper.data.tenders.slice(-3)).toEqual([
      { label: 'Sale paid', amount: formatTHB(saleRow!.grossSatang) },
      { label: 'Refunded so far', amount: formatTHB(saleRow!.grossSatang) },
      { label: 'Left on this sale', amount: formatTHB(0) },
    ]);
  });

  it('SCRUM-1208 — a party settlement whose deposit stays with the party says so, and counts only what the till took', async () => {
    const saleId = await cashSale();
    const [saleRow] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const deposit = 3_000;
    const atTill = saleRow!.grossSatang - deposit;
    const res = await refundOf(saleId, { mode: 'custom', amountSatang: atTill, reason: 'Party cancelled', actionId: newId() });
    expect(res.statusCode, res.body).toBe(200);
    const refundId = res.json().refund.id as string;
    // As a refund that closes a party settlement records it: the deposit paid in
    // the OTO App was part of the sale's gross and stays the party's.
    await ctx.db.update(refund).set({ retainedPartyDepositSatang: deposit }).where(eq(refund.id, refundId));
    await ctx.db.insert(partySettlement).values({
      id: newId(),
      operatorId,
      branchId: saleRow!.branchId,
      otoappEventId: newId(),
      saleId,
      kids: 0,
      adults: 0,
      socksGiven: 0,
      rateMode: 'weekday',
      partyDate: '2026-12-09',
      plan: {},
      depositSatang: deposit,
    });
    const [job] = await receiptJobsOf(refundId);
    const paper = await paperOf(job!.id);
    expect(paper.data.total).toBe(formatTHB(atTill));
    expect(paper.data.tenders.slice(-4)).toEqual([
      { label: 'Deposit kept by the party', amount: formatTHB(deposit) },
      { label: 'Sale paid', amount: formatTHB(atTill) },
      { label: 'Refunded so far', amount: formatTHB(atTill) },
      { label: 'Left on this sale', amount: formatTHB(0) },
    ]);
  });

  it('a void returns no money and prints no refund receipt', async () => {
    const saleId = newId();
    const rung = await ctx.app.inject({
      method: 'POST',
      url: '/sales',
      headers: { cookie: reception },
      payload: { id: saleId, stationId: tillId, channel: 'fnb', pickupCode: '92', items: [{ id: newId(), productId: productByCode.get('FB-JUICE')!, quantity: 1 }] },
    });
    expect(rung.statusCode, rung.body).toBe(200);
    const before = await ctx.db.select().from(printJob).where(eq(printJob.subjectId, saleId));
    const voided = await ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/void`, headers: { cookie: reception }, payload: { reason: 'Rang up by mistake' } });
    expect(voided.statusCode, voided.body).toBe(200);
    const after = await ctx.db.select().from(printJob).where(eq(printJob.subjectId, saleId));
    expect(after).toEqual(before);
    expect(await ctx.db.select().from(printJob).where(eq(printJob.subjectType, 'refund'))).not.toContainEqual(
      expect.objectContaining({ subjectId: saleId }),
    );
  });
});

describe('SCRUM-1209 — the paper’s words', () => {
  const base = {
    operatorName: 'ZZ TEST Operator',
    branchName: 'ZZ TEST Park',
    timezone: 'Asia/Bangkok',
    refundNumber: 'T1-R-000001',
    originalReceiptNumber: 'T1-000042',
    at: new Date('2026-12-09T12:30:00Z'),
    staffName: 'ZZ TEST Staff',
    lines: [{ label: 'Juice', quantity: 1, grossSatang: 10_700 }],
    amountSatang: 10_700,
    saleGrossSatang: 21_400,
    saleTaxBreakdown: null,
    reason: 'Spilt',
    note: null,
    paidSatang: 21_400,
    refundedSoFarSatang: 10_700,
    copy: false,
  };

  it('uses the sold VAT of the selected ticket part and apportions a clamped refund', () => {
    const lines = [{ label: 'Paid socks', quantity: 1, grossSatang: 10700, taxSatang: 700 }];
    expect(refundReceiptDocument({ ...base, lines, slices: [] }).data.vat).toBe(formatTHB(700));
    expect(refundReceiptDocument({ ...base, lines, amountSatang: 5350, slices: [] }).data.vat).toBe(formatTHB(350));
    expect(refundReceiptDocument({ ...base, lines: [{ ...lines[0]!, taxSatang: 0 }], slices: [] }).data.vat).toBeUndefined();
  });

  it('a QR refund the gateway completes later and a card void read as the till words them', () => {
    expect(refundSliceLabel({ method: 'qr', methodCode: 'promptpay', route: 'gateway_refund', status: 'pending', detail: null }))
      .toBe('Promptpay — refund sent to the payment gateway');
    expect(refundSliceLabel({ method: 'card', methodCode: null, route: 'terminal_void', status: 'pending', detail: null }))
      .toBe('Card — void sent to the terminal');
    expect(refundSliceLabel({ method: 'cash', methodCode: null, route: 'cash', status: 'done', detail: null })).toBe('Cash');
    expect(refundSliceLabel({ method: 'card', methodCode: null, route: 'cash', status: 'done', detail: 'The terminal cannot be reached for a void — handed back in cash' }))
      .toBe('Card — The terminal cannot be reached for a void — handed back in cash');
    const paper = refundReceiptDocument({
      ...base,
      slices: [{ method: 'qr', methodCode: 'promptpay', route: 'gateway_refund', status: 'pending', detail: null, amountSatang: 10_700 }],
    });
    expect(paper.data.tenders?.[0]).toEqual({ label: 'Promptpay — refund sent to the payment gateway', amount: formatTHB(10_700) });
  });

  it('the header, the time in the branch’s zone, the staff, the VAT part and a custom amount', () => {
    const paper = refundReceiptDocument({
      ...base,
      lines: [],
      slices: [{ method: 'cash', methodCode: null, route: 'cash', status: 'done', detail: null, amountSatang: 10_700 }],
    });
    expect(paper.data.taxInvoiceLines).toEqual(['ZZ TEST Operator · ZZ TEST Park', 'Refund no. T1-R-000001']);
    expect(paper.data.receiptNumber).toBe('Receipt T1-000042');
    expect(paper.data.dateTime).toBe('2026-12-09 19:30');
    expect(paper.data.staffName).toBe('ZZ TEST Staff');
    expect(paper.data.lines).toEqual([{ qty: 1, name: 'Amount refunded', price: formatTHB(10_700) }]);
    expect(paper.data.vat).toBeUndefined();
  });

  it('SCRUM-1208 — lines that do not add up to the TOTAL print as the one amount given back; a retain-only refund too', () => {
    const cash = { method: 'cash', methodCode: null, route: 'cash', status: 'done', detail: null } as const;
    const paper = refundReceiptDocument({
      ...base,
      lines: [
        { label: 'Hot dog', quantity: 1, grossSatang: 50_000 },
        { label: 'Juice', quantity: 1, grossSatang: 50_000 },
      ],
      amountSatang: 80_000,
      slices: [{ ...cash, amountSatang: 80_000 }],
    });
    expect(paper.data.lines).toEqual([{ qty: 1, name: 'Amount refunded', price: formatTHB(80_000) }]);
    expect(paper.data.total).toBe(formatTHB(80_000));

    const retainOnly = refundReceiptDocument({
      ...base,
      lines: [{ label: 'Party package', quantity: 1, grossSatang: 1_000_000 }],
      amountSatang: 0,
      slices: [],
      keptByPartySatang: 300_000,
    });
    expect(retainOnly.data.lines).toEqual([{ qty: 1, name: 'Amount refunded', price: formatTHB(0) }]);
    expect(retainOnly.data.tenders?.[0]).toEqual({ label: 'Deposit kept by the party', amount: formatTHB(300_000) });

    // Lines that do add up still print one by one.
    const agrees = refundReceiptDocument({ ...base, slices: [{ ...cash, amountSatang: 10_700 }] });
    expect(agrees.data.lines).toEqual([{ qty: 1, name: 'Juice', price: formatTHB(10_700) }]);
  });

  it('a sale whose receipt shows VAT included: the refund shows its part of it', () => {
    const paper = refundReceiptDocument({
      ...base,
      saleTaxBreakdown: {
        netSubtotal: 20_000, discountTotal: 0, serviceChargeTotal: 0, exclusiveTaxTotal: 0, inclusiveTaxTotal: 1_400,
        categories: [{ tax: 1_400, taxMode: 'inclusive', taxName: 'VAT', secondaryTax: 0, secondaryTaxMode: 'none' }],
      } as never,
      slices: [{ method: 'cash', methodCode: null, route: 'cash', status: 'done', detail: null, amountSatang: 10_700 }],
    });
    expect(paper.data.vat).toBe(formatTHB(700));
    expect(paper.data.taxInvoiceLines).toContain('VAT included');
  });
});

describe('SCRUM-1209 — a cash refund prints a second, signed copy for the drawer', () => {
  const drawerJobsOf = (refundId: string) =>
    ctx.db
      .select()
      .from(printJob)
      .where(and(eq(printJob.subjectType, 'refund_drawer'), eq(printJob.subjectId, refundId)))
      .orderBy(asc(printJob.queuedAt));

  it('two papers at the till that made it: the receipt as before, then the drawer copy, which differs only at its head and foot', async () => {
    const saleId = await cashSale();
    const res = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId: newId() });
    expect(res.statusCode, res.body).toBe(200);
    const refundId = res.json().refund.id as string;
    const [receiptJob] = await receiptJobsOf(refundId);
    const drawerJobs = await drawerJobsOf(refundId);
    expect(drawerJobs).toHaveLength(1);
    expect(drawerJobs[0]).toMatchObject({ kind: 'receipt', role: 'receipt', status: 'queued', stationId: tillId, deviceId: receiptPrinterId, reprintOf: null });
    // Right behind the customer's receipt, on the same printer, through the box's one print command.
    expect(drawerJobs[0]!.queuedAt.getTime()).toBeGreaterThan(receiptJob!.queuedAt.getTime());
    const commands = await ctx.db.select().from(boxCommand).where(eq(boxCommand.boxId, drawerJobs[0]!.boxId));
    const command = commands.find((c) => (c.payload as { printJobId?: string }).printJobId === drawerJobs[0]!.id);
    expect(command?.payload).toMatchObject({ kind: 'receipt', document: 'platform', subjectType: 'refund_drawer' });
    expect(command?.payload).not.toHaveProperty('saleId');

    const customer = await paperOf(receiptJob!.id);
    const drawer = await paperOf(drawerJobs[0]!.id);
    expect(customer.data.title).toBe('REFUND');
    expect(customer.data.orderNote).toBe('Reason: Guest left');
    expect(drawer.kind).toBe('receipt');
    expect(drawer.data.title).toBe('REFUND — DRAWER COPY');
    const foot = String(drawer.data.orderNote).split('\n');
    expect(foot[0]).toBe('Reason: Guest left');
    expect(foot).toEqual(expect.arrayContaining(['Guest signature:', 'Staff name:', 'Staff signature:', `Date and time: ${customer.data.dateTime}`]));
    // Nothing else differs.
    const { title: _t1, orderNote: _n1, ...customerRest } = customer.data;
    const { title: _t2, orderNote: _n2, ...drawerRest } = drawer.data;
    expect(drawerRest).toEqual(customerRest);

    const [row] = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'sale.refund'), eq(auditLog.entityId, saleId)));
    expect((row!.after as Record<string, unknown>).drawerCopyPrintJobId).toBe(drawerJobs[0]!.id);
  });

  it('once: the same press again prints no third paper', async () => {
    const saleId = await cashSale();
    const actionId = newId();
    const first = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId });
    expect(first.statusCode, first.body).toBe(200);
    const again = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId });
    expect(again.json().replay).toBe(true);
    expect(await receiptJobsOf(first.json().refund.id)).toHaveLength(1);
    expect(await drawerJobsOf(first.json().refund.id)).toHaveLength(1);
  });

  it('Print again offers each paper on its own, and each copy says so in its title', async () => {
    const saleId = await cashSale();
    const res = await refundOf(saleId, { mode: 'whole', reason: 'Guest left', actionId: newId() });
    const refundId = res.json().refund.id as string;
    const [receiptJob] = await receiptJobsOf(refundId);
    const [drawerJob] = await drawerJobsOf(refundId);
    await ctx.db.update(box).set({ registeredAt: new Date() }).where(eq(box.id, drawerJob!.boxId));
    const press = (jobId: string) =>
      ctx.app.inject({
        method: 'POST',
        url: `/print-jobs/${jobId}/reprint`,
        headers: { cookie: manager, 'idempotency-key': `zz-s1209-drawer-${newId()}` },
        payload: { reason: 'Print drawer copy again' },
      });
    const drawerCopy = await press(drawerJob!.id);
    expect(drawerCopy.statusCode, drawerCopy.body).toBe(200);
    expect(await receiptJobsOf(refundId)).toHaveLength(1);
    const drawers = await drawerJobsOf(refundId);
    expect(drawers).toHaveLength(2);
    expect(drawers[1]!.reprintOf).toBe(drawerJob!.id);
    expect((await paperOf(drawers[1]!.id)).data.title).toBe('REFUND — DRAWER COPY (copy)');
    const receiptCopy = await press(receiptJob!.id);
    expect(receiptCopy.statusCode, receiptCopy.body).toBe(200);
    const receipts = await receiptJobsOf(refundId);
    expect((await paperOf(receipts[1]!.id)).data.title).toBe('REFUND (copy)');
    // The sale read lists both papers and their copies.
    const detail = await ctx.app.inject({ method: 'GET', url: `/sales/${saleId}`, headers: { cookie: manager } });
    const listed = (detail.json().printJobs as Array<{ subjectType: string }>).map((j) => j.subjectType);
    expect(listed.filter((t) => t === 'refund')).toHaveLength(2);
    expect(listed.filter((t) => t === 'refund_drawer')).toHaveLength(2);
  });

  it('only money handed back in cash makes a drawer copy: a card void, a gateway refund and a wallet do not', () => {
    expect(refundGivesCash([{ route: 'cash', amountSatang: 10_700 }])).toBe(true);
    expect(refundGivesCash([{ route: 'terminal_void', amountSatang: 10_700 }])).toBe(false);
    expect(refundGivesCash([{ route: 'gateway_refund', amountSatang: 10_700 }])).toBe(false);
    expect(refundGivesCash([{ route: 'wallet', amountSatang: 10_700 }])).toBe(false);
    expect(refundGivesCash([{ route: 'manual', amountSatang: 10_700 }])).toBe(false);
    // A wallet tender that could not take it all back hands the rest over in cash.
    expect(refundGivesCash([{ route: 'wallet', amountSatang: 5_000 }, { route: 'cash', amountSatang: 5_700 }])).toBe(true);
    expect(refundGivesCash([{ route: 'cash', amountSatang: 0 }])).toBe(false);
    expect(refundGivesCash([])).toBe(false);
  });

  it('the drawer copy in words: the same refund, DRAWER COPY at its head, the lines to sign and its time at its foot', () => {
    const input = {
      operatorName: 'ZZ TEST Operator',
      branchName: 'ZZ TEST Park',
      timezone: 'Asia/Bangkok',
      refundNumber: 'T1-R-000001',
      originalReceiptNumber: 'T1-000042',
      at: new Date('2026-12-09T12:30:00Z'),
      staffName: 'ZZ TEST Staff',
      lines: [{ label: 'Juice', quantity: 1, grossSatang: 10_700 }],
      amountSatang: 10_700,
      saleGrossSatang: 21_400,
      saleTaxBreakdown: null,
      slices: [{ method: 'cash', methodCode: null, route: 'cash', status: 'done', detail: null, amountSatang: 10_700 }] as const,
      reason: 'Spilt',
      note: 'Second cup',
      paidSatang: 21_400,
      refundedSoFarSatang: 10_700,
      copy: false,
    };
    const customer = refundReceiptDocument(input);
    const drawer = refundReceiptDocument({ ...input, drawerCopy: true });
    expect(drawer.data.title).toBe('REFUND — DRAWER COPY');
    expect(refundReceiptDocument({ ...input, drawerCopy: true, copy: true }).data.title).toBe('REFUND — DRAWER COPY (copy)');
    expect(drawer.data.orderNote).toBe(
      ['Reason: Spilt — Second cup', '', 'Guest signature:', '', '______________________', '', 'Staff name:', '', '______________________', '', 'Staff signature:', '', '______________________', '', 'Date and time: 2026-12-09 19:30'].join('\n'),
    );
    expect({ ...drawer.data, title: customer.data.title, orderNote: customer.data.orderNote }).toEqual(customer.data);
    expect(customer.data.orderNote).toBe('Reason: Spilt — Second cup');
  });
});
