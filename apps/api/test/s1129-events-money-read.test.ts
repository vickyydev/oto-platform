import { and, eq, sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { box, branch, product, productCategory, station } from '@oto/db';
import {
  PartyBillingBatchAnswerSchema,
  addDaysToIsoDate,
  businessDate,
  newId,
  parseDayStart,
  type PartyBillingAnswer,
  type PartyBillingBatchAnswer,
  type PartySettleAnswer,
  type PartyWriteAnswer,
} from '@oto/shared';
import { AppError } from '../src/lib/errors';
import { otoAppProvisionKeyDigest } from '../src/lib/otoapp-provision-keys';
import { syncBeoAdditionalCharges } from '../src/services/beo-additional-charges';
import type {
  DirectoryEventEditAnswer,
  DirectoryEventEditBody,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { EVENT_PACKAGE_MONEY_COLUMNS, getEventPackage, listEventPackagesForMoney } from '../src/services/otoapp-events';
import { batchItemOf, partyBillingBatchForOtoApp, partyBillingForOtoApp } from '../src/services/party-billing';
import { readPartyPlan, readPartyPlansForMoney } from '../src/services/party-plan';
import type { Exec } from '../src/services/tx';
import {
  ADMIN,
  CENTRAL_BRANCH_CODE,
  CHALONG_BRANCH_CODE,
  RECEPTION,
  SECOND_OPERATOR_BRANCH_CODE,
  SECOND_OPERATOR_NAME,
  branchIdByCode,
  createTestContext,
  operatorIdByName,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1129 — THE EVENTS PAGE'S FIGURES, READ FAST, ARE THE SINGLE READ'S.
 *
 * The Events page asks the platform for a month of parties at once
 * (`GET /otoapp/parties/billing`); the BEO record asks for one
 * (`GET /otoapp/parties/:eventId/billing`). Whatever the batch reads to be
 * fast, each party's figures must be the single read's, satang for satang and
 * state for state. Pinned here for a party in every state the tests build,
 * through the OTO App's own view (its migrations build it, 0065 exactly) and
 * its own BEO tables, and through the till's own routes for the money:
 *
 *   - no plan at all; a kitchen plan and no package; a package with an add-on,
 *     a billed show, the kitchen plan's EXTRA lines (an entered price, a till
 *     product's price, an item made for the party alone) and a bar extra; a
 *     weekend party; a deposit typed in the BEO; children with no adult
 *     (quoted, SCRUM-1218: the door rule is the settlement's);
 *   - a deposit taken at the POS whose write-back waits; a settled party (its
 *     sale open with the deposit on it); a settlement paid in full with an
 *     additional bill still open; a settlement voided, and one part-paid then
 *     refunded whole, both quoted again;
 *   - a party at the operator's other park; a camp (not billed at the POS as a
 *     party); another operator's party; an id that is nobody's.
 */

const KEY = 'zz-test-events-money-read-key-1129';

let ctx: TestContext;
let central: string;
let chalong: string;
let operatorId: string;
let till: string;
let reception: string;
let admin: string;
let T: string;
let appPool: pg.Pool;

const appTenant = newId();
const appCentral = newId();
const appChalong = newId();
const otherTenant = newId();
const appOther = newId();

// --- The OTO App's directory, from its own source (s1100's) -----------------------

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
/** While true the app does not answer: a till's write-back waits. */
let unreachable = false;

const unused = async () =>
  ({ ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const });

const directory: OtoAppDirectory = {
  configured: true,
  checkinAttendee: unused,
  addAttendee: unused,
  async editEvent(eventId, body): Promise<DirectoryOutcome<DirectoryEventEditAnswer>> {
    if (unreachable) return { ok: false, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'The OTO App did not answer', retryable: true };
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    const outcome = await appWrites.editPartyEvent(appPool, event, body);
    if (outcome.ok) return { ok: true, status: outcome.status, body: outcome.body };
    return { ok: false, status: outcome.status, code: `OTOAPP_${outcome.error.toUpperCase()}`, message: outcome.message, retryable: outcome.status >= 500 };
  },
};

// --- The parties, in the app's own tables ------------------------------------------

interface Line {
  id: string;
  itemName: string;
  quantity: number;
  productCode?: string;
  price?: number;
  source?: string;
}

const PARTY_ITEM_CODE = 'PARTY-1129ABCD';

/** Kids' extras: one at the price the BEO entered, one made for this party alone (a till product carries its code). */
const KIDS: Line[] = [
  { id: 'k-mango', itemName: 'ZZ TEST Mango sticky rice', quantity: 2, price: 120, source: 'additional' },
  { id: 'k-cake', itemName: 'ZZ TEST Unicorn cupcakes', quantity: 1, productCode: PARTY_ITEM_CODE, source: 'additional' },
];
/** The adults' own extra at the till product's price (no price entered). */
const ADULTS: Line[] = [{ id: 'a-pad', itemName: 'ZZ TEST Pad Thai', quantity: 4, productCode: 'ZZ-1129-PAD', source: 'additional' }];

interface AppParty {
  title: string;
  date: string;
  branch?: string;
  tenant?: string;
  type?: string;
  kids?: number;
  adults?: number;
  /** The package snapshot: none, or with an add-on and a billed show beside it. */
  pkg?: 'none' | 'plain' | 'full';
  /** A kitchen and bar plan with the extras above. */
  kitchen?: boolean;
  /** A deposit typed in the BEO before the rule (whole baht). */
  typedDepositThb?: number;
}

async function appParty(p: AppParty): Promise<string> {
  const id = newId();
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, camp_end_date, start_time, end_time,
      num_children, num_adults, location_text, status, created_at, updated_at, beo_steps_done_at)
    values (
      ${id}, ${p.tenant ?? appTenant}, ${p.branch ?? appCentral}, ${p.type ?? 'birthday'}, ${p.title}, ${p.date},
      ${p.type === 'camp' ? addDaysToIsoDate(p.date, 2) : null}, '13:00', '16:00',
      ${p.kids ?? 10}, ${p.adults ?? 4}, 'Party room 1', 'upcoming',
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour', now())`);
  if (p.pkg && p.pkg !== 'none') {
    const snapshot = newId();
    await ctx.db.execute(sql`
      insert into otoapp.beo_package_snapshots (
        id, event_id, package_name, base_price, kids_included, adults_included, socks_included, hours,
        price_weekday, price_weekend, extra_child_weekday, extra_child_weekend, extra_adult_weekday, extra_adult_weekend, slips_time)
      values (
        ${snapshot}, ${id}, 'ZZ TEST Floresta Birthday', 1690000, 10, 4, 0, 3,
        1690000, 2090000, 130000, 150000, 35000, 50000, '11:00'::time)`);
    await ctx.db.execute(sql`
      insert into otoapp.beo_package_snapshot_items (id, snapshot_id, label, qty, included, unit_price, billable, sort_order)
      values (${newId()}, ${snapshot}, 'ZZ TEST Kids table for 3 hours', 1, true, 0, true, 0)`);
    if (p.pkg === 'full') {
      await ctx.db.execute(sql`
        insert into otoapp.beo_package_snapshot_items (id, snapshot_id, label, qty, included, unit_price, billable, sort_order)
        values (${newId()}, ${snapshot}, 'ZZ TEST Face painting', 1, false, 50000, true, 1)`);
      await ctx.db.execute(sql`
        insert into otoapp.beo_entertainment_selections (id, event_id, name, duration_minutes, price, billable, sort_order)
        values (${newId()}, ${id}, 'ZZ TEST Magic show', 30, 300000, true, 0)`);
    }
  }
  if (p.kitchen) {
    const menus = { kidsFoodTime: '14:00', adultsFoodTime: '15:30', kids: KIDS, adults: ADULTS, adultsDiffer: true, adultsMode: 'own' };
    await ctx.db.execute(sql`
      insert into otoapp.beo_kitchen_plans (id, event_id, set_menu_enabled, menus, kitchen_ready_offset_minutes)
      values (${newId()}, ${id}, false, ${JSON.stringify(menus)}::jsonb, 20)`);
    await ctx.db.execute(sql`
      insert into otoapp.beo_bar_plans (id, event_id, items)
      values (${newId()}, ${id}, ${JSON.stringify([{ id: 'b-lemonade', itemName: 'ZZ TEST Lemonade jug', quantity: 2, price: 150, source: 'additional' }])}::jsonb)`);
  }
  if (p.typedDepositThb) {
    await ctx.db.execute(sql`
      insert into otoapp.beo_event_billing (id, event_id, deposit_paid, deposit_paid_amount, deposit_paid_at)
      values (${newId()}, ${id}, true, ${p.typedDepositThb}, '2026-11-01T00:00:00Z')`);
  }
  return id;
}

// --- The till's own routes -----------------------------------------------------------

async function call<T>(method: 'GET' | 'POST', cookie: string, url: string, payload?: unknown, headers: Record<string, string> = {}) {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie, ...headers },
  });
  return { status: res.statusCode, body: res.json() as T };
}

const settle = async (eventId: string) => {
  const res = await call<PartySettleAnswer>('POST', reception, `/parties/${eventId}/settle`, {
    branchId: central,
    stationId: till,
    settlementId: newId(),
    saleId: newId(),
    kids: 10,
    adults: 4,
    socksGiven: 0,
    addOnIds: [],
    entertainmentIds: [],
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};

const finalise = async (saleId: string, payload: Record<string, unknown>) => {
  const res = await ctx.app.inject({
    method: 'POST',
    url: `/sales/${saleId}/finalise`,
    payload,
    headers: { cookie: reception, 'x-oto-action-id': newId() },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { finalised: boolean; outstandingSatang?: number };
};

const depositAtThePos = async (eventId: string, amountSatang: number) => {
  const res = await call<PartyWriteAnswer>('POST', reception, `/parties/${eventId}/deposits`, {
    branchId: central,
    stationId: till,
    paymentId: newId(),
    actionId: newId(),
    amountSatang,
    tender: { method: 'cash', kind: 'cash', tenderedSatang: amountSatang },
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
};

// --- The two reads ---------------------------------------------------------------------

/** The single read's answer, or null where it answers 404 (not one of the operator's parties). */
async function single(eventId: string): Promise<PartyBillingAnswer | null> {
  try {
    return await partyBillingForOtoApp(ctx.db, { operatorId, eventId });
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 404) return null;
    throw err;
  }
}

/** The batch's answer for these parties equals, party by party, what each single read says. */
async function expectBatchIsSingle(eventIds: readonly string[]): Promise<PartyBillingBatchAnswer> {
  const batch = await partyBillingBatchForOtoApp(ctx.db, { operatorId, eventIds });
  for (const id of eventIds) {
    const one = await single(id);
    const item = batch.parties.find((p) => p.eventId === id.toLowerCase());
    if (!one) {
      expect(item, `${id} is not a party of the operator's: named back, never priced`).toBeUndefined();
      expect(batch.notFound).toContain(id.toLowerCase());
      continue;
    }
    expect(item, `${id} is answered`).toBeDefined();
    expect(item).toEqual(batchItemOf(one));
  }
  expect(batch.parties.length + batch.notFound.length).toBe(new Set(eventIds.map((id) => id.toLowerCase())).size);
  return batch;
}

const parties: Record<string, string> = {};

beforeAll(async () => {
  const env: Record<string, string> = {};
  ctx = await createTestContext({ otoapp: true, env });
  operatorId = await operatorIdByName(ctx.db, 'OTO');
  env.OTOAPP_PROVISION_KEYS = `${operatorId}:${otoAppProvisionKeyDigest(KEY)}`;
  await ctx.restart();
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  chalong = await branchIdByCode(ctx.db, CHALONG_BRANCH_CODE);
  const secondOperatorBranch = await branchIdByCode(ctx.db, SECOND_OPERATOR_BRANCH_CODE, SECOND_OPERATOR_NAME);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;

  // The till's products the kitchen plan's lines are priced from.
  const food = newId();
  await ctx.db.insert(productCategory).values({ id: food, operatorId, code: 'ZZ-1129-FOOD', name: 'ZZ TEST Party food', taxableCategory: 'fnb', defaultPrepStation: 'kitchen' });
  await ctx.db.insert(product).values([
    { id: newId(), operatorId, branchId: central, categoryId: food, kind: 'menu', code: 'ZZ-1129-PAD', name: 'ZZ TEST Pad Thai', priceSatang: 18_000, priceWeekendSatang: 22_000 },
    { id: newId(), operatorId, branchId: central, categoryId: food, kind: 'menu', code: PARTY_ITEM_CODE, name: 'ZZ TEST Unicorn cupcakes', priceSatang: 45_000 },
  ]);

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1129'), (${otherTenant}, 'Second', 'second-1129')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central}),
           (${appChalong}, ${appTenant}, 'Robinson Chalong', 'Phuket', ${chalong}),
           (${appOther}, ${otherTenant}, 'Second park', 'Phuket', ${secondOperatorBranch})`);

  // A weekday and a Saturday inside one month.
  const day = (n: number) => addDaysToIsoDate(T, n);
  const weekdayOffset = [3, 4, 5, 6, 7, 8, 9].find((n) => ![0, 6].includes(new Date(`${day(n)}T00:00:00Z`).getUTCDay()))!;
  const saturdayOffset = [3, 4, 5, 6, 7, 8, 9].find((n) => new Date(`${day(n)}T00:00:00Z`).getUTCDay() === 6)!;
  const WEEKDAY = day(weekdayOffset);
  const SATURDAY = day(saturdayOffset);

  parties.noPlan = await appParty({ title: 'ZZ TEST 1129 no plan', date: WEEKDAY, pkg: 'none' });
  parties.kitchenOnly = await appParty({ title: 'ZZ TEST 1129 kitchen plan, no package', date: WEEKDAY, pkg: 'none', kitchen: true });
  parties.full = await appParty({ title: 'ZZ TEST 1129 add-ons and extras', date: WEEKDAY, pkg: 'full', kitchen: true });
  parties.weekend = await appParty({ title: 'ZZ TEST 1129 weekend', date: SATURDAY, pkg: 'full', kitchen: true });
  parties.typed = await appParty({ title: 'ZZ TEST 1129 typed deposit', date: WEEKDAY, pkg: 'plain', typedDepositThb: 2_000 });
  parties.noAdult = await appParty({ title: 'ZZ TEST 1129 no adult', date: WEEKDAY, pkg: 'plain', adults: 0 });
  parties.posDeposit = await appParty({ title: 'ZZ TEST 1129 deposit at the POS', date: WEEKDAY, pkg: 'full', kitchen: true, typedDepositThb: 1_000 });
  parties.settled = await appParty({ title: 'ZZ TEST 1129 settled', date: WEEKDAY, pkg: 'plain', typedDepositThb: 2_000 });
  parties.additional = await appParty({ title: 'ZZ TEST 1129 additional bill', date: WEEKDAY, pkg: 'plain' });
  parties.voided = await appParty({ title: 'ZZ TEST 1129 voided', date: WEEKDAY, pkg: 'plain', typedDepositThb: 2_000 });
  parties.refunded = await appParty({ title: 'ZZ TEST 1129 refunded', date: WEEKDAY, pkg: 'plain', typedDepositThb: 2_000 });
  parties.chalong = await appParty({ title: 'ZZ TEST 1129 other park', date: WEEKDAY, branch: appChalong, pkg: 'full', kitchen: true });
  parties.camp = await appParty({ title: 'ZZ TEST 1129 camp', date: WEEKDAY, type: 'camp', pkg: 'plain' });
  parties.otherOperator = await appParty({ title: 'ZZ TEST 1129 another operator', date: WEEKDAY, tenant: otherTenant, branch: appOther, pkg: 'plain' });
  parties.nobody = newId();

  // The money, at the till.
  unreachable = true;
  await depositAtThePos(parties.posDeposit, 150_000);
  unreachable = false;
  await settle(parties.settled);
  const paid = await settle(parties.additional);
  expect((await finalise(paid.sale.id, { method: 'cash', tenderedSatang: paid.sale.outstandingSatang })).finalised).toBe(true);
  await syncBeoAdditionalCharges(ctx.db, { operatorId }, operatorId, parties.additional, {
    actorAppUserId: 'zz-test-staff',
    lines: [{ lineId: 'zz-1129-cookie', name: 'ZZ TEST cookie', productCode: null, area: 'food', quantity: 2, unitSatang: 3_000, included: false }],
  });
  const toVoid = await settle(parties.voided);
  const voided = await ctx.app.inject({
    method: 'POST',
    url: `/sales/${toVoid.sale.id}/void`,
    payload: { reason: 'ZZ TEST 1129 parent will pay later' },
    headers: { cookie: reception, 'idempotency-key': newId() },
  });
  expect(voided.statusCode, voided.body).toBe(200);
  const toRefund = await settle(parties.refunded);
  expect((await finalise(toRefund.sale.id, { method: 'cash', amountSatang: 100_000, tenderedSatang: 100_000 })).finalised).toBe(false);
  const refunded = await ctx.app.inject({
    method: 'POST',
    url: `/sales/${toRefund.sale.id}/refunds`,
    headers: { cookie: admin, 'idempotency-key': newId() },
    payload: { mode: 'whole', reason: 'ZZ TEST 1129 party cancelled', actionId: newId() },
  });
  expect(refunded.statusCode, refunded.body).toBe(200);
}, 300_000);

afterAll(async () => {
  await appPool?.end();
  await ctx?.close();
  await teardownAll();
});

describe('the Events page’s batch read says what each party’s single read says', () => {
  it('the parties are in the states this file means to compare', async () => {
    const state = async (key: string) => (await single(parties[key]!))?.state ?? 'not found';
    expect(await state('noPlan')).toBe('no_quote');
    expect(await state('kitchenOnly')).toBe('no_quote');
    expect(await state('full')).toBe('quote');
    expect(await state('weekend')).toBe('quote');
    expect(await state('typed')).toBe('quote');
    // SCRUM-1218: children with no adult are quoted; the door rule is the settlement's.
    expect(await state('noAdult')).toBe('quote');
    expect(await state('posDeposit')).toBe('quote');
    expect(await state('settled')).toBe('sale');
    expect(await state('additional')).toBe('sale');
    expect((await single(parties.additional!))!.additionalBills?.some((b) => b.state === 'open')).toBe(true);
    expect(await state('voided')).toBe('quote');
    expect(await state('refunded')).toBe('quote');
    expect(await state('chalong')).toBe('quote');
    expect(await state('camp')).toBe('not found');
    expect(await state('otherOperator')).toBe('not found');
    expect(await state('nobody')).toBe('not found');
    // The kitchen plan's extras are priced: the full party's quote is above its package and add-ons.
    const full = (await single(parties.full!))!.quote!;
    expect(full.lines.map((l) => l.label)).toEqual(
      expect.arrayContaining(['ZZ TEST Mango sticky rice', 'ZZ TEST Unicorn cupcakes', 'ZZ TEST Pad Thai', 'ZZ TEST Lemonade jug', 'ZZ TEST Magic show', 'ZZ TEST Face painting']),
    );
    expect((await single(parties.weekend!))!.quote!.rateMode).toBe('weekend');
    expect((await single(parties.posDeposit!))!.quote!.depositSatang).toBe(250_000);
  });

  it('every party, in one batch: the same state, deposit, still to pay and total, or the same reason; others named back', async () => {
    const batch = await expectBatchIsSingle(Object.values(parties));
    expect(batch.notFound.sort()).toEqual([parties.camp!, parties.otherOperator!, parties.nobody!].map((id) => id.toLowerCase()).sort());
    const byId = new Map(batch.parties.map((p) => [p.eventId, p]));
    expect(byId.get(parties.posDeposit!)).toMatchObject({ state: 'quote', depositSatang: 250_000 });
    expect(byId.get(parties.noAdult!)).toMatchObject({ state: 'quote', noQuote: null });
    expect(byId.get(parties.noPlan!)).toMatchObject({ state: 'no_quote', noQuote: { code: 'PARTY_NO_PACKAGE' } });
  });

  it('each party alone, and in reads of a few, as the HR app asks: the same figures', async () => {
    const ids = Object.values(parties);
    for (const id of ids) await expectBatchIsSingle([id]);
    for (let i = 0; i < ids.length; i += 3) await expectBatchIsSingle(ids.slice(i, i + 3));
    // An id in capitals is the same party.
    await expectBatchIsSingle([parties.full!.toUpperCase(), parties.chalong!]);
  });

  it('through the route, with the HR app’s key: the same answer', async () => {
    const ids = Object.values(parties);
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/otoapp/parties/billing?eventIds=${ids.join(',')}`,
      headers: { authorization: `Bearer ${KEY}` },
    });
    expect(res.statusCode, res.body).toBe(200);
    const answer = PartyBillingBatchAnswerSchema.parse(res.json());
    const direct = await partyBillingBatchForOtoApp(ctx.db, { operatorId, eventIds: ids });
    expect(answer).toEqual(PartyBillingBatchAnswerSchema.parse(JSON.parse(JSON.stringify(direct))));
  });
});

// =============================================================================
// The money read itself (SCRUM-1129): what it asks the view, and how
// =============================================================================

interface Sent {
  text: string;
  params: unknown[];
  /** Inside the money read's own transaction. */
  inTx: boolean;
}

/** The database handle, recording every statement sent through it and whether it went inside a transaction. */
function recording(db: Exec, sent: Sent[], inTx = false): Exec {
  const dialect = new PgDialect();
  return new Proxy(db, {
    get(target, prop) {
      if (prop === 'execute') {
        return (q: SQL) => {
          const { sql: text, params } = dialect.sqlToQuery(q);
          sent.push({ text, params, inTx });
          return (target as unknown as { execute: (q: SQL) => Promise<unknown> }).execute(q);
        };
      }
      if (prop === 'transaction') {
        return (fn: (tx: Exec) => Promise<unknown>) =>
          (target as unknown as { transaction: (fn: (tx: Exec) => Promise<unknown>) => Promise<unknown> }).transaction((tx) =>
            fn(recording(tx, sent, true)),
          );
      }
      const value = (target as unknown as Record<string | symbol, unknown>)[prop];
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  }) as Exec;
}

interface PlanNode {
  'Relation Name'?: string;
  Plans?: PlanNode[];
}

/** The relations a plan reads, from EXPLAIN's JSON. */
const relationsOf = (node: PlanNode): string[] => [
  ...(node['Relation Name'] ? [node['Relation Name']] : []),
  ...(node.Plans ?? []).flatMap(relationsOf),
];

async function explain(statement: Sent): Promise<{ relations: string[] }> {
  const client = (ctx.db as unknown as { $client: pg.Pool }).$client;
  const res = await client.query(`explain (format json) ${statement.text}`, statement.params);
  const plan = (res.rows[0] as { 'QUERY PLAN': [{ Plan: PlanNode }] })['QUERY PLAN'][0].Plan;
  return { relations: relationsOf(plan) };
}

const READS_THE_VIEW = /\bfrom\s+otoapp_v\.event_packages\b/i;
const branchOf = (key: string) => (key === 'chalong' ? chalong : central);

describe('the money read: the columns a price needs, in one read, without the JIT compiler', () => {
  it('reads each party into the plan and the status readPartyPlan reads, in every state of the view', async () => {
    for (const [key, id] of Object.entries(parties)) {
      const branchId = branchOf(key);
      const today = await readPartyPlan(ctx.db, { branchId, eventId: id });
      const money = (await readPartyPlansForMoney(ctx.db, { branchId, eventIds: [id] })).get(id.toLowerCase());
      expect(money, key).toEqual({ plan: today.plan, status: today.status });
    }
    // The whole park in one read: each party's plan as it reads alone.
    const centralIds = Object.entries(parties)
      .filter(([key]) => key !== 'chalong')
      .map(([, id]) => id);
    const together = await readPartyPlansForMoney(ctx.db, { branchId: central, eventIds: centralIds });
    expect([...together.keys()].sort()).toEqual(centralIds.map((id) => id.toLowerCase()).sort());
    for (const id of centralIds) {
      const today = await readPartyPlan(ctx.db, { branchId: central, eventId: id });
      expect(together.get(id.toLowerCase()), id).toEqual({ plan: today.plan, status: today.status });
    }
    // A party is read at its own park only, as readPartyPlan reads it.
    expect((await readPartyPlansForMoney(ctx.db, { branchId: central, eventIds: [parties.chalong!] })).get(parties.chalong!)).toEqual({
      plan: null,
      status: 'no_package',
    });
  });

  it('names the columns a price is worked out from, one by one: never the whole row, never the programme', () => {
    expect([...EVENT_PACKAGE_MONEY_COLUMNS]).toEqual([
      'event_id',
      'core_branch_id',
      'party_date',
      'start_time',
      'end_time',
      'package',
      'counts',
      'add_ons',
      'entertainment',
      'set_menu',
      'bar_items',
      'kitchen',
      'settlement',
      // Read because a price is worked out from it: its EXTRA lines and party-only items are charged.
      'kitchen_plan',
    ]);
    expect(EVENT_PACKAGE_MONEY_COLUMNS).not.toContain('programme');
  });

  it('sends one read for the park, inside its own transaction, after turning the JIT compiler off there', async () => {
    const sent: Sent[] = [];
    const ids = [parties.full!, parties.typed!, parties.noPlan!, parties.settled!];
    const { rows } = await listEventPackagesForMoney(recording(ctx.db, sent), { branchId: central, eventIds: ids });
    expect(rows.size).toBe(3);
    const reads = sent.filter((s) => READS_THE_VIEW.test(s.text));
    expect(reads, 'one read of the view for the four parties').toHaveLength(1);
    const read = reads[0]!;
    expect(read.inTx).toBe(true);
    const jitOff = sent.findIndex((s) => s.inTx && /^\s*set local jit = off\s*$/i.test(s.text));
    expect(jitOff, 'the JIT compiler is turned off in the read’s own transaction').toBeGreaterThanOrEqual(0);
    expect(jitOff).toBeLessThan(sent.indexOf(read));
    expect(read.text).not.toMatch(/to_jsonb\s*\(\s*ep\s*\)|\bprogramme\b/i);
    // The columns it names, as the view names them (the branch is answered as branch_id).
    const named = read.text
      .slice(read.text.search(/\bselect\b/i) + 'select'.length, read.text.search(READS_THE_VIEW))
      .split(',')
      .map((col) => col.trim().split(/\s+/)[0]!.replace(/::\w+$/, ''));
    expect(named).toEqual([...EVENT_PACKAGE_MONEY_COLUMNS]);
  });

  it('EXPLAIN: the programme is no longer worked out, nor the whole row a second time', async () => {
    const moneySent: Sent[] = [];
    await listEventPackagesForMoney(recording(ctx.db, moneySent), { branchId: central, eventIds: [parties.full!] });
    const todaySent: Sent[] = [];
    await getEventPackage(recording(ctx.db, todaySent), { branchId: central, eventId: parties.full! });
    const money = await explain(moneySent.find((s) => READS_THE_VIEW.test(s.text))!);
    const today = await explain(todaySent.find((s) => READS_THE_VIEW.test(s.text))!);
    // The programme is the view's only read of beo_entertainment_items.
    expect(today.relations).toContain('beo_entertainment_items');
    expect(money.relations).not.toContain('beo_entertainment_items');
    // The kitchen plan stays (a price reads it); the whole row's copies of every column do not: the
    // package's two lists (its included lines and its add-ons) are read once each, not again per copy.
    expect(money.relations).toContain('beo_kitchen_plans');
    const items = (relations: string[]) => relations.filter((r) => r === 'beo_package_snapshot_items').length;
    expect(items(money.relations)).toBe(2);
    expect(items(today.relations)).toBeGreaterThanOrEqual(2 * items(money.relations));
    // (An estimated cost is no measure here: a test database is never analysed, and the money read has no LIMIT.)
  });

  it('a view without the whole kitchen plan (one of before) is read as getEventPackage reads it: null', async () => {
    await ctx.db.execute(sql`alter view otoapp_v.event_packages rename to event_packages_1129_away`);
    try {
      await ctx.db.execute(
        sql.raw(`
        create view otoapp_v.event_packages as
          select event_id, core_branch_id, party_date, start_time, end_time, package, counts, add_ons,
                 entertainment, set_menu, bar_items, kitchen, settlement
            from otoapp_v.event_packages_1129_away`),
      );
      const id = parties.full!;
      const today = await readPartyPlan(ctx.db, { branchId: central, eventId: id });
      const money = (await readPartyPlansForMoney(ctx.db, { branchId: central, eventIds: [id] })).get(id);
      expect(today.plan).not.toBeNull();
      expect(money).toEqual({ plan: today.plan, status: today.status });
      expect((await listEventPackagesForMoney(ctx.db, { branchId: central, eventIds: [id] })).rows.get(id)!.kitchenPlan).toBeNull();
      await expectBatchIsSingle(Object.values(parties));
    } finally {
      await ctx.db.execute(sql`drop view if exists otoapp_v.event_packages`);
      await ctx.db.execute(sql`alter view otoapp_v.event_packages_1129_away rename to event_packages`);
    }
  });

  it('a view that cannot be read: the batch answers what each single read answers (a settled party reads no plan)', async () => {
    await ctx.db.execute(sql`alter view otoapp_v.event_packages rename to event_packages_1129_away`);
    try {
      await ctx.db.execute(
        sql.raw(`
        create function otoapp_v.zz_1129_unreadable() returns boolean language plpgsql volatile
          as $$ begin raise exception 'ZZ TEST 1129: the view cannot be read'; end $$`),
      );
      await ctx.db.execute(
        sql.raw(`create view otoapp_v.event_packages as select * from otoapp_v.event_packages_1129_away where otoapp_v.zz_1129_unreadable()`),
      );
      // A settled party is answered from its sale: its single read never reads the view.
      const settledOnly = [parties.settled!, parties.additional!];
      for (const id of settledOnly) expect((await single(id))?.state).toBe('sale');
      await expectBatchIsSingle(settledOnly);
      // A party still quoted reads its plan: its single read fails, and so does a batch it is in.
      await expect(single(parties.typed!)).rejects.toThrow();
      await expect(partyBillingBatchForOtoApp(ctx.db, { operatorId, eventIds: [...settledOnly, parties.typed!] })).rejects.toThrow();
    } finally {
      await ctx.db.execute(sql`drop view if exists otoapp_v.event_packages`);
      await ctx.db.execute(sql`drop function if exists otoapp_v.zz_1129_unreadable()`);
      await ctx.db.execute(sql`alter view otoapp_v.event_packages_1129_away rename to event_packages`);
    }
  });

  it('a deployment without the view is answered as readPartyPlan answers it', async () => {
    const id = parties.full!;
    await ctx.db.execute(sql`alter view otoapp_v.event_packages rename to event_packages_1129_away`);
    try {
      expect((await readPartyPlansForMoney(ctx.db, { branchId: central, eventIds: [id] })).get(id)).toEqual({ plan: null, status: 'seam_missing' });
      expect((await readPartyPlan(ctx.db, { branchId: central, eventId: id })).status).toBe('seam_missing');
    } finally {
      await ctx.db.execute(sql`alter view otoapp_v.event_packages_1129_away rename to event_packages`);
    }
  });
});
