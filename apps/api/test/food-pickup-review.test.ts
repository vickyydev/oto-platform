import { afterAll, beforeAll, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { account, box, device, foodPickup, sale, station, stationDevice } from '@oto/db';
import { newId } from '@oto/shared';
import { bindFoodNumber, claimFoodNumber } from '../src/services/food-pickup';
import { CENTRAL_BRANCH_CODE, CHALONG_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

let ctx: TestContext;
let counters: (typeof station.$inferSelect)[];
let otherPark: typeof station.$inferSelect;
let staff: string;

beforeAll(async () => {
  ctx = await createTestContext();
  const central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  const chalong = await branchIdByCode(ctx.db, CHALONG_BRANCH_CODE);
  counters = await ctx.db.select().from(station).where(eq(station.branchId, central)).limit(2);
  const [secondParkCounter] = await ctx.db.select().from(station).where(eq(station.branchId, chalong)).limit(1);
  if (!secondParkCounter || counters.length !== 2) throw new Error('The test needs counters in both parks');
  otherPark = secondParkCounter;
  const [user] = await ctx.db.select({ id: account.id }).from(account).where(and(eq(account.phone, RECEPTION.phone), eq(account.operatorId, counters[0]!.operatorId)));
  staff = user!.id;
}, 300_000);
afterAll(async () => { await ctx?.close(); await teardownAll(); });

function reserve(counter: typeof station.$inferSelect, id: string, code: string, override = false) {
  return ctx.db.transaction(tx => claimFoodNumber(tx, { ...counter, boxId: null }, staff, { id, code }, override));
}

it('finds and collects the oldest paid food beyond 200 newer receipts, keeping duplicate numbers on their own receipts', async () => {
  const counter = counters[0]!;
  const start = new Date('2026-12-02T02:00:00Z').getTime();
  const samples = Array.from({ length: 205 }, (_, index) => ({
    id: newId(), operatorId: counter.operatorId, branchId: counter.branchId, stationId: counter.id, createdByAccountId: staff,
    businessDate: '2026-12-02', businessDayStart: '00:00', timezone: 'Asia/Bangkok', occurredAt: new Date(start + index * 10000),
    finalisedAt: new Date(start + index * 10000), status: 'finalised' as const, pricingMode: 'weekday' as const,
    pricingModeReason: 'Weekday pricing', customerTier: 'tourist', engineVersion: 'pickup-review', taxConfig: {}, taxBreakdown: {},
    receiptSeries: 'ZKQ', receiptSeq: index + 1, receiptNumber: 'ZKQ-' + String(index + 1).padStart(6, '0'),
  }));
  await ctx.db.insert(sale).values(samples);
  for (const sample of [samples[0]!, samples[204]!]) {
    await ctx.db.transaction(tx => bindFoodNumber(tx, { ...counter, boxId: null }, staff, sample.id, '638'));
  }
  const cookie = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const read = async (filters: string) => {
    const result = await ctx.app.inject({ method: 'GET', url: '/sales?branchId=' + counter.branchId + '&' + filters, headers: { cookie } });
    expect(result.statusCode).toBe(200);
    return result.json().sales as Array<{id: string; waitingPickupCode?: string}>;
  };
  expect((await read('limit=200&businessDate=2026-12-02')).some(row => row.id === samples[0]!.id)).toBe(false);
  expect((await read('waitingFoodPickup=true&pickupSearch=638')).map(row => row.id)).toEqual([samples[0]!.id, samples[204]!.id]);
  expect((await read('waitingFoodPickup=true&pickupSearch=zkq-000001'))[0]).toMatchObject({ id: samples[0]!.id, waitingPickupCode: '638' });
  expect((await read('waitingFoodPickup=true&pickupSearch=638&limit=1&offset=1'))[0]?.id).toBe(samples[204]!.id);
  const collected = await ctx.app.inject({ method: 'POST', url: '/sales/' + samples[0]!.id + '/food-pickup/collect', headers: { cookie }, payload: {} });
  expect(collected.statusCode).toBe(200);
  expect((await read('waitingFoodPickup=true&pickupSearch=638')).map(row => row.id)).toEqual([samples[204]!.id]);
});

it('two simultaneous counters get one reservation and one warning, and staff can choose another number or continue', async () => {
  const ids = [newId(), newId()];
  const results = await Promise.all(ids.map((id, index) => reserve(counters[index]!, id, '48')));
  expect(results.filter(r => r.reserved)).toHaveLength(1);
  const loser = results.findIndex(r => !r.reserved);
  expect(results[loser]?.other?.station).toBe(counters[1-loser]!.name);
  expect((await reserve(counters[loser]!, ids[loser]!, '49')).reserved).toBe(true);
  expect((await reserve(counters[loser]!, ids[loser]!, '48', true)).reserved).toBe(true);
  expect((await reserve(otherPark, newId(), '48')).reserved).toBe(true);
  const saved = await ctx.db.select().from(foodPickup).where(and(eq(foodPickup.branchId, counters[0]!.branchId), eq(foodPickup.code, '48')));
  expect(saved).toHaveLength(2);
});

it('a cashier can reuse their own draft and a stale unpaid reservation releases the number', async () => {
  const id = newId();
  expect((await reserve(counters[0]!, id, '35')).reserved).toBe(true);
  expect((await reserve(counters[0]!, id, '35')).reserved).toBe(true);
  await expect(reserve(counters[1]!, id, '35')).rejects.toMatchObject({ code: 'PICKUP_ALREADY_USED' });
  await ctx.db.update(foodPickup).set({ expiresAt: new Date(0) }).where(eq(foodPickup.id, id));
  expect((await reserve(counters[1]!, newId(), '35')).reserved).toBe(true);
});

it('matches two boxes routing to the same network kitchen while another printer can use the number', async () => {
  const { operatorId, branchId } = counters[0]!;
  async function tillAt(address: string) {
    const boxId = newId(), deviceId = newId(), stationId = newId();
    await ctx.db.insert(box).values({ id: boxId, operatorId, branchId, name: 'ZZ TEST kitchen box', slot: boxId });
    await ctx.db.insert(device).values({ id: deviceId, operatorId, branchId, boxId, kind: 'receipt_printer',
      label: 'ZZ TEST kitchen', transport: 'lan', address });
    const [till] = await ctx.db.insert(station).values({ id: stationId, operatorId, branchId, boxId,
      name: 'ZZ TEST kitchen till ' + stationId.slice(-8), codePrefix: stationId.slice(-8).toUpperCase(), kind: 'till' }).returning();
    await ctx.db.insert(stationDevice).values({ id: newId(), stationId, deviceId, role: 'kitchen' });
    return till!;
  }
  const a = await tillAt('pickup-kitchen.example.test');
  const b = await tillAt('PICKUP-KITCHEN.example.test:9100');
  const separate = await tillAt('pickup-kitchen.example.test:9200');
  const use = (till: typeof a) => ctx.db.transaction(tx => claimFoodNumber(tx, till, staff, { id: newId(), code: '62' }, false));
  expect((await use(a)).reserved).toBe(true);
  expect((await use(b)).reserved).toBe(false);
  expect((await use(separate)).reserved).toBe(true);
});

it('lets the same cashier retry after Back voided an unpaid sale, keeping live and paid orders protected', async () => {
  const till = { ...counters[0]!, boxId: null };
  const claim = newId();
  async function draft() {
    const id = newId();
    await ctx.db.insert(sale).values({ id, operatorId: till.operatorId, stationId: till.id, branchId: till.branchId,
      createdByAccountId: staff, businessDate: '2026-12-03', businessDayStart: '00:00', timezone: 'Asia/Bangkok',
      occurredAt: new Date(), pricingMode: 'weekday', pricingModeReason: 'Weekday pricing', customerTier: 'tourist',
      engineVersion: 'pickup-review', taxConfig: {}, taxBreakdown: {}, status: 'tendering' });
    return id;
  }
  const first = await draft();
  await reserve(till, claim, '71');
  const bind = (id: string) => ctx.db.transaction(tx => bindFoodNumber(tx, till, staff, id, '71', claim));
  await bind(first);
  await expect(reserve(till, claim, '71')).rejects.toMatchObject({ code: 'PICKUP_ALREADY_USED' });
  await ctx.db.update(sale).set({ status: 'voided', voidedAt: new Date(), voidedByAccountId: staff, voidReason: 'Cancelled at the till' }).where(eq(sale.id, first));
  await expect(reserve(counters[1]!, claim, '71')).rejects.toMatchObject({ code: 'PICKUP_ALREADY_USED' });
  expect((await reserve(till, claim, '71')).reserved).toBe(true);
  const next = await draft();
  await bind(next);
  await ctx.db.update(sale).set({ status: 'finalised', finalisedAt: new Date(), receiptSeries: 'ZKP', receiptSeq: 1, receiptNumber: 'ZKP-000001' }).where(eq(sale.id, next));
  await expect(reserve(till, claim, '72')).rejects.toMatchObject({ code: 'PICKUP_ALREADY_USED' });
  const [row] = await ctx.db.select().from(foodPickup).where(eq(foodPickup.id, claim));
  expect(row?.saleId).toBe(next);
});
