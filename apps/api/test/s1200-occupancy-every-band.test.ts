import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  band,
  bandEvent,
  branch,
  checkin,
  eventCheckin,
  registration,
  station,
  ticketPackage,
  type Db,
} from '@oto/db';
import { mintBandCode, newId, ulidFromUuid } from '@oto/shared';
import { currentBandKey } from '../src/services/bands';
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
 * SCRUM-1200 — LIVE OCCUPANCY COUNTS EVERY BAND THAT ENTERED.
 *
 * The owner's rule: when the system sees the entrance or check-in of any sold
 * band, that person is inside until checked out. A band is inside from its
 * own entrance until its exit, the end of its stay, its revoke or discard, or
 * the end of the day; a band that never passed the gate follows its group,
 * and a party's bands (every event check-in of one party) are one group. The
 * passages are written into `pos.band_event` as the gate's sync handler writes
 * them, as `occupancy.test.ts` does. Every name here is invented test data.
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

/** One party guest's arrival: its own event check-in of the party, with one band, as `POST /parties/:id/arrivals` makes it. */
async function partyArrival(partyId: string, kind: 'kid' | 'adult', date: string): Promise<string> {
  const checkinId = newId();
  await db.insert(eventCheckin).values({
    id: checkinId,
    operatorId,
    branchId: centralId,
    otoappEventId: partyId,
    attendeeId: newId(),
    eventType: 'party',
    attendanceDate: date,
    childName: kind === 'kid' ? 'ZZ TEST Guest' : 'ZZ TEST Adult guest',
    parentAttending: kind === 'adult',
    eventTitle: 'ZZ TEST Party',
    checkedInAt: new Date(`${date}T09:00:00+07:00`),
  });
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
  return id;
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

describe('every band that entered counts (SCRUM-1200)', () => {
  // SCRUM-1206: the family's kids bands open the entrance by themselves, so
  // each child counts from their own scan, not from the adult's.
  it('an ordinary family: each child counts from their own scan, and goes out with the last adult', async () => {
    const day = '2032-02-02';
    const s = await sell(2, 1);
    expect(await count(bkk(day, '09:59'))).toEqual({ adults: 0, kids: 0, total: 0 });
    await pass(s.adults[0]!, 'entry', bkk(day, '10:00'));
    expect(await count(bkk(day, '10:01'))).toEqual({ adults: 1, kids: 0, total: 1 });
    await pass(s.kids[0]!, 'entry', bkk(day, '10:01'));
    await pass(s.kids[1]!, 'entry', bkk(day, '10:02'));
    expect(await count(bkk(day, '10:03'))).toEqual({ adults: 1, kids: 2, total: 3 });
    await pass(s.adults[0]!, 'exit', bkk(day, '11:00'));
    expect(await count(bkk(day, '11:01'))).toEqual({ adults: 0, kids: 0, total: 0 });
    // Back in: only the child who scanned again is inside.
    await pass(s.adults[0]!, 'entry', bkk(day, '12:00'));
    await pass(s.kids[1]!, 'entry', bkk(day, '12:00'));
    expect(await count(bkk(day, '12:01'))).toEqual({ adults: 1, kids: 1, total: 2 });
  });

  // SCRUM-1206: a party's arriving children scan in on their own bands; an
  // adult of the party inside no longer brings in the ones who did not.
  it("a party's arriving children count from their own scans, and go out when the PARTY's adults have all left", async () => {
    const day = '2032-02-03';
    const party = newId();
    const kids = [await partyArrival(party, 'kid', day), await partyArrival(party, 'kid', day), await partyArrival(party, 'kid', day)];
    const adult = await partyArrival(party, 'adult', day);
    const other = await partyArrival(newId(), 'kid', day);
    expect(await count(bkk(day, '13:00'))).toEqual({ adults: 0, kids: 0, total: 0 });
    await pass(adult, 'entry', bkk(day, '13:05'));
    expect(await count(bkk(day, '13:06'))).toEqual({ adults: 1, kids: 0, total: 1 });
    await pass(kids[0]!, 'entry', bkk(day, '13:06'));
    await pass(kids[1]!, 'entry', bkk(day, '13:07'));
    // Two of the party's children, and not another party's child.
    expect(await count(bkk(day, '13:08'))).toEqual({ adults: 1, kids: 2, total: 3 });
    await pass(adult, 'exit', bkk(day, '15:00'));
    expect(await count(bkk(day, '15:01'))).toEqual({ adults: 0, kids: 0, total: 0 });
    void other;
  });

  it('a child band that scanned in by itself is inside from its entrance, and out when its adults have all left', async () => {
    const day = '2032-02-04';
    const s = await sell(2, 1);
    await pass(s.kids[0]!, 'entry', bkk(day, '10:00'));
    // Only that child: the sibling who never scanned is not inside.
    expect(await count(bkk(day, '10:01'))).toEqual({ adults: 0, kids: 1, total: 1 });
    await pass(s.adults[0]!, 'entry', bkk(day, '10:10'));
    // SCRUM-1206: the adult does not bring in the sibling who never scanned.
    expect(await count(bkk(day, '10:11'))).toEqual({ adults: 1, kids: 1, total: 2 });
    await pass(s.adults[0]!, 'exit', bkk(day, '12:00'));
    expect(await count(bkk(day, '12:01'))).toEqual({ adults: 0, kids: 0, total: 0 });
    // The next day starts again.
    expect(await count(bkk('2032-02-05', '10:00'))).toEqual({ adults: 0, kids: 0, total: 0 });
  });

  it('a drop-off child stays counted after the parent left, until checked out', async () => {
    const day = '2032-02-06';
    const s = await sell(1, 1);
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
      checkedInAt: bkk(day, '10:00'),
      bandId: s.kids[0]!,
      saleId: s.saleId,
    });
    await pass(s.adults[0]!, 'entry', bkk(day, '09:55'));
    expect(await count(bkk(day, '10:01'))).toEqual({ adults: 1, kids: 1, total: 2 });
    await pass(s.adults[0]!, 'exit', bkk(day, '10:05'));
    expect(await count(bkk(day, '10:06'))).toEqual({ adults: 0, kids: 1, total: 1 });
    await db.update(checkin).set({ status: 'out', checkedOutAt: bkk(day, '12:00') }).where(eq(checkin.id, stayId));
    expect(await count(bkk(day, '12:01'))).toEqual({ adults: 0, kids: 0, total: 0 });
  });

  it('a discarded band is not counted, adult or child', async () => {
    const day = '2032-02-07';
    const s = await sell(1, 2);
    await pass(s.adults[0]!, 'entry', bkk(day, '10:00'));
    await pass(s.adults[1]!, 'entry', bkk(day, '10:00'));
    await pass(s.kids[0]!, 'entry', bkk(day, '10:00'));
    expect(await count(bkk(day, '10:01'))).toEqual({ adults: 2, kids: 1, total: 3 });
    const discard = (bandId: string) =>
      ctx.app.inject({
        method: 'POST',
        url: `/bands/${bandId}/discard`,
        headers: { cookie: receptionCookie, 'idempotency-key': newId() },
        payload: { reason: 'ZZ TEST issued by mistake' },
      });
    expect((await discard(s.adults[1]!)).statusCode).toBe(200);
    expect(await count(bkk(day, '10:02'))).toEqual({ adults: 1, kids: 1, total: 2 });
    expect((await discard(s.kids[0]!)).statusCode).toBe(200);
    expect(await count(bkk(day, '10:03'))).toEqual({ adults: 1, kids: 0, total: 1 });
  });

  it('with the gate rules (SCRUM-1205): a staff exit pass is not a passage; the exit it lets through, or one inside the grace, counts the group out once', async () => {
    const day = '2032-02-08';
    // Two hours of play from 10:00: the play ends at 12:00, the exit grace at 12:15.
    const late = await sell(1, 1);
    const grace = await sell(1, 1);
    await pass(late.adults[0]!, 'entry', bkk(day, '10:00'));
    await pass(grace.adults[0]!, 'entry', bkk(day, '10:00'));
    await pass(late.kids[0]!, 'entry', bkk(day, '10:00'));
    await pass(grace.kids[0]!, 'entry', bkk(day, '10:00'));
    expect(await count(bkk(day, '10:01'))).toEqual({ adults: 2, kids: 2, total: 4 });
    // Inside the grace the exit lets the guest out normally: that family is out.
    await pass(grace.adults[0]!, 'exit', bkk(day, '12:10'));
    expect(await count(bkk(day, '12:11'))).toEqual({ adults: 1, kids: 1, total: 2 });
    // After the grace staff allow the exit: the pass alone moves nobody.
    await db.insert(bandEvent).values({
      id: newId(),
      bandId: late.adults[0]!,
      kind: 'exit_pass',
      stationId: gateStationId,
      boxId: null,
      detail: { validUntil: bkk(day, '12:40').toISOString(), reason: 'ZZ TEST allowed out', accountId: null },
      createdAt: bkk(day, '12:30'),
    });
    expect(await count(bkk(day, '12:31'))).toEqual({ adults: 1, kids: 1, total: 2 });
    // The exit the pass lets through counts the group out, once.
    await pass(late.adults[0]!, 'exit', bkk(day, '12:32'));
    expect(await count(bkk(day, '12:33'))).toEqual({ adults: 0, kids: 0, total: 0 });
    expect(await count(bkk(day, '13:00'))).toEqual({ adults: 0, kids: 0, total: 0 });
  });
});
