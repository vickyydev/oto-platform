import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, box, branch, eventAttendeeLink, eventCheckin, partySettlement, station } from '@oto/db';
import {
  businessDate,
  businessDayEndsAt,
  eventListedOn,
  newId,
  parseDayStart,
  partyArrivalsDisplay,
  partySettleCountsFromArrivals,
  type PartyArrivalAnswer,
  type PartyArrivalsAnswer,
  type PartySettleAnswer,
  type PartySettlePreviewAnswer,
} from '@oto/shared';
import type {
  DirectoryAttendeeAnswer,
  DirectoryAttendeeBody,
  DirectoryCheckinAnswer,
  DirectoryCheckinBody,
  DirectoryEventEditAnswer,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { withBandGateDetails } from '../src/services/band-gate-details';
import { CENTRAL_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1200 (wave 2, arrivals) — PARTY DAY: ONE WRISTBAND PER ARRIVING GUEST.
 *
 * "Issue Kids Band" / "Issue Adult Band" on the party page: one press, one
 * band, one guest, counted against what was booked. Each band is an event
 * check-in of the party, written to the OTO App through its own directory
 * writes (the real `eventWrites.ts`, over the test database's `otoapp`
 * schema). The party's settlement takes its counts from the arrivals and
 * prints no second set of bands. Every name here is invented test data.
 */

let ctx: TestContext;
let central: string;
let till: string;
let reception: string;
let today: string;
let dayEnds: Date;

const appTenant = newId();
const appCentral = newId();

type AppOutcome<T> = { ok: true; status: number; body: T } | { ok: false; status: number; error: string; message: string };
interface AppWrites {
  findTenantEvent(db: pg.Pool, tenantId: string, eventId: string): Promise<unknown>;
  createEventAttendee(pool: pg.Pool, event: unknown, input: DirectoryAttendeeBody): Promise<AppOutcome<DirectoryAttendeeAnswer>>;
  recordAttendeeCheckin(pool: pg.Pool, event: unknown, attendeeId: string, input: DirectoryCheckinBody): Promise<AppOutcome<DirectoryCheckinAnswer>>;
}
let appWrites: AppWrites;
let appPool: pg.Pool;

function asOutcome<T>(outcome: AppOutcome<T>): DirectoryOutcome<T> {
  if (outcome.ok) return { ok: true, status: outcome.status, body: outcome.body };
  return { ok: false, status: outcome.status, code: `OTOAPP_${outcome.error.toUpperCase()}`, message: outcome.message, retryable: outcome.status >= 500 };
}

const directory: OtoAppDirectory = {
  configured: true,
  async addAttendee(eventId, body) {
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    return asOutcome(await appWrites.createEventAttendee(appPool, event, body));
  },
  async checkinAttendee(eventId, attendeeId, body) {
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    return asOutcome(await appWrites.recordAttendeeCheckin(appPool, event, attendeeId, body));
  },
  async editEvent(): Promise<DirectoryOutcome<DirectoryEventEditAnswer>> {
    return { ok: true, status: 200, body: { replayed: false } as unknown as DirectoryEventEditAnswer };
  },
};

/** A small package, so a few presses go beyond it: 2 children and 1 adult included. */
const SMALL = {
  template_id: 'zz-test-small-party',
  name: 'ZZ TEST Small Party',
  hours: 3,
  kids_included: 2,
  adults_included: 1,
  socks_included: 0,
  price_weekday_satang: 500_000,
  price_weekend_satang: 600_000,
  extra_child_weekday_satang: 30_000,
  extra_child_weekend_satang: 40_000,
  extra_adult_weekday_satang: 10_000,
  extra_adult_weekend_satang: 20_000,
  included_lines: [{ label: 'Table reservation' }],
};

async function call<T>(method: 'GET' | 'POST', url: string, payload?: unknown) {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie: reception, 'x-oto-action-id': newId() },
  });
  return { status: res.statusCode, body: res.json() as T, headers: res.headers };
}

async function appParty(id: string, o: { date?: string; status?: string; kids?: number; adults?: number } = {}) {
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Party', ${o.date ?? today}, '13:00', '16:00',
      5000, 0, 'ZZ TEST Child', 'ZZ TEST Host', ${o.kids ?? 3}, ${o.adults ?? 2}, ${o.status ?? 'upcoming'},
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
}

async function appPlan(eventId: string, o: { kids?: number | null; adults?: number | null } = {}) {
  await ctx.db.execute(sql`
    insert into zz_party_contract.event_packages values (
      ${eventId}, ${central}::uuid, ${today}::date, '13:00'::time, '16:00'::time,
      ${JSON.stringify(SMALL)}::jsonb,
      ${JSON.stringify({ kids_expected: o.kids ?? null, adults_expected: o.adults ?? null })}::jsonb,
      '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      ${JSON.stringify({ kids_food_time: null, adults_food_time: null, ready_offset_minutes: 20, slips_time: null })}::jsonb,
      ${JSON.stringify({ deposit_satang: 0, pos_sale_id: null })}::jsonb)`);
}

const arrive = (eventId: string, kind: 'kid' | 'adult', arrivalId: string = newId()) =>
  call<PartyArrivalAnswer & { error?: { code: string } }>('POST', `/parties/${eventId}/arrivals`, {
    branchId: central,
    stationId: till,
    kind,
    arrivalId,
  });

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  today = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  dayEnds = businessDayEndsAt(today, hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-arrivals')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Branch', 'ZZ TEST', ${central})`);
  await ctx.db.execute(sql.raw(`
    create schema zz_party_contract;
    create table zz_party_contract.event_packages (
      event_id varchar not null, core_branch_id uuid, party_date date, start_time time, end_time time,
      package jsonb, counts jsonb, add_ons jsonb, entertainment jsonb, set_menu jsonb, bar_items jsonb,
      kitchen jsonb, settlement jsonb);
    drop view if exists otoapp_v.event_packages;
    create view otoapp_v.event_packages as select * from zz_party_contract.event_packages;`));
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;
}, 300_000);

afterAll(async () => {
  await appPool?.end();
  await ctx?.close();
  await teardownAll();
});

// =============================================================================
// The display rules
// =============================================================================

describe('partyArrivalsDisplay — arrived against booked, and who is beyond the package', () => {
  it('reads "Kids 7 / 10" and "Adults 3 / 4", nothing extra inside the package', () => {
    expect(
      partyArrivalsDisplay({ kidsArrived: 7, adultsArrived: 3, kidsBooked: 10, adultsBooked: 4, kidsIncluded: 10, adultsIncluded: 4 }),
    ).toEqual({ kids: 'Kids 7 / 10', adults: 'Adults 3 / 4', extraKids: 0, extraAdults: 0, extra: null });
  });

  it('counts the guests beyond what the package includes, in plain words', () => {
    const d = partyArrivalsDisplay({ kidsArrived: 12, adultsArrived: 5, kidsBooked: 10, adultsBooked: 4, kidsIncluded: 10, adultsIncluded: 4 });
    expect(d.extraKids).toBe(2);
    expect(d.extraAdults).toBe(1);
    expect(d.extra).toBe('+2 extra kids · +1 extra adult');
  });

  it('with no booked count shows the arrivals alone, and with no package measures extras against what was booked', () => {
    expect(partyArrivalsDisplay({ kidsArrived: 2, adultsArrived: 0, kidsBooked: null, adultsBooked: null, kidsIncluded: null, adultsIncluded: null })).toMatchObject({
      kids: 'Kids 2',
      adults: 'Adults 0',
      extra: null,
    });
    expect(partyArrivalsDisplay({ kidsArrived: 4, adultsArrived: 0, kidsBooked: 3, adultsBooked: 1, kidsIncluded: null, adultsIncluded: null }).extra).toBe(
      '+1 extra kid',
    );
  });

  it('settles with the arrivals, never fewer than the package includes; none at all keeps the counts staff confirm', () => {
    expect(partySettleCountsFromArrivals({ kids: 0, adults: 0 }, { kidsIncluded: 10, adultsIncluded: 4 })).toBeNull();
    expect(partySettleCountsFromArrivals({ kids: 12, adults: 2 }, { kidsIncluded: 10, adultsIncluded: 4 })).toEqual({ kids: 12, adults: 4 });
    expect(partySettleCountsFromArrivals({ kids: 0, adults: 1 }, { kidsIncluded: 0, adultsIncluded: 0 })).toEqual({ kids: 1, adults: 1 });
  });
});

// =============================================================================
// One band per press
// =============================================================================

describe('POST /parties/:id/arrivals — one band for one arriving guest', () => {
  const party = newId();
  const firstKid = newId();
  let kidBandId: string;

  it('reads nobody arrived yet against the party\'s counts and the package', async () => {
    await appParty(party);
    await appPlan(party, { kids: 3, adults: 2 });
    const res = await call<PartyArrivalsAnswer>('GET', `/parties/${party}/arrivals?branchId=${central}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.arrivals).toEqual({
      eventId: party,
      kidsArrived: 0,
      adultsArrived: 0,
      kidsBooked: 3,
      adultsBooked: 2,
      kidsIncluded: 2,
      adultsIncluded: 1,
    });
  });

  it('a kids band: one band, no name asked, printed at the till, counted; a party band of the party\'s event', async () => {
    const res = await arrive(party, 'kid', firstKid);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.replayed).toBe(false);
    expect(res.body.arrival).toMatchObject({ id: firstKid, kind: 'kid', guestName: 'Guest 1', bandShortCode: expect.stringMatching(/^T1-/) });
    expect(res.body.printJobs).toHaveLength(1);
    expect(res.body.arrivals).toMatchObject({ kidsArrived: 1, adultsArrived: 0 });

    const bands = await ctx.db.select().from(band).where(eq(band.eventCheckinId, firstKid));
    expect(bands).toHaveLength(1);
    expect(bands[0]).toMatchObject({ kind: 'kid', gateAccess: false, saleId: null, status: 'active' });
    kidBandId = bands[0]!.id;
    const [checkin] = await ctx.db.select().from(eventCheckin).where(eq(eventCheckin.id, firstKid));
    expect(checkin).toMatchObject({ otoappEventId: party, attendanceDate: today, childName: 'Guest 1', kidBandId, parentBandId: null });
    // The guest is on the party at no price, written to the OTO App, and the check-in with them.
    const [link] = await ctx.db.select().from(eventAttendeeLink).where(eq(eventAttendeeLink.id, checkin!.linkId!));
    expect(link).toMatchObject({ billing: 'free', priceSnapshotSatang: 0, syncState: 'synced' });
    expect(checkin!.syncState).toBe('synced');
    const [audited] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'party.arrival'), eq(auditLog.entityId, firstKid)));
    expect(audited?.after).toMatchObject({ eventId: party, kind: 'kid', guestName: 'Guest 1', bandId: kidBandId });
  });

  it('an adult band: one adult band only, which opens the gate', async () => {
    const id = newId();
    const res = await arrive(party, 'adult', id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.arrival).toMatchObject({ kind: 'adult', guestName: 'Adult guest 1' });
    const bands = await ctx.db.select().from(band).where(eq(band.eventCheckinId, id));
    expect(bands).toHaveLength(1);
    expect(bands[0]).toMatchObject({ kind: 'adult', gateAccess: true });
    expect(res.body.arrivals).toMatchObject({ kidsArrived: 1, adultsArrived: 1 });
  });

  it('the same press again answers what it made, and issues no second band', async () => {
    const res = await arrive(party, 'kid', firstKid);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.replayed).toBe(true);
    expect(res.headers['x-oto-replay']).toBe('true');
    expect(res.body.arrival).toMatchObject({ id: firstKid, guestName: 'Guest 1' });
    expect(await ctx.db.select().from(band).where(eq(band.eventCheckinId, firstKid))).toHaveLength(1);
    expect(res.body.arrivals).toMatchObject({ kidsArrived: 1, adultsArrived: 1 });
  });

  it("a party band is good at the gate for the party's whole day, and stops after it", async () => {
    const [row] = await ctx.db.select().from(band).where(eq(band.id, kidBandId));
    const [details] = await withBandGateDetails(ctx.db, [row!]);
    expect(details!.validUntil).toBe(dayEnds.toISOString());
  });

  it('guests beyond the package are counted as extra, not charged at the door', async () => {
    await arrive(party, 'kid');
    const third = await arrive(party, 'kid');
    expect(third.body.arrival.guestName).toBe('Guest 3');
    expect(third.body.arrivals).toMatchObject({ kidsArrived: 3, kidsIncluded: 2 });
    expect(partyArrivalsDisplay(third.body.arrivals).extra).toBe('+1 extra kid');
  });

  it('settling takes the arrivals as the counts, charges the extra guests at the package price, and prints no second set of bands', async () => {
    const extra = await arrive(party, 'adult');
    expect(extra.body.arrivals).toMatchObject({ kidsArrived: 3, adultsArrived: 2 });
    // The till sends the package's counts; the arrivals win.
    const preview = await call<PartySettlePreviewAnswer>('POST', `/parties/${party}/settle/preview`, {
      branchId: central,
      stationId: till,
      kids: 2,
      adults: 1,
      socksGiven: 0,
      addOnIds: [],
      entertainmentIds: [],
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.quote).toMatchObject({ extraChildren: 1, extraAdults: 1 });
    const unit = preview.body.quote.rateMode === 'weekend' ? { kid: 40_000, adult: 20_000 } : { kid: 30_000, adult: 10_000 };
    expect(preview.body.quote.extraChildrenSatang).toBe(unit.kid);
    expect(preview.body.quote.extraAdultsSatang).toBe(unit.adult);

    const settled = await call<PartySettleAnswer>('POST', `/parties/${party}/settle`, {
      branchId: central,
      stationId: till,
      settlementId: newId(),
      saleId: newId(),
      kids: 2,
      adults: 1,
      socksGiven: 0,
      addOnIds: [],
      entertainmentIds: [],
      expectedTotalSatang: preview.body.quote.totalSatang,
    });
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    const [row] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.id, settled.body.settlement.id));
    expect(row).toMatchObject({ kids: 3, adults: 2 });

    const fin = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${settled.body.sale.id}/finalise`,
      payload: { method: 'cash', tenderedSatang: settled.body.sale.grossSatang },
      headers: { cookie: reception, 'x-oto-action-id': newId() },
    });
    expect(fin.statusCode, fin.body).toBe(200);
    expect((fin.json() as { finalised: boolean }).finalised).toBe(true);
    // Every guest already wears a band: the close prints none.
    expect(await ctx.db.select().from(band).where(eq(band.saleId, settled.body.sale.id))).toHaveLength(0);
  });
});

describe('refusals — nothing written', () => {
  it('a cancelled party, a completed party and a party not on today are refused', async () => {
    const cancelled = newId();
    const completed = newId();
    const tomorrow = newId();
    await appParty(cancelled, { status: 'cancelled' });
    await appParty(completed, { status: 'completed' });
    const next = new Date(`${today}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    await appParty(tomorrow, { date: next.toISOString().slice(0, 10) });
    const before = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(band);

    const a = await arrive(cancelled, 'kid');
    expect(a.status).toBe(409);
    expect(a.body.error?.code).toBe('PARTY_ARRIVAL_CANCELLED');
    const b = await arrive(completed, 'adult');
    expect(b.status).toBe(409);
    expect(b.body.error?.code).toBe('PARTY_ARRIVAL_COMPLETED');
    const c = await arrive(tomorrow, 'kid');
    expect(c.status).toBe(409);
    expect(c.body.error?.code).toBe('PARTY_ARRIVAL_NOT_TODAY');

    const after = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(band);
    expect(after[0]!.n).toBe(before[0]!.n);
  });

  it('a device that is no station issues no band and writes nothing', async () => {
    const party = newId();
    await appParty(party);
    const res = await call<{ error: { code: string } }>('POST', `/parties/${party}/arrivals`, {
      branchId: central,
      kind: 'kid',
      arrivalId: newId(),
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PARTY_ARRIVAL_NO_STATION');
    expect(await ctx.db.select().from(eventCheckin).where(eq(eventCheckin.otoappEventId, party))).toHaveLength(0);
  });
});

// =============================================================================
// SCRUM-1200 — "today" is the branch's business day, not the calendar's
// =============================================================================

describe("SCRUM-1200: a party is on today by the branch's business day", () => {
  const party = (date: string) => ({ type: 'party' as const, startDate: date, endDate: date });
  const BANGKOK = 'Asia/Bangkok';

  it('a party dated today is on in the evening; one dated tomorrow is not', () => {
    const evening = new Date('2026-12-09T11:30:00Z'); // 18:30 in Phuket
    expect(businessDate(evening, BANGKOK, 0)).toBe('2026-12-09');
    expect(eventListedOn(party('2026-12-09'), businessDate(evening, BANGKOK, 0))).toBe(true);
    expect(eventListedOn(party('2026-12-10'), businessDate(evening, BANGKOK, 0))).toBe(false);
  });

  it("after midnight, a day that starts at midnight has moved on; a day the branch keeps open past it has not", () => {
    const afterMidnight = new Date('2026-12-09T17:30:00Z'); // 00:30 on 10 December in Phuket
    expect(eventListedOn(party('2026-12-09'), businessDate(afterMidnight, BANGKOK, 0))).toBe(false);
    expect(eventListedOn(party('2026-12-10'), businessDate(afterMidnight, BANGKOK, 0))).toBe(true);
    // A branch whose day starts at 02:00: 00:30 is still the 9th.
    expect(eventListedOn(party('2026-12-09'), businessDate(afterMidnight, BANGKOK, 120))).toBe(true);
    expect(eventListedOn(party('2026-12-10'), businessDate(afterMidnight, BANGKOK, 120))).toBe(false);
  });

  it("the route reads the branch's own day start: with the old day still open, its party is on and the next day's is not", async () => {
    const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
    const calendarToday = businessDate(new Date(), hkt!.timezone, 0);
    const yesterday = new Date(`${calendarToday}T00:00:00Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const oldDay = yesterday.toISOString().slice(0, 10);
    const onOldDay = newId();
    const onCalendarDay = newId();
    await appParty(onOldDay, { date: oldDay });
    await appParty(onCalendarDay, { date: calendarToday });
    // The branch's day starts at 23:59, so until then the old day is still open.
    await ctx.db.update(branch).set({ businessDayStart: '23:59' }).where(eq(branch.id, central));
    try {
      const open = await arrive(onOldDay, 'kid');
      expect(open.status, JSON.stringify(open.body)).toBe(200);
      const next = await arrive(onCalendarDay, 'kid');
      expect(next.status).toBe(409);
      expect(next.body.error?.code).toBe('PARTY_ARRIVAL_NOT_TODAY');
    } finally {
      await ctx.db.update(branch).set({ businessDayStart: hkt!.businessDayStart }).where(eq(branch.id, central));
    }
  });
});
