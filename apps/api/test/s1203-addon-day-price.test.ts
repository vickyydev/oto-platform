import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { branch, branchHoliday, product, ticketPackage } from '@oto/db';
import { addOnUnitPrice, newId } from '@oto/shared';
import { RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1203 — A TICKET'S ADD-ON IS PRICED BY THE DAY RULE ON BOTH SIDES.
 *
 * The till rings a catalogue add-on at today's weekday or weekend price
 * (`setAddOnQty` resolves the product's pair at today's mode, `apps/pos/src/
 * lib/pricing.ts`) and sends the line's figure. The platform priced the same
 * add-on at the weekday price only, so on a Saturday, a Sunday or a holiday any
 * add-on whose two prices differ made the line "priced differently" and the
 * whole sale was refused — the Golden Ticket's gift on Sell and enter now among
 * them. Both now resolve the pair through one shared function.
 *
 * Each case quotes one 2 Hours Play child with one add-on on a fixed branch
 * day: a Wednesday, a Saturday, and a Thursday inside a holiday range. The
 * line's figure is the till's: the ticket at the day's rate plus the add-on's
 * day price. Invented test data only.
 */

let ctx: TestContext;
let branchId: string;
let twoHoursId: string;
let addOnId: string;
let kidPrice: { weekday: number; weekend: number };

const WEEKDAY_SATANG = 10_000;
const WEEKEND_SATANG = 15_000;

/** 12:00 at the branch (Asia/Bangkok, UTC+7) on the given day. */
const noonAt = (date: string) => new Date(`${date}T05:00:00Z`);

/** The till's figure for the add-on at a mode: the catalogue pair resolved as `setAddOnQty` does. */
const tillAddOn = (mode: 'weekday' | 'weekend') => (mode === 'weekend' ? WEEKEND_SATANG : WEEKDAY_SATANG);

async function quoteOn(date: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(noonAt(date));
  const cookie = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const probe = await ctx.app.inject({
    method: 'POST',
    url: '/sales/quote',
    headers: { cookie },
    payload: { lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 0 }] },
  });
  expect(probe.statusCode).toBe(200);
  const mode = probe.json().pricingMode as 'weekday' | 'weekend';
  const kid = mode === 'weekend' ? kidPrice.weekend : kidPrice.weekday;
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/sales/quote',
    headers: { cookie },
    payload: {
      lines: [
        {
          id: newId(),
          packageId: twoHoursId,
          kids: 1,
          adults: 0,
          addOns: [{ id: addOnId, quantity: 1 }],
          lineTotalSatang: kid + tillAddOn(mode),
        },
      ],
    },
  });
  return { res, mode };
}

beforeAll(async () => {
  ctx = await createTestContext();
  const branches = await ctx.db.select().from(branch);
  const hkt = branches.find((row) => row.code === 'hkt-central') ?? branches[0]!;
  branchId = hkt.id;
  const [pkg] = await ctx.db
    .select()
    .from(ticketPackage)
    .where(and(eq(ticketPackage.branchId, branchId), eq(ticketPackage.name, '2 Hours Play')));
  twoHoursId = pkg!.id;
  kidPrice = (pkg!.prices as Record<string, { weekday: number; weekend: number }>).tourist!;
  const [locker] = await ctx.db
    .select()
    .from(product)
    .where(and(eq(product.operatorId, hkt.operatorId), eq(product.code, 'AO-LOCKER')));
  addOnId = locker!.id;
  await ctx.db
    .update(product)
    .set({ priceSatang: WEEKDAY_SATANG, priceWeekendSatang: WEEKEND_SATANG })
    .where(eq(product.id, addOnId));
}, 180_000);

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

describe('a ticket add-on with a weekend price', () => {
  it('on a Wednesday: the weekday price, as the till rang it', async () => {
    const { res, mode } = await quoteOn('2026-12-16');
    expect(mode).toBe('weekday');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().totals.grossSatang).toBe(kidPrice.weekday + WEEKDAY_SATANG);
    expect(addOnUnitPrice({ priceSatang: WEEKDAY_SATANG, priceWeekendSatang: WEEKEND_SATANG }, mode)).toBe(
      tillAddOn(mode),
    );
  });

  it('on a Saturday: the weekend price, as the till rang it — not refused as priced differently', async () => {
    const { res, mode } = await quoteOn('2026-12-19');
    expect(mode).toBe('weekend');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().totals.grossSatang).toBe(kidPrice.weekend + WEEKEND_SATANG);
  });

  it('on a weekday inside a holiday range: the weekend price, as the till rang it', async () => {
    const holidayId = newId();
    await ctx.db
      .insert(branchHoliday)
      .values({ id: holidayId, branchId, name: 'ZZ TEST Holiday', startsOn: '2026-12-17', endsOn: '2026-12-17' });
    try {
      const { res, mode } = await quoteOn('2026-12-17');
      expect(mode).toBe('weekend');
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().totals.grossSatang).toBe(kidPrice.weekend + WEEKEND_SATANG);
    } finally {
      await ctx.db.delete(branchHoliday).where(eq(branchHoliday.id, holidayId));
    }
  });
});
