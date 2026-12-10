import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, product, ticketPackage } from '@oto/db';
import {
  customPartyAdultRuleOf,
  customPartyKidUnitOf,
  customPartyProgrammeExtrasOf,
  newId,
  type CustomPartyLine,
  type CustomPartyLinesAnswer,
  type PackagePricingShape,
  type PartyBookingAnswer,
  type PartyBookingPackagesAnswer,
  type PartyBookingProgrammesAnswer,
} from '@oto/shared';
import type {
  DirectoryBirthdayPackagesAnswer,
  DirectoryCustomPartyBuild,
  DirectoryCustomPartyLinesChangeBody,
  DirectoryOutcome,
  DirectoryPartyBookingBody,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { CENTRAL_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1200 — THE CUSTOM PARTY, the api's half (CUSTOM_PARTY_CONTRACT §3, §5.3, §7).
 *
 * The OTO App's directory is a double that answers as the contract's doors do:
 * it lists a fixed package and the Custom Party package (with its add-ons),
 * the programmes, takes a booking with its priced build and keeps it, and
 * reads and changes a booked Custom Party's lines.
 */

let ctx: TestContext;
let central: string;
let reception: string;
const appTenant = newId();
const appCentral = newId();

const FIXED_ID = newId();
const CUSTOM_ID = newId();
const DECOR_CLASSIC = newId();
const ADULT_TABLE = newId();
const MAGIC_SHOW = newId();
const FROM_SHOW = newId();
const CLOWN_SHOW = newId();

const bookingCalls: DirectoryPartyBookingBody[] = [];
const changeCalls: DirectoryCustomPartyLinesChangeBody[] = [];
const made = new Map<string, DirectoryPartyBookingBody>();
const stored = new Map<string, DirectoryCustomPartyBuild>();

const pkgRow = (o: Partial<DirectoryBirthdayPackagesAnswer['packages'][number]>) => ({
  templateId: FIXED_ID,
  name: 'ZZ TEST Classic',
  description: null,
  includedSummary: null,
  kidsIncluded: 10,
  adultsIncluded: 10,
  hours: 3,
  priceWeekdaySatang: 1_490_000,
  priceWeekendSatang: 1_690_000,
  extraChildWeekdaySatang: 45_000,
  extraChildWeekendSatang: null,
  extraAdultWeekdaySatang: null,
  extraAdultWeekendSatang: null,
  sortOrder: 0,
  ...o,
});

const directory: OtoAppDirectory = {
  configured: true,
  async checkinAttendee() {
    return { ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const };
  },
  async addAttendee() {
    return { ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const };
  },
  async listBirthdayPackages(): Promise<DirectoryOutcome<DirectoryBirthdayPackagesAnswer>> {
    return {
      ok: true,
      status: 200,
      body: {
        packages: [
          pkgRow({}),
          pkgRow({
            templateId: CUSTOM_ID,
            name: 'Custom Party',
            kidsIncluded: 0,
            adultsIncluded: 0,
            priceWeekdaySatang: 0,
            priceWeekendSatang: 0,
            extraChildWeekdaySatang: null,
            sortOrder: 3,
            pricingMode: 'custom',
            addOns: [
              { templateLineId: DECOR_CLASSIC, label: 'Decoration Classic', category: 'decoration', unitSatang: 400_000, priceIsFrom: false },
              { templateLineId: ADULT_TABLE, label: 'Adult Table', category: 'reservation', unitSatang: 500_000, priceIsFrom: false },
            ],
          }),
        ],
      },
    };
  },
  async listEntertainmentOptions() {
    return {
      ok: true as const,
      status: 200,
      body: {
        options: [
          { templateId: MAGIC_SHOW, name: 'ZZ TEST Magic show', category: 'show', unitSatang: 300_000, unit: 'session', priceIsFrom: false, durationMinutes: 45, maxKids: 20, extraChildSatang: null },
          { templateId: FROM_SHOW, name: 'ZZ TEST Science show', category: 'show', unitSatang: 250_000, unit: 'session', priceIsFrom: true, durationMinutes: 45, maxKids: 20, extraChildSatang: null },
          { templateId: CLOWN_SHOW, name: 'ZZ TEST Clown show', category: 'show', unitSatang: 400_000, unit: 'session', priceIsFrom: false, durationMinutes: 45, maxKids: 10, extraChildSatang: 15_000 },
        ],
      },
    };
  },
  async createPartyBooking(body) {
    bookingCalls.push(body);
    const replayed = made.has(body.id);
    if (!replayed) {
      made.set(body.id, body);
      if (body.custom) stored.set(body.id, body.custom);
    }
    return {
      ok: true as const,
      status: replayed ? 200 : 201,
      body: {
        event: {
          id: body.id,
          bookingNumber: 'B-2001',
          branchId: appCentral,
          coreBranchId: body.coreBranchId,
          status: 'upcoming',
          statusName: 'Upcoming',
          eventDate: body.eventDate,
          startTime: body.startTime,
          endTime: '14:00',
          packageTemplateId: body.packageTemplateId,
          packageName: body.custom ? 'Custom Party' : 'ZZ TEST Classic',
          guestOrdersPaidBy: body.guestOrdersPaidBy,
          createdAt: new Date().toISOString(),
        },
        overlapCount: 0,
        replayed,
      },
    };
  },
  async readCustomPartyLines(eventId) {
    const c = stored.get(eventId);
    if (!c) return { ok: false as const, status: 404, code: 'OTOAPP_NOT_CUSTOM_PARTY', message: 'not a custom party', retryable: false };
    return { ok: true as const, status: 200, body: { custom: c } };
  },
  async changeCustomPartyLines(eventId, body) {
    changeCalls.push(body);
    const was = stored.get(eventId);
    if (!was) return { ok: false as const, status: 404, code: 'OTOAPP_NOT_CUSTOM_PARTY', message: 'not a custom party', retryable: false };
    stored.set(eventId, { ...body.custom, food: was.food });
    return { ok: true as const, status: 200, body: { custom: stored.get(eventId)! } };
  },
};

let fullDay: { id: string; shape: PackagePricingShape };
let menuItem: { id: string; code: string; name: string; priceSatang: number };

async function call<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: unknown) {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie: reception, 'idempotency-key': newId() },
  });
  return { status: res.statusCode, body: res.json() as T & { error?: { code: string; message: string; details?: Record<string, unknown> } } };
}

/** 2099-12-19 is a Saturday: the weekend rate. */
const SATURDAY = '2099-12-19';

function admission(rate: string, kids: number, adults: number): CustomPartyLine[] {
  const kid = customPartyKidUnitOf(fullDay.shape, rate, 'weekend');
  const adult = customPartyAdultRuleOf(fullDay.shape, rate, 'weekend').unitSatang;
  return [
    { id: newId(), category: 'admission', audience: 'kids', source: { kind: 'ticket_package', ref: fullDay.id }, name: 'Full Day Pass', quantity: kids, unitSatang: kid, priceBasis: 'catalogue', catalogueUnitSatang: kid, totalSatang: kids * kid },
    { id: newId(), category: 'admission', audience: 'adults', source: { kind: 'adult_entry', ref: fullDay.id }, name: 'Adult entry', quantity: adults, unitSatang: adult, priceBasis: 'catalogue', catalogueUnitSatang: adult, totalSatang: adults * adult },
  ];
}

const extras = (): CustomPartyLine[] => [
  { id: newId(), category: 'programme', source: { kind: 'entertainment_template', ref: MAGIC_SHOW }, name: 'ZZ TEST Magic show', quantity: 1, unitSatang: 250_000, priceBasis: 'agreed', catalogueUnitSatang: 300_000, totalSatang: 250_000 },
  { id: newId(), category: 'decoration', source: { kind: 'package_line_template', ref: DECOR_CLASSIC }, name: 'Decoration Classic', quantity: 1, unitSatang: 0, priceBasis: 'free', catalogueUnitSatang: 400_000, totalSatang: 0 },
  { id: newId(), category: 'reservation', source: { kind: 'package_line_template', ref: ADULT_TABLE }, name: 'Adult Table', quantity: 1, unitSatang: 500_000, priceBasis: 'catalogue', catalogueUnitSatang: 500_000, totalSatang: 500_000 },
  { id: newId(), category: 'food', source: { kind: 'menu_product', ref: menuItem.id }, name: menuItem.name, quantity: 2, unitSatang: menuItem.priceSatang, priceBasis: 'catalogue', catalogueUnitSatang: menuItem.priceSatang, totalSatang: 2 * menuItem.priceSatang },
  { id: newId(), category: 'other', source: { kind: 'typed', ref: null }, name: 'ZZ TEST Pinata', quantity: 1, unitSatang: 80_000, priceBasis: 'agreed', catalogueUnitSatang: null, totalSatang: 80_000 },
];

const bookingBody = (o: Record<string, unknown> = {}) => ({
  id: newId(),
  branchId: central,
  eventDate: SATURDAY,
  startTime: '11:00',
  packageTemplateId: CUSTOM_ID,
  contactPhone: '081 234 5678',
  hostName: 'ZZ TEST Host',
  childName: 'ZZ TEST Child',
  guestOrdersPaidBy: 'host_pays',
  ...o,
});

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [t] = await ctx.db
    .select({ id: ticketPackage.id, prices: ticketPackage.prices, adultRules: ticketPackage.adultRules })
    .from(ticketPackage)
    .where(and(eq(ticketPackage.branchId, central), eq(ticketPackage.name, 'Full Day Pass'), isNull(ticketPackage.archivedAt)));
  fullDay = { id: t!.id, shape: { prices: t!.prices as PackagePricingShape['prices'], adultRules: t!.adultRules as PackagePricingShape['adultRules'] } };
  const [m] = await ctx.db
    .select({ id: product.id, code: product.code, name: product.name, priceSatang: product.priceSatang, weekend: product.priceWeekendSatang })
    .from(product)
    .where(and(eq(product.kind, 'menu'), isNotNull(product.code), isNull(product.priceWeekendSatang), isNull(product.archivedAt)))
    .limit(1);
  menuItem = { id: m!.id, code: m!.code!, name: m!.name, priceSatang: m!.priceSatang };
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-custom')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Branch', 'ZZ TEST', ${central})`);
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

beforeEach(() => {
  bookingCalls.length = 0;
  changeCalls.length = 0;
});

describe('the Custom Party in the package list and the programmes', () => {
  it('lists the Custom Party package with its add-ons and the fixed one as fixed', async () => {
    const { status, body } = await call<PartyBookingPackagesAnswer>('GET', `/parties/booking/packages?branchId=${central}&date=${SATURDAY}`);
    expect(status).toBe(200);
    expect(body.packages[0]).toMatchObject({ templateId: FIXED_ID, pricingMode: 'fixed', addOns: [], priceSatang: 1_690_000 });
    expect(body.packages[1]).toMatchObject({ templateId: CUSTOM_ID, pricingMode: 'custom', priceSatang: 0 });
    expect(body.packages[1]!.addOns).toHaveLength(2);
  });

  it('serves the programmes', async () => {
    const { status, body } = await call<PartyBookingProgrammesAnswer>('GET', `/parties/booking/programmes?branchId=${central}`);
    expect(status).toBe(200);
    expect(body.programmes.map((p) => p.name)).toEqual(['ZZ TEST Magic show', 'ZZ TEST Science show', 'ZZ TEST Clown show']);
  });
});

describe('POST /parties/bookings with a Custom Party', () => {
  it('prices a Thai party of 10 kids and 15 adults on a Saturday: 10 adults free, the build reaches the app, one audit row', async () => {
    const lines = [...admission('thai', 10, 15), ...extras()];
    const body = bookingBody({ kids: 99, adults: 99, custom: { guestRate: 'thai', lines } });
    const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', body);
    expect(res.status).toBe(201);
    const sent = bookingCalls[0]!;
    expect(sent.kids).toBe(10);
    expect(sent.adults).toBe(15);
    const c = sent.custom!;
    expect(c.rateMode).toBe('weekend');
    expect(c.adults).toMatchObject({ quantity: 15, freePerKid: 1, included: 10, unitSatang: 50_000 });
    expect(c.kids).toMatchObject({ ticketPackageId: fullDay.id, quantity: 10 });
    expect(c.programmes).toEqual([expect.objectContaining({ templateId: MAGIC_SHOW, unitSatang: 250_000, priceBasis: 'agreed', catalogueUnitSatang: 300_000, priceSetByName: expect.any(String) })]);
    expect(c.items.map((i) => [i.label, i.unitSatang, i.priceBasis])).toEqual([
      ['Decoration Classic', 0, 'free'],
      ['Adult Table', 500_000, 'catalogue'],
      ['ZZ TEST Pinata', 80_000, 'agreed'],
    ]);
    expect(c.food).toEqual([expect.objectContaining({ productCode: menuItem.code, quantity: 2, unitSatang: menuItem.priceSatang })]);
    const kid = customPartyKidUnitOf(fullDay.shape, 'thai', 'weekend');
    const expected = 10 * kid + 5 * 50_000 + 250_000 + 0 + 500_000 + 2 * menuItem.priceSatang + 80_000;
    expect(res.body.totalSatang).toBe(expected);

    const audits = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'party.booking.create'), eq(auditLog.entityId, body.id)));
    expect(audits).toHaveLength(1);
    expect((audits[0]!.after as { custom: { totalSatang: number } }).custom.totalSatang).toBe(expected);

    // The same Save again is a replay: nothing new in the app, nothing new here.
    const again = await call<PartyBookingAnswer>('POST', '/parties/bookings', body);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'party.booking.create'), eq(auditLog.entityId, body.id)))).toHaveLength(1);
  });

  it('a Tourist party has no free adult', async () => {
    const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ custom: { guestRate: 'tourist', lines: admission('tourist', 4, 3) } }));
    expect(res.status).toBe(201);
    expect(bookingCalls[0]!.custom!.adults!.included).toBe(0);
  });

  it('refuses a price-list line whose price has changed, with the price list figure', async () => {
    const lines = admission('thai', 2, 2);
    lines[0] = { ...lines[0]!, unitSatang: lines[0]!.unitSatang + 100 };
    const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ custom: { guestRate: 'thai', lines } }));
    expect(res.status).toBe(409);
    expect(res.body.error?.code).toBe('CUSTOM_PARTY_PRICE_CHANGED');
    expect(res.body.error?.details).toMatchObject({ lineId: lines[0]!.id, unitSatang: customPartyKidUnitOf(fullDay.shape, 'thai', 'weekend') });
    expect(bookingCalls).toHaveLength(0);
  });

  it('refuses a build sent with a fixed package, and a "from" programme left at the price list', async () => {
    const fixed = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ packageTemplateId: FIXED_ID, custom: { guestRate: 'thai', lines: admission('thai', 2, 2) } }));
    expect(fixed.status).toBe(422);
    expect(fixed.body.error?.code).toBe('PARTY_CUSTOM_BUILD_NOT_CUSTOM');
    const from = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({
      custom: {
        guestRate: 'thai',
        lines: [...admission('thai', 2, 2), { id: newId(), category: 'programme', source: { kind: 'entertainment_template', ref: FROM_SHOW }, name: 'ZZ TEST Science show', quantity: 1, unitSatang: 250_000, priceBasis: 'catalogue', catalogueUnitSatang: 250_000, totalSatang: 250_000 }],
      },
    }));
    expect(from.status).toBe(422);
    expect(from.body.error?.code).toBe('CUSTOM_PARTY_LINE_INVALID');
    expect(bookingCalls).toHaveLength(0);
  });

  it('a fixed package books exactly as before: no build, no total', async () => {
    const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ packageTemplateId: FIXED_ID, kids: 12, adults: 8 }));
    expect(res.status).toBe(201);
    expect(res.body.totalSatang).toBeUndefined();
    expect(bookingCalls[0]!.custom).toBeUndefined();
    expect(bookingCalls[0]).toMatchObject({ kids: 12, adults: 8 });
  });
});

describe('a booked Custom Party: its lines read and changed', () => {
  const eventId = newId();

  beforeAll(async () => {
    const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ id: eventId, custom: { guestRate: 'thai', lines: [...admission('thai', 6, 8), ...extras()] } }));
    expect(res.status).toBe(201);
    await ctx.db.execute(sql`
      insert into otoapp.core_events (
        id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
        total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
      values (
        ${eventId}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Custom Party', ${SATURDAY}, '11:00', '14:00',
        0, 0, 'ZZ TEST Child', 'ZZ TEST Host', 6, 8, 'upcoming',
        (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
  });

  it('reads the lines with the free adults, the total and the food credit preview', async () => {
    const { status, body } = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
    expect(status).toBe(200);
    expect(body.settled).toBe(false);
    expect(body.adultsIncluded).toBe(6);
    expect(body.lines.find((l) => l.audience === 'adults')!.totalSatang).toBe(2 * 50_000);
    expect(body.lines.some((l) => l.category === 'food')).toBe(true);
    expect(body.creditPreview).toEqual({ adultsSatang: 100_000, reservationsSatang: 500_000, eatAndPlaySatang: 0 });
  });

  it('changes the lines: a removed line goes, an agreed price is kept with who set it, one audit row', async () => {
    const read = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
    const keep = read.body.lines.filter((l) => l.category !== 'food' && l.category !== 'decoration');
    const kids = keep.find((l) => l.audience === 'kids')!;
    const changed = keep.map((l) => (l.id === kids.id ? { ...l, quantity: 8 } : l));
    const changeId = newId();
    const res = await call<CustomPartyLinesAnswer>('PUT', `/parties/${eventId}/custom-lines`, { branchId: central, changeId, guestRate: 'thai', lines: changed });
    expect(res.status).toBe(200);
    expect(res.body.lines.some((l) => l.category === 'decoration')).toBe(false);
    expect(res.body.adultsIncluded).toBe(8);
    expect(changeCalls[0]!.custom.kids!.quantity).toBe(8);
    expect(changeCalls[0]!.custom).not.toHaveProperty('food');
    const show = res.body.lines.find((l) => l.category === 'programme')!;
    expect(show).toMatchObject({ priceBasis: 'agreed', unitSatang: 250_000 });
    expect(show.priceSetByName).toBeTruthy();
    const audits = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'party.custom_lines.change'), eq(auditLog.entityId, eventId)));
    expect(audits).toHaveLength(1);
    expect((audits[0]!.before as { lines: unknown[] }).lines.length).toBeGreaterThan((audits[0]!.after as { lines: unknown[] }).lines.length);
  });

  it('refuses food lines on a change: they change through the kitchen plan', async () => {
    const read = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
    const res = await call<CustomPartyLinesAnswer>('PUT', `/parties/${eventId}/custom-lines`, { branchId: central, changeId: newId(), guestRate: 'thai', lines: read.body.lines });
    expect(res.status).toBe(422);
    expect(res.body.error?.code).toBe('CUSTOM_PARTY_LINE_INVALID');
  });

  it('D1.3: a booked price-list line sent back unchanged keeps its booked price after the price list moved', async () => {
    const booked = newId();
    const res0 = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ id: booked, startTime: '15:00', custom: { guestRate: 'thai', lines: [...admission('thai', 3, 2), ...extras().filter((l) => l.category !== 'food')] } }));
    expect(res0.status).toBe(201);
    await ctx.db.execute(sql`
      insert into otoapp.core_events (
        id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
        total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
      values (
        ${booked}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Custom Party', ${SATURDAY}, '15:00', '18:00',
        0, 0, 'ZZ TEST Child', 'ZZ TEST Host', 3, 2, 'upcoming',
        (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
    // Booked when the kids' ticket was 50 baht less and the Adult Table 4,500: the price list has moved since.
    const was = stored.get(booked)!;
    const kidBooked = was.kids!.unitSatang - 5_000;
    stored.set(booked, {
      ...was,
      kids: { ...was.kids!, unitSatang: kidBooked, catalogueUnitSatang: kidBooked },
      items: was.items.map((i) => (i.label === 'Adult Table' ? { ...i, unitSatang: 450_000, catalogueUnitSatang: 450_000 } : i)),
    });
    const read = await call<CustomPartyLinesAnswer>('GET', `/parties/${booked}/custom-lines?branchId=${central}`);
    const lines = read.body.lines.filter((l) => l.category !== 'food');
    const adults = lines.find((l) => l.audience === 'adults')!;
    // Staff add one adult and change nothing else.
    const res = await call<CustomPartyLinesAnswer>('PUT', `/parties/${booked}/custom-lines`, {
      branchId: central, changeId: newId(), guestRate: 'thai', lines: lines.map((l) => (l.id === adults.id ? { ...l, quantity: 3 } : l)),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const sent = changeCalls.at(-1)!.custom;
    expect(sent.kids).toMatchObject({ unitSatang: kidBooked, catalogueUnitSatang: kidBooked, priceBasis: 'catalogue' });
    expect(sent.items.find((i) => i.label === 'Adult Table')).toMatchObject({ unitSatang: 450_000, catalogueUnitSatang: 450_000, priceBasis: 'catalogue' });
    expect(sent.adults!.quantity).toBe(3);

    // A line staff changed meets today's list: a new Adult Table at the old figure is refused with today's.
    const again = await call<CustomPartyLinesAnswer>('GET', `/parties/${booked}/custom-lines?branchId=${central}`);
    const table = again.body.lines.find((l) => l.name === 'Adult Table')!;
    const added = { ...table, id: newId() };
    const refused = await call<CustomPartyLinesAnswer>('PUT', `/parties/${booked}/custom-lines`, {
      branchId: central, changeId: newId(), guestRate: 'thai', lines: [...again.body.lines.filter((l) => l.category !== 'food'), added],
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ code: 'CUSTOM_PARTY_PRICE_CHANGED', details: { lineId: added.id, unitSatang: 500_000 } });
    // Another guest rate re-prices: the booked kids' price is checked against today's list.
    const rate = await call<CustomPartyLinesAnswer>('PUT', `/parties/${booked}/custom-lines`, {
      branchId: central, changeId: newId(), guestRate: 'tourist', lines: again.body.lines.filter((l) => l.category !== 'food'),
    });
    expect(rate.status).toBe(409);
    expect(rate.body.error?.code).toBe('CUSTOM_PARTY_PRICE_CHANGED');
  });

  it('refuses a change saved on lines read before another change, and writes nothing', async () => {
    const first = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
    expect(first.body.version).toMatch(/^[0-9a-f]{32}$/);
    const lines = first.body.lines.filter((l) => l.category !== 'food');
    const adults = lines.find((l) => l.audience === 'adults')!;
    // Till A saves on what it read.
    const a = await call<CustomPartyLinesAnswer>('PUT', `/parties/${eventId}/custom-lines`, {
      branchId: central, changeId: newId(), guestRate: 'thai', expectedVersion: first.body.version,
      lines: lines.map((l) => (l.id === adults.id ? { ...l, quantity: l.quantity + 1 } : l)),
    });
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.version).not.toBe(first.body.version);
    const calls = changeCalls.length;
    // Till B, still on the first read, is refused: its lines would undo till A's.
    const b = await call<CustomPartyLinesAnswer>('PUT', `/parties/${eventId}/custom-lines`, {
      branchId: central, changeId: newId(), guestRate: 'thai', expectedVersion: first.body.version, lines,
    });
    expect(b.status).toBe(409);
    expect(b.body.error?.code).toBe('CUSTOM_PARTY_LINES_STALE');
    expect(changeCalls).toHaveLength(calls);
    // The same lines on a fresh read are saved.
    const again = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
    expect(again.body.version).toBe(a.body.version);
  });

  it("D3.3: Edit party leaves a Custom Party's kids and adults to Change lines; a fixed party's counts change as before", async () => {
    const partyWith = async (custom: boolean) => {
      const id = newId();
      await ctx.db.execute(sql`
        insert into otoapp.core_events (
          id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
          total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
        values (
          ${id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Edit counts', ${SATURDAY}, '16:00', '18:00',
          0, 0, 'ZZ TEST Child', 'ZZ TEST Host', 6, 8, 'upcoming',
          (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
      await ctx.db.execute(sql`
        insert into otoapp.beo_package_snapshots (
          id, event_id, package_name, base_price, kids_included, adults_included, socks_included, hours,
          price_weekday, price_weekend, extra_child_weekday, extra_child_weekend, extra_adult_weekday, extra_adult_weekend, custom_party)
        values (
          ${newId()}, ${id}, ${custom ? 'Custom Party' : 'ZZ TEST Classic'}, ${custom ? 0 : 1_490_000}, ${custom ? 0 : 10}, 6, 0, 3,
          ${custom ? 0 : 1_490_000}, ${custom ? 0 : 1_690_000}, 72000, 72000, 50000, 50000,
          ${custom ? JSON.stringify({ guestRate: 'thai' }) : null}::jsonb)`);
      return id;
    };
    const custom = await partyWith(true);
    for (const counts of [{ expectedKids: 4 }, { expectedAdults: 12 }]) {
      const res = await call('PATCH', `/parties/${custom}`, { branchId: central, editId: newId(), ...counts });
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(res.body.error).toMatchObject({ code: 'CUSTOM_PARTY_BUILT_AT_POS', message: "A Custom Party's kids and adults are its lines. Change them in Change lines." });
    }
    // The same counts with another field are no change of the lines.
    const same = await call('PATCH', `/parties/${custom}`, { branchId: central, editId: newId(), expectedKids: 6, childName: 'ZZ TEST Child Two' });
    expect(same.body.error?.code).not.toBe('CUSTOM_PARTY_BUILT_AT_POS');
    const fixed = await partyWith(false);
    const fixedRes = await call('PATCH', `/parties/${fixed}`, { branchId: central, editId: newId(), expectedKids: 4 });
    expect(fixedRes.body.error?.code, JSON.stringify(fixedRes.body)).not.toBe('CUSTOM_PARTY_BUILT_AT_POS');
    expect(fixedRes.status).toBeLessThan(300);
  });

  it('a party that is not a Custom Party is answered PARTY_NOT_CUSTOM', async () => {
    const other = newId();
    await ctx.db.execute(sql`
      insert into otoapp.core_events (
        id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
        total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
      values (
        ${other}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Classic', ${SATURDAY}, '11:00', '14:00',
        0, 0, 'ZZ TEST Child', 'ZZ TEST Host', 6, 8, 'upcoming',
        (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
    const res = await call<CustomPartyLinesAnswer>('GET', `/parties/${other}/custom-lines?branchId=${central}`);
    expect(res.status).toBe(404);
    expect(res.body.error?.code).toBe('PARTY_NOT_CUSTOM');
  });
});

describe("SCRUM-1200: a programme's extra children are a line of the party, shown and checked", () => {
  const clown = (): CustomPartyLine => ({
    id: newId(), category: 'programme', source: { kind: 'entertainment_template', ref: CLOWN_SHOW }, name: 'ZZ TEST Clown show',
    quantity: 1, unitSatang: 400_000, priceBasis: 'catalogue', catalogueUnitSatang: 400_000, totalSatang: 400_000,
  });
  const limits = (t: string) => (t.toLowerCase() === CLOWN_SHOW.toLowerCase() ? { maxKids: 10, extraChildSatang: 15_000 } : null);
  const withExtras = (lines: CustomPartyLine[]) => customPartyProgrammeExtrasOf(lines, limits, newId);

  it('12 kids on a show for up to 10: the build carries "<show>: extra child" × 2 at its price, in the total, kept as an item', async () => {
    const lines = withExtras([...admission('thai', 12, 2), clown()]);
    const extra = lines.find((l) => l.source.kind === 'programme_extra_child')!;
    expect(extra).toMatchObject({ name: 'ZZ TEST Clown show: extra child', quantity: 2, unitSatang: 15_000 });
    const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ startTime: '10:00', custom: { guestRate: 'thai', lines } }));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const c = bookingCalls[0]!.custom!;
    expect(c.programmes).toEqual([expect.objectContaining({ templateId: CLOWN_SHOW, unitSatang: 400_000 })]);
    expect(c.items).toEqual([
      expect.objectContaining({ category: 'programme', sourceKind: 'programme_extra_child', sourceRef: lines.find((l) => l.name === 'ZZ TEST Clown show')!.id, label: 'ZZ TEST Clown show: extra child', quantity: 2, unitSatang: 15_000, priceBasis: 'catalogue', catalogueUnitSatang: 15_000 }),
    ]);
    const kid = customPartyKidUnitOf(fullDay.shape, 'thai', 'weekend');
    const adult = customPartyAdultRuleOf(fullDay.shape, 'thai', 'weekend');
    const paidAdults = Math.max(0, 2 - Math.min(2, 12 * adult.freePerKid));
    expect(res.body.totalSatang).toBe(12 * kid + paidAdults * adult.unitSatang + 400_000 + 2 * 15_000);
  });

  it('refuses a build whose show passes its limit without the extra-child line, or with the wrong count', async () => {
    const missing = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ startTime: '10:00', custom: { guestRate: 'thai', lines: [...admission('thai', 12, 2), clown()] } }));
    expect(missing.status).toBe(422);
    expect(missing.body.error?.code).toBe('CUSTOM_PARTY_LINE_INVALID');
    expect(missing.body.error?.message).toContain('ZZ TEST Clown show');
    const lines = withExtras([...admission('thai', 12, 2), clown()]).map((l) => (l.source.kind === 'programme_extra_child' ? { ...l, quantity: 1 } : l));
    const wrong = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ startTime: '10:00', custom: { guestRate: 'thai', lines } }));
    expect(wrong.status).toBe(422);
    expect(wrong.body.error?.message).toContain('extra children are 2');
    const price = withExtras([...admission('thai', 12, 2), clown()]).map((l) => (l.source.kind === 'programme_extra_child' ? { ...l, unitSatang: 1_000 } : l));
    const cheap = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ startTime: '10:00', custom: { guestRate: 'thai', lines: price } }));
    expect(cheap.status).toBe(409);
    expect(cheap.body.error).toMatchObject({ code: 'CUSTOM_PARTY_PRICE_CHANGED', details: { unitSatang: 15_000 } });
    expect(bookingCalls).toHaveLength(0);
  });

  it('staff may agree its price or mark it free, recorded with who set it; a show marked free still has its extra children', async () => {
    const free = withExtras([...admission('thai', 12, 2), { ...clown(), priceBasis: 'free', unitSatang: 0, totalSatang: 0 }]);
    expect(free.find((l) => l.source.kind === 'programme_extra_child')).toMatchObject({ priceBasis: 'catalogue', unitSatang: 15_000 });
    const agreed = free.map((l) => (l.source.kind === 'programme_extra_child' ? { ...l, priceBasis: 'agreed' as const, unitSatang: 10_000 } : l));
    const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ startTime: '10:00', custom: { guestRate: 'thai', lines: agreed } }));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(bookingCalls[0]!.custom!.items[0]).toMatchObject({ quantity: 2, unitSatang: 10_000, priceBasis: 'agreed', catalogueUnitSatang: 15_000, priceSetByName: expect.any(String) });
  });

  it('Change lines: the kids follow into the count, and the line reads back under its show', async () => {
    const id = newId();
    const res0 = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ id, startTime: '09:00', custom: { guestRate: 'thai', lines: withExtras([...admission('thai', 12, 2), clown()]) } }));
    expect(res0.status, JSON.stringify(res0.body)).toBe(201);
    await ctx.db.execute(sql`
      insert into otoapp.core_events (
        id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
        total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
      values (
        ${id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Custom Party', ${SATURDAY}, '09:00', '10:00',
        0, 0, 'ZZ TEST Child', 'ZZ TEST Host', 12, 2, 'upcoming',
        (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
    const read = await call<CustomPartyLinesAnswer>('GET', `/parties/${id}/custom-lines?branchId=${central}`);
    expect(read.status).toBe(200);
    const names = read.body.lines.map((l) => l.name);
    expect(names.indexOf('ZZ TEST Clown show: extra child')).toBe(names.indexOf('ZZ TEST Clown show') + 1);
    const kids = read.body.lines.find((l) => l.audience === 'kids')!;
    // 14 kids: the count sent as it was (2) is refused; in step with the kids (4) it is saved.
    const at14 = read.body.lines.map((l) => (l.id === kids.id ? { ...l, quantity: 14 } : l));
    const stale = await call<CustomPartyLinesAnswer>('PUT', `/parties/${id}/custom-lines`, { branchId: central, changeId: newId(), guestRate: 'thai', lines: at14 });
    expect(stale.status).toBe(422);
    const res = await call<CustomPartyLinesAnswer>('PUT', `/parties/${id}/custom-lines`, { branchId: central, changeId: newId(), guestRate: 'thai', lines: withExtras(at14) });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.lines.find((l) => l.source.kind === 'programme_extra_child')).toMatchObject({ quantity: 4, totalSatang: 60_000 });
    // Back to 10 kids: the line goes.
    const at10 = withExtras(res.body.lines.map((l) => (l.audience === 'kids' ? { ...l, quantity: 10 } : l)));
    expect(at10.some((l) => l.source.kind === 'programme_extra_child')).toBe(false);
    const back = await call<CustomPartyLinesAnswer>('PUT', `/parties/${id}/custom-lines`, { branchId: central, changeId: newId(), guestRate: 'thai', lines: at10 });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(changeCalls.at(-1)!.custom.items).toEqual([]);
  });

  it('a party booked before its extra children were a line reads them under the show, at the price list, until saved', async () => {
    const id = newId();
    const res0 = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ id, startTime: '08:00', custom: { guestRate: 'thai', lines: withExtras([...admission('thai', 10, 2), clown()]) } }));
    expect(res0.status, JSON.stringify(res0.body)).toBe(201);
    await ctx.db.execute(sql`
      insert into otoapp.core_events (
        id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
        total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
      values (
        ${id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Custom Party', ${SATURDAY}, '08:00', '09:00',
        0, 0, 'ZZ TEST Child', 'ZZ TEST Host', 12, 2, 'upcoming',
        (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
    // As stored by the build of before: 12 kids on the show for up to 10, no extra-child line.
    const was = stored.get(id)!;
    stored.set(id, { ...was, kids: { ...was.kids!, quantity: 12 } });
    const read = await call<CustomPartyLinesAnswer>('GET', `/parties/${id}/custom-lines?branchId=${central}`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    const names = read.body.lines.map((l) => l.name);
    expect(names.indexOf('ZZ TEST Clown show: extra child')).toBe(names.indexOf('ZZ TEST Clown show') + 1);
    const extra = read.body.lines.find((l) => l.source.kind === 'programme_extra_child')!;
    expect(extra).toMatchObject({ quantity: 2, unitSatang: 15_000, priceBasis: 'catalogue', totalSatang: 30_000 });
    expect(read.body.totalSatang).toBe(read.body.lines.reduce((s, l) => s + l.totalSatang, 0));
    // The same read again names the same line, so Change lines saves it as one line.
    const again = await call<CustomPartyLinesAnswer>('GET', `/parties/${id}/custom-lines?branchId=${central}`);
    expect(again.body.lines.find((l) => l.source.kind === 'programme_extra_child')!.id).toBe(extra.id);
  });
});

describe('SCRUM-1218: a Custom Party with no admission lines', () => {
  /** The party's lines with no admission: a programme, a free decoration, a reservation, a typed line. */
  const noAdmission = (): CustomPartyLine[] => extras().filter((l) => l.category !== 'food');
  const linesTotal = (lines: readonly CustomPartyLine[]) => lines.reduce((s, l) => s + l.quantity * l.unitSatang, 0);
  const seamEvent = (id: string, start: string, kids: number | null, adults: number | null) =>
    ctx.db.execute(sql`
      insert into otoapp.core_events (
        id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
        total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
      values (
        ${id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Custom Party', ${SATURDAY}, ${start}, '23:00',
        0, 0, 'ZZ TEST Child', 'ZZ TEST Host', ${kids}, ${adults}, 'upcoming',
        (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);

  it('books with no ticket: nothing for entry, the booking\'s own counts reach the app, the total is the lines\'', async () => {
    const lines = noAdmission();
    const body = bookingBody({ startTime: '12:00', kids: 12, adults: 4, custom: { guestRate: 'tourist', lines } });
    const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const sent = bookingCalls[0]!;
    expect(sent).toMatchObject({ kids: 12, adults: 4 });
    expect(sent.custom).toMatchObject({ guestRate: 'tourist', kids: null, adults: null });
    expect(sent.custom!.items.map((i) => i.label)).toEqual(['Decoration Classic', 'Adult Table', 'ZZ TEST Pinata']);
    expect(sent.custom!.programmes).toHaveLength(1);
    expect(res.body.totalSatang).toBe(linesTotal(lines));
    const audits = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'party.booking.create'), eq(auditLog.entityId, body.id)));
    expect(audits).toHaveLength(1);
    expect(audits[0]!.after).toMatchObject({ kids: 12, adults: 4, custom: { adultsIncluded: 0, totalSatang: linesTotal(lines) } });
  });

  it('books a quick party with no lines and no counts at all', async () => {
    const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ startTime: '12:30', custom: { guestRate: 'tourist', lines: [] } }));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.totalSatang).toBe(0);
    expect(bookingCalls[0]!.kids).toBeUndefined();
    expect(bookingCalls[0]!.adults).toBeUndefined();
    expect(bookingCalls[0]!.custom).toMatchObject({ kids: null, adults: null, items: [], programmes: [], food: [] });
  });

  it('half of the pair, or a ticket line outside Admission, is refused and nothing is booked', async () => {
    const [kids] = admission('thai', 2, 1);
    const half = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ startTime: '12:45', custom: { guestRate: 'thai', lines: [kids!, ...noAdmission()] } }));
    expect(half.status).toBe(422);
    expect(half.body.error).toMatchObject({ code: 'CUSTOM_PARTY_LINE_INVALID', message: 'The adults’ entry line is missing.' });
    const stray = { ...kids!, id: newId(), category: 'other' as const, audience: undefined };
    const outside = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ startTime: '12:45', custom: { guestRate: 'thai', lines: [stray] } }));
    expect(outside.status).toBe(422);
    expect(outside.body.error?.code).toBe('CUSTOM_PARTY_LINE_INVALID');
    expect(bookingCalls).toHaveLength(0);
  });

  describe('booked, read back, the pair added later and taken off again', () => {
    const eventId = newId();
    let lines: CustomPartyLine[] = [];

    beforeAll(async () => {
      lines = noAdmission();
      const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ id: eventId, startTime: '19:00', kids: 6, adults: 8, custom: { guestRate: 'thai', lines } }));
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      await seamEvent(eventId, '19:00', 6, 8);
    });

    it('reads back with no admission lines, no free adult, the lines\' total and no admission food credit', async () => {
      const { status, body } = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
      expect(status, JSON.stringify(body)).toBe(200);
      expect(body.lines.some((l) => l.category === 'admission')).toBe(false);
      expect(body.adultsIncluded).toBe(0);
      expect(body.totalSatang).toBe(linesTotal(lines));
      expect(body.creditPreview).toEqual({ adultsSatang: 0, reservationsSatang: 500_000, eatAndPlaySatang: 0 });
      expect(body.version).toMatch(/^[0-9a-f]{32}$/);
    });

    it('adds the pair through Change lines: the counts and the free adults are the pair\'s, under the same checks', async () => {
      const read = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
      const withPair = [...admission('thai', 6, 8), ...read.body.lines];
      const key = newId();
      const changeId = newId();
      const put = () =>
        ctx.app.inject({
          method: 'PUT',
          url: `/parties/${eventId}/custom-lines`,
          payload: { branchId: central, changeId, guestRate: 'thai', expectedVersion: read.body.version, lines: withPair },
          headers: { cookie: reception, 'idempotency-key': key },
        });
      const res = await put();
      expect(res.statusCode, res.body).toBe(200);
      const answer = res.json() as CustomPartyLinesAnswer;
      expect(changeCalls.at(-1)!.custom).toMatchObject({ kids: { quantity: 6, ticketPackageId: fullDay.id }, adults: { quantity: 8, included: 6, freePerKid: 1 } });
      expect(answer.adultsIncluded).toBe(6);
      const kid = customPartyKidUnitOf(fullDay.shape, 'thai', 'weekend');
      expect(answer.totalSatang).toBe(linesTotal(lines) + 6 * kid + 2 * 50_000);
      // The same request again is a replay: the same answer, no second change.
      const calls = changeCalls.length;
      const again = await put();
      expect(again.statusCode).toBe(200);
      expect(again.json()).toEqual(answer);
      expect(changeCalls).toHaveLength(calls);
      // A window still on the read before the pair was added is refused, as any stale change.
      const stale = await call<CustomPartyLinesAnswer>('PUT', `/parties/${eventId}/custom-lines`, {
        branchId: central, changeId: newId(), guestRate: 'thai', expectedVersion: read.body.version, lines: read.body.lines,
      });
      expect(stale.status).toBe(409);
      expect(stale.body.error?.code).toBe('CUSTOM_PARTY_LINES_STALE');
      expect(changeCalls).toHaveLength(calls);
    });

    it('takes the pair off again: no admission, nothing for entry, the counts left as they were; one audit row each time', async () => {
      const read = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
      expect(read.body.lines.filter((l) => l.category === 'admission')).toHaveLength(2);
      const res = await call<CustomPartyLinesAnswer>('PUT', `/parties/${eventId}/custom-lines`, {
        branchId: central, changeId: newId(), guestRate: 'thai', expectedVersion: read.body.version,
        lines: read.body.lines.filter((l) => l.category !== 'admission'),
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(changeCalls.at(-1)!.custom).toMatchObject({ kids: null, adults: null });
      expect(res.body.lines.some((l) => l.category === 'admission')).toBe(false);
      expect(res.body).toMatchObject({ adultsIncluded: 0, totalSatang: linesTotal(lines) });
      const audits = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'party.custom_lines.change'), eq(auditLog.entityId, eventId)));
      expect(audits).toHaveLength(2);
    });
  });

  it("Edit party changes the counts of a Custom Party with no admission; one with the pair still refuses", async () => {
    const id = newId();
    await seamEvent(id, '20:00', 6, 8);
    await ctx.db.execute(sql`
      insert into otoapp.beo_package_snapshots (
        id, event_id, package_name, base_price, kids_included, adults_included, socks_included, hours,
        price_weekday, price_weekend, extra_child_weekday, extra_child_weekend, extra_adult_weekday, extra_adult_weekend, custom_party)
      values (
        ${newId()}, ${id}, 'Custom Party', 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0,
        ${JSON.stringify({ guestRate: 'tourist', rateMode: 'weekend', kids: null, adults: null })}::jsonb)`);
    stored.set(id, { guestRate: 'tourist', rateMode: 'weekend', kids: null, adults: null, socksFree: 0, items: [], programmes: [] });
    const res = await call('PATCH', `/parties/${id}`, { branchId: central, editId: newId(), expectedKids: 4, expectedAdults: 2 });
    expect(res.body.error?.code, JSON.stringify(res.body)).not.toBe('CUSTOM_PARTY_BUILT_AT_POS');
    expect(res.status).toBeLessThan(300);
    // The same party with the pair on its lines: the counts stay with Change lines.
    const [kids, adults] = admission('thai', 6, 8);
    stored.set(id, {
      guestRate: 'thai', rateMode: 'weekend', socksFree: 0, items: [], programmes: [],
      kids: { lineId: kids!.id, ticketPackageId: fullDay.id, name: kids!.name, quantity: 6, unitSatang: kids!.unitSatang, priceBasis: 'catalogue', catalogueUnitSatang: kids!.unitSatang, priceSetByName: null },
      adults: { lineId: adults!.id, name: adults!.name, quantity: 8, unitSatang: adults!.unitSatang, priceBasis: 'catalogue', catalogueUnitSatang: adults!.unitSatang, freePerKid: 1, included: 6, priceSetByName: null },
    });
    const refused = await call('PATCH', `/parties/${id}`, { branchId: central, editId: newId(), expectedKids: 9 });
    expect(refused.status).toBe(409);
    expect(refused.body.error?.code).toBe('CUSTOM_PARTY_BUILT_AT_POS');
  });
});

describe('SCRUM-1218: a menu product picked under the Shop is a shop line', () => {
  it('books off the kitchen plan with the party\'s shop items, reads back under Shop and changes after booking like them', async () => {
    const eventId = newId();
    const cup: CustomPartyLine = {
      id: newId(), category: 'shop', source: { kind: 'shop_product', ref: menuItem.id }, name: menuItem.name,
      quantity: 2, unitSatang: menuItem.priceSatang, priceBasis: 'catalogue', catalogueUnitSatang: menuItem.priceSatang, totalSatang: 2 * menuItem.priceSatang,
    };
    const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', bookingBody({ id: eventId, startTime: '13:00', kids: 5, adults: 2, custom: { guestRate: 'tourist', lines: [cup] } }));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const sent = bookingCalls[0]!.custom!;
    expect(sent.food ?? []).toEqual([]);
    expect(sent.items).toEqual([
      expect.objectContaining({ lineId: cup.id, category: 'shop', sourceKind: 'shop_product', sourceRef: menuItem.id, quantity: 2, unitSatang: menuItem.priceSatang }),
    ]);
    expect(res.body.totalSatang).toBe(2 * menuItem.priceSatang);

    await ctx.db.execute(sql`
      insert into otoapp.core_events (
        id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
        total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
      values (
        ${eventId}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Custom Party', ${SATURDAY}, '13:00', '16:00',
        0, 0, 'ZZ TEST Child', 'ZZ TEST Host', 5, 2, 'upcoming',
        (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
    const read = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.lines.find((l) => l.id === cup.id)).toMatchObject({ category: 'shop', source: { kind: 'shop_product', ref: menuItem.id }, quantity: 2 });
    // Change lines has no food: the shop line is changed there like any other.
    const lines = read.body.lines.map((l) => (l.id === cup.id ? { ...l, quantity: 3 } : l));
    const put = await call<CustomPartyLinesAnswer>('PUT', `/parties/${eventId}/custom-lines`, { branchId: central, changeId: newId(), guestRate: 'tourist', lines });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(changeCalls[0]!.custom.items).toEqual([expect.objectContaining({ lineId: cup.id, category: 'shop', quantity: 3 })]);
    expect(changeCalls[0]!.custom).not.toHaveProperty('food');
  });
});
