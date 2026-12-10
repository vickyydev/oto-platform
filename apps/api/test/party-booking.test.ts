import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, branchHoliday, station } from '@oto/db';
import { newId, type PartyBookingAnswer, type PartyBookingPackagesAnswer } from '@oto/shared';
import type {
  DirectoryBirthdayPackagesAnswer,
  DirectoryOutcome,
  DirectoryPartyBookingAnswer,
  DirectoryPartyBookingBody,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import {
  CENTRAL_BRANCH_CODE,
  CHALONG_BRANCH_CODE,
  CHALONG_MANAGER,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1200 — A BIRTHDAY PARTY BOOKED AT THE POS, the api's half (CONTRACT §3.3).
 *
 * The OTO App's directory is a stub that answers as the contract's door does
 * (§3.1, §3.2): it remembers the ids it made, so the same id again is a replay,
 * and it refuses a fourth party at the same time with the overlap in `details`.
 */

let ctx: TestContext;
let central: string;
let reception: string;
let chalongManager: string;

type Mode = 'make' | 'slot' | 'silent' | 'unmapped';
let mode: Mode = 'make';
const bookingCalls: DirectoryPartyBookingBody[] = [];
const made = new Map<string, DirectoryPartyBookingBody>();
let bookingSeq = 1000;

const PACKAGE_ID = newId();
const SLOT_DETAILS = {
  overlapCount: 3,
  overlapping: [
    { id: newId(), title: 'ZZ TEST one', startTime: '14:00', endTime: '16:00', status: 'upcoming' },
    { id: newId(), title: 'ZZ TEST two', startTime: '14:30', endTime: '16:30', status: 'upcoming' },
    { id: newId(), title: 'ZZ TEST three', startTime: '13:00', endTime: '15:00', status: 'tentative' },
  ],
};

const directory: OtoAppDirectory = {
  configured: true,
  async checkinAttendee() {
    return { ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const };
  },
  async addAttendee() {
    return { ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const };
  },
  async listBirthdayPackages(): Promise<DirectoryOutcome<DirectoryBirthdayPackagesAnswer>> {
    if (mode === 'unmapped') {
      return { ok: false, status: 409, code: 'OTOAPP_BRANCH_NOT_MAPPED', message: 'No app branch', retryable: false };
    }
    return {
      ok: true,
      status: 200,
      body: {
        packages: [
          {
            templateId: PACKAGE_ID,
            name: 'ZZ TEST Birthday Package',
            description: null,
            includedSummary: '10 kids, 10 adults',
            kidsIncluded: 10,
            adultsIncluded: 10,
            hours: 2,
            priceWeekdaySatang: 1_490_000,
            priceWeekendSatang: 1_690_000,
            extraChildWeekdaySatang: 45_000,
            extraChildWeekendSatang: null,
            extraAdultWeekdaySatang: null,
            extraAdultWeekendSatang: null,
            sortOrder: 0,
          },
        ],
      },
    };
  },
  async createPartyBooking(body): Promise<DirectoryOutcome<DirectoryPartyBookingAnswer>> {
    bookingCalls.push(body);
    if (mode === 'silent') {
      return { ok: false, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'The OTO App did not answer', retryable: true };
    }
    if (mode === 'slot') {
      return {
        ok: false,
        status: 409,
        code: 'OTOAPP_PARTY_SLOT_NEEDS_APPROVAL',
        message: 'Three parties already overlap this time',
        retryable: false,
        details: SLOT_DETAILS,
      };
    }
    const replayed = made.has(body.id);
    if (!replayed) made.set(body.id, body);
    const number = replayed ? 'B-replay' : `B-${++bookingSeq}`;
    return {
      ok: true,
      status: replayed ? 200 : 201,
      body: {
        event: {
          id: body.id,
          bookingNumber: number,
          branchId: 'app-branch',
          coreBranchId: body.coreBranchId,
          status: 'upcoming',
          statusName: 'Upcoming',
          eventDate: body.eventDate,
          startTime: body.startTime,
          endTime: '16:00',
          packageTemplateId: body.packageTemplateId,
          packageName: 'ZZ TEST Birthday Package',
          guestOrdersPaidBy: body.guestOrdersPaidBy,
          createdAt: new Date().toISOString(),
        },
        overlapCount: 2,
        replayed,
      },
    };
  },
};

const bookingBody = (o: Record<string, unknown> = {}) => ({
  id: newId(),
  branchId: central,
  eventDate: '2099-12-21',
  startTime: '14:00',
  packageTemplateId: PACKAGE_ID,
  contactPhone: '081 234 5678',
  hostName: 'ZZ TEST Host',
  childName: 'ZZ TEST Child',
  kids: 12,
  adults: 8,
  guestOrdersPaidBy: 'guests_pay',
  ...o,
});

async function book(cookie: string, payload: unknown, key = newId()) {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/parties/bookings',
    payload: payload as Record<string, unknown>,
    headers: { cookie, 'idempotency-key': key },
  });
  return { status: res.statusCode, body: res.json() as PartyBookingAnswer & { error?: { code: string; message: string; details?: unknown } }, headers: res.headers };
}

const auditsOf = (id: string) =>
  ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'party.booking.create'), eq(auditLog.entityId, id)));

beforeAll(async () => {
  ctx = await createTestContext();
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  chalongManager = await signInAs(ctx.app, CHALONG_MANAGER.phone, CHALONG_MANAGER.password);
  await ctx.db.insert(branchHoliday).values({ id: newId(), branchId: central, name: 'ZZ TEST holiday', startsOn: '2099-12-23', endsOn: '2099-12-23' });
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

beforeEach(() => {
  mode = 'make';
  bookingCalls.length = 0;
});

describe('GET /parties/booking/packages', () => {
  const read = async (date: string) => {
    const res = await ctx.app.inject({ method: 'GET', url: `/parties/booking/packages?branchId=${central}&date=${date}`, headers: { cookie: reception } });
    return { status: res.statusCode, body: res.json() as PartyBookingPackagesAnswer };
  };

  it('prices a weekday at the weekday price', async () => {
    // 2099-12-21 is a Monday.
    const { status, body } = await read('2099-12-21');
    expect(status).toBe(200);
    expect(body.rateMode).toBe('weekday');
    expect(body.packages[0]).toMatchObject({ priceSatang: 1_490_000, extraChildSatang: 45_000, extraAdultSatang: null, kidsIncluded: 10 });
  });

  it('prices a Saturday and a branch holiday at the weekend price', async () => {
    const saturday = await read('2099-12-19');
    expect(saturday.body.rateMode).toBe('weekend');
    expect(saturday.body.packages[0]).toMatchObject({ priceSatang: 1_690_000, extraChildSatang: 45_000 });
    const holiday = await read('2099-12-23');
    expect(holiday.body.rateMode).toBe('weekend');
    expect(holiday.body.packages[0]!.priceSatang).toBe(1_690_000);
  });

  it('says so when the branch has no OTO App branch', async () => {
    mode = 'unmapped';
    const res = await ctx.app.inject({ method: 'GET', url: `/parties/booking/packages?branchId=${central}&date=2099-12-21`, headers: { cookie: reception } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('PARTY_BRANCH_NOT_MAPPED');
  });
});

describe('POST /parties/bookings', () => {
  it('books the party in the OTO App with the phone in E.164, and records it', async () => {
    const payload = bookingBody();
    const { status, body } = await book(reception, payload);
    expect(status).toBe(201);
    expect(body).toMatchObject({ eventId: payload.id, overlapCount: 2, replayed: false });
    expect(body.bookingNumber).toMatch(/^B-\d+$/);
    expect(bookingCalls).toHaveLength(1);
    expect(bookingCalls[0]).toMatchObject({
      id: payload.id,
      coreBranchId: central,
      contactPhone: '+66812345678',
      guestOrdersPaidBy: 'guests_pay',
      kids: 12,
      adults: 8,
    });
    expect(bookingCalls[0]!.createdByName.length).toBeGreaterThan(0);
    const audits = await auditsOf(payload.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]!.branchId).toBe(central);
    const after = audits[0]!.after as Record<string, unknown>;
    expect(after.contactPhone).toBe('…5678');
    expect(JSON.stringify(after)).not.toContain('812345678');
    expect(after.bookingNumber).toBe(body.bookingNumber);
  });

  it('SCRUM-1200: keeps the till it was booked at in its audit row; a station not of the branch is not kept, and never refuses the booking', async () => {
    const [till] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T2')));
    const atTill = bookingBody({ stationId: till!.id });
    expect((await book(reception, atTill)).status).toBe(201);
    expect(((await auditsOf(atTill.id))[0]!.after as Record<string, unknown>).stationId).toBe(till!.id);
    // The OTO App is not told the till: it is the platform's to route the slips by.
    expect(bookingCalls[0]).not.toHaveProperty('stationId');

    const chalong = await branchIdByCode(ctx.db, CHALONG_BRANCH_CODE);
    const [away] = await ctx.db.select().from(station).where(eq(station.branchId, chalong)).limit(1);
    const elsewhere = bookingBody({ stationId: away!.id });
    expect((await book(reception, elsewhere)).status).toBe(201);
    expect(((await auditsOf(elsewhere.id))[0]!.after as Record<string, unknown>).stationId).toBeNull();

    // No till named, and a session with no station: none kept.
    const none = bookingBody();
    expect((await book(reception, none)).status).toBe(201);
    expect(((await auditsOf(none.id))[0]!.after as Record<string, unknown>).stationId).toBeNull();
  });

  it('answers the same id again as a replay and records nothing new', async () => {
    const payload = bookingBody({ guestOrdersPaidBy: 'host_pays' });
    expect((await book(reception, payload)).status).toBe(201);
    const again = await book(reception, payload, newId());
    expect(again.status).toBe(200);
    expect(again.headers['x-oto-replay']).toBe('true');
    expect(again.body.replayed).toBe(true);
    expect(await auditsOf(payload.id)).toHaveLength(1);
  });

  it('refuses a phone it cannot read, and asks the OTO App nothing', async () => {
    const { status, body } = await book(reception, bookingBody({ contactPhone: '12' }));
    expect(status).toBe(422);
    expect(body.error!.code).toBe('PARTY_BOOKING_PHONE');
    expect(bookingCalls).toHaveLength(0);
  });

  it('refuses a booking without the host answer', async () => {
    const { guestOrdersPaidBy: _omit, ...payload } = bookingBody();
    const { status } = await book(reception, payload);
    expect(status).toBe(400);
    expect(bookingCalls).toHaveLength(0);
  });

  it('passes a fourth party at the same time through with the overlap, and records nothing', async () => {
    mode = 'slot';
    const payload = bookingBody();
    const { status, body } = await book(reception, payload);
    expect(status).toBe(409);
    expect(body.error!.code).toBe('PARTY_SLOT_NEEDS_APPROVAL');
    expect(body.error!.details).toEqual(SLOT_DETAILS);
    expect(await auditsOf(payload.id)).toHaveLength(0);
  });

  it('sends a manager approval with the booking when the till has one', async () => {
    const approvalRequestId = newId();
    const { status } = await book(reception, bookingBody({ approvalRequestId }));
    expect(status).toBe(201);
    expect(bookingCalls[0]!.approvalRequestId).toBe(approvalRequestId);
  });

  it('says the OTO App did not answer, with nothing made', async () => {
    mode = 'silent';
    const { status, body } = await book(reception, bookingBody());
    expect(status).toBe(503);
    expect(body.error!.code).toBe('PARTY_BOOKING_UNAVAILABLE');
  });

  it('refuses an account without pos:party:book at the branch', async () => {
    const { status } = await book(chalongManager, bookingBody());
    expect(status).toBe(403);
    expect(bookingCalls).toHaveLength(0);
  });
});
