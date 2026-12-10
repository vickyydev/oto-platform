import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, auditLog, band, branch, sale, saleLine, station, ticketPackage } from '@oto/db';
import { newId, summariseAnalyticsDayV1, type TicketCampaign } from '@oto/shared';
import { BRANCH_MANAGER, CENTRAL_BRANCH_CODE, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';
import { saleFactsOf } from '../src/services/analytics-rollup';

/**
 * SCRUM-1203 — "ADULTS FREE" OR "ADULTS PAY" ON A GROUP SALE. The till sends
 * the choice, never a price. With "Adults pay" the platform charges each
 * accompanying adult the adult price set on the ticket for the day, records
 * the choice on the sale's lines and in its audit record with who made it, and
 * refuses the choice on a ticket with no adult price or on any other ticket.
 * The paid adults are admission money, banded and refunded like any paid
 * adult. "Adults free" is exactly as before. Every name and figure is invented.
 */

let ctx: TestContext;
let till: string;
let manager: string;
let branchId: string;
let stationId: string;
let schoolId: string;
let noPriceId: string;
let regularId: string;
const KID = 20_000;
const ADULT = { weekday: 35_000, weekend: 50_000 };
/** A length no seeded ticket has. */
const HOURS = 13;

const flat = (satang: number) => ({ weekday: satang, weekend: satang });
const group = (name: string): TicketCampaign => ({
  name, mode: 'group', validFrom: null, validUntil: null, voucherRequired: false, fixedTier: null, goldenOption: null,
});

const commit = (saleId: string, lines: Record<string, unknown>[]) =>
  ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie: till }, payload: { id: saleId, stationId, tier: 'tourist', lines } });
const quote = (lines: Record<string, unknown>[]) =>
  ctx.app.inject({ method: 'POST', url: '/sales/quote', headers: { cookie: till }, payload: { stationId, tier: 'tourist', lines } });
const finalise = (saleId: string) =>
  ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: till } });
const groupLine = (packageId: string, kids: number, adults: number, pay?: boolean) => ({
  id: newId(), packageId, kids, adults, ...(pay === undefined ? {} : { groupAdultsPay: pay }),
});

/** The day's adult price, read off the platform's own answer for today. */
async function adultUnitToday(): Promise<number> {
  const quoted = await quote([groupLine(schoolId, 1, 0)]);
  expect(quoted.statusCode, quoted.body).toBe(200);
  return quoted.json().pricingMode === 'weekend' ? ADULT.weekend : ADULT.weekday;
}

beforeAll(async () => {
  ctx = await createTestContext();
  till = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, CENTRAL_BRANCH_CODE)).limit(1);
  branchId = hkt!.id;
  const [t1] = await ctx.db
    .select()
    .from(station)
    .where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T1')))
    .limit(1);
  stationId = t1!.id;
  schoolId = newId();
  noPriceId = newId();
  regularId = newId();
  await ctx.db.insert(ticketPackage).values([
    {
      id: regularId, operatorId: hkt!.operatorId, branchId, name: 'ZZ TEST Thirteen Hours', durationLabel: '13 Hours', hours: HOURS,
      prices: { tourist: flat(50_000) }, gateAccess: true, active: true, campaign: null,
    },
    {
      id: schoolId, operatorId: hkt!.operatorId, branchId, name: 'ZZ TEST School Admission', durationLabel: '13 Hours', hours: HOURS,
      prices: { tourist: flat(KID) }, adultRules: { tourist: { kind: 'set_price', price: ADULT } },
      gateAccess: false, active: true, campaign: group('ZZ TEST School Admission'),
    },
    {
      // As the set-up script made the real ones: no adult rule at all.
      id: noPriceId, operatorId: hkt!.operatorId, branchId, name: 'ZZ TEST International Admission', durationLabel: '13 Hours', hours: HOURS,
      prices: { tourist: flat(KID) }, adultRules: null,
      gateAccess: false, active: true, campaign: group('ZZ TEST International Admission'),
    },
  ]);
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

describe('SCRUM-1203 — "Adults free", the starting choice', () => {
  it('is children × price whatever the ticket\'s adult price, with the adults on a ฿0 row, recorded as free', async () => {
    const saleId = newId();
    const rung = await commit(saleId, [groupLine(schoolId, 12, 2)]);
    expect(rung.statusCode, rung.body).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row!.grossSatang).toBe(12 * KID);
    const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
    expect(lines.find((l) => l.kind === 'adults_free')).toMatchObject({ quantity: 2, grossSatang: 0 });
    expect(lines.some((l) => l.kind === 'adults_paid')).toBe(false);
    expect((lines[0]!.payload as { campaign: Record<string, unknown> }).campaign).not.toHaveProperty('adultsPay');
    const [created] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, saleId), eq(auditLog.action, 'sale.create')));
    expect((created!.after as { groupAdults: unknown }).groupAdults).toEqual([
      { cartLineId: expect.any(String), adults: 2, choice: 'free' },
    ]);
    // Sent as false, it is the same free sale.
    const asFalse = await quote([groupLine(schoolId, 12, 2, false)]);
    expect(Number(asFalse.json().totals.grossSatang)).toBe(12 * KID);
  });
});

describe('SCRUM-1203 — "Adults pay"', () => {
  it('charges each accompanying adult the ticket\'s adult price for the day, and refuses a till figure that left them free', async () => {
    const unit = await adultUnitToday();
    const quoted = await quote([groupLine(schoolId, 12, 2, true)]);
    expect(quoted.statusCode, quoted.body).toBe(200);
    expect(Number(quoted.json().totals.grossSatang)).toBe(12 * KID + 2 * unit);
    const free = await quote([{ ...groupLine(schoolId, 12, 2, true), lineTotalSatang: 12 * KID }]);
    expect(free.statusCode, free.body).toBe(409);
    expect(free.json().error.code).toBe('SALE_LINE_PRICE_MISMATCH');
    const agreed = await quote([{ ...groupLine(schoolId, 12, 2, true), lineTotalSatang: 12 * KID + 2 * unit }]);
    expect(agreed.statusCode, agreed.body).toBe(200);
  });

  it('is stored on the sale and in its audit record with who chose it; admission money; the adults banded as before; refunded like any paid adult', async () => {
    const unit = await adultUnitToday();
    const saleId = newId();
    const rung = await commit(saleId, [groupLine(schoolId, 3, 2, true)]);
    expect(rung.statusCode, rung.body).toBe(200);
    const closed = await finalise(saleId);
    expect(closed.statusCode, closed.body).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row!.grossSatang).toBe(3 * KID + 2 * unit);

    const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
    const paid = lines.find((l) => l.kind === 'adults_paid')!;
    expect(paid).toMatchObject({ quantity: 2, unitSatang: unit, grossSatang: 2 * unit, revenueCategory: 'tickets' });
    expect(lines.some((l) => l.kind === 'adults_free')).toBe(false);
    expect((paid.payload as { campaign: Record<string, unknown> }).campaign).toMatchObject({ mode: 'group', adultsPay: true });

    const [created] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, saleId), eq(auditLog.action, 'sale.create')));
    expect((created!.after as { groupAdults: unknown }).groupAdults).toEqual([
      { cartLineId: paid.cartLineId, adults: 2, choice: 'pay' },
    ]);
    const [reception] = await ctx.db.select().from(account).where(eq(account.id, created!.actorAccountId!));
    expect(reception).toBeDefined();

    // The adults' wristbands are as before: one per accompanying adult.
    const bands = await ctx.db.select().from(band).where(eq(band.saleId, saleId));
    expect(bands.filter((b) => b.kind === 'kid')).toHaveLength(3);
    expect(bands.filter((b) => b.kind === 'adult')).toHaveLength(2);

    // The day's totals count the paid adults as admission.
    const facts = (await saleFactsOf(ctx.db, branchId, row!.businessDate)).find((f) => f.saleId === saleId)!;
    expect(summariseAnalyticsDayV1([facts])).toMatchObject({ ticketsSatang: 3 * KID + 2 * unit, guestsKids: 3 });

    // A refund of the adults' row gives back what they paid.
    const refunded = await ctx.app.inject({
      method: 'POST', url: `/sales/${saleId}/refunds`, headers: { cookie: manager },
      payload: { mode: 'items', lineIds: [paid.id], reason: 'ZZ TEST teachers left', actionId: newId() },
    });
    expect(refunded.statusCode, refunded.body).toBe(200);
    expect(refunded.json().refundStatus).toBe('partially_refunded');
    const [after] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(after!.refundedSatang).toBe(2 * unit);
  });

  it('is refused on a group ticket with no adult price set, and on a ticket that is not a group\'s', async () => {
    const none = await quote([groupLine(noPriceId, 12, 2, true)]);
    expect(none.statusCode, none.body).toBe(409);
    expect(none.json().error.code).toBe('GROUP_ADULT_PRICE_NOT_SET');
    expect(none.json().error.message).toContain('No adult price is set on "ZZ TEST International Admission" in the Console');
    // The same ticket's free adults still sell.
    const free = await quote([groupLine(noPriceId, 12, 2)]);
    expect(free.statusCode, free.body).toBe(200);
    expect(Number(free.json().totals.grossSatang)).toBe(12 * KID);
    const regular = await quote([groupLine(regularId, 1, 1, true)]);
    expect(regular.statusCode, regular.body).toBe(400);
  });
});
