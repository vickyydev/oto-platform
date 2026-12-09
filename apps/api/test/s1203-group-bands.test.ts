import { and, asc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { band, branch, printJob, sale, saleLine, station, ticketPackage } from '@oto/db';
import { newId, summariseAnalyticsDayV1, type TicketCampaign } from '@oto/shared';
import { BRANCH_MANAGER, CENTRAL_BRANCH_CODE, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';
import { configureBandKey, currentBandKey } from '../src/services/bands';
import { withBandGateDetails } from '../src/services/band-gate-details';
import { saleFactsOf } from '../src/services/analytics-rollup';

/**
 * SCRUM-1203 — A GROUP ADMISSION'S WRISTBANDS. Nobody passes the park's gates
 * without a band, so a School or International Admission sale gets one kids
 * band per child and one adult band per accompanying adult (included at ฿0),
 * with the gate access of the branch's regular ticket of the same length.
 * Everything else about a group sale stays: no phone, no registration,
 * admission money, its children counted as guests.
 */

let ctx: TestContext;
let till: string;
let manager: string;
let operatorId: string;
let branchId: string;
let stationId: string;
let groupId: string;
let regularId: string;
const PRICE = 20000;
/** A length no seeded ticket has, so the regular ticket of that length is this file's. */
const HOURS = 11;

const flat = (satang: number) => ({ weekday: satang, weekend: satang });
const campaign: TicketCampaign = {
  name: 'ZZ TEST International Admission',
  mode: 'group',
  validFrom: null,
  validUntil: null,
  voucherRequired: false,
  fixedTier: null,
  goldenOption: null,
};

const commit = (saleId: string, lines: Record<string, unknown>[]) =>
  ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie: till }, payload: { id: saleId, stationId, tier: 'tourist', lines } });
const quote = (lines: Record<string, unknown>[]) =>
  ctx.app.inject({ method: 'POST', url: '/sales/quote', headers: { cookie: till }, payload: { stationId, tier: 'tourist', lines } });
const finalise = (saleId: string) =>
  ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: till } });
const reprint = (saleId: string, kind: 'kids_bands' | 'adult_bands') =>
  ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/reprints`, headers: { cookie: till }, payload: { kind, actionId: newId() } });
const bandsOf = (saleId: string) =>
  ctx.db.select().from(band).where(eq(band.saleId, saleId)).orderBy(asc(band.createdAt), asc(band.id));
const groupLine = (kids: number, adults: number) => ({ id: newId(), packageId: groupId, kids, adults });

/** A group sale rung up and paid, its bands minted unless the deployment has no band key. */
async function paidGroupSale(kids: number, adults: number, opts: { withoutBands?: boolean } = {}): Promise<string> {
  const saleId = newId();
  const rung = await commit(saleId, [groupLine(kids, adults)]);
  expect(rung.statusCode, rung.body).toBe(200);
  const key = currentBandKey();
  if (opts.withoutBands) configureBandKey(null);
  try {
    const closed = await finalise(saleId);
    expect(closed.statusCode, closed.body).toBe(200);
  } finally {
    configureBandKey(key);
  }
  return saleId;
}

beforeAll(async () => {
  ctx = await createTestContext();
  till = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, CENTRAL_BRANCH_CODE)).limit(1);
  branchId = hkt!.id;
  operatorId = hkt!.operatorId;
  const [t1] = await ctx.db
    .select()
    .from(station)
    .where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T1')))
    .limit(1);
  stationId = t1!.id;
  regularId = newId();
  groupId = newId();
  await ctx.db.insert(ticketPackage).values([
    {
      id: regularId, operatorId, branchId, name: 'ZZ TEST Eleven Hours', durationLabel: '11 Hours', hours: HOURS,
      prices: { tourist: flat(50000) }, gateAccess: true, active: true, campaign: null,
    },
    {
      // As the set-up script made the real ones: its own Gate access off.
      id: groupId, operatorId, branchId, name: 'ZZ TEST International Admission', durationLabel: '11 Hours', hours: HOURS,
      prices: { tourist: flat(PRICE), expat: flat(PRICE), thai: flat(PRICE) }, gateAccess: false, active: true, campaign,
    },
  ]);
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

describe('SCRUM-1203 — a group sale is banded', () => {
  it('12 children and 2 accompanying adults: 12 kids bands and 2 adult bands, the right length and gate access, all queued to print', async () => {
    const saleId = await paidGroupSale(12, 2);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row!.status).toBe('finalised');
    expect(row!.customerPhone).toBeNull();
    // Children × price; the adults included at ฿0.
    expect(row!.grossSatang).toBe(12 * PRICE);
    const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
    const free = lines.find((l) => l.kind === 'adults_free')!;
    expect(free).toMatchObject({ quantity: 2, grossSatang: 0, adultCount: 2, freeAdultCount: 2, stayHours: HOURS });
    expect(lines.some((l) => l.kind === 'adults_paid')).toBe(false);

    const bands = await bandsOf(saleId);
    const kids = bands.filter((b) => b.kind === 'kid');
    const adults = bands.filter((b) => b.kind === 'adult');
    expect(kids).toHaveLength(12);
    expect(adults).toHaveLength(2);
    // No names, no children registered: the walk-in child's band.
    expect(kids.every((b) => b.childId === null && b.status === 'active')).toBe(true);
    // The adults take the regular 11-hour ticket's Gate access, not the group ticket's own (off).
    expect(adults.every((b) => b.gateAccess)).toBe(true);
    const kidsLine = lines.find((l) => l.kind === 'kids')!;
    expect(kids.every((b) => b.saleLineId === kidsLine.id)).toBe(true);
    expect(kidsLine.stayHours).toBe(HOURS);

    const jobs = await ctx.db
      .select()
      .from(printJob)
      .where(and(eq(printJob.subjectType, 'band'), inArray(printJob.subjectId, bands.map((b) => b.id))));
    expect(jobs.filter((j) => j.kind === 'kids_wristband')).toHaveLength(12);
    expect(jobs.filter((j) => j.kind === 'adult_wristband')).toHaveLength(2);
    expect(kids.every((b) => b.printedJobId !== null)).toBe(true);

    // A group child's band opens the entrance by itself; the adult's carries gate access.
    const details = await withBandGateDetails(ctx.db, bands);
    const kidDetail = details.find((b) => b.kind === 'kid')!;
    expect(kidDetail.childEntryAllowed).toBe(true);
    expect(kidDetail.ticketLabel).toBe('ZZ TEST International Admission');
    expect(details.filter((b) => b.kind === 'adult').every((b) => b.gateAccess)).toBe(true);

    // Still admission money, its children counted as the day's guests.
    const facts = (await saleFactsOf(ctx.db, branchId, row!.businessDate)).find((f) => f.saleId === saleId)!;
    expect(facts.kind).toBe('ticket');
    expect(summariseAnalyticsDayV1([facts])).toMatchObject({ ticketsSatang: 12 * PRICE, merchSatang: 0, guestsKids: 12 });
  });

  it('prices the line children × price with the adults at ฿0 on the quote, and refuses a till figure that charged them', async () => {
    const quoted = await quote([groupLine(12, 2)]);
    expect(quoted.statusCode, quoted.body).toBe(200);
    expect(Number(quoted.json().totals.grossSatang)).toBe(12 * PRICE);
    const charged = await quote([{ ...groupLine(12, 2), lineTotalSatang: 14 * PRICE }]);
    expect(charged.statusCode, charged.body).toBe(409);
    expect(charged.json().error.code).toBe('SALE_LINE_PRICE_MISMATCH');
    const agreed = await quote([{ ...groupLine(12, 2), lineTotalSatang: 12 * PRICE }]);
    expect(agreed.statusCode, agreed.body).toBe(200);
    // A group still needs children.
    const noChildren = await quote([groupLine(0, 2)]);
    expect(noChildren.statusCode, noChildren.body).toBe(400);
  });

  it('a large group (50 children, 10 adults) mints and queues every band in one sale', async () => {
    const started = Date.now();
    const saleId = await paidGroupSale(50, 10);
    const took = Date.now() - started;
    const bands = await bandsOf(saleId);
    expect(bands.filter((b) => b.kind === 'kid')).toHaveLength(50);
    expect(bands.filter((b) => b.kind === 'adult')).toHaveLength(10);
    const jobs = await ctx.db
      .select()
      .from(printJob)
      .where(and(eq(printJob.subjectType, 'band'), inArray(printJob.subjectId, bands.map((b) => b.id))));
    expect(jobs).toHaveLength(60);
    console.info(`[s1203-group-bands] 50 children + 10 adults: commit and finalise took ${took} ms`);
    expect(took).toBeLessThan(30_000);
  });
});

describe('SCRUM-1203 — Print wristbands on a group sale made before groups were banded', () => {
  it('mints the missing bands once; a second press only reprints', async () => {
    const saleId = await paidGroupSale(12, 2, { withoutBands: true });
    expect(await bandsOf(saleId)).toHaveLength(0);

    const first = await reprint(saleId, 'kids_bands');
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().jobs).toHaveLength(12);
    const minted = await bandsOf(saleId);
    expect(minted.filter((b) => b.kind === 'kid')).toHaveLength(12);
    expect(minted.filter((b) => b.kind === 'adult')).toHaveLength(2);

    const adults = await reprint(saleId, 'adult_bands');
    expect(adults.statusCode, adults.body).toBe(200);
    expect(adults.json().jobs).toHaveLength(2);

    const again = await reprint(saleId, 'kids_bands');
    expect(again.statusCode, again.body).toBe(200);
    const after = await bandsOf(saleId);
    expect(after.map((b) => b.id)).toEqual(minted.map((b) => b.id));
    // The copies point at the first paper.
    expect((again.json().jobs as { reprintOf: string | null }[]).every((j) => j.reprintOf !== null)).toBe(true);
  });

  it('two tills pressing at the same time mint the bands once', async () => {
    const saleId = await paidGroupSale(12, 2, { withoutBands: true });
    const both = await Promise.all([reprint(saleId, 'kids_bands'), reprint(saleId, 'kids_bands')]);
    expect(both.map((r) => r.statusCode)).toEqual([200, 200]);
    const bands = await bandsOf(saleId);
    expect(bands.filter((b) => b.kind === 'kid')).toHaveLength(12);
    expect(bands.filter((b) => b.kind === 'adult')).toHaveLength(2);
  });

  it('a refunded group sale is issued nothing', async () => {
    const saleId = await paidGroupSale(12, 2, { withoutBands: true });
    const refunded = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/refunds`,
      headers: { cookie: manager },
      payload: { mode: 'whole', reason: 'ZZ TEST group cancelled', actionId: newId() },
    });
    expect(refunded.statusCode, refunded.body).toBe(200);
    expect(refunded.json().refundStatus).toBe('refunded');
    const pressed = await reprint(saleId, 'kids_bands');
    expect(pressed.statusCode, pressed.body).toBe(409);
    expect(pressed.json().error.code).toBe('NOTHING_TO_REPRINT');
    expect(await bandsOf(saleId)).toHaveLength(0);
  });

  it('a refund of a banded group sale switches its bands off', async () => {
    const saleId = await paidGroupSale(3, 1);
    expect(await bandsOf(saleId)).toHaveLength(4);
    const refunded = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/refunds`,
      headers: { cookie: manager },
      payload: { mode: 'whole', reason: 'ZZ TEST group cancelled', actionId: newId() },
    });
    expect(refunded.statusCode, refunded.body).toBe(200);
    const bands = await bandsOf(saleId);
    expect(bands.every((b) => b.status === 'revoked')).toBe(true);
    const details = await withBandGateDetails(ctx.db, bands);
    expect(details.some((b) => b.childEntryAllowed === true)).toBe(false);
  });
});
