import { afterAll, beforeAll, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { account, foodPickup, station } from '@oto/db';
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
