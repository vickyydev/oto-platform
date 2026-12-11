import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, branch, modifierGroup, modifierOption, product, productModifierGroup, saleLine, station } from '@oto/db';
import { newId } from '@oto/shared';
import { createTestContext, RECEPTION, signInAs, teardownAll, type TestContext } from './helpers';

const pad = newId(), rice = newId(), wings = newId(), unrelated = newId();
const old = newId(), current = newId(), mild = newId(), newMild = newId();
const hot = newId(), newHot = newId(), withdrawn = newId();
let ctx: TestContext, cookie: string, stationId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  cookie = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [park] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  const { id: branchId, operatorId } = park!;
  const [till] = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.kind, 'till')));
  stationId = till!.id;
  await ctx.db.insert(product).values([
    { id: pad, name: 'ZZ TEST Pad Thai', priceSatang: 28000 }, { id: rice, name: 'ZZ TEST Fried rice', priceSatang: 24000 },
    { id: wings, name: 'ZZ TEST Wings', priceSatang: 18000 }, { id: unrelated, name: 'ZZ TEST Other dish', priceSatang: 14000 },
  ].map(item => ({ ...item, operatorId, branchId })));
  await ctx.db.insert(modifierGroup).values([
    { id: old, name: 'ZZ TEST Shared spice', operatorId, required: true },
    { id: current, name: 'ZZ TEST Optional spice', operatorId, required: false },
  ]);
  await ctx.db.insert(modifierOption).values([
    { id: mild, modifierGroupId: old, name: 'Mild', priceSatang: 0 },
    { id: newMild, modifierGroupId: current, name: 'Mild', priceSatang: 0 },
    { id: hot, modifierGroupId: old, name: 'Hot', priceSatang: 0, priceWeekendSatang: 0 },
    { id: newHot, modifierGroupId: current, name: 'Hot', priceSatang: 0, priceWeekendSatang: 2000 },
    { id: withdrawn, modifierGroupId: old, name: 'Withdrawn', priceSatang: 0 },
  ].map(option => ({ ...option, operatorId })));
  await ctx.db.insert(productModifierGroup).values([
    { productId: pad, modifierGroupId: current }, { productId: wings, modifierGroupId: old },
    { productId: unrelated, modifierGroupId: current },
  ].map(link => ({ ...link, operatorId })));
  const requestId = newId();
  await ctx.db.insert(auditLog).values([
    { id: newId(), operatorId, branchId, requestId, action: 'modifier_group.create', entityType: 'modifier_group', entityId: current, after: { optionsFrom: old } },
    { id: newId(), operatorId, branchId, requestId, action: 'menu_item.update', entityType: 'product', entityId: pad, before: { linked: [old] }, after: { linked: [current] } },
    { id: newId(), operatorId, branchId, requestId: newId(), action: 'menu_item.update', entityType: 'product', entityId: unrelated, before: { linked: [old] }, after: { linked: [current] } },
  ]);
}, 180_000);
afterAll(async () => { await ctx?.close(); await teardownAll(); });

const choice = (groupId: string, ...optionIds: string[]) => ({ groupId, optionIds });
const line = (productId: string, ...modifiers: ReturnType<typeof choice>[]) => ({ id: newId(), productId, quantity: 1, modifiers });
const quote = (...items: ReturnType<typeof line>[]) => ctx.app.inject({ method: 'POST', url: '/sales/quote', headers: { cookie }, payload: { stationId, items } });

describe('a spice question made optional while a till had the order open', () => {
  it('prices the old and fresh orders identically and stores the current Mild option on the sale', async () => {
    const items = [line(rice), line(pad, choice(old, mild))];
    const stale = await quote(...items);
    const fresh = await quote(line(rice), line(pad, choice(current, newMild)));
    expect(stale.statusCode, stale.body).toBe(200);
    expect(fresh.statusCode, fresh.body).toBe(200);
    expect(Object.values(stale.json().quote.lineTotals)).toEqual(Object.values(fresh.json().quote.lineTotals));
    const committed = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie }, payload: { id: newId(), stationId, items } });
    expect(committed.statusCode, committed.body).toBe(200);
    expect(committed.json().sale.totals.grossSatang).toBe(52000);
    const [sold] = await ctx.db.select().from(saleLine).where(and(eq(saleLine.saleId, committed.json().sale.id), eq(saleLine.productId, pad)));
    expect(sold?.payload).toMatchObject({ modifiers: [{ groupId: current, optionId: newMild, optionName: 'Mild', unitSatang: 0 }] });
  });
  it('accepts plain Pad Thai and still asks for spice on wings', async () => {
    expect((await quote(line(pad))).statusCode).toBe(200);
    expect((await quote(line(wings))).statusCode).toBe(400);
    expect((await quote(line(wings, choice(old, mild)))).statusCode).toBe(200);
  });
  it('refuses an unrelated replacement, a withdrawn or repriced answer, and duplicate or mixed IDs', async () => {
    for (const item of [line(unrelated, choice(old, mild)), line(pad, choice(old, withdrawn)), line(pad, choice(old, hot)),
      line(pad, choice(old, newMild)), line(pad, choice(old, mild, mild)), line(pad, choice(old, mild), choice(current, newMild))]) {
      expect((await quote(item)).statusCode).toBe(400);
    }
  });
});
