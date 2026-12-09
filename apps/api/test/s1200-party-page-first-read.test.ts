import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { box, branch, station } from '@oto/db';
import {
  addDaysToIsoDate,
  businessDate,
  newId,
  parseDayStart,
  type EventDayAnswer,
  type PartyArrivalsAnswer,
  type PartyBookingAnswer,
  type PartySettlePreviewAnswer,
  type PartyWriteAnswer,
} from '@oto/shared';
import type {
  DirectoryEventEditAnswer,
  DirectoryEventEditBody,
  DirectoryOutcome,
  DirectoryPartyBookingAnswer,
  DirectoryPartyBookingBody,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { CENTRAL_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1200 — THE PARTY PAGE OPENED STRAIGHT AFTER A BOOKING MADE AT THE TILL.
 *
 * The till books the party (`POST /parties/bookings`), takes its deposit
 * (`POST /parties/:id/deposits`) and opens its page, which reads at once the
 * day's list (`GET /events`), the party with its plan (`GET /parties/:id`),
 * the Arrivals block (`GET /parties/:id/arrivals`) and the price of settling
 * it (`POST /parties/:id/settle/preview`). The OTO App's side is written as
 * its booking door writes it (`partyBookings.ts`: the event, its empty BEO
 * billing row and the chosen package's snapshot) and its deposit write-back is
 * the app's own code (`eventWrites.ts`); the plan is read through the app's
 * REAL `otoapp_v.event_packages` view, as on staging. Every name is invented.
 */

let ctx: TestContext;
let central: string;
let till: string;
let reception: string;
let T: string;
let appPool: pg.Pool;

const appTenant = newId();
const appCentral = newId();

interface AppEvent {
  id: string;
  tenantId: string;
  isCamp: boolean;
  branchTimezone: string;
  isParty?: boolean;
}
type AppOutcome<T> = { ok: true; status: number; body: T } | { ok: false; status: number; error: string; message: string };
interface AppWrites {
  findTenantEvent(db: pg.Pool, tenantId: string, eventId: string): Promise<AppEvent | null>;
  editPartyEvent(pool: pg.Pool, event: AppEvent, input: DirectoryEventEditBody): Promise<AppOutcome<DirectoryEventEditAnswer>>;
}
let appWrites: AppWrites;
let bookingSeq = 5000;

const unused = async () =>
  ({ ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const });

/** The package the host chose, as the BEO's package module snapshots it onto the party (satang). */
const PACKAGE = {
  name: 'ZZ TEST After School Party',
  hours: 2,
  kidsIncluded: 10,
  adultsIncluded: 10,
  basePrice: 1_090_000,
  priceWeekday: 1_090_000,
  priceWeekend: 1_290_000,
  extraChildWeekday: 45_000,
  extraChildWeekend: 55_000,
  extraAdultWeekday: 15_000,
  extraAdultWeekend: 20_000,
};

const directory: OtoAppDirectory = {
  configured: true,
  checkinAttendee: unused,
  addAttendee: unused,
  /** What the OTO App's booking door writes, in one transaction (`partyBookings.ts` createPartyBooking). */
  async createPartyBooking(body: DirectoryPartyBookingBody): Promise<DirectoryOutcome<DirectoryPartyBookingAnswer>> {
    const number = `B-${++bookingSeq}`;
    await ctx.db.execute(sql`
      insert into otoapp.core_events
        (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
         num_children, num_adults, child_name, booking_name, parent_name,
         whatsapp_phone_raw, whatsapp_phone_e164, whatsapp_parse_valid, status,
         booking_number, guest_orders_paid_by, pos_created_by_name, created_at, updated_at)
      values (${body.id}, ${appTenant}, ${appCentral}, 'birthday', ${`${body.childName}'s birthday`}, ${body.eventDate},
              ${body.startTime}, '16:00', ${body.kids ?? null}, ${body.adults ?? null}, ${body.childName ?? null},
              ${body.hostName ?? null}, ${body.hostName ?? null}, ${body.contactPhone}, ${body.contactPhone}, true, 'upcoming',
              ${number}, ${body.guestOrdersPaidBy}, ${body.createdByName},
              (now() at time zone 'UTC'), (now() at time zone 'UTC'))`);
    await ctx.db.execute(sql`insert into otoapp.beo_event_billing (event_id) values (${body.id}) on conflict (event_id) do nothing`);
    await ctx.db.execute(sql`
      insert into otoapp.beo_package_snapshots
        (event_id, package_name, base_price, kids_included, adults_included, socks_included, hours,
         price_weekday, price_weekend, extra_child_weekday, extra_child_weekend, extra_adult_weekday, extra_adult_weekend)
      values (${body.id}, ${PACKAGE.name}, ${PACKAGE.basePrice}, ${PACKAGE.kidsIncluded}, ${PACKAGE.adultsIncluded}, 0, ${PACKAGE.hours},
              ${PACKAGE.priceWeekday}, ${PACKAGE.priceWeekend}, ${PACKAGE.extraChildWeekday}, ${PACKAGE.extraChildWeekend},
              ${PACKAGE.extraAdultWeekday}, ${PACKAGE.extraAdultWeekend})`);
    return {
      ok: true,
      status: 201,
      body: {
        event: {
          id: body.id,
          bookingNumber: number,
          branchId: appCentral,
          coreBranchId: body.coreBranchId,
          status: 'upcoming',
          statusName: 'Upcoming',
          eventDate: body.eventDate,
          startTime: body.startTime,
          endTime: '16:00',
          packageTemplateId: body.packageTemplateId,
          packageName: PACKAGE.name,
          guestOrdersPaidBy: body.guestOrdersPaidBy,
          createdAt: new Date().toISOString(),
        },
        overlapCount: 0,
        replayed: false,
      },
    };
  },
  async editEvent(eventId, body): Promise<DirectoryOutcome<DirectoryEventEditAnswer>> {
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    const outcome = await appWrites.editPartyEvent(appPool, event, body);
    if (outcome.ok) return { ok: true, status: outcome.status, body: outcome.body };
    return { ok: false, status: outcome.status, code: `OTOAPP_${outcome.error.toUpperCase()}`, message: outcome.message, retryable: outcome.status >= 500 };
  },
};

async function call<T>(method: 'GET' | 'POST', url: string, payload?: unknown, headers: Record<string, string> = {}) {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie: reception, ...headers },
  });
  return { status: res.statusCode, body: res.json() as T };
}

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-first-read')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Central', 'ZZ TEST', ${central})`);
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;
}, 300_000);

afterAll(async () => {
  await appPool?.end();
  await ctx?.close();
  await teardownAll();
});

describe('a party booked at the till, its page opened at once', () => {
  it('reads its package, its plan, its arrivals and its price on the first read', async () => {
    const id = newId();
    const date = addDaysToIsoDate(T, 30);
    const booked = await call<PartyBookingAnswer>(
      'POST',
      '/parties/bookings',
      {
        id,
        branchId: central,
        eventDate: date,
        startTime: '14:00',
        packageTemplateId: newId(),
        contactPhone: '081 234 5678',
        hostName: 'ZZ TEST Host',
        childName: 'ZZ TEST Birthday Kid',
        kids: 3,
        adults: 2,
        guestOrdersPaidBy: 'host_pays',
      },
      { 'idempotency-key': newId() },
    );
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);

    const deposit = await call<PartyWriteAnswer>('POST', `/parties/${id}/deposits`, {
      branchId: central,
      stationId: till,
      paymentId: newId(),
      actionId: newId(),
      amountSatang: 10_000,
      tender: { method: 'cash', kind: 'cash', tenderedSatang: 10_000 },
    });
    expect(deposit.status, JSON.stringify(deposit.body)).toBe(200);

    // The page's reads, at once.
    const day = await call<EventDayAnswer>('GET', `/events?branchId=${central}&date=${date}`);
    expect(day.status).toBe(200);
    const listed = day.body.events.find((e) => e.id === id);
    expect(listed?.type).toBe('party');

    const detail = await call<{ plan: { package: { name: string; priceWeekdaySatang: number } } | null; planStatus: string }>(
      'GET',
      `/parties/${id}?branchId=${central}`,
    );
    expect(detail.status, JSON.stringify(detail.body)).toBe(200);
    expect(detail.body.planStatus).toBe('ready');
    expect(detail.body.plan?.package.name).toBe(PACKAGE.name);

    const arrivals = await call<PartyArrivalsAnswer>('GET', `/parties/${id}/arrivals?branchId=${central}`);
    expect(arrivals.status, JSON.stringify(arrivals.body)).toBe(200);
    expect(arrivals.body.arrivals).toMatchObject({ kidsArrived: 0, adultsArrived: 0, kidsBooked: 3, adultsBooked: 2 });

    const preview = await call<PartySettlePreviewAnswer>('POST', `/parties/${id}/settle/preview`, {
      branchId: central,
      stationId: till,
      kids: 3,
      adults: 2,
      socksGiven: 0,
      addOnIds: [],
      entertainmentIds: [],
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.quote.depositSatang).toBe(10_000);
    expect(preview.body.quote.totalSatang).toBeGreaterThan(0);
  });
});
