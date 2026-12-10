import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { branch, discountDefinition, sale, station, ticketPackage } from '@oto/db';
import { newId } from '@oto/shared';
import { ADMIN, createTestContext, signInAs, takeStation, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1205 — ONE DISCOUNT PER ORDER, AND NONE ON EAT & PLAY. The platform
 * refuses a sale, a quote and an Edit order addition that would carry two
 * discounts, in plain words and before anything is written; a discount that
 * would take money off an Eat & Play pass is refused, one aimed at the order's
 * other lines stands. Driven through the real routes.
 */

let ctx: TestContext;
let cookie: string;
let stationId: string;
let operatorId: string;
let twoHoursId: string;
let eatPlayId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  cookie = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  operatorId = hkt!.operatorId;
  const tills = await ctx.db.select().from(station).where(and(eq(station.branchId, hkt!.id), eq(station.kind, 'till')));
  stationId = (tills.find((s) => s.codePrefix === 'T1') ?? tills[0]!).id;
  const packages = await ctx.db.select().from(ticketPackage).where(eq(ticketPackage.branchId, hkt!.id));
  twoHoursId = packages.find((p) => p.name === '2 Hours Play')!.id;
  eatPlayId = packages.find((p) => p.name === 'Eat & Play Kids Pass')!.id;
  await ctx.db.insert(discountDefinition).values({
    id: newId(), operatorId, code: 'ZZONE10', label: 'ZZ TEST 10% off', kind: 'percent', valueBp: 1000,
  } as typeof discountDefinition.$inferInsert);
  await takeStation(ctx.app, cookie, stationId);
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

/** The park's code as the till applies it: only the code is priced, from its definition. */
const ZZ_CODE = { code: 'ZZONE10', label: 'ZZ TEST 10% off', type: 'percent', value: 10 };

const manual = (extra: Record<string, unknown> = {}) => ({
  id: newId(), scope: 'order', type: 'fixed', value: 5_000, reason: 'Service recovery', ...extra,
});

function commit(payload: Record<string, unknown>) {
  return ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie }, payload: { stationId, id: newId(), ...payload } });
}

function quote(payload: Record<string, unknown>) {
  return ctx.app.inject({ method: 'POST', url: '/sales/quote', headers: { cookie }, payload: { stationId, ...payload } });
}

async function finalise(id: string) {
  const closed = await ctx.app.inject({ method: 'POST', url: `/sales/${id}/finalise`, headers: { cookie }, payload: { actionId: newId() } });
  expect(closed.statusCode, closed.body).toBe(200);
}

describe('one discount per order', () => {
  it('takes one discount: a manual discount alone, or a promo code alone', async () => {
    const oneManual = await commit({ lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }], manualDiscounts: [manual()] });
    expect(oneManual.statusCode, oneManual.body).toBe(200);
    expect(oneManual.json().sale.totals.manualDiscountSatang).toBe(5_000);
    const oneCode = await commit({ lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }], promos: [ZZ_CODE] });
    expect(oneCode.statusCode, oneCode.body).toBe(200);
    expect(oneCode.json().sale.totals.promoDiscountSatang).toBeGreaterThan(0);
  });

  it('refuses a manual discount with a promo code, in plain words, and writes nothing', async () => {
    const id = newId();
    const res = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie }, payload: {
      stationId, id, lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }],
      manualDiscounts: [manual()], promos: [ZZ_CODE],
    } });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe('ONE_DISCOUNT_PER_ORDER');
    expect(res.json().error.message).toBe(
      'An order takes one discount. This one carries a manual discount and the promo code ZZONE10: remove all but one and try again. Nothing was saved.',
    );
    expect(await ctx.db.select().from(sale).where(eq(sale.id, id))).toEqual([]);
    // The quote says the same, so the till hears it before Pay.
    const q = await quote({ lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }], manualDiscounts: [manual()], promos: [ZZ_CODE] });
    expect(q.statusCode, q.body).toBe(409);
    expect(q.json().error.code).toBe('ONE_DISCOUNT_PER_ORDER');
  });

  it('refuses two manual discounts', async () => {
    const res = await commit({ lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }], manualDiscounts: [manual(), manual({ value: 1_000 })] });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe('ONE_DISCOUNT_PER_ORDER');
  });
});

describe('Eat & Play takes no discount', () => {
  it('refuses a discount on an order holding nothing but Eat & Play', async () => {
    const res = await commit({ lines: [{ id: newId(), packageId: eatPlayId, kids: 1, adults: 1 }], manualDiscounts: [manual()] });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe('EAT_AND_PLAY_NO_DISCOUNT');
    expect(res.json().error.message).toBe(
      'Eat & Play passes take no discount. Put the discount on another line of this order, or remove it. Nothing was saved.',
    );
    const code = await commit({ lines: [{ id: newId(), packageId: eatPlayId, kids: 1, adults: 0 }], promos: [ZZ_CODE] });
    expect(code.statusCode, code.body).toBe(409);
    expect(code.json().error.code).toBe('EAT_AND_PLAY_NO_DISCOUNT');
  });

  it('refuses a whole-order discount beside Eat & Play, and takes one aimed at the other line', async () => {
    const eat = newId();
    const play = newId();
    const lines = [{ id: eat, packageId: eatPlayId, kids: 1, adults: 1 }, { id: play, packageId: twoHoursId, kids: 1, adults: 1 }];
    const wholeOrder = await commit({ lines, manualDiscounts: [manual()] });
    expect(wholeOrder.statusCode, wholeOrder.body).toBe(409);
    expect(wholeOrder.json().error.code).toBe('EAT_AND_PLAY_NO_DISCOUNT');

    const aimed = await commit({ lines, manualDiscounts: [manual({ scope: 'line', targetLineId: play })] });
    expect(aimed.statusCode, aimed.body).toBe(200);
    expect(aimed.json().sale.totals.discountSatang).toBe(5_000);
    expect(aimed.json().sale.totals.grossSatang).toBe(aimed.json().sale.totals.subtotalSatang - 5_000);
    // A line discount on the pass itself is refused.
    const onPass = await commit({ lines, manualDiscounts: [manual({ scope: 'line', targetLineId: eat })] });
    expect(onPass.statusCode, onPass.body).toBe(409);
    expect(onPass.json().error.code).toBe('EAT_AND_PLAY_NO_DISCOUNT');
  });

  it('takes Eat & Play with no discount as before', async () => {
    const res = await commit({ lines: [{ id: newId(), packageId: eatPlayId, kids: 2, adults: 1 }] });
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe('one discount across an Edit order addition', () => {
  it('refuses a discount on a sale added to an order that already has one; takes it when the order has none', async () => {
    const discounted = await commit({ lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }], manualDiscounts: [manual()] });
    expect(discounted.statusCode, discounted.body).toBe(200);
    const sourceId = discounted.json().sale.id as string;
    await finalise(sourceId);

    const added = await commit({ addToSaleId: sourceId, lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }], promos: [ZZ_CODE] });
    expect(added.statusCode, added.body).toBe(409);
    expect(added.json().error.code).toBe('ONE_DISCOUNT_PER_ORDER');
    expect(added.json().error.message).toMatch(/^An order takes one discount, and order .+ already has one\./);
    // Without a discount the addition is taken.
    const plain = await commit({ addToSaleId: sourceId, lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }] });
    expect(plain.statusCode, plain.body).toBe(200);

    const undiscounted = await commit({ lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }] });
    expect(undiscounted.statusCode, undiscounted.body).toBe(200);
    const otherId = undiscounted.json().sale.id as string;
    await finalise(otherId);
    const withCode = await commit({ addToSaleId: otherId, lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }], promos: [ZZ_CODE] });
    expect(withCode.statusCode, withCode.body).toBe(200);
  });
});
