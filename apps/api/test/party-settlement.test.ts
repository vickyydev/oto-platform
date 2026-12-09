import { allowFurtherFixturePayments, injectWithReadyTills } from './close-with-ready-tills';
import { lockParty } from '../src/services/party-tab';
import { setTimeout as delay } from 'node:timers/promises';
import { syncBeoAdditionalCharges, priceBeoAddition } from "../src/services/beo-additional-charges";
import { randomBytes } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auditLog,
  band,
  box,
  branch,
  branchTaxConfig,
  partyEdit,
  partyPayment,
  partySettlement,
  paymentAttempt,
  paymentMethod,
  product,
  productCategory,
  refund,
  sale,
  saleLine,
  station,
  stockItem,
  stockLevel,
} from '@oto/db';
import {
  PARTY_DEPOSIT_TENDER,
  TAXABLE_CATEGORIES,
  PARTY_SETTLE_REFUSALS,
  PartyDetailAnswerSchema,
  PartySettleAnswerSchema,
  composePartySettlement,
  countsAsTillTakings,
  newId,
  saleReceiptDocument,
  type PartyDetailAnswer,
  type PartyPlan,
  type PartySettleAnswer,
  type PartySettlePreviewAnswer,
  type PartySettleQuote,
} from '@oto/shared';
import type {
  DirectoryEventEditAnswer,
  DirectoryEventEditBody,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { createPartyMenuProduct } from '../src/services/party-menu';
import { salePrintSnapshotOf } from '../src/services/sale-printing';
import { partyBillingForOtoApp } from '../src/services/party-billing';
import { simulateGatewayEvent } from '../src/services/payments/gateway';
import {
  ADMIN,
  CENTRAL_BRANCH_CODE,
  CHALONG_MANAGER,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-804 — A BIRTHDAY PARTY SETTLED AS ONE REAL SALE (birthday plan §4,
 * Lane 2; the owner's rules of 9 November 2026).
 *
 * The OTO App publishes each party's plan in `otoapp_v.event_packages`
 * (SCRUM-803, built in its own lane). Until that view is on every database the
 * suite lays the contract's shape itself: a fixture table with the contract's
 * columns, and the view over it, so the platform reads exactly what the
 * contract says it will. The party itself is the app's own `core_events` row,
 * read through `otoapp_v.events` as every party is.
 *
 * The packages are the owner's, in satang as the contract carries them:
 * Floresta Birthday 16,900 weekday / 20,900 weekend, up to 10 children (extra
 * child 1,300 / 1,500), 4 adults (extra adult 350 / 500, the package's price,
 * not the tier rate), socks for all children; After School 10 kids 10,900 with
 * its 10 parents and no socks (sold at the Regular Socks price), its extra-child
 * price a fixture figure (the contract names the field; the owner's text names
 * no figure). The reserved table for adults is 5,000 of F&B credit in full.
 */

let ctx: TestContext;
let central: string;
let operatorId: string;
let till: string;
let reception: string;
let admin: string;
let socksItemId: string;
let socksPriceSatang: number;

const appTenant = newId();
const appCentral = newId();
const GATEWAY_SECRET = randomBytes(32).toString('hex');

/** A Wednesday, a Saturday, and a Tuesday inside the seeded Loy Krathong range (24–25 November). */
const WEEKDAY = '2026-11-18';
const SATURDAY = '2026-11-21';
const HOLIDAY_TUESDAY = '2026-11-24';

const FLORESTA = {
  template_id: '391b269d-159a-4039-89a2-51ac132da747',
  name: 'Floresta Birthday',
  hours: 3,
  kids_included: 10,
  adults_included: 4,
  socks_included: -1,
  price_weekday_satang: 1_690_000,
  price_weekend_satang: 2_090_000,
  extra_child_weekday_satang: 130_000,
  extra_child_weekend_satang: 150_000,
  extra_adult_weekday_satang: 35_000,
  extra_adult_weekend_satang: 50_000,
  included_lines: [
    { label: "Kids' table reserved for 3 hours" },
    { label: 'Birthday set menu' },
    { label: 'Birthday animation program (30 minutes)' },
    { label: 'Ice-cream cake with candles' },
  ],
};

const AFTER_SCHOOL_10 = {
  template_id: '0a8137c3-2775-491d-ac4d-567e7332b3ad',
  name: 'After School Birthday 10 kids',
  hours: 3,
  kids_included: 10,
  adults_included: 10,
  socks_included: 0,
  price_weekday_satang: 1_090_000,
  price_weekend_satang: 1_090_000,
  extra_child_weekday_satang: 109_000,
  extra_child_weekend_satang: 109_000,
  extra_adult_weekday_satang: null,
  extra_adult_weekend_satang: null,
  included_lines: [{ label: 'Table reservation' }, { label: 'Birthday Food Set for Kids' }, { label: 'Ice Cream Cake' }],
};

const TABLE = {
  template_id: 'addon-reserved-table',
  name: 'Reserved table for adults',
  qty: 1,
  unit_price_satang: 500_000,
  fnb_credit_satang: 500_000,
  prints_voucher: true,
};
const BALLOONS = {
  template_id: 'addon-balloons',
  name: 'Classic balloon decoration',
  qty: 1,
  unit_price_satang: 400_000,
  fnb_credit_satang: 0,
  prints_voucher: false,
};
const ZOMBIE = {
  template_id: 'ent-zombie',
  name: 'Zombie game',
  category: 'games',
  duration_minutes: 30,
  age_range: '6+',
  max_kids: 10,
  price_satang: 400_000,
  extra_children: 2,
  extra_child_price_satang: 40_000,
};

// --- The OTO App's directory: every edit taken, and recorded --------------------------

const editCalls: Array<{ eventId: string; body: DirectoryEventEditBody }> = [];
const directory: OtoAppDirectory = {
  configured: true,
  async checkinAttendee() {
    return { ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const };
  },
  async addAttendee() {
    return { ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const };
  },
  async editEvent(eventId, body): Promise<DirectoryOutcome<DirectoryEventEditAnswer>> {
    editCalls.push({ eventId, body });
    return { ok: true, status: 200, body: { replayed: false } as unknown as DirectoryEventEditAnswer };
  },
};

// --- Helpers ----------------------------------------------------------------------------

async function call<T>(
  method: 'GET' | 'POST',
  cookie: string,
  url: string,
  payload?: unknown,
): Promise<{ status: number; body: T; headers: Record<string, unknown> }> {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie },
  });
  return { status: res.statusCode, body: res.json() as T, headers: res.headers };
}

/** A party in the OTO App, as the app writes it. */
async function appParty(id: string, title: string, date: string, totalThb: number, depositThb: number) {
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, whatsapp_phone_e164,
      kid_turning_age, num_children, num_adults, location_text, status, created_at, updated_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', ${title}, ${date}, '13:00', '16:00',
      ${totalThb}, ${depositThb}, 'Mali', 'Nok', '+66812345678',
      6, 10, 4, 'Party room 1', 'upcoming',
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
}

/** Its plan, as `otoapp_v.event_packages` publishes it (the contract's columns). */
async function appPlan(
  eventId: string,
  date: string,
  pkg: Record<string, unknown>,
  o: {
    addOns?: unknown[];
    entertainment?: unknown[];
    depositSatang?: number;
    kids?: number;
    adults?: number;
    setMenu?: unknown[];
  } = {},
) {
  await ctx.db.execute(sql`
    insert into zz_party_contract.event_packages values (
      ${eventId}, ${central}::uuid, ${date}::date, '13:00'::time, '16:00'::time,
      ${JSON.stringify(pkg)}::jsonb,
      ${JSON.stringify({ kids_expected: o.kids ?? 10, adults_expected: o.adults ?? 4 })}::jsonb,
      ${JSON.stringify(o.addOns ?? [])}::jsonb,
      ${JSON.stringify(o.entertainment ?? [])}::jsonb,
      ${JSON.stringify(
        o.setMenu ?? [
          { product_code: 'CF-24', name: 'Margherita', qty: 1, choice_group: 'pizza', chosen_option: 'margherita', note: null },
          { product_code: 'CF-11', name: 'French fries', qty: 2, choice_group: null, chosen_option: null, note: null },
        ],
      )}::jsonb,
      ${JSON.stringify([{ product_code: 'CF-66-1', name: 'Kids juice', qty: 2 }])}::jsonb,
      ${JSON.stringify({ kids_food_time: '14:00', adults_food_time: '14:30', ready_offset_minutes: 20, slips_time: '11:00' })}::jsonb,
      ${JSON.stringify({ deposit_satang: o.depositSatang ?? 0, pos_sale_id: null })}::jsonb)`);
}

const settleBody = (o: Record<string, unknown>) => ({
  branchId: central,
  stationId: till,
  settlementId: newId(),
  saleId: newId(),
  addOnIds: [],
  entertainmentIds: [],
  ...o,
});

const settle = (eventId: string, o: Record<string, unknown>) =>
  call<PartySettleAnswer>('POST', reception, `/parties/${eventId}/settle`, settleBody(o));

const preview = (eventId: string, o: Record<string, unknown>) =>
  call<PartySettlePreviewAnswer>('POST', reception, `/parties/${eventId}/settle/preview`, {
    branchId: central,
    stationId: till,
    addOnIds: [],
    entertainmentIds: [],
    ...o,
  });

const detail = (eventId: string) => call<PartyDetailAnswer>('GET', reception, `/parties/${eventId}?branchId=${central}`);

async function finalise(saleId: string, payload: Record<string, unknown> = {}) {
  const res = await ctx.app.inject({
    method: 'POST',
    url: `/sales/${saleId}/finalise`,
    payload,
    headers: { cookie: reception, 'x-oto-action-id': newId() },
  });
  return { status: res.statusCode, body: res.json() as Record<string, unknown> & { finalised: boolean } };
}

async function linesOf(saleId: string) {
  return ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId)).orderBy(asc(saleLine.lineNo));
}

async function socksHeld(): Promise<number> {
  const [row] = await ctx.db
    .select({ total: sql<number>`coalesce(sum(${stockLevel.quantity}), 0)::int` })
    .from(stockLevel)
    .where(eq(stockLevel.stockItemId, socksItemId));
  return row!.total;
}

beforeAll(async () => {
  // The gateway is the simulator, signed and delivered through the real
  // notification path, as in `scrum-732-routed-tenders.test.ts`.
  ctx = await createTestContext({
    otoapp: true,
    env: {
      PGW_PROVIDER: 'simulator',
      PGW_MERCHANT_ID: 'OTO804MERCHANT',
      PGW_SECRET_KEY: GATEWAY_SECRET,
      PGW_WEBHOOK_SECRET: 'a-path-filter-not-a-credential',
    },
  });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  operatorId = hkt!.operatorId;
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));
  const [socks] = await ctx.db.select().from(product).where(and(eq(product.code, 'AO-SOCKS'), eq(product.branchId, central)));
  socksPriceSatang = socks!.priceSatang;
  const [item] = await ctx.db.select().from(stockItem).where(and(eq(stockItem.productId, socks!.id), eq(stockItem.branchId, central)));
  socksItemId = item!.id;

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-804')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central})`);
  // The contract's view, over a table with its columns, until SCRUM-803's own is here.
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
  await ctx?.close();
  await teardownAll();
});

beforeEach(() => {
  editCalls.length = 0;
});

// =============================================================================
// The composer — the owner's counting rules, before any money
// =============================================================================

describe('composePartySettlement — who is inside the package and who is an extra', () => {
  const plan = {
    package: {
      templateId: null,
      name: 'Floresta Birthday',
      hours: 3,
      kidsIncluded: 10,
      adultsIncluded: 4,
      socksIncluded: -1,
      priceWeekdaySatang: 1_690_000,
      priceWeekendSatang: 2_090_000,
      extraChildWeekdaySatang: 130_000,
      extraChildWeekendSatang: 150_000,
      extraAdultWeekdaySatang: 35_000,
      extraAdultWeekendSatang: 50_000,
      includedLines: [],
    },
    addOns: [],
    entertainment: [],
  } satisfies Pick<PartyPlan, 'package' | 'addOns' | 'entertainment'>;
  const base = { addOnIds: [], entertainmentIds: [] };

  it('weekend: 12 children and 6 adults are 2 extra children at 1,500 and 2 extra adults at 500, socks free for all 12', () => {
    const r = composePartySettlement(plan, { ...base, kids: 12, adults: 6, socksGiven: 12 }, 'weekend');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.composition).toMatchObject({
      packageSatang: 2_090_000,
      packageKids: 10,
      extraChildren: 2,
      extraChildUnitSatang: 150_000,
      packageAdults: 4,
      extraAdults: 2,
      extraAdultUnitSatang: 50_000,
      freeSocks: 12,
      paidSocks: 0,
    });
  });

  it('an extra adult the package names no price for is refused, never admitted free', () => {
    const r = composePartySettlement(
      { ...plan, package: { ...plan.package, extraAdultWeekdaySatang: null } },
      { ...base, kids: 10, adults: 5, socksGiven: 0 },
      'weekday',
    );
    expect(r).toMatchObject({ ok: false, code: 'PARTY_EXTRA_ADULT_NOT_PRICED' });
  });

  it("the till's own count of extras is compared, never used", () => {
    const r = composePartySettlement(plan, { ...base, kids: 12, adults: 4, socksGiven: 0, extraChildren: 1 }, 'weekday');
    expect(r).toMatchObject({ ok: false, code: 'PARTY_COUNTS_DIFFER' });
  });
});

// =============================================================================
// The plan, read through the seam
// =============================================================================

describe('GET /parties/:id — the plan the OTO App published, in place of the stubbed line items and kitchen', () => {
  const withPlan = newId();
  const without = newId();

  it('reads the package with its limits and prices, the counts, the add-ons, the entertainment, the set menu and the food times', async () => {
    await appParty(withPlan, "Mali's 6th", WEEKDAY, 16_900, 3_000);
    await appPlan(withPlan, WEEKDAY, FLORESTA, { addOns: [TABLE, BALLOONS], entertainment: [ZOMBIE], depositSatang: 300_000 });
    const res = await detail(withPlan);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(PartyDetailAnswerSchema.safeParse(res.body).success).toBe(true);
    expect(res.body.planStatus).toBe('ready');
    expect(res.body.plan).toMatchObject({
      eventId: withPlan,
      partyDate: WEEKDAY,
      startTime: '13:00',
      package: {
        name: 'Floresta Birthday',
        hours: 3,
        kidsIncluded: 10,
        adultsIncluded: 4,
        socksIncluded: -1,
        priceWeekdaySatang: 1_690_000,
        priceWeekendSatang: 2_090_000,
        extraAdultWeekendSatang: 50_000,
        includedLines: FLORESTA.included_lines,
      },
      counts: { kidsExpected: 10, adultsExpected: 4 },
      addOns: [
        { id: TABLE.template_id, name: TABLE.name, qty: 1, unitPriceSatang: 500_000, fnbCreditSatang: 500_000, printsVoucher: true },
        { id: BALLOONS.template_id, unitPriceSatang: 400_000, fnbCreditSatang: 0 },
      ],
      entertainment: [{ id: ZOMBIE.template_id, priceSatang: 400_000, extraChildren: 2, extraChildPriceSatang: 40_000 }],
      setMenu: [{ productCode: 'CF-24', name: 'Margherita', qty: 1, chosenOption: 'margherita' }, { productCode: 'CF-11', qty: 2 }],
      barItems: [{ productCode: 'CF-66-1', qty: 2 }],
      kitchen: { kidsFoodTime: '14:00', adultsFoodTime: '14:30', readyOffsetMinutes: 20, slipsTime: '11:00' },
      settlement: { depositSatang: 300_000, posSaleId: null },
    });
    expect(res.body.event.party?.settlement).toBeNull();
  });

  it('answers a party the app has no package for with no plan, and says so', async () => {
    await appParty(without, "Ton's 5th", WEEKDAY, 5_000, 0);
    const res = await detail(without);
    expect(res.status).toBe(200);
    expect(res.body.plan).toBeNull();
    expect(res.body.planStatus).toBe('no_package');
    // And it cannot be settled.
    const refused = await settle(without, { kids: 10, adults: 2, socksGiven: 0 });
    expect(refused.status).toBe(409);
    expect((refused.body as unknown as { error: { code: string } }).error.code).toBe('PARTY_NO_PACKAGE');
  });
});

// =============================================================================
// Floresta, weekday: 10 children, 4 adults, socks for all, the deposit
// =============================================================================

describe('Floresta weekday: 10 children, 4 adults, socks for all — one sale of 16,900', () => {
  const party = newId();
  let answer: PartySettleAnswer;
  let held: number;

  beforeAll(async () => {
    await appParty(party, "Pim's 7th", WEEKDAY, 16_900, 3_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 300_000 });
    held = await socksHeld();
  });

  it('previews the figures the settlement will charge, writing nothing', async () => {
    const sales = (await ctx.db.select({ id: sale.id }).from(sale)).length;
    const res = await preview(party, { kids: 10, adults: 4, socksGiven: 10 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.quote).toMatchObject({
      partyDate: WEEKDAY,
      rateMode: 'weekday',
      packageName: 'Floresta Birthday',
      packageSatang: 1_690_000,
      extraChildren: 0,
      extraAdults: 0,
      freeSocks: 10,
      paidSocks: 0,
      socksSatang: 0,
      totalSatang: 1_690_000,
      creditSatang: 0,
      depositSatang: 300_000,
      balanceSatang: 1_390_000,
    });
    expect((await ctx.db.select({ id: sale.id }).from(sale)).length).toBe(sales);
  });

  it('settles as one sale: the package fee, the included items at ฿0, the guests at ฿0 and 10 free Regular Socks', async () => {
    const res = await settle(party, { kids: 10, adults: 4, socksGiven: 10, tier: 'thai', expectedTotalSatang: 1_690_000 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(PartySettleAnswerSchema.safeParse(res.body).success).toBe(true);
    answer = res.body;
    expect(answer.sale).toMatchObject({ status: 'tendering', grossSatang: 1_690_000, outstandingSatang: 1_390_000 });
    expect(answer.settlement).toMatchObject({ state: 'open', depositSatang: 300_000, kids: 10, adults: 4 });

    const lines = await linesOf(answer.sale.id);
    const pkg = lines.find((l) => l.componentKey === 'party_package')!;
    expect(pkg).toMatchObject({ kind: 'addon', label: 'Floresta Birthday', grossSatang: 1_690_000, taxableCategory: 'tickets' });
    const included = lines.filter((l) => l.componentKey === 'party_included');
    expect(included.map((l) => [l.label, l.grossSatang, l.quantity])).toEqual(
      FLORESTA.included_lines.map((l) => [l.label, 0, 1]),
    );
    expect(lines.find((l) => l.kind === 'kids')).toMatchObject({ quantity: 10, unitSatang: 0, grossSatang: 0, stayHours: 3 });
    expect(lines.find((l) => l.kind === 'adults_free')).toMatchObject({ quantity: 4, grossSatang: 0 });
    expect(lines.some((l) => l.kind === 'adults_paid')).toBe(false);
    const socks = lines.filter((l) => l.kind === 'socks');
    expect(socks.map((l) => [l.label, l.quantity, l.grossSatang])).toEqual([['Regular Socks (free)', 10, 0]]);
    expect(socks[0]!.productId).not.toBeNull();
    // The sale's own figures: one sale of 16,900, VAT inside it.
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, answer.sale.id));
    expect(row!.grossSatang).toBe(1_690_000);
    expect(row!.note).toBe("Party: Pim's 7th");
  });

  it('records the deposit as a payment of "Deposit (paid in advance)": no counter, so not the till\'s takings', async () => {
    const attempts = await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, answer.sale.id));
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({
      method: 'other',
      methodCode: PARTY_DEPOSIT_TENDER.code,
      amountSatang: 300_000,
      status: 'approved',
      stationId: null,
    });
    expect(countsAsTillTakings(attempts[0]!)).toBe(false);
  });

  it('refuses a second settlement while the first sale is open', async () => {
    const res = await settle(party, { kids: 10, adults: 4, socksGiven: 10 });
    expect(res.status).toBe(409);
    expect((res.body as unknown as { error: { code: string; details: { saleId: string } } }).error).toMatchObject({
      code: 'PARTY_ALREADY_SETTLED',
      details: { saleId: answer.sale.id },
    });
  });

  it('the same settlement id again answers what it made', async () => {
    const res = await call<PartySettleAnswer>('POST', reception, `/parties/${party}/settle`, {
      ...settleBody({ kids: 10, adults: 4, socksGiven: 10 }),
      settlementId: answer.settlement.id,
      saleId: answer.sale.id,
    });
    expect(res.status).toBe(200);
    expect(res.headers['x-oto-replay']).toBe('true');
    expect(res.body.sale.id).toBe(answer.sale.id);
  });

  it('while it is open the tab no longer carries the package: the bill is the tab\'s own', async () => {
    const res = await detail(party);
    expect(res.body.event.party!.settlement).toMatchObject({ state: 'open', saleId: answer.sale.id, outstandingSatang: 1_390_000 });
    expect(res.body.event.party!.bill).toMatchObject({ baseSatang: 0, depositSatang: 0, outstandingSatang: 0 });
  });

  it('the balance is taken on the ordinary payment route; the close prints a band for every child and adult and takes the socks', async () => {
    const res = await finalise(answer.sale.id, { method: 'cash', tenderedSatang: 1_400_000 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.finalised).toBe(true);
    const bands = await ctx.db.select().from(band).where(eq(band.saleId, answer.sale.id));
    expect(bands.filter((b) => b.kind === 'kid')).toHaveLength(10);
    expect(bands.filter((b) => b.kind === 'adult')).toHaveLength(4);
    // Adults pass the gate, as a party guest's band at check-in does.
    expect(bands.filter((b) => b.kind === 'adult').every((b) => b.gateAccess)).toBe(true);
    expect(await socksHeld()).toBe(held - 10);

    // The receipt lists what the price covers and reads the balance.
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, answer.sale.id));
    const receipt = saleReceiptDocument(await salePrintSnapshotOf(ctx.db, row!));
    expect(receipt.lines.map((l) => l.name)).toEqual(
      expect.arrayContaining(['Floresta Birthday', ...FLORESTA.included_lines.map((l) => l.label), 'Regular Socks (free)']),
    );
    expect(receipt.lines.find((l) => l.name === 'Birthday set menu')!.price).toBe('฿0');
    expect(receipt.tenders!.map((t) => t.label)).toEqual(['Deposit paid in advance', 'Cash', 'Cash tendered', 'Change']);
    expect(receipt.tenders![0]!.amount).toBe('฿3,000');
    expect(receipt.tenders![1]!.amount).toBe('฿13,900');

    // The close's write-back reached the app's directory: the sale's id, under the edit's own id.
    expect(editCalls).toHaveLength(1);
    expect(editCalls[0]).toMatchObject({ eventId: party, body: { fields: { posSaleId: answer.sale.id } } });
    expect(Object.keys(editCalls[0]!.body.fields)).toEqual(['posSaleId']);
  });

  it('on the close, the sale id is written back to the OTO App through the party edit path', async () => {
    const [row] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.id, answer.settlement.id));
    expect(row!.settledAt).not.toBeNull();
    const [edit] = await ctx.db.select().from(partyEdit).where(eq(partyEdit.id, row!.writeBackEditId!));
    expect(edit).toMatchObject({ otoappEventId: party, fields: { posSaleId: answer.sale.id }, syncState: 'synced' });
    const res = await detail(party);
    expect(res.body.event.party!.settlement).toMatchObject({
      state: 'settled',
      receiptNumber: expect.any(String),
      writeBack: 'synced',
    });
    const audits = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'party.settle'), eq(auditLog.entityId, answer.settlement.id)));
    expect(audits).toHaveLength(1);
  });

  it('a retry of the close writes nothing back twice', async () => {
    const again = await finalise(answer.sale.id);
    expect(again.status).toBe(200);
    expect(editCalls).toHaveLength(0);
    const [row] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.id, answer.settlement.id));
    const [edit] = await ctx.db.select().from(partyEdit).where(eq(partyEdit.id, row!.writeBackEditId!));
    expect(edit!.syncAttempts).toBe(1);
  });
});

// =============================================================================
// Floresta, weekend: 12 children and 6 adults
// =============================================================================

describe('Floresta weekend: 12 children and 6 adults are 20,900 + 2 × 1,500 + 2 × 500', () => {
  const party = newId();

  it('prices the extras at the package\'s own weekend prices, never the tier rate', async () => {
    await appParty(party, "Ploy's 8th", SATURDAY, 20_900, 0);
    await appPlan(party, SATURDAY, FLORESTA, { kids: 12, adults: 6 });
    const res = await settle(party, { kids: 12, adults: 6, socksGiven: 12, extraChildren: 2, extraAdults: 2 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.quote).toMatchObject({
      rateMode: 'weekend',
      packageSatang: 2_090_000,
      extraChildren: 2,
      extraChildrenSatang: 300_000,
      extraAdults: 2,
      extraAdultsSatang: 100_000,
      freeSocks: 12,
      totalSatang: 2_490_000,
      depositSatang: 0,
      balanceSatang: 2_490_000,
    });
    const lines = await linesOf(res.body.sale.id);
    expect(lines.filter((l) => l.kind === 'kids').map((l) => [l.label, l.quantity, l.unitSatang])).toEqual([
      ['Children (in the package)', 10, 0],
      ['Extra child', 2, 150_000],
    ]);
    expect(lines.find((l) => l.kind === 'adults_paid')).toMatchObject({ label: 'Extra adult', quantity: 2, unitSatang: 50_000 });
    // Socks for all children: the extras' too, all free.
    expect(lines.filter((l) => l.kind === 'socks').reduce((n, l) => n + l.quantity, 0)).toBe(12);
    expect(lines.filter((l) => l.kind === 'socks').every((l) => l.grossSatang === 0)).toBe(true);

    const closed = await finalise(res.body.sale.id);
    expect(closed.body.finalised).toBe(true);
    const bands = await ctx.db.select().from(band).where(eq(band.saleId, res.body.sale.id));
    expect(bands.filter((b) => b.kind === 'kid')).toHaveLength(12);
    expect(bands.filter((b) => b.kind === 'adult')).toHaveLength(6);
  });

  it('a weekday inside a branch holiday is priced at the weekend rate', async () => {
    const holiday = newId();
    await appParty(holiday, 'Holiday party', HOLIDAY_TUESDAY, 20_900, 0);
    await appPlan(holiday, HOLIDAY_TUESDAY, FLORESTA);
    const res = await preview(holiday, { kids: 10, adults: 4, socksGiven: 0 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.quote).toMatchObject({ rateMode: 'weekend', packageSatang: 2_090_000 });
  });
});

// =============================================================================
// After School 10: parents included, no socks, the extra-child rule it carries
// =============================================================================

describe('After School 10 with 12 children: parents included, socks sold, the package\'s extra-child rule', () => {
  it('charges the 2 children beyond 10 at the package\'s extra-child price, its 10 parents nothing, and the socks at the shelf price', async () => {
    const party = newId();
    await appParty(party, 'After school party', WEEKDAY, 10_900, 0);
    await appPlan(party, WEEKDAY, AFTER_SCHOOL_10, { kids: 12, adults: 10 });
    const res = await settle(party, { kids: 12, adults: 10, socksGiven: 2 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.quote).toMatchObject({
      packageSatang: 1_090_000,
      extraChildren: 2,
      extraChildrenSatang: 218_000,
      extraAdults: 0,
      freeSocks: 0,
      paidSocks: 2,
      socksSatang: 2 * socksPriceSatang,
      totalSatang: 1_090_000 + 218_000 + 2 * socksPriceSatang,
    });
    const lines = await linesOf(res.body.sale.id);
    expect(lines.find((l) => l.kind === 'adults_free')).toMatchObject({ quantity: 10, grossSatang: 0 });
    expect(lines.filter((l) => l.kind === 'socks').map((l) => [l.label, l.quantity])).toEqual([['Regular Socks', 2]]);
  });

  it('an eleventh adult on a package with no extra-adult price is refused by name', async () => {
    const party = newId();
    await appParty(party, 'After school, eleven adults', WEEKDAY, 10_900, 0);
    await appPlan(party, WEEKDAY, AFTER_SCHOOL_10);
    const res = await preview(party, { kids: 10, adults: 11, socksGiven: 0 });
    expect(res.status).toBe(409);
    expect((res.body as unknown as { error: { code: string } }).error.code).toBe('PARTY_EXTRA_ADULT_NOT_PRICED');
  });
});

// =============================================================================
// The add-ons: the reserved table is F&B credit in full
// =============================================================================

describe('add-ons and entertainment from the plan', () => {
  it('the reserved table grants 5,000 of F&B credit at the close and prints its credit voucher on the receipt', async () => {
    const party = newId();
    await appParty(party, 'Party with a table', WEEKDAY, 16_900, 0);
    await appPlan(party, WEEKDAY, FLORESTA, { addOns: [TABLE, BALLOONS], entertainment: [ZOMBIE] });
    const res = await settle(party, {
      kids: 10,
      adults: 4,
      socksGiven: 0,
      addOnIds: [TABLE.template_id],
      entertainmentIds: [ZOMBIE.template_id],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.quote).toMatchObject({
      addOnsSatang: 500_000,
      entertainmentSatang: 400_000 + 2 * 40_000,
      creditSatang: 500_000,
      totalSatang: 1_690_000 + 500_000 + 480_000,
    });
    // The balloons were not kept, so they are not on the sale.
    const lines = await linesOf(res.body.sale.id);
    expect(lines.some((l) => l.label === BALLOONS.name)).toBe(false);
    expect(lines.find((l) => l.label === 'Zombie game — extra child')).toMatchObject({ quantity: 2, unitSatang: 40_000 });

    const closed = await finalise(res.body.sale.id);
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const grants = closed.body.grants as Array<{ creditSatang: number; holderName: string | null; qrCode: string }>;
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({ creditSatang: 500_000, holderName: 'Reserved table for adults · Nok' });
    expect(grants[0]!.qrCode).not.toBe('');
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, res.body.sale.id));
    const receipt = saleReceiptDocument(await salePrintSnapshotOf(ctx.db, row!));
    expect(receipt.creditVouchers).toEqual([
      expect.objectContaining({ balance: '฿5,000', holderName: 'Reserved table for adults · Nok' }),
    ]);
  });

  it('refuses an add-on that is not in the plan', async () => {
    const party = newId();
    await appParty(party, 'Party, stale add-on', WEEKDAY, 16_900, 0);
    await appPlan(party, WEEKDAY, FLORESTA, { addOns: [TABLE] });
    const res = await preview(party, { kids: 10, adults: 4, socksGiven: 0, addOnIds: ['not-in-the-plan'] });
    expect(res.status).toBe(409);
    expect((res.body as unknown as { error: { code: string } }).error.code).toBe('PARTY_PLAN_LINE_UNKNOWN');
  });
});

// =============================================================================
// Void and settle again; the deposit tender row
// =============================================================================

describe('a settlement left unpaid is voided, and the party may be settled again', () => {
  it('voids the open sale with its deposit record, and a second settlement then goes through', async () => {
    const party = newId();
    await appParty(party, 'Party settled twice', WEEKDAY, 16_900, 2_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 200_000 });
    const first = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(first.status, JSON.stringify(first.body)).toBe(200);

    const voided = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${first.body.sale.id}/void`,
      payload: { reason: 'Party settled with the wrong count' },
      headers: { cookie: reception },
    });
    expect(voided.statusCode, voided.body).toBe(200);
    const [deposit] = await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, first.body.sale.id));
    expect(deposit!.status).toBe('cancelled');

    const second = await settle(party, { kids: 9, adults: 4, socksGiven: 0 });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(second.body.sale.outstandingSatang).toBe(1_690_000 - 200_000);
    const [old] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.id, first.body.settlement.id));
    expect(old!.releasedAt).not.toBeNull();
  });

  it('refuses to settle a party whose tab already took money for the package, so it is never charged twice', async () => {
    const party = newId();
    await appParty(party, 'Party paid on the tab', WEEKDAY, 16_900, 0);
    await appPlan(party, WEEKDAY, FLORESTA);
    const paid = await call('POST', reception, `/parties/${party}/payments`, {
      branchId: central,
      stationId: till,
      paymentId: newId(),
      actionId: newId(),
      amountSatang: 100_000,
      tender: { method: 'cash', kind: 'cash' },
    });
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    const res = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(res.status).toBe(409);
    expect((res.body as unknown as { error: { code: string; details: unknown } }).error).toMatchObject({
      code: 'PARTY_PAID_ON_TAB',
      details: { paidOnTabSatang: 100_000, tabChargesSatang: 0 },
    });
  });

  it('the deposit tender is the platform\'s own, as paid-online and credit are: never a row, never a tender a till names', async () => {
    // The settlements above recorded their deposits with no row under the code.
    expect(await ctx.db.select().from(paymentMethod).where(eq(paymentMethod.code, PARTY_DEPOSIT_TENDER.code))).toHaveLength(0);
    // The park's tender list refuses the code, so it can never become a button on the grid.
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/payment-methods',
      payload: { code: PARTY_DEPOSIT_TENDER.code, label: 'Deposit', kind: 'other' },
      headers: { cookie: admin },
    });
    expect(created.statusCode, created.body).toBe(400);
    expect(created.json().error.details).toMatchObject({ code: PARTY_DEPOSIT_TENDER.code, reserved: [PARTY_DEPOSIT_TENDER.code] });
    expect(await ctx.db.select().from(paymentMethod).where(eq(paymentMethod.code, PARTY_DEPOSIT_TENDER.code))).toHaveLength(0);
    // A till naming it as the tender it took money in is refused, whatever kind it declares.
    const party = newId();
    await appParty(party, 'Party paid with the deposit word', WEEKDAY, 16_900, 0);
    for (const kind of ['other', 'cash']) {
      const paid = await call<{ error: { message: string } }>('POST', reception, `/parties/${party}/payments`, {
        branchId: central,
        stationId: till,
        paymentId: newId(),
        actionId: newId(),
        amountSatang: 100_000,
        tender: { method: PARTY_DEPOSIT_TENDER.code, kind },
      });
      expect(paid.status, kind).toBe(400);
      expect(paid.body.error.message).toContain("party's deposit");
    }
    expect((await detail(party)).body.event.party!.payments).toHaveLength(0);
  });
});

// =============================================================================
// Walk-ups the board already put on the tab
// =============================================================================

describe('a party with walk-up guests already on its tab', () => {
  const party = newId();

  beforeAll(async () => {
    await appParty(party, 'Party with a walk-up', WEEKDAY, 16_900, 3_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 300_000 });
    const walkUp = await call<{ attendee: { billing: string; priceSatang: number } }>('POST', reception, `/events/${party}/attendees`, {
      branchId: central,
      stationId: till,
      attendeeId: newId(),
      actionId: newId(),
      registerProperly: false,
      attendee: { name: 'ZZ TEST Walk-up', parentName: 'May' },
    });
    expect(walkUp.status, JSON.stringify(walkUp.body)).toBe(200);
    expect(walkUp.body.attendee.billing).toBe('party_tab');
  });

  it('the preview names them and what they came to on the tab, and prices the package without them', async () => {
    const [link] = (await detail(party)).body.event.party!.walkUpCharges;
    const res = await preview(party, { kids: 11, adults: 4, socksGiven: 11 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.quote).toMatchObject({ walkUps: 1, walkUpsSatang: link!.amountSatang, extraChildren: 1 });
    expect(link!.amountSatang).toBeGreaterThan(0);
  });

  it('the settlement is refused by name with nothing written, so no guest is charged or banded twice', async () => {
    const sales = (await ctx.db.select({ id: sale.id }).from(sale)).length;
    const body = settleBody({ kids: 11, adults: 4, socksGiven: 11 });
    const res = await call<{ error: { code: string; details: Record<string, unknown> } }>('POST', reception, `/parties/${party}/settle`, body);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'PARTY_WALK_UPS_ON_TAB', details: { walkUps: 1 } });
    expect((await ctx.db.select({ id: sale.id }).from(sale)).length).toBe(sales);
    expect(await ctx.db.select().from(partySettlement).where(eq(partySettlement.id, body.settlementId as string))).toHaveLength(0);
    // The party's balance stays on its tab, as before: the package, the walk-up, less the deposit.
    const bill = (await detail(party)).body.event.party!.bill!;
    expect(bill).toMatchObject({ baseSatang: 1_690_000, depositSatang: 300_000 });
    expect(bill.chargesSatang).toBeGreaterThan(0);
  });
});

// =============================================================================
// The balance paid by QR, with the till gone
// =============================================================================

describe('a settlement balance paid by QR through the gateway, with no till close after it', () => {
  it('the gateway closes the sale and the OTO App is told which sale settled the party', async () => {
    const party = newId();
    await appParty(party, 'Party paid by QR', WEEKDAY, 16_900, 3_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 300_000 });
    const [before] = await ctx.db.select({ routing: station.paymentRouting }).from(station).where(eq(station.id, till));
    await ctx.db.update(station).set({ paymentRouting: { qr: 'gateway' } }).where(eq(station.id, till));
    try {
      const settled = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
      expect(settled.status, JSON.stringify(settled.body)).toBe(200);
      const saleId = settled.body.sale.id;
      expect(settled.body.sale).toMatchObject({ status: 'tendering', outstandingSatang: 1_390_000 });

      const started = await call<{ route: string; attempt: { id: string; amountSatang: number } | null }>(
        'POST',
        reception,
        '/payments/attempts',
        { saleId, tender: 'qr', method: 'promptpay', kind: 'qr', requestQrPayload: true, qrDirection: 'show', actionId: newId() },
      );
      expect(started.status, JSON.stringify(started.body)).toBe(200);
      expect(started.body.route).toBe('gateway');
      expect(started.body.attempt).toMatchObject({ amountSatang: 1_390_000 });
      expect(editCalls).toHaveLength(0);

      // Nobody presses anything more: only the gateway answers.
      await simulateGatewayEvent(ctx.db, ctx.app.env, ctx.app.log, { attemptId: started.body.attempt!.id, event: 'paid', operatorId });
      const [closed] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
      expect(closed).toMatchObject({ status: 'finalised' });
      expect(closed!.receiptNumber).toBeTruthy();
      expect(editCalls).toEqual([expect.objectContaining({ eventId: party, body: expect.objectContaining({ fields: { posSaleId: saleId } }) })]);
      const [row] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.id, settled.body.settlement.id));
      expect(row!.settledAt).not.toBeNull();
      const [edit] = await ctx.db.select().from(partyEdit).where(eq(partyEdit.id, row!.writeBackEditId!));
      expect(edit).toMatchObject({ fields: { posSaleId: saleId }, syncState: 'synced' });
    } finally {
      await ctx.db.update(station).set({ paymentRouting: before!.routing }).where(eq(station.id, till));
    }
  });
});

// =============================================================================
// SCRUM-828 — the items the BEO added that the catalogue did not have
// =============================================================================

describe('SCRUM-828: a priced item the BEO added is charged on the settlement; a free one is a 0-baht line', () => {
  const party = newId();
  const plain = newId();
  let cake: { code: string; productId: string };
  let juice: { code: string; productId: string };
  const PIZZA_CODE = 'ZZ-828-PIZZA';
  let plainTotal: number;

  const setMenuLine = (code: string, name: string, qty: number | null) => ({
    product_code: code,
    name,
    qty,
    choice_group: null,
    chosen_option: null,
    note: null,
  });

  beforeAll(async () => {
    // Made as the BEO's "New item" makes them, by the platform's own service.
    const made = (name: string, station: 'kitchen' | 'bar', priceSatang: number | null) =>
      createPartyMenuProduct(
        ctx.db,
        { requestId: 'zz-test-828-settlement' },
        {
          operatorId,
          idempotencyKey: newId(),
          branchId: central,
          name,
          station,
          priceSatang,
          free: priceSatang === null,
          source: { eventId: party, lineLabel: name },
          // Nobody the platform knows: the item is made all the same.
          actorAppUserId: 'zz-test-828-app-user',
        },
      );
    cake = await made('ZZ TEST unicorn cake', 'kitchen', 45_000);
    juice = await made('ZZ TEST free juice', 'bar', null);
    // A catalogue item the Console flagged BEO-only, named by the set menu: part of the package, never charged.
    await ctx.db.insert(product).values({
      id: newId(),
      operatorId,
      branchId: central,
      kind: 'menu',
      code: PIZZA_CODE,
      name: 'ZZ TEST party pizza',
      priceSatang: 30_000,
      beoOnly: true,
    });

    await appParty(party, 'Party with a special cake', WEEKDAY, 16_900, 3_000);
    await appPlan(party, WEEKDAY, FLORESTA, {
      depositSatang: 300_000,
      setMenu: [
        setMenuLine(PIZZA_CODE, 'ZZ TEST party pizza', 1),
        setMenuLine(cake.code, 'ZZ TEST unicorn cake', 1),
        setMenuLine(juice.code, 'ZZ TEST free juice', 3),
        // The same cake on the adults' list too: one charge, the quantities added up.
        setMenuLine(cake.code, 'ZZ TEST unicorn cake', 1),
      ],
    });
    // The same party with none of them, to measure against.
    await appParty(plain, 'Party without a special cake', WEEKDAY, 16_900, 3_000);
    await appPlan(plain, WEEKDAY, FLORESTA, { depositSatang: 300_000 });
    const base = await preview(plain, { kids: 10, adults: 4, socksGiven: 0 });
    expect(base.status, JSON.stringify(base.body)).toBe(200);
    plainTotal = base.body.quote.totalSatang;
  });

  it('the preview adds the priced item at its product\'s price, names the free one at ฿0, and leaves the catalogue item out', async () => {
    const res = await preview(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const q = res.body.quote;
    // SCRUM-1100 (H4): each names the BEO lines it covers; the cake on both lists is one charge of two lines.
    const food = (qty: number) => ({ lineId: null, area: 'food', audience: null, qty });
    expect(q.lines.filter((l) => l.label.startsWith('ZZ TEST'))).toEqual([
      {
        role: 'add_on',
        label: 'ZZ TEST unicorn cake',
        quantity: 2,
        unitSatang: 45_000,
        totalSatang: 90_000,
        source: { kind: 'beo_line', planId: null, beoLines: [food(1), food(1)] },
      },
      {
        role: 'included',
        label: 'ZZ TEST free juice',
        quantity: 3,
        unitSatang: 0,
        totalSatang: 0,
        source: { kind: 'beo_line', planId: null, beoLines: [food(3)] },
      },
    ]);
    expect(q.addOnsSatang).toBe(90_000);
    expect(q.totalSatang).toBe(plainTotal + 90_000);
    expect(q.balanceSatang).toBe(plainTotal + 90_000 - 300_000);
  });

  it('settles with them on the sale: the cake as F&B at 2 × 450, the juice at ฿0, the receipt naming both', async () => {
    const res = await settle(party, { kids: 10, adults: 4, socksGiven: 0, expectedTotalSatang: plainTotal + 90_000 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.sale.grossSatang).toBe(plainTotal + 90_000);
    const lines = await linesOf(res.body.sale.id);
    expect(lines.find((l) => l.componentKey === `party_menu:${cake.code}`)).toMatchObject({
      kind: 'addon',
      label: 'ZZ TEST unicorn cake',
      quantity: 2,
      unitSatang: 45_000,
      grossSatang: 90_000,
      taxableCategory: 'fnb',
    });
    expect(lines.find((l) => l.componentKey === `party_menu:${juice.code}`)).toMatchObject({
      label: 'ZZ TEST free juice',
      quantity: 3,
      grossSatang: 0,
    });
    expect(lines.some((l) => l.label === 'ZZ TEST party pizza')).toBe(false);

    const closed = await finalise(res.body.sale.id, { method: 'cash', tenderedSatang: res.body.sale.outstandingSatang });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, res.body.sale.id));
    const receipt = saleReceiptDocument(await salePrintSnapshotOf(ctx.db, row!));
    expect(receipt.lines.find((l) => l.name === 'ZZ TEST unicorn cake')).toBeDefined();
    expect(receipt.lines.find((l) => l.name === 'ZZ TEST free juice')!.price).toBe('฿0');
  });
});

// =============================================================================
// SCRUM-876 — a settlement left before its balance is taken
// =============================================================================

/**
 * Staff press Settle party, confirm the counts, and leave the "Take the
 * balance" step before any tender: the sale stays `tendering` with only the
 * party's deposit on it. The deposit was paid in the OTO App and is not money
 * the till took, so the sale is UNPAID — not part-paid: it never stands in the
 * End of Day's way, History voids it, the party page cancels it, and the
 * party may be settled again with the same deposit. Nothing is refunded by
 * any of this; the deposit stays exactly as it was.
 */
describe('SCRUM-876 — a settlement left before its balance', () => {
  const voidSale = (cookie: string, saleId: string, reason: string, key = newId()) =>
    ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/void`,
      payload: { reason },
      headers: { cookie, 'idempotency-key': key },
    });
  type OpenRow = { saleId: string; kind: string; paidSatang: number; balanceSatang: number; held: boolean };
  const endOfDay = async (saleId: string) => {
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/branches/${central}/end-of-day?date=${row!.businessDate}`,
      headers: { cookie: admin },
    });
    expect(res.statusCode, res.body).toBe(200);
    return { date: row!.businessDate, record: res.json() as { openSales?: { partPaid: number; rows: OpenRow[] } } };
  };
  const closeDay = (date: string) =>
    injectWithReadyTills(ctx, {
      method: 'POST',
      url: `/branches/${central}/end-of-day/close`,
      headers: { cookie: admin, 'idempotency-key': newId() },
      payload: { date, actuals: [], countedSatang: null, floatLeftSatang: null, override: { reason: 'ZZ TEST rehearsal day' } },
    });
  const depositOf = async (saleId: string) =>
    (await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, saleId))).filter(
      (a) => a.methodCode === PARTY_DEPOSIT_TENDER.code,
    );

  it('with only the deposit on it, the open settlement is not a part-paid sale: End of Day does not list it', async () => {
    const party = newId();
    await appParty(party, 'ZZ TEST party left at the balance', WEEKDAY, 16_900, 2_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 200_000 });
    const opened = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    expect(opened.body.sale).toMatchObject({ status: 'tendering', outstandingSatang: 1_490_000 });
    const [deposit] = await depositOf(opened.body.sale.id);
    expect(deposit).toMatchObject({ status: 'approved', amountSatang: 200_000, stationId: null });

    // History reads the deposit as the party's, not the till's.
    const read = await call<{ attempts: { id: string; partyDeposit?: boolean }[] }>('GET', reception, `/sales/${opened.body.sale.id}`);
    expect(read.status).toBe(200);
    expect(read.body.attempts).toEqual([expect.objectContaining({ id: deposit!.id, partyDeposit: true })]);

    const { record } = await endOfDay(opened.body.sale.id);
    expect(record.openSales!.rows.find((r) => r.saleId === opened.body.sale.id)).toBeUndefined();
  });

  it('voided from History or the party page, the deposit stays as it was and the next settlement uses it; nothing is refunded', async () => {
    const party = newId();
    await appParty(party, 'ZZ TEST party cancelled and settled again', WEEKDAY, 16_900, 2_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 200_000 });
    const first = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const saleId = first.body.sale.id;
    const [before] = await depositOf(saleId);

    const key = newId();
    const voided = await voidSale(reception, saleId, 'ZZ TEST parent will pay later', key);
    expect(voided.statusCode, voided.body).toBe(200);
    expect(voided.json()).toMatchObject({ replay: false, sale: { status: 'voided' }, void: { reason: 'ZZ TEST parent will pay later' } });
    // The same press again is answered as the press it was, and a void of a voided sale is a replay.
    const again = await voidSale(reception, saleId, 'ZZ TEST parent will pay later', key);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(voided.json());
    expect((await voidSale(reception, saleId, 'ZZ TEST once more')).json().replay).toBe(true);

    // THE MONEY RULE: the deposit's record is cancelled with the sale and nothing was refunded.
    const [after] = await depositOf(saleId);
    expect(after).toMatchObject({ id: before!.id, status: 'cancelled', amountSatang: 200_000 });
    expect((after!.payload as { cancelledWithSale?: { reason: string } }).cancelledWithSale?.reason).toBe('ZZ TEST parent will pay later');
    expect(await ctx.db.select().from(refund).where(eq(refund.saleId, saleId))).toHaveLength(0);
    expect(await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, saleId), eq(auditLog.action, 'sale.void')))).toHaveLength(1);

    // The party page: the settlement is released, the party's deposit untouched.
    const read = await detail(party);
    expect(read.body.event.party!.settlement).toMatchObject({ id: first.body.settlement.id, state: 'voided' });
    expect(read.body.event.party!.depositSatang).toBe(200_000);
    expect(read.body.event.party!.payments).toHaveLength(0);

    // The next settlement takes the same deposit again, on its own sale.
    const second = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(second.body.sale.id).not.toBe(saleId);
    expect(second.body.sale.outstandingSatang).toBe(1_690_000 - 200_000);
    expect(second.body.settlement).toMatchObject({ state: 'open', depositSatang: 200_000, paidSatang: 200_000 });
    const [onSecond] = await depositOf(second.body.sale.id);
    expect(onSecond).toMatchObject({ status: 'approved', amountSatang: 200_000 });
    const [old] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.id, first.body.settlement.id));
    expect(old!.releasedAt).not.toBeNull();
  });

  it("is voided only by an account allowed to void a sale at the party's branch", async () => {
    const party = newId();
    await appParty(party, 'ZZ TEST party another park cannot cancel', WEEKDAY, 16_900, 2_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 200_000 });
    const opened = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    const elsewhere = await signInAs(ctx.app, CHALONG_MANAGER.phone, CHALONG_MANAGER.password);
    const refused = await voidSale(elsewhere, opened.body.sale.id, 'ZZ TEST not my park');
    expect(refused.statusCode).toBe(403);
    const [deposit] = await depositOf(opened.body.sale.id);
    expect(deposit!.status).toBe('approved');
    expect((await detail(party)).body.event.party!.settlement).toMatchObject({ state: 'open' });
  });

  it('a settlement that took part of its balance in cash is part-paid by that cash alone, and a whole refund gives back the cash only', async () => {
    const party = newId();
    await appParty(party, 'ZZ TEST party part-paid then refunded', WEEKDAY, 16_900, 2_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 200_000 });
    const opened = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    const saleId = opened.body.sale.id;
    const part = await finalise(saleId, { method: 'cash', amountSatang: 100_000, tenderedSatang: 100_000 });
    expect(part.status, JSON.stringify(part.body)).toBe(200);
    expect(part.body).toMatchObject({ finalised: false, outstandingSatang: 1_390_000 });

    const { record } = await endOfDay(saleId);
    expect(record.openSales!.rows.find((r) => r.saleId === saleId)).toMatchObject({
      kind: 'part_paid',
      held: false,
      paidSatang: 100_000,
      balanceSatang: 1_390_000,
    });

    const refunded = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/refunds`,
      headers: { cookie: admin, 'idempotency-key': newId() },
      payload: { mode: 'whole', reason: 'ZZ TEST party cancelled', actionId: newId() },
    });
    expect(refunded.statusCode, refunded.body).toBe(200);
    expect(refunded.json()).toMatchObject({ refund: { amountSatang: 100_000 }, sale: { status: 'voided' }, refundStatus: 'refunded', refundableSatang: 0 });
    const slices = refunded.json().refund.tenderAllocation as { route: string; amountSatang: number; method: string }[];
    expect(slices.reduce((sum, s) => sum + s.amountSatang, 0)).toBe(100_000);
    expect(slices.every((s) => s.method === 'cash')).toBe(true);
    const [deposit] = await depositOf(saleId);
    expect(deposit).toMatchObject({ status: 'cancelled', amountSatang: 200_000 });
    expect((await detail(party)).body.event.party!.settlement).toMatchObject({ state: 'voided' });
    const second = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(second.body.sale.outstandingSatang).toBe(1_490_000);
  });

  it('Close Day is not refused over a settlement left with only its deposit', async () => {
    const party = newId();
    await appParty(party, 'ZZ TEST party left open at close', WEEKDAY, 16_900, 2_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 200_000 });
    const opened = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    const { date, record } = await endOfDay(opened.body.sale.id);
    expect(record.openSales!.rows.find((r) => r.saleId === opened.body.sale.id)).toBeUndefined();
    const closed = await closeDay(date);
    expect(closed.statusCode, closed.body).toBe(200);
    await allowFurtherFixturePayments(ctx, central, date, admin);
  });
});

describe('SCRUM-889 — the sale list names a party settlement', () => {
  it('a settlement left at its balance is listed with its party, so the till sends it to the party page', async () => {
    const party = newId();
    await appParty(party, 'ZZ TEST party left open on the till list', WEEKDAY, 16_900, 1_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 100_000 });
    const opened = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    const saleId = opened.body.sale.id;
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const [settlementRow] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.saleId, saleId));

    type Listed = { id: string; status: string; partySettlement?: { eventId: string; settlementId: string } };
    // The till's own question when it opens: this station's unpaid sales of the day.
    const list = await call<{ sales: Listed[] }>(
      'GET',
      reception,
      `/sales?branchId=${central}&stationId=${till}&status=tendering&businessDate=${row!.businessDate}&limit=200`,
    );
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const listed = list.body.sales.find((s) => s.id === saleId);
    expect(listed).toMatchObject({ status: 'tendering', partySettlement: { eventId: party, settlementId: settlementRow!.id } });

    // A sale that settles no party carries no marker at all.
    const settled = new Set((await ctx.db.select({ saleId: partySettlement.saleId }).from(partySettlement)).map((s) => s.saleId));
    const all = await call<{ sales: Listed[] }>('GET', reception, `/sales?branchId=${central}&limit=200`);
    for (const s of all.body.sales) {
      if (settled.has(s.id)) expect(s.partySettlement, s.id).toBeDefined();
      else expect(s, s.id).not.toHaveProperty('partySettlement');
    }
  });
});

describe('SCRUM-890 — on the sale list, a settlement with only its deposit is not part-paid', () => {
  type Listed = { id: string; partPaid?: { paidSatang: number; balanceSatang: number } };
  const listed = async (saleId: string): Promise<Listed> => {
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const list = await call<{ sales: Listed[] }>('GET', reception, `/sales?branchId=${central}&businessDate=${row!.businessDate}&limit=200`);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    return list.body.sales.find((s) => s.id === saleId)!;
  };

  it('the deposit alone leaves it unpaid; cash on it makes it part-paid, the balance after the deposit and the cash', async () => {
    const party = newId();
    await appParty(party, 'ZZ TEST party listed part-paid', WEEKDAY, 16_900, 2_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 200_000 });
    const opened = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    const saleId = opened.body.sale.id;
    expect(await listed(saleId)).not.toHaveProperty('partPaid');

    const part = await finalise(saleId, { method: 'cash', amountSatang: 100_000, tenderedSatang: 100_000 });
    expect(part.status, JSON.stringify(part.body)).toBe(200);
    expect((await listed(saleId)).partPaid).toEqual({ paidSatang: 100_000, balanceSatang: 1_390_000 });
  });
});

// =============================================================================
// SCRUM-906 — the kitchen plan's EXTRA lines on the settlement
// =============================================================================

/**
 * The owner's decision 2 of 12 November: "Not 0 baht, charge it according to
 * the right entered price". A line the BEO badges EXTRA is charged at the
 * price entered on it; with no price entered, a till item at the till's price
 * for the party's date; a SET line stays the package's; a typed line with no
 * price is not charged (no price is invented). Published with the whole
 * kitchen plan (app migration 0050's `kitchen_plan`); the contract view here
 * takes the column for these parties and leaves it null for every other.
 */
describe('SCRUM-906: an EXTRA line is charged at its entered price, else a till item at the till price', () => {
  const weekday = newId();
  const weekend = newId();
  const plain = newId();
  const bare = newId();
  const FRIES = 'ZZ-906-FRIES';
  const MORS = 'ZZ-906-MORS';
  const PIZZA = 'ZZ-906-PIZZA';
  let plainTotal: number;

  const food = (o: { id: string; source: 'set_menu' | 'extra'; code?: string | null; name: string; qty: number; price?: number }) => ({
    line_id: o.id,
    source: o.source,
    product_code: o.code ?? null,
    name: o.name,
    qty: o.qty,
    choice_group: null,
    chosen_option: null,
    note: null,
    unit_price_satang: o.price ?? null,
  });
  const KITCHEN_PLAN = {
    version: 1,
    lines: [
      // The set menu's pizza: the package's, never charged.
      food({ id: 'set_pizza', source: 'set_menu', code: PIZZA, name: 'ZZ TEST pizza', qty: 3 }),
      // A till item added as an EXTRA with no price entered: the till's price.
      food({ id: 'm1', source: 'extra', code: FRIES, name: 'French fries', qty: 2 }),
      // The same till item with a price entered on the line: that price.
      food({ id: 'm2', source: 'extra', code: FRIES, name: 'French fries (large)', qty: 1, price: 15_000 }),
      // Typed by hand with a price: charged by its own name at that price.
      food({ id: 'm3', source: 'extra', name: 'ZZ TEST mango sticky rice', qty: 2, price: 12_000 }),
      // Typed by hand with no price, and a code the till no longer sells: nothing to charge.
      food({ id: 'm4', source: 'extra', name: 'ZZ TEST balloon tower', qty: 1 }),
      food({ id: 'm5', source: 'extra', code: 'ZZ-906-GONE', name: 'ZZ TEST old dish', qty: 1 }),
    ],
    bar_lines: [
      { line_id: 'b1', source: 'extra', product_code: MORS, name: 'Cranberry mors', qty: 3, note: null, unit_price_satang: null },
      { line_id: 'b2', source: 'set_menu', product_code: null, name: 'Juice pitcher', qty: 2, note: null, unit_price_satang: null },
    ],
    cake: { mode: 'INTERNAL', qty: 1, time: '15:30', notes: 'chocolate' },
    bar_service_time: '14:00',
  };
  const withKitchenPlan = (eventId: string) =>
    ctx.db.execute(sql`
      update zz_party_contract.event_packages set kitchen_plan = ${JSON.stringify(KITCHEN_PLAN)}::jsonb where event_id = ${eventId}`);
  const extrasOf = (q: PartySettleQuote) =>
    q.lines.filter((l) => /French fries|mango|mors|pizza|balloon|old dish|Juice pitcher/i.test(l.label));

  beforeAll(async () => {
    // The view as app migration 0050 publishes it: one more column, at the end.
    await ctx.db.execute(
      sql.raw(`
      alter table zz_party_contract.event_packages add column kitchen_plan jsonb;
      create or replace view otoapp_v.event_packages as select * from zz_party_contract.event_packages;`),
    );
    const barCat = newId();
    await ctx.db.insert(productCategory).values({
      id: barCat,
      operatorId,
      code: 'ZZ-906-BAR',
      name: 'ZZ TEST party drinks',
      taxableCategory: 'bar',
      defaultPrepStation: 'bar',
    });
    await ctx.db.insert(product).values([
      { id: newId(), operatorId, branchId: central, kind: 'menu', code: FRIES, name: 'ZZ TEST French fries', priceSatang: 9_000, priceWeekendSatang: 11_000 },
      { id: newId(), operatorId, branchId: central, kind: 'menu', code: MORS, name: 'ZZ TEST Cranberry mors', priceSatang: 6_000, categoryId: barCat },
      { id: newId(), operatorId, branchId: central, kind: 'menu', code: PIZZA, name: 'ZZ TEST pizza', priceSatang: 30_000 },
    ]);
    for (const [id, date] of [
      [weekday, WEEKDAY],
      [weekend, SATURDAY],
      [plain, WEEKDAY],
    ] as const) {
      await appParty(id, `ZZ TEST 906 ${id.slice(-4)}`, date, 16_900, 3_000);
      await appPlan(id, date, FLORESTA, { depositSatang: 300_000, setMenu: [] });
    }
    await withKitchenPlan(weekday);
    await withKitchenPlan(weekend);
    const base = await preview(plain, { kids: 10, adults: 4, socksGiven: 0 });
    expect(base.status, JSON.stringify(base.body)).toBe(200);
    plainTotal = base.body.quote.totalSatang;
  });

  it('the preview charges the extras: the till item at the till price, the entered price as entered, the typed line by its name', async () => {
    const res = await preview(weekday, { kids: 10, adults: 4, socksGiven: 0 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const q = res.body.quote;
    // SCRUM-1100 (H4): each charge names the BEO line it covers, its area and its count.
    const beo = (lineId: string, area: 'food' | 'bar', qty: number) => ({
      kind: 'beo_line',
      planId: null,
      beoLines: [{ lineId, area, audience: null, qty }],
    });
    expect(extrasOf(q)).toEqual([
      { role: 'add_on', label: 'ZZ TEST French fries', quantity: 2, unitSatang: 9_000, totalSatang: 18_000, source: beo('m1', 'food', 2) },
      { role: 'add_on', label: 'ZZ TEST French fries', quantity: 1, unitSatang: 15_000, totalSatang: 15_000, source: beo('m2', 'food', 1) },
      { role: 'add_on', label: 'ZZ TEST mango sticky rice', quantity: 2, unitSatang: 12_000, totalSatang: 24_000, source: beo('m3', 'food', 2) },
      { role: 'add_on', label: 'ZZ TEST Cranberry mors', quantity: 3, unitSatang: 6_000, totalSatang: 18_000, source: beo('b1', 'bar', 3) },
    ]);
    expect(q.addOnsSatang).toBe(75_000);
    expect(q.totalSatang).toBe(plainTotal + 75_000);
  });

  it('SCRUM-950: the preview names each extra it charges, then each it does not; the figures are unchanged', async () => {
    const res = await preview(weekday, { kids: 10, adults: 4, socksGiven: 0 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const q = res.body.quote;
    expect(q.extras).toEqual([
      { name: 'ZZ TEST French fries', productCode: FRIES, qty: 2, unitSatang: 9_000, totalSatang: 18_000, charged: true },
      { name: 'ZZ TEST French fries', productCode: FRIES, qty: 1, unitSatang: 15_000, totalSatang: 15_000, charged: true },
      { name: 'ZZ TEST mango sticky rice', productCode: null, qty: 2, unitSatang: 12_000, totalSatang: 24_000, charged: true },
      { name: 'ZZ TEST Cranberry mors', productCode: MORS, qty: 3, unitSatang: 6_000, totalSatang: 18_000, charged: true },
      // No price and no till code that sells: listed so staff can tell the parent, and not charged.
      { name: 'ZZ TEST balloon tower', productCode: null, qty: 1, unitSatang: null, totalSatang: 0, charged: false },
      { name: 'ZZ TEST old dish', productCode: 'ZZ-906-GONE', qty: 1, unitSatang: null, totalSatang: 0, charged: false },
    ]);
    // The charged extras are what the add-ons come to here (the plan has no add-on of its own), and the total stands.
    expect(q.extras!.filter((e) => e.charged).reduce((sum, e) => sum + e.totalSatang, 0)).toBe(q.addOnsSatang);
    expect(q.totalSatang).toBe(plainTotal + 75_000);
    // A party whose plan adds no extra carries no list at all.
    const none = await preview(plain, { kids: 10, adults: 4, socksGiven: 0 });
    expect(none.body.quote).not.toHaveProperty('extras');
  });

  it('on a weekend the till item is at its weekend price; a price entered on the line stays as entered', async () => {
    const res = await preview(weekend, { kids: 10, adults: 4, socksGiven: 0 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(extrasOf(res.body.quote).slice(0, 2)).toEqual([
      expect.objectContaining({ role: 'add_on', label: 'ZZ TEST French fries', quantity: 2, unitSatang: 11_000, totalSatang: 22_000 }),
      expect.objectContaining({ role: 'add_on', label: 'ZZ TEST French fries', quantity: 1, unitSatang: 15_000, totalSatang: 15_000 }),
    ]);
  });

  it('settles with them on the sale, each taxed as its product resolves, a typed food line as food', async () => {
    const res = await settle(weekday, { kids: 10, adults: 4, socksGiven: 0, expectedTotalSatang: plainTotal + 75_000 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.sale.grossSatang).toBe(plainTotal + 75_000);
    const lines = await linesOf(res.body.sale.id);
    const shown = lines
      .filter((l) => (l.componentKey ?? '').startsWith('party_extra'))
      .map((l) => [l.componentKey, l.label, l.quantity, l.unitSatang, l.taxableCategory]);
    expect(shown).toEqual([
      [`party_extra:${FRIES}:9000`, 'ZZ TEST French fries', 2, 9_000, 'fnb'],
      [`party_extra:${FRIES}:15000`, 'ZZ TEST French fries', 1, 15_000, 'fnb'],
      ['party_extra_line:fnb:m3', 'ZZ TEST mango sticky rice', 2, 12_000, 'fnb'],
      [`party_extra:${MORS}:6000`, 'ZZ TEST Cranberry mors', 3, 6_000, 'bar'],
    ]);
    expect(lines.some((l) => l.label === 'ZZ TEST pizza' || /balloon|old dish|Juice pitcher/.test(l.label))).toBe(false);
  });

  it.each([0, 10])('SCRUM-966 HIGH: each named extra is its exact engine component with exclusive VAT and %i percent service', async (serviceChargePercent) => {
    const id = newId();
    await appParty(id, 'ZZ TEST 966 engine contributions', WEEKDAY, 16_900, 0);
    await appPlan(id, WEEKDAY, FLORESTA, { addOns: [BALLOONS], entertainment: [ZOMBIE], setMenu: [] });
    await withKitchenPlan(id);
    const [before] = await ctx.db.select().from(branchTaxConfig).where(eq(branchTaxConfig.branchId, central));
    try {
      await ctx.db.update(branchTaxConfig).set({ config: {
        rates: [{ id: 'vat', name: 'VAT', percent: 7 }],
        categoryRules: TAXABLE_CATEGORIES.map((category) => ({ category, taxRateId: 'vat', taxMode: 'exclusive', serviceChargePercent, taxOnServiceCharge: true })),
        discountPlacement: 'before_tax',
      } }).where(eq(branchTaxConfig.branchId, central));
      const body = { kids: 10, adults: 4, socksGiven: 0, addOnIds: [BALLOONS.template_id], entertainmentIds: [ZOMBIE.template_id] };
      const quoted = await preview(id, body);
      expect(quoted.status, JSON.stringify(quoted.body)).toBe(200);
      const settled = await settle(id, body);
      expect(settled.status, JSON.stringify(settled.body)).toBe(200);
      expect(settled.body.quote).toEqual(quoted.body.quote);
      const lines = await linesOf(settled.body.sale.id);
      const named = settled.body.quote.extras!.filter((e) => e.charged);
      const expected = [
        { code: FRIES, unit: 9_000, qty: 2, key: `party_extra:${FRIES}:9000` },
        { code: FRIES, unit: 15_000, qty: 1, key: `party_extra:${FRIES}:15000` },
        { code: null, unit: 12_000, qty: 2, key: 'party_extra_line:fnb:m3' },
        { code: MORS, unit: 6_000, qty: 3, key: `party_extra:${MORS}:6000` },
      ];
      expect(named).toHaveLength(expected.length);
      for (const e of expected) {
        const matching = named.filter((n) => n.productCode === e.code && n.unitSatang === e.unit);
        expect(matching).toHaveLength(1);
        const actual = lines.filter((l) => l.componentKey === e.key).reduce((n, l) => n + l.grossSatang, 0);
        expect(matching[0]).toMatchObject({ qty: e.qty, unitSatang: e.unit, totalSatang: actual });
        expect(actual).toBe(Math.round(e.unit * e.qty * (1 + serviceChargePercent / 100) * 1.07));
      }
      expect(named.reduce((n, e) => n + e.totalSatang, 0)).toBeLessThan(settled.body.quote.addOnsSatang);
      expect(settled.body.quote.extras!.filter((e) => !e.charged).every((e) => e.totalSatang === 0)).toBe(true);
    } finally {
      await ctx.db.update(branchTaxConfig).set({ config: before!.config }).where(eq(branchTaxConfig.branchId, central));
    }
  });

  it('a party whose plan has no package is shown with its kitchen plan and still cannot be settled (decision 8)', async () => {
    await appParty(bare, 'ZZ TEST 906 no package', WEEKDAY, 0, 0);
    const noPackage = Object.fromEntries(Object.keys(FLORESTA).map((k) => [k, k === 'included_lines' ? [] : null]));
    await appPlan(bare, WEEKDAY, noPackage, { setMenu: [] });
    await withKitchenPlan(bare);
    const page = await detail(bare);
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body.plan).toBeNull();
    expect(page.body.planStatus).toBe('no_package');
    expect(page.body.kitchenPlan?.setMenu.map((m) => [m.name, m.origin, m.onTillMenu])).toEqual([
      ['ZZ TEST pizza', 'set_menu', true],
      ['French fries', 'extra', true],
      ['French fries (large)', 'extra', true],
      ['ZZ TEST mango sticky rice', 'extra', false],
      ['ZZ TEST balloon tower', 'extra', false],
      ['ZZ TEST old dish', 'extra', false],
    ]);
    expect(page.body.kitchenPlan?.cake).toEqual({ type: 'our', qty: 1, time: '15:30', note: 'chocolate' });
    expect(page.body.kitchenPlan?.kitchen?.barServiceTime).toBe('14:00');
    const res = await preview(bare, { kids: 10, adults: 4, socksGiven: 0 });
    expect(res.status).toBe(409);
    expect((res.body as unknown as { error: { code: string } }).error.code).toBe(PARTY_SETTLE_REFUSALS.NO_PLAN.code);
  });
});


describe('SCRUM-990 HIGH: independent additional bills after a paid main receipt', () => {
  async function paidMain() {
    const id = newId();
    await appParty(id, 'ZZ TEST 990 paid main', WEEKDAY, 16900, 16900);
    await appPlan(id, WEEKDAY, FLORESTA, { depositSatang: 1690000, setMenu: [] });
    const result = await settle(id, { kids: 10, adults: 4, socksGiven: 0 });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.settlement.state).toBe('settled');
    return { id, saleId: result.body.sale.id };
  }
  const charge = (id: string, chargeId: string, totalSatang: number) => call('POST', reception, `/parties/${id}/charges`, { branchId: central, stationId: till, chargeId, kind: 'fnb', totalSatang, items: [{ name: 'ZZ TEST new food', qty: 1, lineTotalSatang: totalSatang }] });
  const pay = (id: string, billId: string, paymentId: string, amountSatang: number, expectedOutstandingSatang: number) => call('POST', reception, `/parties/${id}/payments`, { branchId: central, stationId: till, additionalBillId: billId, paymentId, amountSatang, expectedOutstandingSatang, tender: { method: 'cash' } });

  it('links only the explicitly selected party; closes the final satang, caps overpayment and creates a distinct next bill', async () => {
    const main = await paidMain();
    const original = JSON.stringify({ sale: await ctx.db.select().from(sale).where(eq(sale.id, main.saleId)), lines: await linesOf(main.saleId), payments: await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, main.saleId)) });
    const chargeId = newId();
    expect((await charge(main.id, chargeId, 10001)).status).toBe(200);
    expect((await charge(main.id, chargeId, 10001)).status).toBe(200);
    const first = (await detail(main.id)).body.event.party!.additionalBills!;
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ eventId: main.id, totalSatang: 10001, outstandingSatang: 10001, state: 'open' });
    expect(first[0]!.charges).toHaveLength(1);
    expect((await pay(main.id, first[0]!.id, newId(), 10000, 10001)).status).toBe(200);
    const lastPayment = newId();
    expect((await pay(main.id, first[0]!.id, lastPayment, 900000, 1)).status).toBe(200);
    expect((await detail(main.id)).body.event.party!.additionalBills![0]).toMatchObject({ state: 'paid', paidSatang: 10001, outstandingSatang: 0 });
    expect((await charge(main.id, newId(), 20000)).status).toBe(200);
    const next = (await detail(main.id)).body.event.party!.additionalBills!;
    expect(next).toHaveLength(2);
    expect(next[1]!.id).not.toBe(first[0]!.id);
    expect((await pay(main.id, next[1]!.id, lastPayment, 900000, 1)).status).toBe(409);
    const after = JSON.stringify({ sale: await ctx.db.select().from(sale).where(eq(sale.id, main.saleId)), lines: await linesOf(main.saleId), payments: await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, main.saleId)) });
    expect(after).toBe(original);
  });

  it('deduplicates BEO source quantity deltas and refuses lowering/repricing an already billed line', async () => {
    const main = await paidMain();
    const line = { lineId: 'ZZ-TEST-990-beo-line', name: 'ZZ TEST manual food', productCode: null, area: 'food' as const, quantity: 2, unitSatang: 12500, included: false };
    const sync = (value = line) => syncBeoAdditionalCharges(ctx.db, { operatorId }, operatorId, main.id, { actorAppUserId: 'zz-test-staff', lines: [value] });
    expect((await sync()).added).toBe(1);
    expect((await sync()).added).toBe(0);
    expect((await sync({ ...line, quantity: 3 })).added).toBe(1);
    await expect(sync({ ...line, quantity: 2 })).rejects.toMatchObject({ code: 'BEO_BILLED_QUANTITY_CHANGED' });
    await expect(sync({ ...line, quantity: 3, unitSatang: 99999 })).rejects.toMatchObject({ code: 'BEO_BILLED_PRICE_CHANGED' });
    expect((await detail(main.id)).body.event.party!.additionalBills![0]!.charges).toHaveLength(2);
  });

  it('SCRUM-1002 ruling 3: says each BEO line billed and paid, the main receipt once paid and each additional bill by its state', async () => {
    const id = newId();
    await appParty(id, 'ZZ TEST 1002 billed and paid', WEEKDAY, 16900, 0);
    await appPlan(id, WEEKDAY, FLORESTA, { depositSatang: 0, setMenu: [] });
    const main = { lineId: 'ZZ-TEST-1002-main', name: 'ZZ TEST 1002 main food', productCode: null, area: 'food' as const, quantity: 2, unitSatang: 10000, included: false };
    await ctx.db.execute(sql`update zz_party_contract.event_packages set kitchen_plan = ${JSON.stringify({ version: 1, lines: [{ line_id: main.lineId, source: 'extra', name: main.name, product_code: null, qty: 2, unit_price_satang: 10000 }], bar_lines: [] })}::jsonb where event_id=${id}`);
    const said = async () => (await partyBillingForOtoApp(ctx.db, { operatorId, eventId: id })).beoLines;
    expect(await said(), 'before settlement nothing is billed').toEqual([]);
    const settled = await settle(id, { kids: 10, adults: 4, socksGiven: 0 });
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    expect(settled.body.settlement.state).toBe('open');
    expect(await said(), 'rung up and not paid: nothing paid').toEqual([]);
    expect((await finalise(settled.body.sale.id, { method: 'cash', tenderedSatang: settled.body.sale.outstandingSatang })).status).toBe(200);
    expect(await said(), 'the main receipt paid').toEqual([{ lineId: main.lineId, billedQuantity: 2, paidQuantity: 2 }]);
    const later = { lineId: 'ZZ-TEST-1002-later', name: 'ZZ TEST 1002 later drink', productCode: null, area: 'bar' as const, quantity: 2, unitSatang: 5000, included: false };
    const sync = (quantity: number) => syncBeoAdditionalCharges(ctx.db, { operatorId }, operatorId, id, { actorAppUserId: 'zz-test-staff', lines: [main, { ...later, quantity }] });
    expect((await sync(2)).added).toBe(1);
    expect(await said(), 'on an open additional bill: billed, not paid').toEqual([
      { lineId: main.lineId, billedQuantity: 2, paidQuantity: 2 },
      { lineId: later.lineId, billedQuantity: 2, paidQuantity: 0 },
    ]);
    const bill = (await detail(id)).body.event.party!.additionalBills![0]!;
    expect((await pay(id, bill.id, newId(), bill.outstandingSatang, bill.outstandingSatang)).status).toBe(200);
    expect(await said(), 'the additional bill paid').toEqual([
      { lineId: main.lineId, billedQuantity: 2, paidQuantity: 2 },
      { lineId: later.lineId, billedQuantity: 2, paidQuantity: 2 },
    ]);
    expect((await sync(3)).added).toBe(1);
    expect(await said(), 'raised by one: the difference billed on a new bill, not paid yet').toEqual([
      { lineId: main.lineId, billedQuantity: 2, paidQuantity: 2 },
      { lineId: later.lineId, billedQuantity: 3, paidQuantity: 2 },
    ]);
  });

  it('retains the explicit bill through QR payment, confirmation and recovery, and refuses retargeted retry', async () => {
    const main = await paidMain();
    await charge(main.id, newId(), 10001);
    const bill = (await detail(main.id)).body.event.party!.additionalBills![0]!;
    const [before] = await ctx.db.select({ routing: station.paymentRouting }).from(station).where(eq(station.id, till));
    await ctx.db.update(station).set({ paymentRouting: { qr: 'gateway' } }).where(eq(station.id, till));
    try {
      const paymentId = newId();
      const body = { branchId: central, stationId: till, additionalBillId: bill.id, paymentId, amountSatang: 10001, expectedOutstandingSatang: 10001, tender: { method: 'promptpay', kind: 'qr' }, requestQrPayload: true, qrDirection: 'show', actionId: newId() };
      const start = await call<{ attempt: { id: string; amountSatang: number } }>('POST', reception, `/parties/${main.id}/payments/tender`, body);
      expect(start.status, JSON.stringify(start.body)).toBe(200);
      expect(start.body.attempt.amountSatang).toBe(10001);
      const retry = await call<{ attempt: { id: string } }>('POST', reception, `/parties/${main.id}/payments/tender`, body);
      expect(retry.status).toBe(200);
      expect(retry.body.attempt.id).toBe(start.body.attempt.id);
      const [held] = await ctx.db.select().from(partyPayment).where(eq(partyPayment.id, paymentId));
      expect(held?.additionalBillId).toBe(bill.id);
      await simulateGatewayEvent(ctx.db, ctx.app.env, ctx.app.log, { attemptId: start.body.attempt.id, event: 'paid', operatorId });
      const confirmed = await call('POST', reception, `/parties/${main.id}/payments`, { ...body, tender: { method: 'promptpay', kind: 'qr' } });
      expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
      expect((await detail(main.id)).body.event.party!.additionalBills![0]).toMatchObject({ state: 'paid', paidSatang: 10001 });
      await charge(main.id, newId(), 50000);
      const other = (await detail(main.id)).body.event.party!.additionalBills![1]!;
      const wrong = await call('POST', reception, `/parties/${main.id}/payments/tender`, { ...body, additionalBillId: other.id });
      expect(wrong.status).toBe(409);
      expect((await ctx.db.select().from(partyPayment).where(eq(partyPayment.id, paymentId)))).toHaveLength(1);
    } finally {
      await ctx.db.update(station).set({ paymentRouting: before!.routing }).where(eq(station.id, till));
    }
  });

  it.each([true, false])('keeps earlier additional-bill sources out of re-settlement pricing (paid=%s), with a fresh full baseline', async (paid) => {
    const id = newId();
    await appParty(id, 'ZZ TEST 990 second settlement cycle', WEEKDAY, 16900, 2000);
    await appPlan(id, WEEKDAY, FLORESTA, { depositSatang: 200000, setMenu: [] });
    const first = await settle(id, { kids: 10, adults: 4, socksGiven: 0 });
    expect(first.status).toBe(200);
    expect((await finalise(first.body.sale.id, { method: 'cash', tenderedSatang: 1490000 })).status).toBe(200);
    const line = { lineId: 'ZZ-TEST-990-cycle-line', name: 'ZZ TEST cycle food', productCode: null, area: 'food' as const, quantity: 2, unitSatang: 10000, included: false };
    const sync = (quantity: number) => syncBeoAdditionalCharges(ctx.db, { operatorId }, operatorId, id, { actorAppUserId: 'zz-test-staff', lines: [{ ...line, quantity }] });
    expect((await sync(2)).added).toBe(1);
    const old = (await detail(id)).body.event.party!.additionalBills![0]!;
    if (paid) expect((await pay(id, old.id, newId(), old.outstandingSatang, old.outstandingSatang)).status).toBe(200);
    const originalBill = JSON.stringify((await detail(id)).body.event.party!.additionalBills![0]);
    const refunded = await ctx.app.inject({ method: 'POST', url: `/sales/${first.body.sale.id}/refunds`, headers: { cookie: admin, 'idempotency-key': newId() }, payload: { mode: 'whole', reason: 'ZZ TEST cycle refund', actionId: newId() } });
    expect(refunded.statusCode, refunded.body).toBe(200);
    await ctx.db.execute(sql`update zz_party_contract.event_packages set kitchen_plan = ${JSON.stringify({ version: 1, lines: [{ line_id: line.lineId, source: 'extra', name: line.name, product_code: null, qty: 2, unit_price_satang: 10000 }], bar_lines: [] })}::jsonb where event_id=${id}`);
    const secondPreview = await preview(id, { kids: 10, adults: 4, socksGiven: 0 });
    expect(secondPreview.status).toBe(200);
    expect(secondPreview.body.quote.addOnsSatang).toBe(0);
    expect(secondPreview.body.quote.totalSatang).toBe(first.body.sale.grossSatang);
    const second = await settle(id, { kids: 10, adults: 4, socksGiven: 0 });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect((await finalise(second.body.sale.id, { method: 'cash', tenderedSatang: second.body.sale.outstandingSatang })).status).toBe(200);
    expect((await sync(2)).added).toBe(0);
    expect((await sync(3)).added).toBe(1);
    const bills = (await detail(id)).body.event.party!.additionalBills!;
    expect(bills).toHaveLength(2);
    expect(bills[0]!.mainSettlementId).toBe(first.body.settlement.id);
    expect(bills[1]!.mainSettlementId).toBe(second.body.settlement.id);
    expect(bills[0]!.totalSatang).toBe(20000);
    expect(bills[0]!.paidSatang).toBe(paid ? 20000 : 0);
    expect(JSON.stringify(bills[0])).toBe(originalBill);
    expect(bills[1]!.totalSatang).toBe(10000);
    await ctx.db.execute(sql`update zz_party_contract.event_packages set kitchen_plan = ${JSON.stringify({ version: 1, lines: [{ line_id: line.lineId, source: 'extra', name: line.name, product_code: null, qty: 3, unit_price_satang: 10001 }], bar_lines: [] })}::jsonb where event_id=${id}`);
    const ambiguous = await preview(id, { kids: 10, adults: 4, socksGiven: 0 });
    expect(ambiguous.status).toBe(409);
    expect((ambiguous.body as unknown as { error: { code: string } }).error.code).toBe('BEO_RETAINED_BILL_SOURCE_CHANGED');
  });

  it('rereads a changed BEO plan after waiting for the party lock and refuses the old preview total', async () => {
    const id = newId();
    await appParty(id, 'ZZ TEST 990 waiting settlement', WEEKDAY, 16900, 0);
    await appPlan(id, WEEKDAY, FLORESTA, { depositSatang: 0, setMenu: [] });
    const old = await preview(id, { kids: 10, adults: 4, socksGiven: 0 });
    let request!: ReturnType<typeof settle>;
    await ctx.db.transaction(async (tx) => {
      await lockParty(tx, id);
      request = settle(id, { kids: 10, adults: 4, socksGiven: 0, expectedTotalSatang: old.body.quote.totalSatang });
      let blocked = false;
      const until = Date.now() + 10000;
      while (Date.now() < until) {
        const waiting = await ctx.db.execute<{ waiting: boolean }>(sql`select exists(select 1 from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.datname=current_database() and not l.granted and a.wait_event='advisory') as waiting`);
        if (waiting.rows[0]?.waiting) { blocked = true; break; }
        await delay(20);
      }
      if (!blocked) throw new Error('Settlement did not reach the held party lock');
      await tx.execute(sql`update zz_party_contract.event_packages set kitchen_plan = ${JSON.stringify({ version: 1, lines: [{ line_id: 'ZZ-TEST-newer-plan', source: 'extra', name: 'ZZ TEST newer food', product_code: null, qty: 2, unit_price_satang: 10000 }], bar_lines: [] })}::jsonb where event_id=${id}`);
    });
    const stale = await request;
    expect(stale.status, JSON.stringify(stale.body)).toBe(409);
    expect((stale.body as unknown as { error: { code: string } }).error.code).toBe('SALE_TOTAL_MISMATCH');
    expect(await ctx.db.select().from(partySettlement).where(eq(partySettlement.otoappEventId, id))).toEqual([]);
    const fresh = await settle(id, { kids: 10, adults: 4, socksGiven: 0 });
    expect(fresh.status, JSON.stringify(fresh.body)).toBe(200);
    expect(fresh.body.sale.grossSatang).toBe(old.body.quote.totalSatang + 20000);
    const [saved] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.id, fresh.body.settlement.id));
    expect(saved?.plan).toMatchObject({ beoLineQuantities: { 'ZZ-TEST-newer-plan': 2 } });
  });

  it('uses existing source gross with exclusive VAT and nonzero service, rather than base times quantity', async () => {
    const [before] = await ctx.db.select().from(branchTaxConfig).where(eq(branchTaxConfig.branchId, central));
    try {
      await ctx.db.update(branchTaxConfig).set({ config: { rates: [{ id: 'vat', name: 'VAT', percent: 7 }], categoryRules: TAXABLE_CATEGORIES.map((category) => ({ category, taxRateId: 'vat', taxMode: 'exclusive', serviceChargePercent: 10, taxOnServiceCharge: true })), discountPlacement: 'before_tax' } }).where(eq(branchTaxConfig.branchId, central));
      const line = { lineId: 'ZZ-TEST-priced', name: 'ZZ TEST selling price', productCode: null, area: 'bar' as const, quantity: 2, unitSatang: 12500, included: false };
      const gross = await priceBeoAddition(ctx.db, operatorId, central, newId(), line, 2, 12500, newId(), new Date());
      expect(gross).toBe(29425);
    } finally {
      await ctx.db.update(branchTaxConfig).set({ config: before!.config }).where(eq(branchTaxConfig.branchId, central));
    }
  });
});

// =============================================================================
// SCRUM-1200 — the till's evening sequence: a deposit, food on the tab, socks short
// =============================================================================

describe("SCRUM-1200: the till's sequence — After School, a 3,000 deposit, 230 of food on the tab, socks 5 then 0", () => {
  it('previews name the socks short; a stale total is refused; the total of the bill for the form settles; the 230 stays owed on the tab', async () => {
    const party = newId();
    await appParty(party, 'ZZ TEST 1200 after school', WEEKDAY, 10_900, 3_000);
    await appPlan(party, WEEKDAY, AFTER_SCHOOL_10, { kids: 7, adults: 4, depositSatang: 300_000, setMenu: [] });
    // One food item on the party's tab before it is settled (Add F&B to party).
    const charged = await call('POST', reception, `/parties/${party}/charges`, {
      branchId: central,
      stationId: till,
      chargeId: newId(),
      kind: 'fnb',
      totalSatang: 23_000,
      items: [{ name: 'ZZ TEST porridge', qty: 1, lineTotalSatang: 23_000 }],
    });
    expect(charged.status, JSON.stringify(charged.body)).toBe(200);

    // The Regular Socks shelf is empty at the branch.
    const levels = await ctx.db.select().from(stockLevel).where(eq(stockLevel.stockItemId, socksItemId));
    await ctx.db.update(stockLevel).set({ quantity: 0 }).where(eq(stockLevel.stockItemId, socksItemId));
    try {
      const five = await preview(party, { kids: 7, adults: 4, socksGiven: 5 });
      expect(five.status, JSON.stringify(five.body)).toBe(200);
      expect(five.body.quote).toMatchObject({
        packageSatang: 1_090_000,
        paidSocks: 5,
        totalSatang: 1_090_000 + 5 * socksPriceSatang,
        depositSatang: 300_000,
        stockShort: [{ name: 'Regular Socks', requested: 5, available: 0, socks: true }],
      });
      // Confirm on that bill: refused by stock, nothing saved (the till now says so before Confirm).
      const short = await settle(party, { kids: 7, adults: 4, socksGiven: 5, expectedTotalSatang: five.body.quote.totalSatang });
      expect(short.status).toBe(409);
      expect((short.body as unknown as { error: { code: string } }).error.code).toBe('STOCK_SHORT');

      const none = await preview(party, { kids: 7, adults: 4, socksGiven: 0 });
      expect(none.status).toBe(200);
      expect(none.body.quote).toMatchObject({ totalSatang: 1_090_000, depositSatang: 300_000, balanceSatang: 790_000 });
      expect(none.body.quote.stockShort).toBeUndefined();
      // The food on the tab is not part of the settlement sale's bill.
      expect(none.body.quote.lines.some((l) => l.label.includes('porridge'))).toBe(false);

      // Socks 0 sent with a total from a bill worked out for another form: the platform refuses it.
      const stale = await settle(party, { kids: 7, adults: 4, socksGiven: 0, expectedTotalSatang: 1_090_000 + socksPriceSatang });
      expect(stale.status).toBe(409);
      expect((stale.body as unknown as { error: { code: string; details: unknown } }).error).toMatchObject({
        code: 'SALE_TOTAL_MISMATCH',
        details: { expectedTotalSatang: 1_090_000 + socksPriceSatang, quotedTotalSatang: 1_090_000 },
      });
      // The total of the bill worked out for exactly this form: settled.
      const settled = await settle(party, { kids: 7, adults: 4, socksGiven: 0, expectedTotalSatang: none.body.quote.totalSatang });
      expect(settled.status, JSON.stringify(settled.body)).toBe(200);
      expect(settled.body.sale).toMatchObject({ grossSatang: 1_090_000, outstandingSatang: 790_000 });
    } finally {
      for (const level of levels) {
        await ctx.db.update(stockLevel).set({ quantity: level.quantity }).where(eq(stockLevel.id, level.id));
      }
    }

    // The 230 of food is owed on the party's tab beside the settlement, and taken there.
    const after = await detail(party);
    expect(after.body.event.party!.settlement).toMatchObject({ state: 'open', outstandingSatang: 790_000 });
    expect(after.body.event.party!.bill).toMatchObject({ outstandingSatang: 23_000 });
    const paid = await call('POST', reception, `/parties/${party}/payments`, {
      branchId: central,
      stationId: till,
      paymentId: newId(),
      amountSatang: 23_000,
      expectedOutstandingSatang: 23_000,
      tender: { method: 'cash' },
    });
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect((await detail(party)).body.event.party!.bill).toMatchObject({ outstandingSatang: 0 });
  });
});

// =============================================================================
// SCRUM-1200 — a Custom Party (CUSTOM_PARTY_CONTRACT §5.4): the bill is its lines
// =============================================================================

describe('SCRUM-1200: a Custom Party is settled from its own prices, with plain admission words', () => {
  /** A Custom Party's snapshot as the OTO App writes it: no kids included, a ฿0 package, its own unit prices. */
  const CUSTOM = {
    template_id: '0193f9a0-0000-7000-8000-00000000c001',
    name: 'Custom Party',
    hours: 3,
    kids_included: 0,
    adults_included: 3,
    socks_included: 0,
    price_weekday_satang: 0,
    price_weekend_satang: 0,
    extra_child_weekday_satang: 65_000,
    extra_child_weekend_satang: 65_000,
    extra_adult_weekday_satang: 50_000,
    extra_adult_weekend_satang: 50_000,
    included_lines: [],
  };

  it('bills every kid at the party\'s kid price, the free adults at ฿0, the rest at its adult price, and takes the deposit off', async () => {
    const party = newId();
    await appParty(party, "ZZ TEST Child's Custom Party", SATURDAY, 0, 1_000);
    await appPlan(party, SATURDAY, CUSTOM, { kids: 3, adults: 4, depositSatang: 100_000, setMenu: [] });
    const res = await settle(party, { kids: 3, adults: 4, socksGiven: 0 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.quote).toMatchObject({
      packageSatang: 0,
      extraChildren: 3,
      extraChildrenSatang: 195_000,
      extraAdults: 1,
      extraAdultsSatang: 50_000,
      totalSatang: 245_000,
      depositSatang: 100_000,
      balanceSatang: 145_000,
    });
    const lines = await linesOf(res.body.sale.id);
    expect(lines.filter((l) => l.kind === 'kids').map((l) => [l.label, l.quantity, l.unitSatang])).toEqual([['Child', 3, 65_000]]);
    expect(lines.find((l) => l.kind === 'adults_free')).toMatchObject({ label: 'Adult (free with a child)', quantity: 3, grossSatang: 0 });
    expect(lines.find((l) => l.kind === 'adults_paid')).toMatchObject({ label: 'Adult', quantity: 1, unitSatang: 50_000 });

    // Once the settlement is live, its lines are the bill's: a change is refused and the additional bill takes over.
    const ticketRef = '0193f9a0-0000-7000-8000-00000000c0f1';
    const line = (o: Record<string, unknown>) => ({ quantity: 1, unitSatang: 0, priceBasis: 'agreed', catalogueUnitSatang: null, totalSatang: 0, ...o });
    const refused = await ctx.app.inject({
      method: 'PUT',
      url: `/parties/${party}/custom-lines`,
      payload: {
        branchId: central,
        changeId: newId(),
        guestRate: 'thai',
        lines: [
          line({ id: newId(), category: 'admission', audience: 'kids', source: { kind: 'ticket_package', ref: ticketRef }, name: 'ZZ TEST Full Day', quantity: 3 }),
          line({ id: newId(), category: 'admission', audience: 'adults', source: { kind: 'adult_entry', ref: ticketRef }, name: 'Adult entry', quantity: 4 }),
        ],
      },
      headers: { cookie: reception, 'idempotency-key': newId() },
    });
    expect(refused.statusCode, refused.body).toBe(409);
    expect((refused.json() as { error: { code: string; message: string } }).error).toMatchObject({
      code: 'PARTY_CUSTOM_LINES_SETTLED',
      message: "This party's bill is settled. Add anything more on an additional bill.",
    });
  });
});
