import { and, asc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { band, bandEvent, branch, sale, saleLine, station, ticketPackage } from '@oto/db';
import { businessDayEndsAt, newId, parseDayStart, type TicketCampaign } from '@oto/shared';
import { BRANCH_MANAGER, CENTRAL_BRANCH_CODE, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';
import { configureBandKey, currentBandKey } from '../src/services/bands';
import { withBandGateDetails } from '../src/services/band-gate-details';

/**
 * SCRUM-1206 — a ticket line paid back by a refund by item (Edit order's
 * Remove or Replace) admits nobody any more: its bands are revoked with the
 * refund's event, the gate's child entry never reads it, "Print wristbands"
 * on a band-less sale never mints bands for it, and a band that was never
 * scanned stops at the end of its sale's day.
 */

let ctx: TestContext;
let till: string;
let manager: string;
let operatorId: string;
let branchId: string;
let stationId: string;
let groupId: string;
const HOURS = 13;
const PRICE = 20000;
const flat = (s: number) => ({ weekday: s, weekend: s });
const campaign: TicketCampaign = {
  name: 'ZZ TEST group', mode: 'group', validFrom: null, validUntil: null,
  voucherRequired: false, fixedTier: null, goldenOption: null,
};

const commit = (saleId: string, lines: Record<string, unknown>[]) =>
  ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie: till }, payload: { id: saleId, stationId, tier: 'tourist', lines } });
const finalise = (saleId: string) => ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: till } });
const bandsOf = (saleId: string) => ctx.db.select().from(band).where(eq(band.saleId, saleId)).orderBy(asc(band.createdAt), asc(band.id));
const refundItems = (saleId: string, lineIds: string[]) =>
  ctx.app.inject({
    method: 'POST', url: `/sales/${saleId}/refunds`, headers: { cookie: manager },
    payload: { mode: 'items', lineIds, reason: 'ZZ TEST child went home', actionId: newId() },
  });

/** A paid sale of two group tickets, each one child and one adult. */
async function twoLineSale(withoutBands: boolean) {
  const saleId = newId();
  const a = newId();
  const b = newId();
  const rung = await commit(saleId, [
    { id: a, packageId: groupId, kids: 1, adults: 1 },
    { id: b, packageId: groupId, kids: 1, adults: 1 },
  ]);
  expect(rung.statusCode, rung.body).toBe(200);
  const key = currentBandKey();
  if (withoutBands) configureBandKey(null);
  try {
    const closed = await finalise(saleId);
    expect(closed.statusCode, closed.body).toBe(200);
  } finally {
    configureBandKey(key);
  }
  const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
  const ofA = lines.filter((l) => l.cartLineId === a);
  const ofB = lines.filter((l) => l.cartLineId === b);
  return { saleId, ofA, ofB, kidsA: ofA.find((l) => l.kind === 'kids')!, kidsB: ofB.find((l) => l.kind === 'kids')! };
}

beforeAll(async () => {
  ctx = await createTestContext();
  till = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, CENTRAL_BRANCH_CODE)).limit(1);
  branchId = hkt!.id;
  operatorId = hkt!.operatorId;
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T1'))).limit(1);
  stationId = t1!.id;
  groupId = newId();
  await ctx.db.insert(ticketPackage).values([
    { id: newId(), operatorId, branchId, name: 'ZZ TEST regular', durationLabel: '13 Hours', hours: HOURS,
      prices: { tourist: flat(50000) }, gateAccess: true, active: true, campaign: null },
    { id: groupId, operatorId, branchId, name: 'ZZ TEST group', durationLabel: '13 Hours', hours: HOURS,
      prices: { tourist: flat(PRICE), expat: flat(PRICE), thai: flat(PRICE) }, gateAccess: false, active: true, campaign },
  ]);
}, 180_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('a ticket line refunded by item', () => {
  it('revokes that line\'s bands with the refund\'s event, and leaves the other line\'s bands admitting', async () => {
    const { saleId, ofA, ofB, kidsA, kidsB } = await twoLineSale(false);
    const refunded = await refundItems(saleId, ofA.map((l) => l.id));
    expect(refunded.statusCode, refunded.body).toBe(200);
    expect(refunded.json().refundStatus).toBe('partially_refunded');
    const refundId = refunded.json().refund.id as string;

    const bands = await bandsOf(saleId);
    const aIds = new Set(ofA.map((l) => l.id));
    const ofLineA = bands.filter((b) => b.saleLineId && aIds.has(b.saleLineId));
    const ofLineB = bands.filter((b) => !b.saleLineId || !aIds.has(b.saleLineId));
    expect(ofLineA.length).toBeGreaterThan(0);
    expect(ofLineA.every((b) => b.status === 'revoked')).toBe(true);
    expect(ofLineB.length).toBeGreaterThan(0);
    expect(ofLineB.every((b) => b.status === 'active')).toBe(true);

    const events = await ctx.db.select().from(bandEvent).where(inArray(bandEvent.bandId, ofLineA.map((b) => b.id)));
    expect(events.filter((e) => e.kind === 'revoked' && (e.detail as { refundId?: string }).refundId === refundId)).toHaveLength(ofLineA.length);

    const details = await withBandGateDetails(ctx.db, bands);
    expect(details.find((d) => d.kind === 'kid' && d.saleLineId === kidsB.id)!.childEntryAllowed).toBe(true);
    expect(details.find((d) => d.kind === 'kid' && d.saleLineId === kidsA.id)!.childEntryAllowed).toBeUndefined();
  });

  it('gives no child entry to a kids band of a refunded line still marked active (a band from before the revoke)', async () => {
    const { saleId, ofA, kidsA } = await twoLineSale(false);
    const refunded = await refundItems(saleId, ofA.map((l) => l.id));
    expect(refunded.statusCode, refunded.body).toBe(200);
    await ctx.db.update(band).set({ status: 'active' }).where(and(eq(band.saleId, saleId), eq(band.saleLineId, kidsA.id)));
    const details = await withBandGateDetails(ctx.db, await bandsOf(saleId));
    const kid = details.find((d) => d.kind === 'kid' && d.saleLineId === kidsA.id)!;
    expect(kid.status).toBe('active');
    expect(kid.childEntryAllowed).toBeUndefined();
  });

  it('a part refund of an amount that leaves every line standing switches no band off', async () => {
    const { saleId } = await twoLineSale(false);
    const part = await ctx.app.inject({
      method: 'POST', url: `/sales/${saleId}/refunds`, headers: { cookie: manager },
      payload: { mode: 'custom', amountSatang: 5_000, reason: 'ZZ TEST slide closed', actionId: newId() },
    });
    expect(part.statusCode, part.body).toBe(200);
    expect((await bandsOf(saleId)).every((b) => b.status === 'active')).toBe(true);
  });
});

describe('"Print wristbands" on a band-less sale refunded by item', () => {
  it('issues the bands of the line still standing and none for the refunded line', async () => {
    const { saleId, ofA, kidsA, kidsB } = await twoLineSale(true);
    expect(await bandsOf(saleId)).toHaveLength(0);
    const refunded = await refundItems(saleId, ofA.map((l) => l.id));
    expect(refunded.statusCode, refunded.body).toBe(200);
    for (const kind of ['kids_bands', 'adult_bands'] as const) {
      const pressed = await ctx.app.inject({
        method: 'POST', url: `/sales/${saleId}/reprints`, headers: { cookie: till }, payload: { kind, actionId: newId() },
      });
      expect(pressed.statusCode, pressed.body).toBe(200);
    }
    const bands = await bandsOf(saleId);
    const aIds = new Set(ofA.map((l) => l.id));
    expect(bands.some((b) => b.kind === 'kid' && b.saleLineId === kidsB.id)).toBe(true);
    expect(bands.filter((b) => b.saleLineId === kidsA.id)).toHaveLength(0);
    expect(bands.filter((b) => b.saleLineId && aIds.has(b.saleLineId))).toHaveLength(0);
  });
});

describe('a band that was never scanned', () => {
  it('has no end while its sale\'s day lasts, and stops at that day\'s end', async () => {
    const { saleId } = await twoLineSale(false);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const dayEnd = businessDayEndsAt(row!.businessDate, row!.timezone, parseDayStart(row!.businessDayStart));
    const bands = await bandsOf(saleId);

    const sameDay = await withBandGateDetails(ctx.db, bands, row!.occurredAt);
    expect(sameDay.find((d) => d.kind === 'kid')!.childEntryAllowed).toBe(true);
    expect(sameDay.every((d) => d.validUntil === null)).toBe(true);

    const nextDay = await withBandGateDetails(ctx.db, bands, new Date(dayEnd.getTime() + 8 * 3_600_000));
    expect(nextDay.find((d) => d.kind === 'kid')!.childEntryAllowed).toBeUndefined();
    expect(nextDay.every((d) => d.validUntil === dayEnd.toISOString())).toBe(true);
  });
});
