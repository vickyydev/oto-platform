import { randomBytes } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auditLog,
  band,
  box,
  branch,
  partyEdit,
  partySettlement,
  paymentAttempt,
  paymentMethod,
  product,
  refund,
  sale,
  saleLine,
  station,
  stockItem,
  stockLevel,
} from '@oto/db';
import {
  PARTY_DEPOSIT_TENDER,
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
} from '@oto/shared';
import type {
  DirectoryEventEditAnswer,
  DirectoryEventEditBody,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { createPartyMenuProduct } from '../src/services/party-menu';
import { salePrintSnapshotOf } from '../src/services/sale-printing';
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


/**
 * HUNT (12 Nov, cross-lane) — SCRUM-876 ruled that a party's deposit "was
 * paid in the OTO App and stays the party's, held for the next settlement":
 * a part-paid settlement's whole refund gives back the till's cash only and
 * cancels the deposit's record. The FINALISED settlement's refund was not
 * taught the same rule (refunds.ts filters the deposit out only when the sale
 * is part-paid). A settled party refunded whole from History therefore:
 *   - counts the deposit in "Refund (฿X left)" and refunds it (a `manual`
 *     slice: "hand it back manually"), and
 *   - releases the settlement, so the next settlement records the SAME
 *     deposit again as paid in advance.
 * The deposit is handed back AND spent a second time.
 */
describe('HUNT — a settled party refunded whole, then settled again', () => {
  const depositOf = async (saleId: string) =>
    (await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, saleId))).filter(
      (a) => a.methodCode === PARTY_DEPOSIT_TENDER.code,
    );

  it('refunds only what the till took; the deposit is not handed back and used again', async () => {
    const party = newId();
    await appParty(party, 'ZZ TEST party settled then refunded', WEEKDAY, 16_900, 2_000);
    await appPlan(party, WEEKDAY, FLORESTA, { depositSatang: 200_000 });
    const opened = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(opened.status, JSON.stringify(opened.body)).toBe(200);
    const saleId = opened.body.sale.id;
    const paid = await finalise(saleId, { method: 'cash', tenderedSatang: 1_490_000 });
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect(paid.body.finalised).toBe(true);

    // What History offers: "Refund (฿X left)" is the sale's gross less refunds.
    const read = await call<{ sale: { totals: { grossSatang: number; refundedSatang: number } } }>('GET', reception, `/sales/${saleId}`);
    const offered = read.body.sale.totals.grossSatang - read.body.sale.totals.refundedSatang;

    const refunded = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/refunds`,
      headers: { cookie: admin, 'idempotency-key': newId() },
      payload: { mode: 'whole', reason: 'ZZ TEST party cancelled on the day', actionId: newId() },
    });
    expect(refunded.statusCode, refunded.body).toBe(200);
    const slices = refunded.json().refund.tenderAllocation as { route: string; amountSatang: number; method: string; methodCode: string | null }[];
    // eslint-disable-next-line no-console
    console.log('HUNT offered', offered, 'refund', refunded.json().refund.amountSatang, 'slices', JSON.stringify(slices));
    expect((await detail(party)).body.event.party!.settlement).toMatchObject({ state: 'refunded' });

    // The next settlement records the same deposit again.
    const second = await settle(party, { kids: 10, adults: 4, socksGiven: 0 });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    const [again] = await depositOf(second.body.sale.id);
    const depositHandedBack = slices
      .filter((s) => s.methodCode === PARTY_DEPOSIT_TENDER.code)
      .reduce((sum, s) => sum + s.amountSatang, 0);
    // eslint-disable-next-line no-console
    console.log('HUNT second deposit', again?.amountSatang, 'deposit refunded on first', depositHandedBack);

    // THE MONEY RULE 876 states: the deposit stays the party's. It may be handed
    // back, or used again — never both.
    expect(depositHandedBack > 0 && (again?.amountSatang ?? 0) > 0, 'the deposit was refunded AND recorded again as paid in advance').toBe(false);
  });
});
