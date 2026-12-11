import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { band, bandEvent, paymentAttempt, prepSlipPrint, printJob, product, sale, saleLine, station, stockMovement, ticketPackage } from '@oto/db';
import { newId, type FnbTabRead } from '@oto/shared';
import { buildPrintDocument } from '../src/services/sale-printing';
import { BRANCH_MANAGER, CENTRAL_BRANCH_CODE, CHALONG_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext,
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
  ctx = await createTestContext();
  park = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  otherPark = await branchIdByCode(ctx.db, CHALONG_BRANCH_CODE);
  const counters = await ctx.db.select().from(station).where(eq(station.branchId, park));
  barTill = counters.find(row => row.codePrefix === 'T1')!;
  secondTill = counters.find(row => row.codePrefix === 'T2')!;
  firstCashier = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  secondCashier = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  await takeStation(ctx.app, firstCashier, barTill.id);
  await takeStation(ctx.app, secondCashier, secondTill.id);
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
});
