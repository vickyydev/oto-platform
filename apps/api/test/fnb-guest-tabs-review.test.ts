import { randomBytes } from 'node:crypto';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { band, bandEvent, paymentAttempt, prepSlipPrint, printJob, product, sale, saleLine, station, stationDevice, stockMovement, ticketPackage } from '@oto/db';
import { mintVoucherQr, newId, type FnbTabRead } from '@oto/shared';
import { createWalletWithGrant } from '../src/services/wallet';
import { prepareTabSettlement } from '../src/services/fnb-tab-settlement';
import { finaliseSale } from '../src/services/sale';
import { buildPrintDocument } from '../src/services/sale-printing';
import { ADMIN, BRANCH_MANAGER, CENTRAL_BRANCH_CODE, CHALONG_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext,
  signInAs, takeStation, teardownAll, type TestContext } from './helpers';

let ctx: TestContext;
let park: string;
let otherPark: string;
let bar: string;
let kitchen: string;
let barTill: typeof station.$inferSelect;
let secondTill: typeof station.$inferSelect;
let firstCashier: string;
let secondCashier: string;
const base = () => `/branches/${park}/fnb-tabs`;

function post(cookie: string, url: string, payload: Record<string, unknown> = {}, key = newId()) {
  return ctx.app.inject({ method: 'POST', url, headers: { cookie, 'idempotency-key': key }, payload });
}

async function read(id: string) {
  const response = await ctx.app.inject({ method: 'GET', url: base() + '/' + id, headers: { cookie: firstCashier } });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<FnbTabRead>();
}

async function draft(cookie: string, counter: string, productId: string) {
  const id = newId();
  const response = await post(cookie, '/sales', { id, stationId: counter, channel: 'fnb',
    items: [{ id: newId(), productId, quantity: 1, note: 'ZZ TEST' }] });
  expect(response.statusCode, response.body).toBe(200);
  return id;
}

async function add(cookie: string, tabId: string, saleId: string, create: boolean) {
  const response = await post(cookie, base() + '/orders', { saleId, tabId, create });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<FnbTabRead>();
}

beforeAll(async () => {
  ctx = await createTestContext({ env: { PGW_PROVIDER: 'simulator', PGW_MERCHANT_ID: 'ZZTEST',
    PGW_SECRET_KEY: randomBytes(32).toString('hex'), PGW_WEBHOOK_SECRET: randomBytes(32).toString('hex') } });
  park = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  otherPark = await branchIdByCode(ctx.db, CHALONG_BRANCH_CODE);
  const counters = await ctx.db.select().from(station).where(eq(station.branchId, park));
  barTill = counters.find(row => row.codePrefix === 'T1')!;
  secondTill = counters.find(row => row.codePrefix === 'T2')!;
  firstCashier = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  secondCashier = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  await takeStation(ctx.app, firstCashier, barTill.id);
  await takeStation(ctx.app, secondCashier, secondTill.id);
  // Each simulated counter sends prep through its own receipt device. No hardware is connected.
  for (const [counter, role] of [[barTill, 'bar'], [secondTill, 'kitchen']] as const) {
    const [receipt] = await ctx.db.select().from(stationDevice).where(and(eq(stationDevice.stationId, counter.id), eq(stationDevice.role, 'receipt')));
    await ctx.db.insert(stationDevice).values({ id: newId(), stationId: counter.id, role, deviceId: receipt!.deviceId }).onConflictDoNothing();
  }
  // Use the already tracked unit for the croissant, so the test can detect a second stock take.
  const fixture = async (code: string, name: string, priceSatang: number, prepStationOverride: 'bar' | 'kitchen') => {
    const [row] = await ctx.db.update(product).set({ name, priceSatang, prepStationOverride })
      .where(and(eq(product.code, code), eq(product.operatorId, barTill.operatorId))).returning({ id: product.id });
    return row!.id;
  };
  bar = await fixture('FB-WATER', 'ZZ TEST Croissant', 12000, 'bar');
  kitchen = await fixture('FB-HOTDOG', 'ZZ TEST Waffle · Kids', 8000, 'kitchen');
});
afterAll(async () => { await ctx?.close(); await teardownAll(); });

describe('an F&B tab is collected once', () => {
  it('starts disabled and leaves the same order available for a normal payment', async () => {
    const id = await draft(firstCashier, barTill.id, bar);
    const refused = await post(firstCashier, base() + '/orders', { saleId: id, tabId: newId(), create: true });
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.json().error.code).toBe('FNB_TABS_DISABLED');
    const paid = await post(firstCashier, '/sales/' + id + '/finalise', { method: 'cash', pickupCode: '34' });
    expect(paid.statusCode, paid.body).toBe(200);
    expect(paid.json().sale.status).toBe('finalised');
    const enabled = await ctx.app.inject({ method: 'PUT', url: base() + '/settings',
      headers: { cookie: secondCashier, 'idempotency-key': newId() }, payload: { enabled: true } });
    expect(enabled.statusCode, enabled.body).toBe(200);
  });

  it('sends two walk-in rounds to their own stations, survives replay and issues one itemised paid receipt', async () => {
    const tabId = newId();
    const croissant = await draft(firstCashier, barTill.id, bar);
    const waffle = await draft(secondCashier, secondTill.id, kitchen);
    const opened = await add(firstCashier, tabId, croissant, true);
    expect(opened.tab).toMatchObject({ state: 'open', label: null, orderCount: 1, balanceSatang: 12000 });
    expect(opened.orders[0]!.slips.map(s => s.kind)).toEqual(['bar_ticket']);
    // Another request key models recovery of the same persisted order after a lost first reply.
    expect((await add(firstCashier, tabId, croissant, true)).orders).toHaveLength(1);
    const updated = await add(secondCashier, tabId, waffle, false);
    expect(updated.tab).toMatchObject({ orderCount: 2, balanceSatang: 20000 });
    expect(updated.orders.map(o => [o.number, o.station])).toEqual([[1, barTill.name], [2, secondTill.name]]);
    expect(updated.orders[1]!.slips.map(s => s.kind)).toEqual(['kitchen_ticket']);
    const slips = await ctx.db.select().from(prepSlipPrint).where(inArray(prepSlipPrint.saleId, [croissant, waffle]));
    expect(slips).toHaveLength(2);
    expect(slips.every(s => s.printJobId)).toBe(true);
    expect(JSON.stringify(slips.find(s => s.saleId === waffle)!.document)).toContain('Kids');
    const ready = await post(secondCashier, '/sales/' + waffle + '/food-pickup/collect');
    expect(ready.statusCode, ready.body).toBe(200);
    expect(ready.json().collectedAt).toBeTruthy();
    expect(await ctx.db.select().from(paymentAttempt).where(inArray(paymentAttempt.saleId, [croissant, waffle]))).toHaveLength(0);
    expect((await post(firstCashier, '/sales/' + croissant + '/finalise', { method: 'cash' })).statusCode).toBe(409);
    const outdated = await post(firstCashier, base() + '/' + tabId + '/settlement', { expectedTotalSatang: 12000 });
    expect(outdated.json().error.code).toBe('FNB_TAB_BALANCE_CHANGED');
    const collect = () => post(firstCashier, base() + '/' + tabId + '/settlement', { expectedTotalSatang: 20000 });
    const [one, replay] = await Promise.all([collect(), collect()]);
    expect(one.statusCode, one.body).toBe(200);
    expect(replay.json()).toEqual(one.json());
    const billId = one.json<{ saleId: string }>().saleId;
    const busy = await post(secondCashier, base() + '/' + tabId + '/settlement', { expectedTotalSatang: 20000 });
    expect(busy.json().error.code).toBe('FNB_TAB_COLLECTION_BUSY');
    const release = await post(secondCashier, base() + '/' + tabId + '/release-collection');
    expect(release.json().error.code).toBe('FNB_TAB_COLLECTION_BUSY');
    const posted = await post(firstCashier, '/sales/' + billId + '/finalise', { method: 'cash' });
    expect(posted.statusCode, posted.body).toBe(200);
    expect((await read(tabId)).tab).toMatchObject({ state: 'settled', balanceSatang: 0, totalSatang: 20000, receipt: posted.json().sale.receiptNumber });
    const charged = await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, billId));
    expect(charged.map(a => [a.amountSatang, a.status])).toEqual([[20000, 'approved']]);
    const jobs = await ctx.db.select().from(printJob).where(eq(printJob.subjectId, billId));
    expect(jobs.map(j => j.kind)).toEqual(['receipt']);
    const document = await buildPrintDocument(ctx.db, { boxId: barTill.boxId!, operatorId: barTill.operatorId }, jobs[0]!.id);
    expect(JSON.stringify(document.job.data)).toContain('Order 1');
    expect(JSON.stringify(document.job.data)).toContain('Order 2');
    const moves = await ctx.db.select().from(stockMovement).where(inArray(stockMovement.saleId, [croissant, billId]));
    expect(moves.map(m => [m.saleId, m.quantity])).toEqual([[croissant, -1]]);
    const originals = await ctx.db.select().from(saleLine).where(inArray(saleLine.saleId, [croissant, waffle]));
    const copies = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, billId));
    expect(copies.map(l => l.fnbTabSourceLineId).sort()).toEqual(originals.map(l => l.id).sort());
    const lookup = await ctx.app.inject({ method: 'GET', url: base() + '?saleId=' + waffle, headers: { cookie: secondCashier } });
    expect(lookup.json().tabs[0].receipt).toBe(posted.json().sale.receiptNumber);
    const totalTax = originals.reduce((total, l) => total + l.taxSatang, 0);
    const [bill] = await ctx.db.select().from(sale).where(eq(sale.id, billId));
    expect(bill!.taxInclusiveSatang).toBe(totalTax);
    const refunded = await post(secondCashier, '/sales/' + billId + '/refunds', { mode: 'whole', reason: 'ZZ TEST return', actionId: newId() });
    expect(refunded.statusCode, refunded.body).toBe(200);
    const returned = await ctx.db.select().from(stockMovement).where(eq(stockMovement.saleId, billId));
    expect(returned.map(m => [m.kind, m.quantity])).toEqual([['refund', 1]]);
    const changes = await ctx.db.select({ id: prepSlipPrint.saleId, role: prepSlipPrint.station, counter: printJob.stationId })
      .from(prepSlipPrint).innerJoin(printJob, eq(printJob.id, prepSlipPrint.printJobId))
      .where(and(inArray(prepSlipPrint.saleId, [croissant, waffle]), eq(prepSlipPrint.variant, 'void'), isNotNull(prepSlipPrint.tabRefundId)));
    expect(changes).toHaveLength(2);
    expect(changes).toEqual(expect.arrayContaining([{ id: croissant, role: 'bar', counter: barTill.id }, { id: waffle, role: 'kitchen', counter: secondTill.id }]));
    expect((await read(tabId)).tab.balanceSatang).toBe(0);
  });

  it('finds the family from either band and flags departure only after both adults scan out', async () => {
    const [pkg] = await ctx.db.select().from(ticketPackage).where(and(eq(ticketPackage.branchId, park), eq(ticketPackage.name, '2 Hours Play')));
    const admission = newId();
    const ticket = await post(firstCashier, '/sales', { id: admission, stationId: barTill.id,
      lines: [{ id: newId(), packageId: pkg!.id, kids: 1, adults: 2 }] });
    expect(ticket.statusCode, ticket.body).toBe(200);
    const paid = await post(firstCashier, '/sales/' + admission + '/finalise', { method: 'cash' });
    expect(paid.statusCode).toBe(200);
    const family = await ctx.db.select().from(band).where(eq(band.saleId, admission));
    const adults = family.filter(b => b.kind === 'adult' && b.gateAccess);
    expect(adults.length).toBe(2);
    const tabId = newId();
    const saleId = await draft(firstCashier, barTill.id, bar);
    const first = await post(firstCashier, base() + '/orders', { saleId, tabId, create: true, band: family.find(b => b.kind === 'kid')!.code });
    expect(first.statusCode).toBe(200);
    const seen = await post(secondCashier, base() + '/lookup', { band: adults[1]!.code });
    expect(seen.json().tabs.map((t: { id: string }) => t.id)).toContain(tabId);
    const ask = () => read(tabId);
    const pass = async (bandId: string, kind: 'entry' | 'exit', when: number, trusted = true) => {
      await ctx.db.insert(bandEvent).values({ id: newId(), bandId, kind, stationId: barTill.id, boxId: barTill.boxId,
        createdAt: new Date(when), detail: { direction: kind, clockTrusted: trusted } });
    };
    const stamp = Date.now() + 10;
    await pass(adults[0]!.id, 'entry', stamp);
    await pass(adults[1]!.id, 'entry', stamp);
    await pass(adults[0]!.id, 'exit', stamp + 1);
    await pass(adults[1]!.id, 'exit', stamp + 2, false);
    expect((await ask()).tab.leftAt).toBeNull();
    await pass(adults[1]!.id, 'exit', stamp + 3);
    expect((await ask()).tab).toMatchObject({ departureSource: 'exit_gate', leftAt: new Date(stamp + 3).toISOString(), balanceSatang: 12000 });
    await pass(adults[0]!.id, 'entry', stamp + 4);
    expect((await ask()).tab.leftAt).toBeNull();
  });

  it('keeps an unknown or already-collected payment on its original bill until resolved', async () => {
    const saleId = await draft(firstCashier, barTill.id, kitchen);
    const partial = await post(firstCashier, '/sales/' + saleId + '/finalise', { method: 'cash', amountSatang: 1000, pickupCode: '77' });
    expect(partial.statusCode, partial.body).toBe(200);
    const [attempt] = await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, saleId));
    const tabId = newId();
    for (const status of ['approved', 'unknown', 'awaiting_settlement'] as const) {
      await ctx.db.update(paymentAttempt).set({ status }).where(eq(paymentAttempt.id, attempt!.id));
      const blocked = await post(firstCashier, base() + '/orders', { tabId, saleId, create: true });
      expect(blocked.statusCode, blocked.body).toBe(409);
      expect(blocked.json().error.code).toBe('FNB_TAB_PAYMENT_STARTED');
    }
    await ctx.db.update(paymentAttempt).set({ status: 'declined', paidAt: null }).where(eq(paymentAttempt.id, attempt!.id));
    const accepted = await add(firstCashier, tabId, saleId, true);
    expect(accepted.tab.balanceSatang).toBe(8000);
  });

  it('serialises simultaneous orders from two counters and resumes the same partial collection after a restart', async () => {
    const tabId = newId();
    await add(firstCashier, tabId, await draft(firstCashier, barTill.id, bar), true);
    const one = await draft(firstCashier, barTill.id, kitchen);
    const two = await draft(secondCashier, secondTill.id, kitchen);
    await Promise.all([add(firstCashier, tabId, one, false), add(secondCashier, tabId, two, false)]);
    const detail = await read(tabId);
    expect(detail.orders.map(o => o.number)).toEqual([1, 2, 3]);
    expect(detail.tab.totalSatang).toBe(28000);
    const settle = () => post(secondCashier, base() + '/' + tabId + '/settlement', { expectedTotalSatang: 28000 });
    const bill = (await settle()).json().saleId;
    const part = await post(secondCashier, '/sales/' + bill + '/finalise', { method: 'cash', amountSatang: 8000 });
    expect(part.statusCode, part.body).toBe(200);
    expect((await read(tabId)).tab.balanceSatang).toBe(20000);
    expect((await post(secondCashier, base() + '/' + tabId + '/release-collection')).json().error.code).toBe('FNB_TAB_PAYMENT_STARTED');
    expect((await settle()).json().saleId).toBe(bill);
    expect((await post(secondCashier, '/sales/' + bill + '/finalise', { method: 'cash', amountSatang: 20000 })).statusCode).toBe(200);
    expect((await read(tabId)).tab.state).toBe('settled');
  });

  it('keeps a recorded unpaid departure visible at day close and requires a manager to write it off', async () => {
    const id = newId();
    await add(firstCashier, id, await draft(firstCashier, barTill.id, kitchen), true);
    const left = await post(firstCashier, base() + '/' + id + '/left-unpaid');
    expect(left.statusCode, left.body).toBe(200);
    expect(left.json().tab.leftAt).toBeTruthy();
    const list = await ctx.app.inject({ method: 'GET', url: base(), headers: { cookie: secondCashier } });
    expect(list.json().tabs).toEqual(expect.arrayContaining([expect.objectContaining({ id, balanceSatang: 8000, leftAt: left.json().tab.leftAt })]));
    const url = base() + '/' + id + '/write-off';
    expect((await post(firstCashier, url, { reason: 'ZZ TEST manager review' })).statusCode).toBe(403);
    const result = await post(secondCashier, url, { reason: 'ZZ TEST manager review' });
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().tab).toMatchObject({ state: 'written_off', balanceSatang: 0, receipt: null });
    const away = await ctx.app.inject({ method: 'GET', url: '/branches/' + otherPark + '/fnb-tabs/' + id, headers: { cookie: firstCashier } });
    expect([403, 404]).toContain(away.statusCode);
  });

  it.each(['prepared', 'returned'] as const)('records a manager cancellation with %s stock, once', async stock => {
    const tabId = newId();
    const orderId = await draft(firstCashier, barTill.id, bar);
    await add(firstCashier, tabId, orderId, true);
    const url = base() + '/' + tabId + '/orders/' + orderId + '/cancel';
    const reason = { reason: 'ZZ TEST correction', stock };
    const revoked = await post(secondCashier, url, reason);
    expect(revoked.statusCode, revoked.body).toBe(200);
    expect(revoked.json().tab).toMatchObject({ state: 'cancelled', balanceSatang: 0 });
    expect((await post(secondCashier, url, reason)).statusCode).toBe(200);
    const slips = await ctx.db.select().from(prepSlipPrint).where(eq(prepSlipPrint.saleId, orderId));
    expect(slips.map(s => s.variant).sort()).toEqual(['order', 'void']);
    const moves = await ctx.db.select().from(stockMovement).where(eq(stockMovement.saleId, orderId));
    expect(moves.map(m => m.quantity).sort()).toEqual(stock === 'returned' ? [-1, 1] : [-1]);
  });

  it('recovers a missing bar printer and labels a later operator copy after a paper failure', async () => {
    const [assigned] = await ctx.db.select().from(stationDevice).where(and(eq(stationDevice.stationId, barTill.id), eq(stationDevice.role, 'bar')));
    await ctx.db.delete(stationDevice).where(eq(stationDevice.id, assigned!.id));
    const tabId = newId();
    const saleId = await draft(firstCashier, barTill.id, bar);
    let slip: FnbTabRead['orders'][number]['slips'][number];
    try {
      const order = await add(firstCashier, tabId, saleId, true);
      slip = order.orders[0]!.slips[0]!;
      expect(slip.status).toBe('no_printer');
    } finally {
      await ctx.db.insert(stationDevice).values(assigned!);
    }
    const url = base() + '/' + tabId + '/orders/' + saleId + '/slips/' + slip.id + '/reprint';
    expect((await post(secondCashier, url)).statusCode).toBe(200);
    const [original] = await ctx.db.select().from(printJob).where(and(eq(printJob.subjectId, slip.id), eq(printJob.status, 'queued')));
    await ctx.db.update(printJob).set({ status: 'failed', errorCode: 'PAPER_OUT', finishedAt: new Date() }).where(eq(printJob.id, original!.id));
    expect((await read(tabId)).orders[0]!.slips[0]!.status).toBe('failed');
    const key = newId();
    await post(secondCashier, url, {}, key);
    await post(secondCashier, url, {}, key);
    const copies = await ctx.db.select().from(printJob).where(eq(printJob.reprintOf, original!.id));
    expect(copies.map(j => j.role)).toEqual(['bar']);
    const printed = await buildPrintDocument(ctx.db, { operatorId: barTill.operatorId, boxId: barTill.boxId! }, copies[0]!.id);
    expect(printed.job.data).toMatchObject({ copy: true });
    expect((await read(tabId)).tab.balanceSatang).toBe(12000);
  });

  it('collects a combined card slip at the receiving till once', async () => {
    const tabId = newId();
    await add(firstCashier, tabId, await draft(firstCashier, barTill.id, bar), true);
    await add(secondCashier, tabId, await draft(secondCashier, secondTill.id, kitchen), false);
    const bill = (await post(secondCashier, base() + '/' + tabId + '/settlement', { expectedTotalSatang: 20000 })).json().saleId;
    const action = newId();
    const take = () => post(secondCashier, '/payments/manual', { saleId: bill, approvalCode: 'ZZ1234', reference: 'ZZTEST', actionId: action }, action);
    const taken = await take();
    expect(taken.statusCode, taken.body).toBe(200);
    expect((await take()).statusCode).toBe(200);
    const finish = await post(secondCashier, '/sales/' + bill + '/finalise');
    expect(finish.statusCode, finish.body).toBe(200);
    const attempts = await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, bill));
    expect(attempts.map(a => [a.method, a.amountSatang, a.stationId])).toEqual([['card', 20000, secondTill.id]]);
    expect((await read(tabId)).tab.state).toBe('settled');
  });

  it('collects two food orders for a guest tab with two wristbands in scan order', async () => {
    const tabId = newId();
    await add(firstCashier, tabId, await draft(firstCashier, barTill.id, bar), true);
    await add(secondCashier, tabId, await draft(secondCashier, secondTill.id, kitchen), false);
    const result = await post(secondCashier, base() + '/' + tabId + '/settlement', { expectedTotalSatang: 20000 });
    expect(result.statusCode, result.body).toBe(200);
    const wallets = [];
    for (const amount of [6500, 18000]) {
      const key = mintVoucherQr();
      await ctx.db.transaction(tx => createWalletWithGrant(tx, { operatorId: barTill.operatorId, accountId: null },
        { actionId: newId(), branchId: park, source: 'ticket_sale', amountSatang: amount, keys: [{ kind: 'voucher_qr', value: key }] }));
      wallets.push({ key, playCreditOnly: true });
    }
    const paid = await post(secondCashier, '/sales/' + result.json().saleId + '/finalise', { wallets, actionId: newId() });
    expect(paid.statusCode, paid.body).toBe(200);
    expect(paid.json().walletSpends.map((w: { amountSatang: number }) => w.amountSatang)).toEqual([6500, 13500]);
    expect((await read(tabId)).tab.state).toBe('settled');
  });

  it('keeps a declined QR collectible and a repeated simulated payment settles once', async () => {
    const tabId = newId();
    await add(firstCashier, tabId, await draft(firstCashier, barTill.id, bar), true);
    const bill = (await post(secondCashier, base() + '/' + tabId + '/settlement', { expectedTotalSatang: 12000 })).json().saleId;
    const admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
    await ctx.db.update(station).set({ paymentRouting: { card: 'manual', qr: 'gateway' } }).where(eq(station.id, secondTill.id));
    try {
      const start = () => post(secondCashier, '/payments/attempts', { saleId: bill, tender: 'qr', methodCode: 'promptpay', actionId: newId() });
      const declined = await start();
      expect(declined.statusCode, declined.body).toBe(200);
      const notify = (attemptId: string, event: string) => post(admin, '/webhooks/2c2p/simulator', { attemptId, event });
      expect((await notify(declined.json().attempt.id, 'decline')).statusCode).toBe(200);
      expect((await read(tabId)).tab.balanceSatang).toBe(12000);
      const pending = await start();
      expect(pending.statusCode).toBe(200);
      expect((await post(secondCashier, base() + '/' + tabId + '/release-collection')).json().error.code).toBe('FNB_TAB_PAYMENT_STARTED');
      expect((await notify(pending.json().attempt.id, 'paid')).statusCode).toBe(200);
      expect((await notify(pending.json().attempt.id, 'paid')).statusCode).toBe(200);
      expect((await read(tabId)).tab).toMatchObject({ state: 'settled', balanceSatang: 0 });
      const approved = await ctx.db.select().from(paymentAttempt).where(and(eq(paymentAttempt.saleId, bill), eq(paymentAttempt.status, 'approved')));
      expect(approved.map(a => a.amountSatang)).toEqual([12000]);
    } finally {
      await ctx.db.update(station).set({ paymentRouting: secondTill.paymentRouting }).where(eq(station.id, secondTill.id));
    }
  });

  it('keeps two walk-ins with the same name on separate tabs until staff choose a reference', async () => {
    const label = 'ZZ TEST Sam';
    const tabIds = [newId(), newId()];
    for (const tabId of tabIds) {
      const saleId = await draft(firstCashier, barTill.id, kitchen);
      const opened = await post(firstCashier, base() + '/orders', { tabId, saleId, create: true, label });
      expect(opened.statusCode, opened.body).toBe(200);
    }
    const match = await post(firstCashier, base() + '/lookup', { search: label });
    expect(match.json().tabs.map((row: { id: string }) => row.id).sort()).toEqual([...tabIds].sort());
    await add(firstCashier, tabIds[0]!, await draft(firstCashier, barTill.id, bar), false);
    expect((await read(tabIds[0]!)).tab.balanceSatang).toBe(20000);
    expect((await read(tabIds[1]!)).tab.balanceSatang).toBe(8000);
  });

  it('sends the takeaway instruction to the bar and keeps a No Serve round off the printers', async () => {
    const tabId = newId();
    for (const [index, noServe] of [false, true].entries()) {
      const saleId = newId();
      const result = await post(firstCashier, '/sales', { id: saleId, stationId: barTill.id, channel: 'fnb',
        pickupCode: String(81 + index), takeaway: true, noServe, items: [{ id: newId(), productId: bar, quantity: 1 }] });
      expect(result.statusCode, result.body).toBe(200);
      const saved = await add(firstCashier, tabId, saleId, index === 0);
      const slips = await ctx.db.select().from(prepSlipPrint).where(eq(prepSlipPrint.saleId, saleId));
      expect(slips.map(s => s.station)).toEqual(noServe ? [] : ['bar']);
      if (!noServe) expect(slips[0]!.document).toMatchObject({ takeaway: true });
      expect(saved.tab.balanceSatang).toBe(12000 * (index + 1));
    }
  });

  it('prints separate corrections for two orders sent to the same bar when their bill is refunded', async () => {
    const tabId = newId();
    const orders = [await draft(firstCashier, barTill.id, bar), await draft(firstCashier, barTill.id, bar)];
    await add(firstCashier, tabId, orders[0]!, true);
    await add(firstCashier, tabId, orders[1]!, false);
    const bill = (await post(secondCashier, base() + '/' + tabId + '/settlement', { expectedTotalSatang: 24000 })).json().saleId;
    expect((await post(secondCashier, '/sales/' + bill + '/finalise', { method: 'cash' })).statusCode).toBe(200);
    const actionId = newId();
    const refund = () => post(secondCashier, '/sales/' + bill + '/refunds', { mode: 'whole', reason: 'ZZ TEST two bar orders', actionId });
    expect((await refund()).statusCode).toBe(200);
    expect((await refund()).statusCode).toBe(200);
    const slips = await ctx.db.select().from(prepSlipPrint).where(and(inArray(prepSlipPrint.saleId, orders), isNotNull(prepSlipPrint.tabRefundId)));
    expect(slips.map(s => s.saleId).sort()).toEqual([...orders].sort());
    expect(slips.every(s => s.station === 'bar' && s.variant === 'void' && s.printJobId)).toBe(true);
    expect(new Set(slips.map(s => (s.document as { orderRef: string }).orderRef)).size).toBe(2);
  });

  it('collects a carried tab the next trading day and preserves the signed unpaid balance', async () => {
    const tabId = newId();
    const saleId = await draft(firstCashier, barTill.id, kitchen);
    const opened = await add(firstCashier, tabId, saleId, true);
    const left = await post(firstCashier, base() + '/' + tabId + '/left-unpaid');
    expect(left.statusCode).toBe(200);
    const [source] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const date = source!.businessDate;
    const root = '/branches/' + park + '/end-of-day';
    const close = await post(secondCashier, root + '/close', { date, stationId: secondTill.id, actuals: [], vouchers: { handedOut: 0, redeemed: 0 },
      countedSatang: 0, floatLeftSatang: 0, override: { reason: 'ZZ TEST simulated family departure review' } });
    expect(close.statusCode, close.body).toBe(200);
    const expected = { reference: opened.tab.reference, balanceSatang: 8000, departureSource: 'staff', leftAt: left.json().tab.leftAt };
    expect(close.json().fnbTabsAtClose).toContainEqual(expected);
    const nextDay = new Date(source!.occurredAt.getTime() + 24 * 60 * 60 * 1000);
    const me = await ctx.app.inject({ method: 'GET', url: '/me', headers: { cookie: secondCashier } });
    const actor = { operatorId: secondTill.operatorId, accountId: me.json().account.id, branchId: park, stationId: secondTill.id, requestId: newId() };
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(nextDay);
      const { saleId: billId } = await ctx.db.transaction(tx => prepareTabSettlement(tx, actor, tabId, 8000));
      await ctx.db.transaction(tx => finaliseSale(tx, actor, billId, { tender: { method: 'cash', amountSatang: 8000 } }));
      const [bill] = await ctx.db.select().from(sale).where(eq(sale.id, billId));
      expect(bill!.businessDate).toBe(new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10));
      expect(bill).toMatchObject({ stationId: secondTill.id, grossSatang: 8000, status: 'finalised' });
    } finally {
      vi.useRealTimers();
    }
    const signed = await ctx.app.inject({ method: 'GET', url: root + '?date=' + date, headers: { cookie: secondCashier } });
    expect(signed.json().fnbTabsAtClose).toContainEqual(expected);
    expect((await read(tabId)).tab.balanceSatang).toBe(0);
  });
});
