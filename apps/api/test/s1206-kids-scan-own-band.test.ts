import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { band, bandEvent, branch, eventCheckin, station, ticketPackage, type Db } from '@oto/db';
import { mintBandCode, newId, ulidFromUuid } from '@oto/shared';
import { currentBandKey } from '../src/services/bands';
import { childEntryOf } from '../src/services/band-gate-details';
import { liveOccupancy } from '../src/services/occupancy';
import {
  CENTRAL_BRANCH_CODE,
  RECEPTION,
  boxBySlot,
  branchIdByCode,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1206 — THE KIDS SCAN FROM THEIR OWN WRISTBAND.
 *
 * A party's adults let in through the gate, some of its kids' bands scanned:
 * the count holds the adults and only the kids who scanned. A kids band that
 * may open the entrance by itself (the bands the gate is given
 * `childEntryAllowed` for) counts only from its own entrance passage; a kids
 * band that cannot open it keeps following its group's adult; a discarded
 * band never counts. The passages are written into `pos.band_event` as the
 * gate's sync handler writes them, as `occupancy.test.ts` does. Every name
 * here is invented test data.
 */

let ctx: TestContext;
let db: Db;
let centralId: string;
let operatorId: string;
let gateStationId: string;
let gateBoxId: string;
let receptionCookie: string;

async function sell(kids: number, adults: number): Promise<{ saleId: string; adults: string[]; kids: string[] }> {
  const [till] = await db.select().from(station).where(eq(station.codePrefix, 'T1'));
  const [pkg] = await db
    .select()
    .from(ticketPackage)
    .where(and(eq(ticketPackage.branchId, till!.branchId), eq(ticketPackage.name, '2 Hours Play')));
  const saleId = newId();
  const rung = await ctx.app.inject({
    method: 'POST',
    url: '/sales',
    headers: { cookie: receptionCookie },
    payload: { id: saleId, stationId: till!.id, lines: [{ id: newId(), packageId: pkg!.id, kids, adults }] },
  });
  expect(rung.statusCode, rung.body).toBe(200);
  const paid = await ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: receptionCookie }, payload: {} });
  expect(paid.statusCode, paid.body).toBe(200);
  const bands = await db.select().from(band).where(eq(band.saleId, saleId));
  return {
    saleId,
    adults: bands.filter((b) => b.kind === 'adult').map((b) => b.id),
    kids: bands.filter((b) => b.kind === 'kid').map((b) => b.id),
  };
}

/** One event check-in with its bands, as a party arrival or a camp's check-in issues them. */
async function eventGuest(
  eventId: string,
  eventType: 'party' | 'camp',
  date: string,
  kinds: Array<'kid' | 'adult'>,
): Promise<{ checkinId: string; bands: string[] }> {
  const checkinId = newId();
  await db.insert(eventCheckin).values({
    id: checkinId,
    operatorId,
    branchId: centralId,
    otoappEventId: eventId,
    attendeeId: newId(),
    eventType,
    attendanceDate: date,
    childName: 'ZZ TEST Guest',
    parentAttending: kinds.includes('adult'),
    eventTitle: 'ZZ TEST Event',
    checkedInAt: new Date(`${date}T09:00:00+07:00`),
  });
  const bands: string[] = [];
  for (const kind of kinds) {
    const id = newId();
    await db.insert(band).values({
      id,
      operatorId,
      branchId: centralId,
      eventCheckinId: checkinId,
      kind,
      gateAccess: kind === 'adult',
      code: mintBandCode('T1', ulidFromUuid(id), currentBandKey()!),
      status: 'active',
    });
    bands.push(id);
  }
  return { checkinId, bands };
}

const bkk = (date: string, hhmm: string): Date => new Date(`${date}T${hhmm}:00+07:00`);

async function pass(bandId: string, kind: 'entry' | 'exit', at: Date): Promise<void> {
  await db.insert(bandEvent).values({
    id: newId(),
    bandId,
    kind,
    stationId: gateStationId,
    boxId: gateBoxId,
    detail: { direction: kind, side: 'left' },
    createdAt: at,
  });
}

const count = async (now: Date) => {
  const v = await liveOccupancy(db, { operatorId, branchId: centralId, now });
  return { adults: v.adults, kids: v.kids, total: v.total };
};

const discard = (bandId: string) =>
  ctx.app.inject({
    method: 'POST',
    url: `/bands/${bandId}/discard`,
    headers: { cookie: receptionCookie, 'idempotency-key': newId() },
    payload: { reason: 'ZZ TEST issued by mistake' },
  });

beforeAll(async () => {
  ctx = await createTestContext();
  db = ctx.db;
  centralId = await branchIdByCode(db, CENTRAL_BRANCH_CODE);
  const [row] = await db.select({ operatorId: branch.operatorId }).from(branch).where(eq(branch.id, centralId));
  operatorId = row!.operatorId;
  receptionCookie = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  gateBoxId = (await boxBySlot(db, 'virtual-2')).id;
  gateStationId = newId();
  await db.insert(station).values({
    id: gateStationId,
    operatorId,
    branchId: centralId,
    boxId: gateBoxId,
    name: 'ZZ TEST occupancy lane',
    kind: 'gate',
  });
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('the kids scan from their own wristband (SCRUM-1206)', () => {
  it("a party whose four adults entered and three of whose seven kids scanned counts the adults and those three", async () => {
    const day = '2032-03-02';
    const party = newId();
    const adults: string[] = [];
    for (let i = 0; i < 4; i++) adults.push((await eventGuest(party, 'party', day, ['adult'])).bands[0]!);
    const kids: string[] = [];
    for (let i = 0; i < 7; i++) kids.push((await eventGuest(party, 'party', day, ['kid'])).bands[0]!);
    // The rule the gate opens on, and the one the count reads, agree.
    const rows = await db.select().from(band).where(eq(band.id, kids[0]!));
    expect((await childEntryOf(db, rows, bkk(day, '14:00'))).get(kids[0]!)).toBe('allowed');

    for (const a of adults) await pass(a, 'entry', bkk(day, '14:00'));
    // No kid scanned: the adults only.
    expect(await count(bkk(day, '14:01'))).toEqual({ adults: 4, kids: 0, total: 4 });
    for (const k of kids.slice(0, 3)) await pass(k, 'entry', bkk(day, '14:02'));
    expect(await count(bkk(day, '14:03'))).toEqual({ adults: 4, kids: 3, total: 7 });
    // Each kid counts from their own scan.
    await pass(kids[3]!, 'entry', bkk(day, '14:10'));
    expect(await count(bkk(day, '14:09'))).toEqual({ adults: 4, kids: 3, total: 7 });
    expect(await count(bkk(day, '14:11'))).toEqual({ adults: 4, kids: 4, total: 8 });
    // One adult out: the others are still inside, so are the kids.
    await pass(adults[0]!, 'exit', bkk(day, '15:00'));
    expect(await count(bkk(day, '15:01'))).toEqual({ adults: 3, kids: 4, total: 7 });
    // The party's adults all out: its kids go with them.
    for (const a of adults.slice(1)) await pass(a, 'exit', bkk(day, '16:00'));
    expect(await count(bkk(day, '16:01'))).toEqual({ adults: 0, kids: 0, total: 0 });
  });

  it('a checked-out party guest is not counted, scanned or not', async () => {
    const day = '2032-03-03';
    const party = newId();
    const adult = (await eventGuest(party, 'party', day, ['adult'])).bands[0]!;
    const scanned = await eventGuest(party, 'party', day, ['kid']);
    const unscanned = await eventGuest(party, 'party', day, ['kid']);
    await pass(adult, 'entry', bkk(day, '10:00'));
    await pass(scanned.bands[0]!, 'entry', bkk(day, '10:00'));
    expect(await count(bkk(day, '10:01'))).toEqual({ adults: 1, kids: 1, total: 2 });
    await db.update(eventCheckin).set({ checkedOutAt: bkk(day, '11:00') }).where(eq(eventCheckin.id, scanned.checkinId));
    await db.update(eventCheckin).set({ checkedOutAt: bkk(day, '11:00') }).where(eq(eventCheckin.id, unscanned.checkinId));
    expect(await count(bkk(day, '11:01'))).toEqual({ adults: 1, kids: 0, total: 1 });
  });

  it('an ordinary paid family: the kids count when they scan, not when the adult does', async () => {
    const day = '2032-03-04';
    const s = await sell(2, 1);
    await pass(s.adults[0]!, 'entry', bkk(day, '10:00'));
    expect(await count(bkk(day, '10:01'))).toEqual({ adults: 1, kids: 0, total: 1 });
    await pass(s.kids[0]!, 'entry', bkk(day, '10:02'));
    expect(await count(bkk(day, '10:03'))).toEqual({ adults: 1, kids: 1, total: 2 });
    await pass(s.kids[1]!, 'entry', bkk(day, '10:04'));
    expect(await count(bkk(day, '10:05'))).toEqual({ adults: 1, kids: 2, total: 3 });
    await pass(s.adults[0]!, 'exit', bkk(day, '11:00'));
    expect(await count(bkk(day, '11:01'))).toEqual({ adults: 0, kids: 0, total: 0 });
  });

  it("a kids band that cannot open the entrance still counts with its group's adult", async () => {
    const day = '2032-03-05';
    // A camp's check-in: its kids band is not one the gate lets in by itself.
    const camp = await eventGuest(newId(), 'camp', day, ['adult', 'kid']);
    const [adult, kid] = camp.bands as [string, string];
    const rows = await db.select().from(band).where(eq(band.id, kid));
    expect((await childEntryOf(db, rows, bkk(day, '10:00'))).has(kid)).toBe(false);
    expect(await count(bkk(day, '09:59'))).toEqual({ adults: 0, kids: 0, total: 0 });
    await pass(adult, 'entry', bkk(day, '10:00'));
    expect(await count(bkk(day, '10:01'))).toEqual({ adults: 1, kids: 1, total: 2 });
    await pass(adult, 'exit', bkk(day, '11:00'));
    expect(await count(bkk(day, '11:01'))).toEqual({ adults: 0, kids: 0, total: 0 });
  });

  it('a discarded band never counts, whether it scanned or follows an adult', async () => {
    const day = '2032-03-06';
    const s = await sell(1, 1);
    const camp = await eventGuest(newId(), 'camp', day, ['adult', 'kid']);
    await pass(s.adults[0]!, 'entry', bkk(day, '10:00'));
    await pass(s.kids[0]!, 'entry', bkk(day, '10:00'));
    await pass(camp.bands[0]!, 'entry', bkk(day, '10:00'));
    expect(await count(bkk(day, '10:01'))).toEqual({ adults: 2, kids: 2, total: 4 });
    expect((await discard(s.kids[0]!)).statusCode).toBe(200);
    expect((await discard(camp.bands[1]!)).statusCode).toBe(200);
    expect(await count(bkk(day, '10:02'))).toEqual({ adults: 2, kids: 0, total: 2 });
  });
});
