import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, bandEvent, branch, checkin, registration, station, ticketPackage, type Db } from '@oto/db';
import { decideGate } from '@oto/box-agent/gate';
import { BAND_DISCARD_NO_REFUND, bandDiscardLine, bandDiscardTitle, mayDiscardBand, newId } from '@oto/shared';
import { withBandGateDetails } from '../src/services/band-gate-details';
import { currentBandKey } from '../src/services/bands';
import {
  BRANCH_MANAGER,
  CENTRAL_BRANCH_CODE,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1200 — DISCARD A BAND ISSUED BY MISTAKE (`POST /bands/:id/discard`).
 *
 * The band takes the `revoked` state the gate already refuses, a `revoked`
 * band event records who discarded it and when, and nothing is refunded. A
 * band already stopped, and a band under an open drop-off or nanny stay, are
 * refused. Every name here is invented test data.
 */

let ctx: TestContext;
let db: Db;
let centralId: string;
let operatorId: string;
let reception: string;

async function sell(kids: number, adults: number): Promise<{ saleId: string; kids: string[]; adults: string[] }> {
  const [till] = await db.select().from(station).where(eq(station.codePrefix, 'T1'));
  const [pkg] = await db
    .select()
    .from(ticketPackage)
    .where(and(eq(ticketPackage.branchId, till!.branchId), eq(ticketPackage.name, '2 Hours Play')));
  const saleId = newId();
  const rung = await ctx.app.inject({
    method: 'POST',
    url: '/sales',
    headers: { cookie: reception },
    payload: { id: saleId, stationId: till!.id, lines: [{ id: newId(), packageId: pkg!.id, kids, adults }] },
  });
  expect(rung.statusCode, rung.body).toBe(200);
  const paid = await ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: reception }, payload: {} });
  expect(paid.statusCode, paid.body).toBe(200);
  const bands = await db.select().from(band).where(eq(band.saleId, saleId));
  return {
    saleId,
    kids: bands.filter((b) => b.kind === 'kid').map((b) => b.id),
    adults: bands.filter((b) => b.kind === 'adult').map((b) => b.id),
  };
}

/** The answer, or the error envelope on a refusal. */
type DiscardAnswer = {
  band: { id: string; kind: string; status: string; shortCode: string | null };
  discarded: { at: string; byName: string | null; reason: string | null };
  error: { code: string };
};

const discard = async (bandId: string, cookie: string, body: Record<string, unknown> = {}, key: string = newId()) => {
  const res = await ctx.app.inject({
    method: 'POST',
    url: `/bands/${bandId}/discard`,
    headers: { cookie, 'idempotency-key': key, 'x-oto-action-id': newId() },
    payload: body,
  });
  return { status: res.statusCode, body: res.json() as DiscardAnswer };
};

beforeAll(async () => {
  ctx = await createTestContext();
  db = ctx.db;
  centralId = await branchIdByCode(db, CENTRAL_BRANCH_CODE);
  const [row] = await db.select({ operatorId: branch.operatorId }).from(branch).where(eq(branch.id, centralId));
  operatorId = row!.operatorId;
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('the screen rules', () => {
  it('names a band, words the discard line, and offers Discard on a live band only', () => {
    expect(bandDiscardTitle({ kind: 'kid', shortCode: 'T1-7KMQ4X' })).toBe('Kids band T1-7KMQ4X');
    expect(bandDiscardTitle({ kind: 'adult', shortCode: null })).toBe('Adult band (no code)');
    expect(bandDiscardLine({ byName: 'ZZ TEST Som', reason: 'printed twice' }, '14:05')).toBe(
      'Discarded by ZZ TEST Som at 14:05 · printed twice',
    );
    expect(bandDiscardLine({ byName: null, reason: null }, '14:05')).toBe('Discarded by a member of staff at 14:05');
    expect(mayDiscardBand({ status: 'active' })).toBe(true);
    expect(mayDiscardBand({ status: 'revoked' })).toBe(false);
    expect(mayDiscardBand({ status: 'replaced' })).toBe(false);
    expect(BAND_DISCARD_NO_REFUND).toBe('This does not refund the ticket.');
  });
});

describe('POST /bands/:id/discard — a sale band', () => {
  let sold: { saleId: string; kids: string[]; adults: string[] };

  it('reception discards one band: revoked, with the event naming who and when, audited, nothing refunded', async () => {
    sold = await sell(1, 1);
    const before = Date.now();
    const res = await discard(sold.kids[0]!, reception, { reason: 'ZZ TEST issued twice' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.band).toMatchObject({ id: sold.kids[0], kind: 'kid', status: 'revoked', shortCode: expect.stringMatching(/^T1-/) });
    expect(res.body.discarded).toMatchObject({ reason: 'ZZ TEST issued twice', byName: expect.any(String) });
    expect(new Date(res.body.discarded.at).getTime()).toBeGreaterThanOrEqual(before - 1000);

    const [row] = await db.select().from(band).where(eq(band.id, sold.kids[0]!));
    expect(row!.status).toBe('revoked');
    const events = await db.select().from(bandEvent).where(and(eq(bandEvent.bandId, sold.kids[0]!), eq(bandEvent.kind, 'revoked')));
    expect(events).toHaveLength(1);
    expect(events[0]!.detail).toMatchObject({ discarded: true, reason: 'ZZ TEST issued twice', accountId: expect.any(String) });
    const [audited] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'band.discard'), eq(auditLog.entityId, sold.kids[0]!)));
    expect(audited?.after).toMatchObject({ status: 'revoked', discarded: true, saleId: sold.saleId });
    // The other band of the sale is untouched.
    const [other] = await db.select().from(band).where(eq(band.id, sold.adults[0]!));
    expect(other!.status).toBe('active');
  });

  it('History shows the discard on the sale, and a scan says who discarded it', async () => {
    const detail = await ctx.app.inject({ method: 'GET', url: `/sales/${sold.saleId}`, headers: { cookie: reception } });
    expect(detail.statusCode, detail.body).toBe(200);
    const bands = (detail.json() as { bands: Array<{ id: string; status: string; discarded: unknown }> }).bands;
    expect(bands.find((b) => b.id === sold.kids[0])).toMatchObject({
      status: 'revoked',
      discarded: { reason: 'ZZ TEST issued twice', byName: expect.any(String), at: expect.any(String) },
    });
    expect(bands.find((b) => b.id === sold.adults[0])).toMatchObject({ status: 'active', discarded: null });

    const [row] = await db.select().from(band).where(eq(band.id, sold.kids[0]!));
    const scan = await ctx.app.inject({
      method: 'GET',
      url: `/sales/band-holder?branchId=${centralId}&band=${encodeURIComponent(row!.code)}`,
      headers: { cookie: reception },
    });
    expect(scan.statusCode, scan.body).toBe(200);
    expect(scan.json()).toMatchObject({
      found: true,
      status: 'revoked',
      bandId: sold.kids[0],
      // Both the discard's fields and the gate rules' fields survive the read's response schema.
      saleId: sold.saleId,
      shortCode: expect.any(String),
      validUntil: null,
      discarded: { reason: 'ZZ TEST issued twice' },
    });
  });

  it('a second discard is refused, and the same key again answers the first', async () => {
    const again = await discard(sold.kids[0]!, reception);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('BAND_NOT_ACTIVE');

    const key = newId();
    const first = await discard(sold.adults[0]!, reception, {}, key);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const replay = await discard(sold.adults[0]!, reception, {}, key);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(
      await db.select().from(bandEvent).where(and(eq(bandEvent.bandId, sold.adults[0]!), eq(bandEvent.kind, 'revoked'))),
    ).toHaveLength(1);
  });

  it('the gate refuses a discarded band with its wording for a band no longer valid', async () => {
    const [row] = await db.select().from(band).where(eq(band.id, sold.adults[0]!));
    const [details] = await withBandGateDetails(db, [row!]);
    expect(details!.status).toBe('revoked');
    expect(details).not.toHaveProperty('childEntryAllowed');
    // What the box does with a band its deny list names (`deny_list.revokedBands`).
    const decision = decideGate({
      code: row!.code,
      direction: 'entry',
      key: currentBandKey(),
      lookup: () => ({ state: 'revoked', kind: 'adult', gateAccess: true }),
      inside: () => false,
      unknownMeans: 'not_found',
    });
    expect(decision).toMatchObject({ open: false, reason: 'BAND_REVOKED' });
  });

  it('needs pos:band:discard at the band\'s branch', async () => {
    const s = await sell(0, 1);
    const staffless = await ctx.app.inject({
      method: 'POST',
      url: `/bands/${s.adults[0]}/discard`,
      headers: { 'idempotency-key': newId() },
      payload: {},
    });
    expect(staffless.statusCode).toBe(401);
    const manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
    const ok = await discard(s.adults[0]!, manager);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });

  it('a band under an open drop-off stay is refused; once the stay ends it can be discarded', async () => {
    const s = await sell(1, 1);
    const kid = s.kids[0]!;
    const [reg] = await db
      .insert(registration)
      .values({ id: newId(), operatorId, branchId: centralId, guardianName: 'ZZ TEST Guardian' })
      .returning({ id: registration.id });
    const stayId = newId();
    await db.insert(checkin).values({
      id: stayId,
      operatorId,
      branchId: centralId,
      registrationId: reg!.id,
      childName: 'ZZ TEST Child',
      childAgeYears: 6,
      service: 'drop_off',
      status: 'in_park',
      checkedInAt: new Date(),
      bandId: kid,
    });
    const refused = await discard(kid, reception);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('BAND_HAS_ACTIVE_STAY');
    const [still] = await db.select().from(band).where(eq(band.id, kid));
    expect(still!.status).toBe('active');

    await db.update(checkin).set({ status: 'out', checkedOutAt: new Date() }).where(eq(checkin.id, stayId));
    const ok = await discard(kid, reception);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });

  it('an unknown band is not found', async () => {
    const res = await discard(newId(), reception);
    expect(res.status).toBe(404);
  });
});
