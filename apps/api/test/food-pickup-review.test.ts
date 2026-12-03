import { afterAll, beforeAll, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { account, box, device, foodPickup, station, stationDevice } from '@oto/db';
import { newId } from '@oto/shared';
import { claimFoodNumber } from '../src/services/food-pickup';
import { CENTRAL_BRANCH_CODE, CHALONG_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext, teardownAll, type TestContext } from './helpers';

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
