import { and, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, box, branch, partySettlement, product, saleLine, station, ticketPackage } from '@oto/db';
import {
  businessDate,
  customPartyAdultRuleOf,
  customPartyKidUnitOf,
  customPartyProgrammeExtrasOf,
  customPartyTotalsOf,
  newId,
  parseDayStart,
  partyArrivalsDisplay,
  partySettleFormDefaults,
  type CustomPartyLine,
  type CustomPartyLinesAnswer,
  type PackagePricingShape,
  type PartyArrivalAnswer,
  type PartyBookingAnswer,
  type PartySettleAnswer,
  type PartySettlePreviewAnswer,
  type RateMode,
} from '@oto/shared';
import type {
  DirectoryAttendeeAnswer,
  DirectoryAttendeeBody,
  DirectoryBirthdayPackagesAnswer,
  DirectoryCheckinAnswer,
  DirectoryCheckinBody,
  DirectoryCustomPartyBuild,
  DirectoryEventEditAnswer,
  DirectoryOutcome,
  DirectoryPartyBookingBody,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { liveBill } from '../src/services/parties';
import { partyMoneyOf } from '../src/services/party-deposit-slip';
import { readPartyPlan } from '../src/services/party-plan';
import { CENTRAL_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1200 — THE CUSTOM PARTY END TO END, through the till's own calls.
 *
 * A Custom Party is booked with a line of every category, its lines are
 * changed on the party page, its guests arrive on bands, and it is settled.
 * At every step the till's figure (packages/shared's `customPartyTotalsOf`,
 * which the till's draft uses) and the platform's agree.
 *
 * The OTO App's booking and line doors are a double that keeps the build and
 * publishes it on the contract's view (`otoapp_v.event_packages`) the way the
 * app's `customPartyLines.ts` writes it: admission as the snapshot's extra
 * child and extra adult prices with the free adults included, priced
 * decoration, reservation, shop and other lines as add-ons, a free line as
 * an included line, programmes as entertainment. Arrivals go through the
 * app's real `eventWrites.ts`. Every name here is invented test data.
 */

let ctx: TestContext;
let central: string;
let till: string;
let reception: string;
let today: string;

const appTenant = newId();
const appCentral = newId();
const CUSTOM_ID = newId();
const DECOR = newId();
const TABLE = newId();
const MAGIC_SHOW = newId();
const CLOWN_SHOW = newId();
const PROGRAMMES = [
  { templateId: MAGIC_SHOW, name: 'ZZ TEST Magic show', category: 'show', unitSatang: 300_000, unit: 'session', priceIsFrom: false, durationMinutes: 45, maxKids: 20, extraChildSatang: null },
  { templateId: CLOWN_SHOW, name: 'ZZ TEST Clown show', category: 'show', unitSatang: 400_000, unit: 'session', priceIsFrom: false, durationMinutes: 45, maxKids: 2, extraChildSatang: 15_000 },
];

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

const stored = new Map<string, DirectoryCustomPartyBuild>();
const DEPOSIT_SATANG = 100_000;
/** The deposit a party is published with: DEPOSIT_SATANG unless a test booked it with none yet. */
const noDepositYet = new Set<string>();
const depositOf = (eventId: string) => (noDepositYet.has(eventId) ? 0 : DEPOSIT_SATANG);

/**
 * The view's row for a Custom Party, as the app's writes publish it. SCRUM-1218: a party with no
 * admission lines publishes no free adult and ฿0 for an extra child and an extra adult, and keeps
 * the party's own counts.
 */
async function publishPlan(eventId: string, c: DirectoryCustomPartyBuild, depositSatang = DEPOSIT_SATANG) {
  if (c.kids && c.adults) {
    await ctx.db.execute(sql`
      update otoapp.core_events set num_children = ${c.kids.quantity}, num_adults = ${c.adults.quantity} where id = ${eventId}`);
  }
  const held = await ctx.db.execute(sql`select num_children, num_adults from otoapp.core_events where id = ${eventId}`);
  const counts = held.rows[0] as { num_children: number | null; num_adults: number | null } | undefined;
  const pkg = {
    template_id: CUSTOM_ID,
    name: 'Custom Party',
    custom: true,
    hours: 3,
    kids_included: 0,
    adults_included: c.adults ? Math.min(c.adults.included, c.adults.quantity) : 0,
    socks_included: c.socksFree,
    price_weekday_satang: 0,
    price_weekend_satang: 0,
    extra_child_weekday_satang: c.kids?.unitSatang ?? 0,
    extra_child_weekend_satang: c.kids?.unitSatang ?? 0,
    extra_adult_weekday_satang: c.adults?.unitSatang ?? 0,
    extra_adult_weekend_satang: c.adults?.unitSatang ?? 0,
    included_lines: c.items.filter((i) => i.priceBasis === 'free').map((i) => ({ label: i.label })),
  };
  const addOns = c.items
    .filter((i) => i.priceBasis !== 'free' && i.quantity > 0)
    .map((i) => ({
      template_id: i.sourceKind === 'package_line_template' ? i.sourceRef : null,
      name: i.label,
      qty: i.quantity,
      unit_price_satang: i.unitSatang,
      fnb_credit_satang: null,
      prints_voucher: false,
    }));
  const entertainment = c.programmes.map((p) => {
    const template = PROGRAMMES.find((o) => o.templateId === p.templateId);
    return {
      template_id: p.templateId,
      name: p.name,
      category: 'show',
      duration_minutes: 45,
      age_range: null,
      max_kids: template?.maxKids ?? null,
      price_satang: p.priceBasis === 'free' ? 0 : p.unitSatang,
      extra_children: 0,
      extra_child_price_satang: template?.extraChildSatang ?? null,
    };
  });
  await ctx.db.execute(sql`delete from zz_party_contract.event_packages where event_id = ${eventId}`);
  await ctx.db.execute(sql`
    insert into zz_party_contract.event_packages values (
      ${eventId}, ${central}::uuid, ${today}::date, '13:00'::time, '16:00'::time,
      ${JSON.stringify(pkg)}::jsonb,
      ${JSON.stringify({ kids_expected: counts?.num_children ?? null, adults_expected: counts?.num_adults ?? null })}::jsonb,
      ${JSON.stringify(addOns)}::jsonb, ${JSON.stringify(entertainment)}::jsonb, '[]'::jsonb, '[]'::jsonb,
      ${JSON.stringify({ kids_food_time: null, adults_food_time: null, ready_offset_minutes: 20, slips_time: null })}::jsonb,
      ${JSON.stringify({ deposit_satang: depositSatang, pos_sale_id: null })}::jsonb)`);
}

const pkgRow = (o: Partial<DirectoryBirthdayPackagesAnswer['packages'][number]>) => ({
  templateId: CUSTOM_ID,
  name: 'Custom Party',
  description: null,
  includedSummary: null,
  kidsIncluded: 0,
  adultsIncluded: 0,
  hours: 3,
  priceWeekdaySatang: 0,
  priceWeekendSatang: 0,
  extraChildWeekdaySatang: null,
  extraChildWeekendSatang: null,
  extraAdultWeekdaySatang: null,
  extraAdultWeekendSatang: null,
  sortOrder: 3,
  ...o,
});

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
  async listBirthdayPackages() {
    return {
      ok: true as const,
      status: 200,
      body: {
        packages: [
          pkgRow({
            pricingMode: 'custom',
            addOns: [
              { templateLineId: DECOR, label: 'ZZ TEST Decoration Classic', category: 'decoration', unitSatang: 400_000, priceIsFrom: false },
              { templateLineId: TABLE, label: 'ZZ TEST Adult Table', category: 'reservation', unitSatang: 500_000, priceIsFrom: false },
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
        options: PROGRAMMES,
      },
    };
  },
  async createPartyBooking(body: DirectoryPartyBookingBody) {
    const replayed = stored.has(body.id);
    if (!replayed && body.custom) {
      stored.set(body.id, body.custom);
      // SCRUM-1218: the counts are the admission's, else the booking's own (as the app's booking door writes them).
      const kids = body.custom.kids?.quantity ?? body.kids ?? null;
      const adults = body.custom.adults?.quantity ?? body.adults ?? null;
      await ctx.db.execute(sql`
        insert into otoapp.core_events (
          id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
          total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
        values (
          ${body.id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Custom Party', ${body.eventDate}, '13:00', '16:00',
          0, ${depositOf(body.id) / 100}, 'ZZ TEST Child', 'ZZ TEST Host', ${kids}, ${adults}, 'upcoming',
          (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
      await publishPlan(body.id, body.custom, depositOf(body.id));
    }
    return {
      ok: true as const,
      status: replayed ? 200 : 201,
      body: {
        event: {
          id: body.id,
          bookingNumber: 'B-3001',
          branchId: appCentral,
          coreBranchId: body.coreBranchId,
          status: 'upcoming',
          statusName: 'Upcoming',
          eventDate: body.eventDate,
          startTime: body.startTime,
          endTime: '16:00',
          packageTemplateId: body.packageTemplateId,
          packageName: 'Custom Party',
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
    const was = stored.get(eventId);
    if (!was) return { ok: false as const, status: 404, code: 'OTOAPP_NOT_CUSTOM_PARTY', message: 'not a custom party', retryable: false };
    const next = { ...body.custom, food: was.food };
    stored.set(eventId, next);
    await publishPlan(eventId, next, depositOf(eventId));
    return { ok: true as const, status: 200, body: { custom: next } };
  },
};

async function call<T>(method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie: reception, 'idempotency-key': newId(), 'x-oto-action-id': newId() },
  });
  return { status: res.statusCode, body: res.json() as T & { error?: { code: string; message: string; details?: Record<string, unknown> } } };
}

let fullDay: { id: string; shape: PackagePricingShape };
let menuItem: { id: string; name: string; priceSatang: number };
let shopItem: { id: string; name: string };

/** The till's lines: every category, priced as the till prices them for `mode`. */
function tillLines(mode: RateMode): CustomPartyLine[] {
  const kid = customPartyKidUnitOf(fullDay.shape, 'thai', mode);
  const adult = customPartyAdultRuleOf(fullDay.shape, 'thai', mode).unitSatang;
  const line = (o: Omit<CustomPartyLine, 'totalSatang'>): CustomPartyLine => ({ ...o, totalSatang: 0 });
  return [
    line({ id: newId(), category: 'admission', audience: 'kids', source: { kind: 'ticket_package', ref: fullDay.id }, name: 'Full Day Pass', quantity: 3, unitSatang: kid, priceBasis: 'catalogue', catalogueUnitSatang: kid }),
    line({ id: newId(), category: 'admission', audience: 'adults', source: { kind: 'adult_entry', ref: fullDay.id }, name: 'Adult entry', quantity: 4, unitSatang: adult, priceBasis: 'catalogue', catalogueUnitSatang: adult }),
    line({ id: newId(), category: 'programme', source: { kind: 'entertainment_template', ref: MAGIC_SHOW }, name: 'ZZ TEST Magic show', quantity: 1, unitSatang: 250_000, priceBasis: 'agreed', catalogueUnitSatang: 300_000 }),
    line({ id: newId(), category: 'decoration', source: { kind: 'package_line_template', ref: DECOR }, name: 'ZZ TEST Decoration Classic', quantity: 1, unitSatang: 0, priceBasis: 'free', catalogueUnitSatang: 400_000 }),
    line({ id: newId(), category: 'food', source: { kind: 'menu_product', ref: menuItem.id }, name: menuItem.name, quantity: 2, unitSatang: menuItem.priceSatang, priceBasis: 'catalogue', catalogueUnitSatang: menuItem.priceSatang }),
    line({ id: newId(), category: 'reservation', source: { kind: 'package_line_template', ref: TABLE }, name: 'ZZ TEST Adult Table', quantity: 1, unitSatang: 500_000, priceBasis: 'catalogue', catalogueUnitSatang: 500_000 }),
    line({ id: newId(), category: 'shop', source: { kind: 'shop_product', ref: shopItem.id }, name: shopItem.name, quantity: 2, unitSatang: 15_000, priceBasis: 'agreed', catalogueUnitSatang: null }),
    line({ id: newId(), category: 'other', source: { kind: 'typed', ref: null }, name: 'ZZ TEST Pinata', quantity: 1, unitSatang: 80_000, priceBasis: 'agreed', catalogueUnitSatang: null }),
  ];
}

/** The till's own figure for its lines, with the free adults the guest rate gives. */
const tillTotalOf = (lines: readonly CustomPartyLine[], adultsIncluded: number) => customPartyTotalsOf(lines, adultsIncluded).totalSatang;
const foodOf = (lines: readonly CustomPartyLine[]) => lines.filter((l) => l.category === 'food').reduce((s, l) => s + l.quantity * l.unitSatang, 0);

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  today = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));

  const [t] = await ctx.db
    .select({ id: ticketPackage.id, prices: ticketPackage.prices, adultRules: ticketPackage.adultRules })
    .from(ticketPackage)
    .where(and(eq(ticketPackage.branchId, central), eq(ticketPackage.name, 'Full Day Pass'), isNull(ticketPackage.archivedAt)));
  fullDay = { id: t!.id, shape: { prices: t!.prices as PackagePricingShape['prices'], adultRules: t!.adultRules as PackagePricingShape['adultRules'] } };
  const [m] = await ctx.db
    .select({ id: product.id, name: product.name, priceSatang: product.priceSatang })
    .from(product)
    .where(and(eq(product.kind, 'menu'), isNotNull(product.code), isNull(product.priceWeekendSatang), isNull(product.archivedAt), eq(product.branchId, central)))
    .limit(1);
  menuItem = m!;
  const [s] = await ctx.db
    .select({ id: product.id, name: product.name })
    .from(product)
    .where(and(ne(product.kind, 'menu'), ne(product.code, 'AO-SOCKS'), isNull(product.archivedAt), eq(product.branchId, central)))
    .limit(1);
  shopItem = s!;

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-custom-seam')`);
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

describe('a Custom Party from the till to the settlement: the till and the platform agree at every step', () => {
  const eventId = newId();
  let booked: CustomPartyLine[];
  let afterChange: CustomPartyLinesAnswer;

  it('books with a line of every category; the platform prices it at the till\'s own figure', async () => {
    // The till prices for today's rate; a refused price is corrected and saved again, as the till does.
    let lines = tillLines('weekday');
    let res = await call<PartyBookingAnswer>('POST', '/parties/bookings', {
      id: eventId,
      branchId: central,
      eventDate: today,
      startTime: '13:00',
      packageTemplateId: CUSTOM_ID,
      contactPhone: '081 234 5678',
      hostName: 'ZZ TEST Host',
      childName: 'ZZ TEST Child',
      guestOrdersPaidBy: 'host_pays',
      custom: { guestRate: 'thai', lines },
    });
    if (res.status === 409) {
      expect(res.body.error?.code).toBe('CUSTOM_PARTY_PRICE_CHANGED');
      lines = tillLines('weekend');
      res = await call<PartyBookingAnswer>('POST', '/parties/bookings', {
        id: eventId,
        branchId: central,
        eventDate: today,
        startTime: '13:00',
        packageTemplateId: CUSTOM_ID,
        contactPhone: '081 234 5678',
        hostName: 'ZZ TEST Host',
        childName: 'ZZ TEST Child',
        guestOrdersPaidBy: 'host_pays',
        custom: { guestRate: 'thai', lines },
      });
    }
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    booked = lines;
    const build = stored.get(eventId)!;
    // Thai: one free adult per kid, so 3 of the 4 adults are free.
    expect(build.adults).toMatchObject({ quantity: 4, freePerKid: 1, included: 3 });
    expect(res.body.totalSatang).toBe(tillTotalOf(lines, 3));
    // Every category reached the app, in its own place.
    expect(build.items.map((i) => i.category).sort()).toEqual(['decoration', 'other', 'reservation', 'shop']);
    expect(build.programmes).toHaveLength(1);
    expect(build.food).toHaveLength(1);
  });

  it('reads its lines on the party page at the same figure', async () => {
    const read = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.adultsIncluded).toBe(3);
    expect(read.body.totalSatang).toBe(tillTotalOf(booked, 3));
    expect(read.body.totalSatang).toBe(tillTotalOf(read.body.lines, read.body.adultsIncluded));
  });

  it('changes its lines on the party page: the decoration goes, the pinata is agreed at a new price; both sides agree', async () => {
    const read = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
    const lines = read.body.lines
      .filter((l) => l.category !== 'food' && l.category !== 'decoration')
      .map((l) => (l.name === 'ZZ TEST Pinata' ? { ...l, unitSatang: 90_000 } : l));
    const res = await call<CustomPartyLinesAnswer>('PUT', `/parties/${eventId}/custom-lines`, {
      branchId: central,
      changeId: newId(),
      guestRate: 'thai',
      lines,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    afterChange = res.body;
    expect(afterChange.lines.some((l) => l.category === 'decoration')).toBe(false);
    expect(afterChange.lines.find((l) => l.name === 'ZZ TEST Pinata')).toMatchObject({ unitSatang: 90_000, priceBasis: 'agreed' });
    expect(afterChange.totalSatang).toBe(tillTotalOf(afterChange.lines, afterChange.adultsIncluded));
    expect(afterChange.totalSatang).toBe(tillTotalOf(booked, 3) + 10_000);
  });

  it('issues a band for each booked guest; nobody shows as extra', async () => {
    let last: PartyArrivalAnswer | null = null;
    for (const kind of ['kid', 'kid', 'kid', 'adult', 'adult', 'adult', 'adult'] as const) {
      const res = await call<PartyArrivalAnswer>('POST', `/parties/${eventId}/arrivals`, { branchId: central, stationId: till, kind, arrivalId: newId() });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      last = res.body;
    }
    expect(last!.arrivals).toMatchObject({ kidsArrived: 3, adultsArrived: 4, kidsBooked: 3, adultsBooked: 4 });
    // Every guest of a Custom Party is on its own line: none is "extra" beyond a package.
    expect(partyArrivalsDisplay(last!.arrivals).extra).toBeNull();
  });

  it('settles at the till\'s figure, less the food the kitchen plan bills, with the deposit taken off; the sale names the lines', async () => {
    const { plan } = await readPartyPlan(ctx.db, { branchId: central, eventId });
    const form = partySettleFormDefaults(plan!, { expectedKids: 3, expectedAdults: 4 });
    const body = { branchId: central, stationId: till, ...form };
    const preview = await call<PartySettlePreviewAnswer>('POST', `/parties/${eventId}/settle/preview`, body);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    const expected = afterChange.totalSatang - foodOf(afterChange.lines);
    expect(preview.body.quote).toMatchObject({ packageSatang: 0, extraChildren: 3, extraAdults: 1, totalSatang: expected });

    const settled = await call<PartySettleAnswer>('POST', `/parties/${eventId}/settle`, {
      ...body,
      settlementId: newId(),
      saleId: newId(),
      expectedTotalSatang: preview.body.quote.totalSatang,
    });
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    expect(settled.body.quote).toMatchObject({ totalSatang: expected, depositSatang: DEPOSIT_SATANG, balanceSatang: expected - DEPOSIT_SATANG });
    const [row] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.id, settled.body.settlement.id));
    expect(row).toMatchObject({ kids: 3, adults: 4 });

    const saleLines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, settled.body.sale.id));
    const labels = saleLines.map((l) => l.label);
    expect(labels).toEqual(expect.arrayContaining(['Child', 'Adult (free with a child)', 'Adult', 'ZZ TEST Adult Table', shopItem.name, 'ZZ TEST Pinata', 'ZZ TEST Magic show']));
    expect(labels).not.toContain('ZZ TEST Decoration Classic');
    expect(saleLines.reduce((s, l) => s + l.grossSatang, 0)).toBe(expected);
  });

  it('once settled, its lines no longer change: the additional bill takes over', async () => {
    const res = await call<CustomPartyLinesAnswer>('PUT', `/parties/${eventId}/custom-lines`, {
      branchId: central,
      changeId: newId(),
      guestRate: 'thai',
      lines: afterChange.lines.filter((l) => l.category !== 'food'),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error?.code).toBe('PARTY_CUSTOM_LINES_SETTLED');
  });
});

describe("SCRUM-1200: a programme's extra children, from the till's total to the bill", () => {
  const eventId = newId();
  let booked: CustomPartyLine[];

  it('books 3 kids on a show for up to 2: "<show>: extra child" × 1, agreed at ฿100, in the till\'s total', async () => {
    const mode: RateMode = 'weekday';
    const kid = customPartyKidUnitOf(fullDay.shape, 'thai', mode);
    const adult = customPartyAdultRuleOf(fullDay.shape, 'thai', mode).unitSatang;
    const base: CustomPartyLine[] = [
      { id: newId(), category: 'admission', audience: 'kids', source: { kind: 'ticket_package', ref: fullDay.id }, name: 'Full Day Pass', quantity: 3, unitSatang: kid, priceBasis: 'catalogue', catalogueUnitSatang: kid, totalSatang: 0 },
      { id: newId(), category: 'admission', audience: 'adults', source: { kind: 'adult_entry', ref: fullDay.id }, name: 'Adult entry', quantity: 3, unitSatang: adult, priceBasis: 'catalogue', catalogueUnitSatang: adult, totalSatang: 0 },
      { id: newId(), category: 'programme', source: { kind: 'entertainment_template', ref: CLOWN_SHOW }, name: 'ZZ TEST Clown show', quantity: 1, unitSatang: 400_000, priceBasis: 'catalogue', catalogueUnitSatang: 400_000, totalSatang: 0 },
    ];
    const limits = (t: string) => {
      const o = PROGRAMMES.find((p) => p.templateId === t);
      return o ? { maxKids: o.maxKids, extraChildSatang: o.extraChildSatang } : null;
    };
    const synced = customPartyProgrammeExtrasOf(base, limits, newId);
    const priceFor = (lines: CustomPartyLine[], m: RateMode) =>
      lines.map((l) => {
        if (l.audience === 'kids') {
          const u = customPartyKidUnitOf(fullDay.shape, 'thai', m);
          return { ...l, unitSatang: u, catalogueUnitSatang: u };
        }
        if (l.audience === 'adults') {
          const u = customPartyAdultRuleOf(fullDay.shape, 'thai', m).unitSatang;
          return { ...l, unitSatang: u, catalogueUnitSatang: u };
        }
        return l.source.kind === 'programme_extra_child' ? { ...l, priceBasis: 'agreed' as const, unitSatang: 10_000 } : l;
      });
    let lines = priceFor(synced, mode);
    const body = (ls: CustomPartyLine[]) => ({
      id: eventId, branchId: central, eventDate: today, startTime: '17:00', packageTemplateId: CUSTOM_ID,
      contactPhone: '081 234 5678', hostName: 'ZZ TEST Host', childName: 'ZZ TEST Child', guestOrdersPaidBy: 'host_pays',
      custom: { guestRate: 'thai', lines: ls },
    });
    let res = await call<PartyBookingAnswer>('POST', '/parties/bookings', body(lines));
    if (res.status === 409) {
      lines = priceFor(synced, 'weekend');
      res = await call<PartyBookingAnswer>('POST', '/parties/bookings', body(lines));
    }
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    booked = lines;
    expect(lines.find((l) => l.source.kind === 'programme_extra_child')).toMatchObject({ name: 'ZZ TEST Clown show: extra child', quantity: 1, unitSatang: 10_000 });
    expect(res.body.totalSatang).toBe(tillTotalOf(lines, 3));
  });

  it('the bill before anyone arrives charges the extra child at the agreed price: the till\'s total and the bill agree', async () => {
    const { plan } = await readPartyPlan(ctx.db, { branchId: central, eventId });
    expect(plan!.package.custom).toBe(true);
    expect(plan!.addOns.map((a) => a.name)).not.toContain('ZZ TEST Clown show: extra child');
    const form = partySettleFormDefaults(plan!, { expectedKids: 3, expectedAdults: 3 });
    const preview = await call<PartySettlePreviewAnswer>('POST', `/parties/${eventId}/settle/preview`, { branchId: central, stationId: till, ...form });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(preview.body.quote.entertainmentSatang).toBe(400_000 + 10_000);
    expect(preview.body.quote.totalSatang).toBe(tillTotalOf(booked, 3));
  });

  it('two more kids than the show allows arrive on bands: the bill counts the kids who arrived', async () => {
    for (const kind of ['kid', 'kid', 'kid', 'kid'] as const) {
      const res = await call<PartyArrivalAnswer>('POST', `/parties/${eventId}/arrivals`, { branchId: central, stationId: till, kind, arrivalId: newId() });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    const { plan } = await readPartyPlan(ctx.db, { branchId: central, eventId });
    const form = partySettleFormDefaults(plan!, { expectedKids: 3, expectedAdults: 3 });
    const preview = await call<PartySettlePreviewAnswer>('POST', `/parties/${eventId}/settle/preview`, { branchId: central, stationId: till, ...form });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    // 4 kids arrived on a show for up to 2: 2 extra children at the agreed ฿100.
    expect(preview.body.quote.entertainmentSatang).toBe(400_000 + 2 * 10_000);
  });
});

describe('SCRUM-1218: a Custom Party with no admission, from the booking to the bill', () => {
  const eventId = newId();
  // A programme, a free decoration, a reservation and a typed line: no ticket, no food.
  const lines = (): CustomPartyLine[] =>
    tillLines('weekday').filter((l) => l.category !== 'admission' && l.category !== 'food' && l.category !== 'shop');
  let booked: CustomPartyLine[];
  const linesTotal = (ls: readonly CustomPartyLine[]) => ls.reduce((s, l) => s + l.quantity * l.unitSatang, 0);
  /** Settle party's preview with these counts (the form's own defaults otherwise). */
  const preview = async (counts: { expectedKids: number; expectedAdults: number }) => {
    const { plan } = await readPartyPlan(ctx.db, { branchId: central, eventId });
    const form = { ...partySettleFormDefaults(plan!, counts), kids: counts.expectedKids, adults: counts.expectedAdults };
    return call<PartySettlePreviewAnswer>('POST', `/parties/${eventId}/settle/preview`, { branchId: central, stationId: till, ...form });
  };

  it('books with no ticket and the counts staff typed: the total is the lines\'', async () => {
    noDepositYet.add(eventId);
    booked = lines();
    const res = await call<PartyBookingAnswer>('POST', '/parties/bookings', {
      id: eventId, branchId: central, eventDate: today, startTime: '18:00', packageTemplateId: CUSTOM_ID,
      contactPhone: '0800000003', hostName: 'ZZ TEST Host', childName: 'ZZ TEST Child', guestOrdersPaidBy: 'host_pays',
      kids: 5, adults: 2,
      custom: { guestRate: 'tourist', lines: booked },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(stored.get(eventId)).toMatchObject({ kids: null, adults: null });
    expect(res.body.totalSatang).toBe(linesTotal(booked));
    const { plan } = await readPartyPlan(ctx.db, { branchId: central, eventId });
    expect(plan!.package).toMatchObject({ custom: true, kidsIncluded: 0, adultsIncluded: 0, extraChildWeekdaySatang: 0, extraAdultWeekdaySatang: 0 });
    expect(plan!.counts).toEqual({ kidsExpected: 5, adultsExpected: 2 });
  });

  it('the settle preview counts the kids and adults and prices their entry at nothing: the bill is the lines\'', async () => {
    const res = await preview({ expectedKids: 5, expectedAdults: 2 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.quote).toMatchObject({ packageSatang: 0, extraChildren: 5, extraChildrenSatang: 0, totalSatang: linesTotal(booked) });
  });

  it('the most a deposit may take is the lines\' total', async () => {
    const [made] = await ctx.db.select({ actor: auditLog.actorAccountId, operatorId: auditLog.operatorId }).from(auditLog)
      .where(and(eq(auditLog.action, 'party.booking.create'), eq(auditLog.entityId, eventId)));
    const money = await partyMoneyOf(ctx.db, { accountId: made!.actor!, operatorId: made!.operatorId! }, central, await liveBill(ctx.db, central, eventId));
    expect(money).toMatchObject({ totalSatang: linesTotal(booked), paidSatang: 0, stillToPaySatang: linesTotal(booked), depositRoomSatang: linesTotal(booked) });
  });

  it('the door rule stays: children are not settled without an adult', async () => {
    const res = await preview({ expectedKids: 5, expectedAdults: 0 });
    expect(res.status).toBe(409);
    expect(res.body.error?.code).toBe('SALE_KIDS_WITHOUT_REGISTRATION');
  });

  it('the pair added later is charged at the till\'s figure; taken off again, the bill is the lines\' once more', async () => {
    const read = await call<CustomPartyLinesAnswer>('GET', `/parties/${eventId}/custom-lines?branchId=${central}`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    const pair = tillLines('weekday').filter((l) => l.category === 'admission');
    const add = async (mode: RateMode) => {
      const priced = tillLines(mode).filter((l) => l.category === 'admission').map((l, i) => ({ ...l, id: pair[i]!.id }));
      return call<CustomPartyLinesAnswer>('PUT', `/parties/${eventId}/custom-lines`, {
        branchId: central, changeId: newId(), guestRate: 'thai', expectedVersion: read.body.version, lines: [...priced, ...read.body.lines],
      });
    };
    // The lines keep the rate they were booked at: weekday on a weekday, else the weekend's.
    let res = await add(read.body.rateMode);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.adultsIncluded).toBe(3);
    const withPair = await preview({ expectedKids: 3, expectedAdults: 4 });
    expect(withPair.status, JSON.stringify(withPair.body)).toBe(200);
    expect(withPair.body.quote.totalSatang).toBe(res.body.totalSatang);
    expect(withPair.body.quote.totalSatang).toBeGreaterThan(linesTotal(booked));

    res = await call<CustomPartyLinesAnswer>('PUT', `/parties/${eventId}/custom-lines`, {
      branchId: central, changeId: newId(), guestRate: 'thai', expectedVersion: res.body.version,
      lines: res.body.lines.filter((l) => l.category !== 'admission'),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(stored.get(eventId)).toMatchObject({ kids: null, adults: null });
    expect(res.body.totalSatang).toBe(linesTotal(booked));
    // The counts the pair set stay with the party; their entry is priced at nothing again.
    const { plan } = await readPartyPlan(ctx.db, { branchId: central, eventId });
    expect(plan!.counts).toEqual({ kidsExpected: 3, adultsExpected: 4 });
    const back = await preview({ expectedKids: 3, expectedAdults: 4 });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.quote.totalSatang).toBe(linesTotal(booked));
  });

  it('the guests arrive on bands as at any party, and their entry is still priced at nothing', async () => {
    let last: PartyArrivalAnswer | null = null;
    for (const kind of ['kid', 'kid', 'adult'] as const) {
      const res = await call<PartyArrivalAnswer>('POST', `/parties/${eventId}/arrivals`, { branchId: central, stationId: till, kind, arrivalId: newId() });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      last = res.body;
    }
    expect(last!.arrivals).toMatchObject({ kidsArrived: 2, adultsArrived: 1, kidsBooked: 3, adultsBooked: 4 });
    const res = await preview({ expectedKids: 3, expectedAdults: 4 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.quote.totalSatang).toBe(linesTotal(booked));
  });
});
