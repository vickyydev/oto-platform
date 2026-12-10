import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  box,
  boxCommand,
  branch,
  device,
  partySlipBaseline,
  partySlipPrint,
  partySlipScheduleStart,
  prepSlipPrint,
  printJob,
  product,
  productCategory,
  station,
  stationDevice,
} from '@oto/db';
import {
  PARTY_ADULTS_NO_NOTE,
  PARTY_ADULTS_ONLY,
  PARTY_CAKE_NAMES,
  PARTY_CANCELLED,
  PARTY_CHOICE_NOT_MADE,
  PARTY_PLAN_CHANGED,
  PARTY_PLAN_LINE_QTY_MAX,
  PARTY_SLIP_COMPOSER,
  PARTY_KIDS_ONLY,
  PARTY_NO_KIDS_FOOD_TIME,
  PARTY_NOT_ON_TILL_MENU,
  PartyDetailWithSlipsAnswerSchema,
  PartySlipsPrintAnswerSchema,
  addDaysToIsoDate,
  businessDate,
  composePartySlips,
  newId,
  parseDayStart,
  partyAdultsNoteMark,
  partyCakeSlipLine,
  partyChoiceName,
  partyBarReadyBy,
  partyReadyBy,
  partySlipsTime,
  type PartyDetailWithSlipsAnswer,
  type PartyPlan,
  type PartyPlanCake,
  type PartySlipDocument,
  type PartySlipsPrintAnswer,
  type PrepSlipDocument,
} from '@oto/shared';
import { loadEnv } from '../src/env';
import { buildDefaultJobs } from '../src/services/jobs';
import { partyKitchenOfRow, partyPlanOfRow, readPartyPlan } from '../src/services/party-plan';
import { PARTY_BOOKED_AT_TILL_ACTION, PARTY_SLIPS_JOB, runPartySlipsJob } from '../src/services/party-slips';
import { PARTY_BOOKING_ACTION } from '../src/services/party-booking';
import { buildPrintDocument } from '../src/services/sale-printing';
import {
  CENTRAL_BRANCH_CODE,
  CHALONG_BRANCH_CODE,
  CHALONG_MANAGER,
  ADMIN,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-805 — A PARTY'S KITCHEN AND BAR SLIPS AT A SET TIME (birthday plan §5;
 * the owner's decision 3 of 2026-11-09: the slip time per party from the BEO,
 * 11:00 by default; food to the kitchen printer and drinks to the bar printer
 * of the station the park names; until it names one, "no printer").
 *
 * The OTO App is as real as it can be without its server: its tables are built
 * by its own migrations, the plan view is its migration 0042 exactly, and the
 * party is written into the app's own BEO tables — the package snapshot with
 * its slip time, the kitchen plan with its food time and ready offset, the
 * Floresta set menu with its pizza choice, the parent's submitted choice and
 * the bar plan — so every slip here is read through the same view staging
 * reads.
 */

let ctx: TestContext;
let central: string;
let chalong: string;
let operatorId: string;
let reception: string;
let admin: string;
let chalongManager: string;
let t1: typeof station.$inferSelect;
/** SCRUM-1200 — the park's other till, on its own box. */
let c2: typeof station.$inferSelect;
let T: string;

const appTenant = newId();
const appCentral = newId();
const appChalong = newId();
const floresta = newId();

/** The Floresta birthday set menu, as the OTO App's template holds it (SCRUM-803's seed). */
const FLORESTA_ITEMS = [
  {
    id: 'g-pizza',
    type: 'choice_group',
    label: 'Pizza',
    qty: 3,
    options: ['Margherita', 'Hawaiian', 'Pepperoni'],
    optionProductCodes: { Margherita: 'CF-24', Hawaiian: 'CF-27', Pepperoni: 'CF-31' },
  },
  { id: 'i-fries', type: 'always_included', label: 'French fries', productCode: 'CF-11', qty: 2 },
  // Not on the printed menu, so no till product: the kitchen's by name.
  { id: 'i-fruit', type: 'always_included', label: 'Fruit skewers', qty: 2 },
];

/**
 * The set menu's lines as the parent link's submit writes them into the
 * kitchen plan (the app's resolveSetMenuLines): every fixed item, and the
 * chosen pizza with the group's portions when one is chosen. SCRUM-906: the
 * view reads the choice from these lines, the BEO's one record of it (the
 * owner's decision 3), not from the submission table.
 */
function resolvedLines(chosen: string[]) {
  return [
    ...chosen.map((opt) => ({
      id: `set_g-pizza_${opt}`,
      itemName: opt,
      quantity: chosen.length === 1 ? 3 : 1,
      notes: '(Pizza)',
      included: true,
      price: 0,
      source: 'set_menu',
      groupId: 'g-pizza',
    })),
    { id: 'set_i-fries', itemName: 'French fries', quantity: 2, notes: '', included: true, price: 0, source: 'set_menu', groupId: 'i-fries' },
    { id: 'set_i-fruit', itemName: 'Fruit skewers', quantity: 2, notes: '', included: true, price: 0, source: 'set_menu', groupId: 'i-fruit' },
  ];
}

/** Bangkok wall clock on day `date` as an instant (the park is UTC+7). */
const atBangkok = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+07:00`);

interface AppParty {
  id: string;
  title: string;
  date: string;
  appBranch?: string;
  slipsTime?: string | null;
  kidsFoodTime?: string | null;
  setMenu?: boolean;
  chosen?: string[] | null;
  bar?: Array<{ itemName: string; quantity: number }>;
  withPackage?: boolean;
  status?: string;
  /** The party's start and end, "HH:MM" (13:00 to 16:00 when not given). */
  times?: [string, string];
}

/**
 * A party written into the OTO App's own tables, as the BEO writes it. A party
 * of before the BEO's new-party steps (its steps stamped done, as app migration
 * 0064 stamps every party it finds): its adults' food reads as it always has,
 * never "not chosen yet" (SCRUM-1097; that case is held in s1097-adults-food).
 */
async function appParty(p: AppParty): Promise<string> {
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, whatsapp_phone_e164,
      kid_turning_age, num_children, num_adults, location_text, status, created_at, updated_at, beo_steps_done_at)
    values (
      ${p.id}, ${appTenant}, ${p.appBranch ?? appCentral}, 'birthday', ${p.title}, ${p.date}, ${p.times?.[0] ?? '13:00'}, ${p.times?.[1] ?? '16:00'},
      16900, 3000, 'Mali', 'Nok', '+66812345678',
      6, 10, 4, 'Party room 1', ${p.status ?? 'upcoming'},
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour', now())`);
  if (p.withPackage === false) return p.id;
  await ctx.db.execute(sql`
    insert into otoapp.beo_package_snapshots (id, event_id, package_name, base_price, slips_time)
    values (${newId()}, ${p.id}, 'Floresta Birthday', 1690000, ${p.slipsTime === undefined ? '11:00' : p.slipsTime}::time)`);
  if (p.setMenu !== false) {
    await ctx.db.execute(sql`
      insert into otoapp.beo_kitchen_plans (id, event_id, set_menu_enabled, set_menu_template_id, menus, kitchen_ready_offset_minutes)
      values (${newId()}, ${p.id}, true, ${floresta},
              ${JSON.stringify({
                ...(p.kidsFoodTime === null ? {} : { kidsFoodTime: p.kidsFoodTime ?? '14:00' }),
                ...(p.chosen === null ? {} : { kids: resolvedLines(p.chosen ?? ['Margherita']) }),
              })}::jsonb, 20)`);
    if (p.chosen !== null) {
      await ctx.db.execute(sql`
        insert into otoapp.beo_set_menu_selections (id, event_id, template_id, token, is_submitted, selections)
        values (${newId()}, ${p.id}, ${floresta}, ${newId()}, true,
                ${JSON.stringify([{ groupId: 'g-pizza', chosenOptions: p.chosen ?? ['Margherita'] }])}::jsonb)`);
    }
  }
  await ctx.db.execute(sql`
    insert into otoapp.beo_bar_plans (id, event_id, items)
    values (${newId()}, ${p.id}, ${JSON.stringify(p.bar ?? [{ itemName: 'Juice pitcher', quantity: 2 }])}::jsonb)`);
  return p.id;
}

async function call<T>(
  method: 'GET' | 'POST' | 'PATCH',
  cookie: string,
  url: string,
  payload?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: T; headers: Record<string, unknown> }> {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie, ...headers },
  });
  return { status: res.statusCode, body: res.json() as T, headers: res.headers };
}

const detail = (id: string, cookie = reception, branchId = central) =>
  call<PartyDetailWithSlipsAnswer>('GET', cookie, `/parties/${id}?branchId=${branchId}`);
const printNow = (id: string, body: Record<string, unknown> = {}, cookie = reception, headers: Record<string, string> = {}) =>
  call<PartySlipsPrintAnswer>('POST', cookie, `/parties/${id}/slips/print`, { branchId: central, ...body }, headers);

/** A party's slip rows, by run, the kitchen's before the bar's (one run's rows share a clock). */
const slipsOf = async (eventId: string) =>
  (
    await ctx.db
      .select()
      .from(partySlipPrint)
      .where(eq(partySlipPrint.eventId, eventId))
      .orderBy(asc(partySlipPrint.run))
  ).sort((a, b) => a.run - b.run || (a.station === b.station ? 0 : a.station === 'kitchen' ? -1 : 1));

const nameStation = (stationId: string | null) =>
  ctx.db.update(branch).set({ partySlipsStationId: stationId }).where(eq(branch.id, central));

/**
 * SCRUM-1200 — a till's box up or down. Up is a heartbeat a day ahead of the
 * wall clock, so the box stays up however long the file runs.
 */
const setBoxUp = (boxId: string, up: boolean) =>
  ctx.db.update(box).set({ lastHeartbeatAt: up ? new Date(Date.now() + 86_400_000) : null }).where(eq(box.id, boxId));

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  chalong = await branchIdByCode(ctx.db, CHALONG_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  chalongManager = await signInAs(ctx.app, CHALONG_MANAGER.phone, CHALONG_MANAGER.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  operatorId = hkt!.operatorId;
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [till] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  t1 = till!;
  const [counter] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T2')));
  c2 = counter!;
  // SCRUM-1200 — the job sends a party's slips through a till whose box is online: Till 1's is up, Counter 2's down.
  await setBoxUp(t1.boxId!, true);
  await setBoxUp(c2.boxId!, false);

  // The till catalogue's codes the set menu names: the pizzas and the fries
  // print in the kitchen; a kids' juice at the bar.
  const kitchenCat = newId();
  const barCat = newId();
  await ctx.db.insert(productCategory).values([
    { id: kitchenCat, operatorId, code: 'ZZ-805-FOOD', name: 'Party food', taxableCategory: 'fnb', defaultPrepStation: 'kitchen' },
    { id: barCat, operatorId, code: 'ZZ-805-DRINK', name: 'Party drinks', taxableCategory: 'bar', defaultPrepStation: 'bar' },
  ]);
  const item = (code: string, name: string, categoryId: string) => ({
    id: newId(),
    operatorId,
    branchId: central,
    categoryId,
    kind: 'menu' as const,
    code,
    name,
    priceSatang: 10_000,
  });
  await ctx.db.insert(product).values([
    item('CF-24', 'Margherita', kitchenCat),
    item('CF-27', 'Hawaiian', kitchenCat),
    item('CF-31', 'Pepperoni', kitchenCat),
    item('CF-11', 'French fries', kitchenCat),
    item('CF-66-1', 'Kids juice', barCat),
  ]);

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-805')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central}),
           (${appChalong}, ${appTenant}, 'Robinson Chalong', 'Phuket', ${chalong})`);
  await ctx.db.execute(sql`
    insert into otoapp.beo_set_menu_templates (id, tenant_id, name, items)
    values (${floresta}, ${appTenant}, 'Birthday set menu Central Floresta', ${JSON.stringify(FLORESTA_ITEMS)}::jsonb)`);
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

// =============================================================================
// The slip — what goes on which slip, in which words
// =============================================================================

const plan = (over: Partial<PartyPlan> = {}): Pick<PartyPlan, 'setMenu' | 'barItems' | 'kitchen' | 'counts' | 'startTime'> => ({
  startTime: '13:00',
  counts: { kidsExpected: 10, adultsExpected: 4 },
  kitchen: { kidsFoodTime: '14:00', adultsFoodTime: null, readyOffsetMinutes: 20, slipsTime: '11:00' },
  setMenu: [
    { productCode: 'CF-24', name: 'Pizza', qty: 3, choiceGroup: 'Pizza', chosenOption: 'Margherita', note: null },
    { productCode: 'CF-11', name: 'French fries', qty: 2, choiceGroup: null, chosenOption: null, note: null },
    { productCode: null, name: 'Fruit skewers', qty: 2, choiceGroup: null, chosenOption: null, note: null },
  ],
  barItems: [{ productCode: null, name: 'Juice pitcher', qty: 2 }],
  ...over,
});
const CATALOGUE: Record<string, 'kitchen' | 'bar' | 'none'> = {
  'CF-24': 'kitchen',
  'CF-27': 'kitchen',
  'CF-31': 'kitchen',
  'CF-11': 'kitchen',
  'CF-66-1': 'bar',
  'AO-BOTTLE': 'none',
};
const compose = (p: ReturnType<typeof plan> & { cake?: PartyPlanCake | null }, location: string | null = 'Party room 1') =>
  composePartySlips({
    plan: p,
    partyName: "Mali's 6th",
    location,
    prepStationOf: (code) => CATALOGUE[code] ?? null,
    printedAt: '11:00',
  });

describe('the slip, composed from the plan', () => {
  it('the Floresta set menu: the chosen pizza, the fries and the uncoded fruit skewers to the kitchen; the juice to the bar', () => {
    const slips = compose(plan());
    expect(slips.kitchen).toEqual({
      title: 'Kitchen',
      heading: 'Birthday party',
      orderRef: "Mali's 6th",
      time: '11:00',
      details: ['Room: Party room 1', 'Children: 10'],
      readyBy: '13:40',
      // SCRUM-906: a chosen dish under its group's name; the uncoded skewers marked not on the till menu.
      lines: [
        { qty: 3, name: 'Pizza: Margherita' },
        { qty: 2, name: 'French fries' },
        { qty: 2, name: 'Fruit skewers', note: PARTY_NOT_ON_TILL_MENU },
      ],
    } satisfies PartySlipDocument);
    expect(slips.bar).toMatchObject({ title: 'Bar', heading: 'Birthday party', readyBy: '13:40', lines: [{ qty: 2, name: 'Juice pitcher' }] });
  });

  it('a set-menu line whose product prints at the bar goes on the bar slip; one printing nowhere is left off; an unknown code is the kitchen’s', () => {
    const slips = compose(
      plan({
        setMenu: [
          { productCode: 'CF-66-1', name: 'Kids juice', qty: 10, choiceGroup: null, chosenOption: null, note: null },
          { productCode: 'AO-BOTTLE', name: 'Water bottle', qty: 10, choiceGroup: null, chosenOption: null, note: null },
          { productCode: 'CF-999', name: 'Belgian waffles', qty: 2, choiceGroup: null, chosenOption: null, note: null },
        ],
        barItems: [],
      }),
    );
    expect(slips.kitchen?.lines).toEqual([{ qty: 2, name: 'Belgian waffles', note: PARTY_NOT_ON_TILL_MENU }]);
    expect(slips.bar?.lines).toEqual([{ qty: 10, name: 'Kids juice' }]);
  });

  it('an open choice prints the group’s name, marked; a split choice prints its dishes with no count; a note rides along', () => {
    const slips = compose(
      plan({
        setMenu: [
          { productCode: null, name: 'Hot dish', qty: 2, choiceGroup: 'Hot dish', chosenOption: null, note: 'Fish & Chips may be 2 Chicken Schnitzel' },
          { productCode: 'CF-24', name: 'Pizza', qty: null, choiceGroup: 'Pizza', chosenOption: 'Margherita', note: null },
          { productCode: 'CF-27', name: 'Pizza', qty: null, choiceGroup: 'Pizza', chosenOption: 'Hawaiian', note: null },
        ],
        barItems: [],
      }),
    );
    expect(slips.kitchen?.lines).toEqual([
      { qty: 2, name: 'Hot dish', note: `${PARTY_CHOICE_NOT_MADE} · Fish & Chips may be 2 Chicken Schnitzel` },
      { name: 'Pizza: Margherita' },
      { name: 'Pizza: Hawaiian' },
    ]);
    expect(slips.bar).toBeNull();
  });

  it('READY BY is the kids’ food time less the ready offset; with no kids’ food time the slip prints no time, only that the OTO App has none', () => {
    expect(partyReadyBy(plan())).toBe('13:40');
    expect(partyReadyBy(plan({ kitchen: { kidsFoodTime: '00:10', adultsFoodTime: null, readyOffsetMinutes: 20, slipsTime: null } }))).toBe(
      '23:50',
    );
    const noFood = plan({ kitchen: { kidsFoodTime: null, adultsFoodTime: '15:00', readyOffsetMinutes: 20, slipsTime: null } });
    expect(partyReadyBy(noFood)).toBeNull();
    const kitchen = compose(noFood).kitchen;
    expect(kitchen).toMatchObject({ readyByNote: PARTY_NO_KIDS_FOOD_TIME });
    expect(kitchen).not.toHaveProperty('readyBy');
    expect(partyReadyBy(plan({ kitchen: null }))).toBeNull();
    expect(compose(plan({ kitchen: null })).bar).toMatchObject({ readyByNote: PARTY_NO_KIDS_FOOD_TIME });
    // A slip with a READY BY time carries no note.
    expect(compose(plan()).kitchen).not.toHaveProperty('readyByNote');
  });

  it('the slip time is the party’s own, else 10:00 (SCRUM-1200; 11:00 until 10 December)', () => {
    expect(partySlipsTime(plan())).toBe('11:00');
    expect(partySlipsTime({ kitchen: { kidsFoodTime: null, adultsFoodTime: null, readyOffsetMinutes: 20, slipsTime: '09:30' } })).toBe('09:30');
    expect(partySlipsTime({ kitchen: null })).toBe('10:00');
  });

  it('nothing on the plan for a station prints nothing there, and a room the event has none of is left off', () => {
    const slips = compose(plan({ barItems: [], setMenu: [] }), null);
    expect(slips).toEqual({ kitchen: null, bar: null });
    expect(compose(plan({ barItems: [] }), null).kitchen?.details).toEqual(['Children: 10']);
  });

  // SCRUM-829: the BEO's adults' menu mirrors the kids' unless "Different for
  // adults" is on; then the view marks the lines, and the slip stays ONE list.
  it('the kids’ lines and the adults’ own, each marked with its own count: a dish on both lists is two lines (SCRUM-1132)', () => {
    const slips = compose(
      plan({
        setMenu: [
          // The kids' lines, as the view marks them with the adults' own menu (app migration 0068).
          { productCode: 'CF-24', name: 'Pizza', qty: 3, choiceGroup: 'Pizza', chosenOption: 'Margherita', note: null, audience: 'kids' },
          { productCode: 'CF-11', name: 'French fries', qty: 2, choiceGroup: null, chosenOption: null, note: null, audience: 'kids' },
          { productCode: null, name: 'Fruit skewers', qty: 2, choiceGroup: null, chosenOption: null, note: null, audience: 'kids' },
          { productCode: 'CF-66-1', name: 'Kids juice', qty: 10, choiceGroup: null, chosenOption: null, note: null, audience: 'kids' },
          // The adults' own: the fries as the kids have them, the skewers in another count, the juice with a
          // note, pasta of their own (no code).
          { productCode: 'CF-11', name: 'French fries', qty: 2, choiceGroup: null, chosenOption: null, note: null, audience: 'adults' },
          { productCode: null, name: 'fruit skewers', qty: 4, choiceGroup: null, chosenOption: null, note: null, audience: 'adults' },
          { productCode: 'CF-66-1', name: 'Kids juice', qty: 10, choiceGroup: null, chosenOption: null, note: 'no ice', audience: 'adults' },
          { productCode: null, name: 'Pasta', qty: 4, choiceGroup: null, chosenOption: null, note: 'al dente', audience: 'adults' },
        ],
        barItems: [],
      }),
    );
    expect(slips.kitchen?.lines).toEqual([
      { qty: 3, name: 'Pizza: Margherita', note: PARTY_KIDS_ONLY },
      { qty: 2, name: 'French fries', note: PARTY_KIDS_ONLY },
      { qty: 2, name: 'Fruit skewers', note: `${PARTY_KIDS_ONLY} · ${PARTY_NOT_ON_TILL_MENU}` },
      { qty: 2, name: 'French fries', note: PARTY_ADULTS_ONLY },
      { qty: 4, name: 'fruit skewers', note: `${PARTY_ADULTS_ONLY} · ${PARTY_NOT_ON_TILL_MENU}` },
      { qty: 4, name: 'Pasta', note: `${PARTY_ADULTS_ONLY} · al dente · ${PARTY_NOT_ON_TILL_MENU}` },
    ]);
    expect(slips.bar?.lines).toEqual([
      { qty: 10, name: 'Kids juice', note: PARTY_KIDS_ONLY },
      { qty: 10, name: 'Kids juice', note: `${PARTY_ADULTS_ONLY} · no ice` },
    ]);
    expect(JSON.stringify(slips)).not.toMatch(/kids \d+ · adults \d+|adults: /);
    expect(PARTY_KIDS_ONLY).toBe('kids only');
    expect(PARTY_ADULTS_ONLY).toBe('adults only');
  });

  it('a plan from a view before app migration 0068: the adults’ note on the one line it kept is beside it, a cleared note said; an adults’ line of a dish on the slip is its own line', () => {
    const slips = compose(
      plan({
        setMenu: [
          // A view before 0068 carried the adults' note on the kids' line (one dish, charged once).
          { productCode: 'CF-66-1', name: 'Kids juice', qty: 10, choiceGroup: null, chosenOption: null, note: null, adultsNote: 'no ice' },
          { productCode: 'CF-24', name: 'Pizza', qty: 3, choiceGroup: 'Pizza', chosenOption: 'Margherita', note: 'no cheese', adultsNote: '' },
          // An uncoded kids' line the adults get in another count: the view emitted both.
          { productCode: null, name: 'Fruit skewers', qty: 2, choiceGroup: null, chosenOption: null, note: null },
          { productCode: null, name: 'Fruit skewers', qty: 4, choiceGroup: null, chosenOption: null, note: null, audience: 'adults' },
        ],
        barItems: [],
      }),
    );
    expect(slips.kitchen?.lines).toEqual([
      { qty: 3, name: 'Pizza: Margherita', note: `no cheese · ${PARTY_ADULTS_NO_NOTE}` },
      // SCRUM-1132: two lines, each its own count, never "kids 2 · adults 4".
      { qty: 2, name: 'Fruit skewers', note: PARTY_NOT_ON_TILL_MENU },
      { qty: 4, name: 'Fruit skewers', note: `${PARTY_ADULTS_ONLY} · ${PARTY_NOT_ON_TILL_MENU}` },
    ]);
    expect(slips.bar?.lines).toEqual([{ qty: 10, name: 'Kids juice', note: 'adults: no ice' }]);
    expect(partyAdultsNoteMark(' no ice ')).toBe('adults: no ice');
    expect(partyAdultsNoteMark('')).toBe(PARTY_ADULTS_NO_NOTE);
    expect(PARTY_ADULTS_NO_NOTE).toBe('adults: no note');
  });

  it('an adults’ line is its own line on its own station, never folded into a kids’ line, a split choice with no count among them', () => {
    const slips = compose(
      plan({
        setMenu: [
          { productCode: 'CF-24', name: 'Pizza', qty: null, choiceGroup: 'Pizza', chosenOption: 'Margherita', note: null },
          { productCode: 'CF-27', name: 'Pizza', qty: null, choiceGroup: 'Pizza', chosenOption: 'Hawaiian', note: null },
          { productCode: null, name: 'Margherita', qty: 2, choiceGroup: null, chosenOption: null, note: null, audience: 'adults' },
          // A bar drink of the adults' own: on the bar slip, marked.
          { productCode: 'CF-66-1', name: 'Kids juice', qty: 2, choiceGroup: null, chosenOption: null, note: null, audience: 'adults' },
        ],
        barItems: [],
      }),
    );
    expect(slips.kitchen?.lines).toEqual([
      { name: 'Pizza: Margherita' },
      { name: 'Pizza: Hawaiian' },
      { qty: 2, name: 'Margherita', note: `${PARTY_ADULTS_ONLY} · ${PARTY_NOT_ON_TILL_MENU}` },
    ]);
    expect(slips.bar?.lines).toEqual([{ qty: 2, name: 'Kids juice', note: PARTY_ADULTS_ONLY }]);
    // A plan from before the switch carries no audience and prints as it always did (SCRUM-906's names and marks aside).
    expect(compose(plan()).kitchen?.lines).toEqual([
      { qty: 3, name: 'Pizza: Margherita' },
      { qty: 2, name: 'French fries' },
      { qty: 2, name: 'Fruit skewers', note: PARTY_NOT_ON_TILL_MENU },
    ]);
  });
});

// =============================================================================
// The job at the slip time, through the OTO App's own view
// =============================================================================

describe('job:parties.slips — at the slip time, once', () => {
  it('is registered with the job runner', () => {
    const env = loadEnv({ NODE_ENV: 'test', DATABASE_URL: 'postgres://oto:oto@localhost:1/unused' });
    const jobs = buildDefaultJobs({ db: ctx.db, env, log: ctx.app.log, channels: [] });
    const job = jobs.find((j) => j.name === PARTY_SLIPS_JOB);
    expect(job?.intervalSeconds).toBe(60);
  });

  it('SCRUM-1200: no station named and no till online: the slips wait, nothing is recorded, the party page says so; the next tick with a till online prints them through it', async () => {
    await nameStation(null);
    await setBoxUp(t1.boxId!, false);
    try {
      // A slip time already passed on the wall clock, so the page's own read says the slips wait.
      const id = await appParty({ id: newId(), title: "Mali's 6th", date: T, slipsTime: '00:01' });
      const waited = await runPartySlipsJob(ctx.db, atBangkok(T, '11:01'));
      expect(waited.waiting).toBeGreaterThanOrEqual(1);
      expect(waited.failed).toBe(0);
      expect(await slipsOf(id)).toEqual([]);
      const page = await detail(id);
      expect(page.status, JSON.stringify(page.body)).toBe(200);
      expect(PartyDetailWithSlipsAnswerSchema.safeParse(page.body).success).toBe(true);
      expect(page.body.slips).toMatchObject({
        partyDate: T,
        slipsTime: '00:01',
        station: null,
        waitingForTill: true,
        latest: { kitchen: null, bar: null },
      });

      // A till comes online: the next tick prints them through it, once. Till 1 has a
      // kitchen printer and, until the park gives it one below, no bar printer.
      await setBoxUp(t1.boxId!, true);
      await runPartySlipsJob(ctx.db, atBangkok(T, '11:02'));
      const rows = await slipsOf(id);
      expect(rows.map((r) => [r.station, r.run, r.trigger, r.status])).toEqual([
        ['kitchen', 1, 'schedule', 'printed'],
        ['bar', 1, 'schedule', 'no_printer'],
      ]);
      // What it printed is kept, as composed through the view.
      expect((rows[0]!.document as PartySlipDocument).lines).toEqual([
        { qty: 3, name: 'Pizza: Margherita' },
        { qty: 2, name: 'French fries' },
        { qty: 2, name: 'Fruit skewers', note: PARTY_NOT_ON_TILL_MENU },
      ]);
      expect((rows[1]!.document as PartySlipDocument).lines).toEqual([{ qty: 2, name: 'Juice pitcher', note: PARTY_NOT_ON_TILL_MENU }]);
      const [job] = await ctx.db.select().from(printJob).where(eq(printJob.id, rows[0]!.printJobId!));
      expect(job?.stationId).toBe(t1.id);
      const after = await detail(id);
      expect(after.body.slips).toMatchObject({
        waitingForTill: false,
        latest: { kitchen: { status: 'printed', tillName: t1.name }, bar: { status: 'no_printer', tillName: t1.name } },
      });
      expect((await runPartySlipsJob(ctx.db, atBangkok(T, '11:03'))).alreadyPrinted).toBeGreaterThanOrEqual(1);
      expect(await slipsOf(id)).toHaveLength(2);
    } finally {
      await setBoxUp(t1.boxId!, true);
    }
  });

  it('the named station prints the kitchen slip on its kitchen printer and the bar slip on its bar printer, with the party heading and READY BY', async () => {
    // Reception Till 1 carries the Kitchen Printer; the park gives it a bar role too.
    const [receipt] = await ctx.db
      .select({ deviceId: stationDevice.deviceId })
      .from(stationDevice)
      .where(and(eq(stationDevice.stationId, t1.id), eq(stationDevice.role, 'receipt')));
    await ctx.db.insert(stationDevice).values({ id: newId(), stationId: t1.id, role: 'bar', deviceId: receipt!.deviceId });
    await nameStation(t1.id);

    const id = await appParty({ id: newId(), title: "Ton's 5th", date: T });
    const summary = await runPartySlipsJob(ctx.db, atBangkok(T, '11:00'));
    expect(summary.failed).toBe(0);
    const rows = await slipsOf(id);
    expect(rows.map((r) => [r.station, r.status])).toEqual([
      ['kitchen', 'printed'],
      ['bar', 'printed'],
    ]);
    const jobs = await ctx.db
      .select({ job: printJob, deviceKind: device.kind })
      .from(printJob)
      .innerJoin(device, eq(device.id, printJob.deviceId))
      .where(inArray(printJob.id, rows.map((r) => r.printJobId!)));
    const kitchen = jobs.find((j) => j.job.id === rows[0]!.printJobId)!;
    const bar = jobs.find((j) => j.job.id === rows[1]!.printJobId)!;
    expect(kitchen.job).toMatchObject({ kind: 'kitchen_ticket', role: 'kitchen', status: 'queued', stationId: t1.id, subjectType: 'party_slip', subjectId: rows[0]!.id });
    expect(kitchen.deviceKind).toBe('kitchen_printer');
    expect(bar.job).toMatchObject({ kind: 'bar_ticket', role: 'bar', status: 'queued', subjectType: 'party_slip', subjectId: rows[1]!.id });
    // The box is told to print each, as a sale's prep ticket is.
    const commands = await ctx.db.select().from(boxCommand).where(eq(boxCommand.boxId, t1.boxId!));
    for (const r of rows) {
      expect(commands.some((c) => (c.payload as { printJobId?: string }).printJobId === r.printJobId)).toBe(true);
    }
    // What the box is handed for the kitchen job: the slip the record keeps.
    const doc = await buildPrintDocument(ctx.db, { boxId: t1.boxId!, operatorId }, rows[0]!.printJobId!);
    expect(doc.job).toEqual({
      kind: 'kitchen_ticket',
      data: {
        title: 'Kitchen',
        heading: 'Birthday party',
        orderRef: "Ton's 5th",
        time: '11:00',
        details: ['Room: Party room 1', 'Children: 10'],
        readyBy: '13:40',
        lines: [
          { qty: 3, name: 'Pizza: Margherita' },
          { qty: 2, name: 'French fries' },
          { qty: 2, name: 'Fruit skewers', note: PARTY_NOT_ON_TILL_MENU },
        ],
      },
    });
    const barDoc = await buildPrintDocument(ctx.db, { boxId: t1.boxId!, operatorId }, rows[1]!.printJobId!);
    expect(barDoc.job).toMatchObject({ kind: 'bar_ticket', data: { title: 'Bar', lines: [{ qty: 2, name: 'Juice pitcher' }] } });

    const page = await detail(id);
    expect(page.body.slips).toMatchObject({
      station: { id: t1.id, name: t1.name },
      latest: { kitchen: { status: 'printed', at: '11:00', jobStatus: 'queued' }, bar: { status: 'printed', at: '11:00' } },
    });
    const [audited] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'party.slips_print'), eq(auditLog.entityId, id)));
    expect(audited?.after).toMatchObject({ run: 1, trigger: 'schedule', partyDate: T, stationId: t1.id });
  });

  it('SCRUM-829, SCRUM-1132: a party whose adults’ menu differs prints the kids’ lines and the adults’ own, each its own count, read through the app’s view (0068)', async () => {
    const id = await appParty({ id: newId(), title: "Fah's 7th", date: T });
    // The BEO as the editor saves it with "Different for adults" on: the kids' list holds the
    // set menu's resolved lines, the team's own skewers and a coded juice; the adults' list is
    // its copy with the pizza dropped, the skewers in another count and pasta of their own.
    const kids = [
      { id: 'set_pizza', itemName: 'Margherita', quantity: 3, notes: '(Pizza)', included: true, price: 0, source: 'set_menu', groupId: 'g-pizza' },
      { id: 'set_fries', itemName: 'French fries', quantity: 2, notes: '', included: true, price: 0, source: 'set_menu', groupId: 'i-fries' },
      { id: 'k1', itemName: 'Fruit skewers', quantity: 2, notes: '', included: true, price: 0, source: 'additional' },
      { id: 'k2', itemName: 'Kids juice', quantity: 10, notes: '', included: true, price: 0, source: 'additional', productCode: 'CF-66-1' },
    ];
    const adults = [
      { id: 'a1', itemName: 'French fries', quantity: 2, notes: '', included: true, price: 0, source: 'set_menu', groupId: 'i-fries' },
      { id: 'a2', itemName: 'Fruit skewers', quantity: 4, notes: '', included: true, price: 0, source: 'additional' },
      { id: 'a3', itemName: 'Kids juice', quantity: 10, notes: '', included: true, price: 0, source: 'additional', productCode: 'CF-66-1' },
      { id: 'a4', itemName: 'Pasta', quantity: 4, notes: '', included: false, price: 0, source: 'additional' },
    ];
    await ctx.db.execute(sql`
      update otoapp.beo_kitchen_plans
      set menus = ${JSON.stringify({ kidsFoodTime: '14:00', kids, adults, adultsDiffer: true })}::jsonb
      where event_id = ${id}`);
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:01'));
    const rows = await slipsOf(id);
    expect((rows[0]!.document as PartySlipDocument).lines).toEqual([
      // The set menu's own lines, the kids': the pizza and the fries.
      { qty: 3, name: 'Pizza: Margherita', note: PARTY_KIDS_ONLY },
      { qty: 2, name: 'French fries', note: PARTY_KIDS_ONLY },
      // SCRUM-906: the template's skewers, which no BEO line answers here, and the team's own
      // skewers, typed into the kids' list, are two lines, as the BEO shows them.
      { qty: 2, name: 'Fruit skewers', note: PARTY_NOT_ON_TILL_MENU },
      { qty: 2, name: 'Fruit skewers', note: `${PARTY_KIDS_ONLY} · ${PARTY_NOT_ON_TILL_MENU}` },
      // SCRUM-1132: the adults' own lines, each its own count: the fries (their set line, the set
      // menu's code), the skewers in another count, the pasta.
      { qty: 2, name: 'French fries', note: PARTY_ADULTS_ONLY },
      { qty: 4, name: 'Fruit skewers', note: `${PARTY_ADULTS_ONLY} · ${PARTY_NOT_ON_TILL_MENU}` },
      { qty: 4, name: 'Pasta', note: `${PARTY_ADULTS_ONLY} · ${PARTY_NOT_ON_TILL_MENU}` },
    ]);
    // The coded juice on both lists reaches the bar twice, the kids' 10 and the adults' 10 (as the till charges both).
    expect((rows[1]!.document as PartySlipDocument).lines).toEqual([
      { qty: 10, name: 'Kids juice', note: PARTY_KIDS_ONLY },
      { qty: 10, name: 'Kids juice', note: PARTY_ADULTS_ONLY },
      { qty: 2, name: 'Juice pitcher', note: PARTY_NOT_ON_TILL_MENU },
    ]);
  });

  it('SCRUM-1132: a coded dish on both lists is two slip lines and two charges, each its own note; an uncoded dish in another count is two lines, through the view (0068)', async () => {
    const id = await appParty({ id: newId(), title: "Ploy's 5th", date: T, setMenu: false, bar: [] });
    // No set menu: the kids' list holds a coded juice and the team's own skewers; the adults'
    // own list copies the juice with a note and takes the skewers in another count.
    const kids = [
      { id: 'k1', itemName: 'Kids juice', quantity: 10, notes: '', included: true, price: 0, productCode: 'CF-66-1' },
      { id: 'k2', itemName: 'Fruit skewers', quantity: 2, notes: 'no melon', included: true, price: 0 },
    ];
    const adults = [
      { id: 'a1', itemName: 'Kids juice', quantity: 10, notes: 'no ice', included: true, price: 0, productCode: 'CF-66-1' },
      { id: 'a2', itemName: 'Fruit skewers', quantity: 4, notes: 'no melon', included: true, price: 0 },
    ];
    await ctx.db.execute(sql`
      insert into otoapp.beo_kitchen_plans (id, event_id, set_menu_enabled, menus, kitchen_ready_offset_minutes)
      values (${newId()}, ${id}, false, ${JSON.stringify({ kidsFoodTime: '14:00', kids, adults, adultsDiffer: true })}::jsonb, 20)`);
    // What the till charges is the plan's coded lines: the kids' juice and the adults', 10 each.
    const shown = await detail(id);
    expect(shown.status).toBe(200);
    const codes = new Map<string, number>();
    for (const m of shown.body.plan?.setMenu ?? []) if (m.productCode) codes.set(m.productCode, (codes.get(m.productCode) ?? 0) + (m.qty ?? 1));
    expect([...codes]).toEqual([['CF-66-1', 20]]);
    expect(shown.body.plan?.setMenu.map((m) => [m.name, m.qty, m.audience ?? null, m.note, m.adultsNote ?? null])).toEqual([
      ['Kids juice', 10, 'kids', null, null],
      ['Fruit skewers', 2, 'kids', 'no melon', null],
      ['Kids juice', 10, 'adults', 'no ice', null],
      ['Fruit skewers', 4, 'adults', 'no melon', null],
    ]);
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:01'));
    const rows = await slipsOf(id);
    expect((rows[0]!.document as PartySlipDocument).lines).toEqual([
      { qty: 2, name: 'Fruit skewers', note: `no melon · ${PARTY_KIDS_ONLY} · ${PARTY_NOT_ON_TILL_MENU}` },
      { qty: 4, name: 'Fruit skewers', note: `${PARTY_ADULTS_ONLY} · no melon · ${PARTY_NOT_ON_TILL_MENU}` },
    ]);
    expect((rows[1]!.document as PartySlipDocument).lines).toEqual([
      { qty: 10, name: 'Kids juice', note: PARTY_KIDS_ONLY },
      { qty: 10, name: 'Kids juice', note: `${PARTY_ADULTS_ONLY} · no ice` },
    ]);
  });

  it('prints once and not twice: a second tick, and two ticks at once, make no second run', async () => {
    const id = await appParty({ id: newId(), title: "Pim's 4th", date: T });
    await Promise.all([
      runPartySlipsJob(ctx.db, atBangkok(T, '11:02')),
      runPartySlipsJob(ctx.db, atBangkok(T, '11:02')),
    ]);
    const again = await runPartySlipsJob(ctx.db, atBangkok(T, '11:03'));
    expect(again.runs).toBe(0);
    expect(again.alreadyPrinted).toBeGreaterThanOrEqual(1);
    const rows = await slipsOf(id);
    expect(rows.map((r) => [r.station, r.run])).toEqual([
      ['kitchen', 1],
      ['bar', 1],
    ]);
  });

  it('waits for the party’s own slip time, and leaves a party of another day alone', async () => {
    const late = await appParty({ id: newId(), title: 'Late slips', date: T, slipsTime: '12:30' });
    const tomorrow = await appParty({ id: newId(), title: 'Tomorrow', date: addDaysToIsoDate(T, 1) });
    await runPartySlipsJob(ctx.db, atBangkok(T, '12:29'));
    expect(await slipsOf(late)).toEqual([]);
    expect(await slipsOf(tomorrow)).toEqual([]);
    await runPartySlipsJob(ctx.db, atBangkok(T, '12:30'));
    expect((await slipsOf(late)).map((r) => r.status)).toEqual(['printed', 'printed']);
    expect(await slipsOf(tomorrow)).toEqual([]);
  });

  it('a party at another park waits for that park’s own till — none online there — never this one’s', async () => {
    const away = await appParty({ id: newId(), title: 'Chalong party', date: T, appBranch: appChalong });
    const summary = await runPartySlipsJob(ctx.db, atBangkok(T, '11:05'));
    expect(summary.waiting).toBeGreaterThanOrEqual(1);
    expect(await slipsOf(away)).toEqual([]);
    // And it is not one of this park's parties.
    expect((await detail(away)).status).toBe(404);
    expect((await printNow(away)).status).toBe(404);
  });

  it('a cancelled party prints nothing at its slip time', async () => {
    const id = await appParty({ id: newId(), title: 'Called off', date: T, status: 'cancelled' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:06'));
    expect(await slipsOf(id)).toEqual([]);
  });

  it('a plan with nothing for the bar records "nothing to print" there', async () => {
    const id = await appParty({ id: newId(), title: 'No drinks', date: T, bar: [] });
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:07'));
    expect((await slipsOf(id)).map((r) => [r.station, r.status, r.document === null])).toEqual([
      ['kitchen', 'printed', false],
      ['bar', 'nothing_to_print', true],
    ]);
  });
});

// =============================================================================
// "Print party slips now"
// =============================================================================

describe('POST /parties/:id/slips/print — Print party slips now', () => {
  it('a reprint is a new run beside the first, each slip a copy of the one it reprints', async () => {
    const id = await appParty({ id: newId(), title: 'Reprinted', date: T });
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:08'));
    const first = await slipsOf(id);

    const actionId = newId();
    const res = await printNow(id, { actionId });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(PartySlipsPrintAnswerSchema.safeParse(res.body).success).toBe(true);
    expect(res.body.replayed).toBe(false);
    expect(res.body.printed.map((r) => [r.station, r.run, r.trigger, r.status])).toEqual([
      ['kitchen', 2, 'reprint', 'printed'],
      ['bar', 2, 'reprint', 'printed'],
    ]);
    expect(res.body.slips.latest.kitchen?.run).toBe(2);
    expect(res.body.slips.records.map((r) => r.run)).toEqual([2, 2, 1, 1]);
    expect(res.body.printed[0]!.requestedByName).not.toBeNull();

    const rows = await slipsOf(id);
    expect(rows).toHaveLength(4);
    expect(rows.slice(0, 2)).toEqual(first);
    const copies = await ctx.db
      .select()
      .from(printJob)
      .where(inArray(printJob.id, rows.slice(2).map((r) => r.printJobId!)));
    expect(copies).toHaveLength(2);
    for (const copy of copies) {
      const station = copy.kind === 'kitchen_ticket' ? 'kitchen' : 'bar';
      expect(copy.reprintOf).toBe(first.find((r) => r.station === station)!.printJobId);
      expect(copy.reprintReason).toBe('Print party slips now');
    }

    // The same press again answers the run it made, and prints nothing.
    const again = await printNow(id, { actionId });
    expect(again.status).toBe(200);
    expect(again.headers['x-oto-replay']).toBe('true');
    expect(again.body.printed.map((r) => r.id)).toEqual(res.body.printed.map((r) => r.id));
    expect(await slipsOf(id)).toHaveLength(4);
  });

  it('honours an Idempotency-Key: the same key answers the same run', async () => {
    const id = await appParty({ id: newId(), title: 'Keyed', date: T });
    const key = `party-slips:${newId()}`;
    const one = await printNow(id, {}, reception, { 'idempotency-key': key });
    const two = await printNow(id, {}, reception, { 'idempotency-key': key });
    expect(one.status, JSON.stringify(one.body)).toBe(200);
    expect(two.status).toBe(200);
    expect(two.body).toEqual(one.body);
    expect((await slipsOf(id)).map((r) => r.run)).toEqual([1, 1]);
  });

  it('prints before the slip time when pressed, and the job still prints at the slip time', async () => {
    // Pressed before the slip time with no station named (SCRUM-1200: from no
    // till, through the till online). At the slip time the job's own run
    // reaches the kitchen and the bar — a press never stands in for it.
    await nameStation(null);
    const id = await appParty({ id: newId(), title: 'Early', date: T, slipsTime: '15:00' });
    try {
      const early = await printNow(id);
      expect(early.status).toBe(200);
      expect(early.body.printed.map((r) => [r.status, r.tillName])).toEqual([
        ['printed', t1.name],
        ['printed', t1.name],
      ]);
    } finally {
      await nameStation(t1.id);
    }
    await runPartySlipsJob(ctx.db, atBangkok(T, '15:01'));
    expect((await slipsOf(id)).map((r) => [r.run, r.trigger, r.status])).toEqual([
      [1, 'reprint', 'printed'],
      [1, 'reprint', 'printed'],
      [2, 'schedule', 'printed'],
      [2, 'schedule', 'printed'],
    ]);
    // And once is once: the next tick leaves the day alone.
    const again = await runPartySlipsJob(ctx.db, atBangkok(T, '15:02'));
    expect(again.runs).toBe(0);
    expect(await slipsOf(id)).toHaveLength(4);
  });

  it('SCRUM-1200: from no till, with no till online and none named, the first till lowest-named takes it — Counter 2: no kitchen printer there, its bar printer queued for when its box is back', async () => {
    await nameStation(null);
    await setBoxUp(t1.boxId!, false);
    try {
      const id = await appParty({ id: newId(), title: 'Unnamed', date: T });
      const res = await printNow(id);
      expect(res.body.printed.map((r) => [r.status, r.printJobId === null, r.tillName])).toEqual([
        ['no_printer', true, c2.name],
        ['printed', false, c2.name],
      ]);
      expect(res.body.slips.station).toBeNull();
    } finally {
      await nameStation(t1.id);
      await setBoxUp(t1.boxId!, true);
    }
  });

  it('a party the OTO App has no package for has no slips: 409, and the page shows none', async () => {
    const id = await appParty({ id: newId(), title: 'No package', date: T, withPackage: false });
    const res = await printNow(id);
    expect(res.status).toBe(409);
    expect((res.body as unknown as { error: { code: string } }).error.code).toBe('PARTY_NO_PLAN');
    expect((await detail(id)).body.slips).toBeNull();
  });

  it('is the party’s own act: refused at a park the account does not hold', async () => {
    const id = await appParty({ id: newId(), title: 'Guarded', date: T });
    expect((await printNow(id, {}, chalongManager)).status).toBe(403);
    expect(await slipsOf(id)).toEqual([]);
  });
});

// =============================================================================
// The branch setting
// =============================================================================

describe('the branch names the station whose printers take its party slips', () => {
  it('GET /branches says which; PATCH names one of the park’s stations, refuses another park’s, and clears', async () => {
    const list = await call<{ branches: Array<{ id: string; partySlipsStationId: string | null }> }>('GET', admin, '/branches');
    expect(list.body.branches.find((b) => b.id === central)?.partySlipsStationId).toBe(t1.id);

    const [away] = await ctx.db.select().from(station).where(eq(station.branchId, chalong)).limit(1);
    const refused = await call<{ error: { code: string } }>('PATCH', admin, `/branches/${central}`, { partySlipsStationId: away!.id });
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe('STATION_NOT_AT_BRANCH');

    const cleared = await call('PATCH', admin, `/branches/${central}`, { partySlipsStationId: null });
    expect(cleared.status).toBe(200);
    const [after] = await ctx.db.select().from(branch).where(eq(branch.id, central));
    expect(after?.partySlipsStationId).toBeNull();

    const named = await call('PATCH', admin, `/branches/${central}`, { partySlipsStationId: t1.id });
    expect(named.status).toBe(200);
    const [again] = await ctx.db.select().from(branch).where(eq(branch.id, central));
    expect(again?.partySlipsStationId).toBe(t1.id);
  });
});

// =============================================================================
// SCRUM-861 — a plan changed after the slips printed
// =============================================================================

describe("SCRUM-951 — the bar slip says the bar plan's own service time", () => {
  it("the bar slip says the bar's time when the BEO gives one; the kitchen slip keeps its READY BY; with none, the kitchen's as before", () => {
    const withBar = plan({ kitchen: { kidsFoodTime: '14:00', adultsFoodTime: null, readyOffsetMinutes: 20, slipsTime: null, barServiceTime: '19:15' } });
    expect(partyBarReadyBy(withBar)).toBe('19:15');
    expect(partyReadyBy(withBar)).toBe('13:40');
    const slips = compose(withBar);
    expect(slips.kitchen).toMatchObject({ readyBy: '13:40' });
    expect(slips.bar).toMatchObject({ title: 'Bar', readyBy: '19:15' });
    expect(slips.bar).not.toHaveProperty('readyByNote');
    // No bar time: the kitchen's READY BY on the bar slip, as before.
    expect(partyBarReadyBy(plan())).toBe('13:40');
    expect(compose(plan()).bar).toMatchObject({ readyBy: '13:40' });
    // A bar time and no kids' food time: the bar its own time, the kitchen the note.
    const noFood = plan({ kitchen: { kidsFoodTime: null, adultsFoodTime: null, readyOffsetMinutes: 20, slipsTime: null, barServiceTime: '18:00' } });
    expect(compose(noFood).bar).toMatchObject({ readyBy: '18:00' });
    expect(compose(noFood).kitchen).toMatchObject({ readyByNote: PARTY_NO_KIDS_FOOD_TIME });
    // A bar time that is no clock time is none.
    expect(partyBarReadyBy(plan({ kitchen: { kidsFoodTime: '14:00', adultsFoodTime: null, readyOffsetMinutes: 20, slipsTime: null, barServiceTime: 'soon' } }))).toBe('13:40');
  });
});

describe('SCRUM-861 — a plan changed after the slips printed sends VOID and UPDATED slips, once per change', () => {
  const ORDER = { kitchen: 0, bar: 2 } as const;
  /** A party's change slips, run by run, the kitchen's before the bar's, void before updated. */
  const changesOf = async (eventId: string) =>
    (await ctx.db.select().from(prepSlipPrint).where(eq(prepSlipPrint.eventId, eventId))).sort(
      (a, b) =>
        a.run! - b.run! || ORDER[a.station] + (a.variant === 'void' ? 0 : 1) - (ORDER[b.station] + (b.variant === 'void' ? 0 : 1)),
    );
  const shape = (rows: (typeof prepSlipPrint.$inferSelect)[]) => rows.map((r) => [r.run, r.station, r.variant, r.status]);
  const docOf = (row: typeof prepSlipPrint.$inferSelect) => row.document as PrepSlipDocument;
  /**
   * The BEO changes the pizza: staff edit the set menu's resolved line (SCRUM-906: the
   * kitchen plan's lines are the one record of a choice, the owner's decision 3); the
   * parent's submission is kept in step, as it would read had the parent chosen so.
   */
  const choose = async (id: string, options: string[]) => {
    await ctx.db.execute(sql`
      update otoapp.beo_set_menu_selections
         set selections = ${JSON.stringify([{ groupId: 'g-pizza', chosenOptions: options }])}::jsonb
       where event_id = ${id}`);
    await ctx.db.execute(sql`
      update otoapp.beo_kitchen_plans
         set menus = jsonb_set(menus, '{kids}', ${JSON.stringify(resolvedLines(options))}::jsonb)
       where event_id = ${id}`);
  };
  const setBar = (id: string, items: Array<{ itemName: string; quantity: number }>) =>
    ctx.db.execute(sql`update otoapp.beo_bar_plans set items = ${JSON.stringify(items)}::jsonb where event_id = ${id}`);

  it('a dish taken off: the kitchen gets a VOID slip of it and an UPDATED slip of the rest; the bar hears nothing; the next tick writes nothing', async () => {
    await nameStation(t1.id);
    const id = await appParty({ id: newId(), title: "Nam's 8th", date: T });
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:10'));
    expect((await slipsOf(id)).map((r) => r.status)).toEqual(['printed', 'printed']);
    expect(await changesOf(id)).toEqual([]);

    // The BEO changes the pizza: Margherita out, Hawaiian in.
    await choose(id, ['Hawaiian']);
    const summary = await runPartySlipsJob(ctx.db, atBangkok(T, '11:11'));
    expect(summary.failed).toBe(0);
    expect(summary.changes).toBeGreaterThanOrEqual(1);
    const rows = await changesOf(id);
    expect(shape(rows)).toEqual([
      [1, 'kitchen', 'void', 'printed'],
      [1, 'kitchen', 'updated', 'printed'],
    ]);
    expect(rows.every((r) => r.source === 'party' && r.partyDate === T && r.planFingerprint && r.printedAt)).toBe(true);
    expect(docOf(rows[0]!)).toEqual({
      title: 'VOID — Kitchen',
      variant: 'void',
      heading: 'Birthday party',
      orderRef: "Nam's 8th",
      time: '11:11',
      details: [PARTY_PLAN_CHANGED],
      lines: [{ qty: 3, name: 'Pizza: Margherita' }],
    });
    expect(docOf(rows[1]!)).toEqual({
      title: 'UPDATED — Kitchen',
      variant: 'updated',
      heading: 'Birthday party',
      orderRef: "Nam's 8th",
      time: '11:11',
      details: [PARTY_PLAN_CHANGED, 'Room: Party room 1', 'Children: 10'],
      readyBy: '13:40',
      lines: [
        { qty: 3, name: 'Pizza: Hawaiian' },
        { qty: 2, name: 'French fries' },
        { qty: 2, name: 'Fruit skewers', note: PARTY_NOT_ON_TILL_MENU },
      ],
    });
    // Queued to the kitchen printer of the named station, as the party's own slip was.
    const jobs = await ctx.db.select().from(printJob).where(inArray(printJob.id, rows.map((r) => r.printJobId!)));
    expect(jobs.map((j) => [j.kind, j.role, j.status, j.stationId, j.subjectType])).toEqual([
      ['kitchen_ticket', 'kitchen', 'queued', t1.id, 'prep_slip'],
      ['kitchen_ticket', 'kitchen', 'queued', t1.id, 'prep_slip'],
    ]);
    const doc = await buildPrintDocument(ctx.db, { boxId: t1.boxId!, operatorId }, rows[0]!.printJobId!);
    expect(doc.job).toEqual({ kind: 'kitchen_ticket', data: docOf(rows[0]!) });
    const [audited] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'party.slips_change'), eq(auditLog.entityId, id)));
    expect(audited?.after).toMatchObject({ partyDate: T, run: 1, cancelled: false, stationId: t1.id, slips: [{ station: 'kitchen', variant: 'void' }, { station: 'kitchen', variant: 'updated' }] });

    // Nothing changed since: the next tick, and two at once, write nothing.
    await Promise.all([runPartySlipsJob(ctx.db, atBangkok(T, '11:12')), runPartySlipsJob(ctx.db, atBangkok(T, '11:12'))]);
    expect(await changesOf(id)).toHaveLength(2);
  });

  it("SCRUM-951: a change of the bar's service time alone sends the bar an UPDATED slip saying it, and the kitchen nothing", async () => {
    await nameStation(t1.id);
    const id = await appParty({ id: newId(), title: "Ploy's 7th", date: T });
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:10'));
    expect((await slipsOf(id)).map((r) => r.status)).toEqual(['printed', 'printed']);
    expect(((await slipsOf(id))[1]!.document as PartySlipDocument).readyBy).toBe('13:40');
    await ctx.db.execute(sql`update otoapp.beo_bar_plans set service_time = '19:15' where event_id = ${id}`);
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:11'));
    const rows = await changesOf(id);
    expect(shape(rows)).toEqual([[1, 'bar', 'updated', 'printed']]);
    expect(docOf(rows[0]!)).toMatchObject({ title: 'UPDATED — Bar', readyBy: '19:15', lines: [{ qty: 2, name: 'Juice pitcher' }] });
    // Nothing more on the next tick.
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:12'));
    expect(await changesOf(id)).toHaveLength(1);
  });

  it('a count cut: the bar gets a VOID slip of the difference and an UPDATED slip with the new count; a drink added or counted up is an UPDATED slip alone', async () => {
    const id = await appParty({ id: newId(), title: "Dao's 3rd", date: T, bar: [{ itemName: 'Juice pitcher', quantity: 2 }] });
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:13'));

    await setBar(id, [{ itemName: 'Juice pitcher', quantity: 1 }]);
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:14'));
    let rows = await changesOf(id);
    expect(shape(rows)).toEqual([
      [1, 'bar', 'void', 'printed'],
      [1, 'bar', 'updated', 'printed'],
    ]);
    expect(docOf(rows[0]!)).toMatchObject({ title: 'VOID — Bar', lines: [{ qty: 1, name: 'Juice pitcher', note: PARTY_NOT_ON_TILL_MENU }] });
    expect(docOf(rows[1]!)).toMatchObject({ title: 'UPDATED — Bar', lines: [{ qty: 1, name: 'Juice pitcher', note: PARTY_NOT_ON_TILL_MENU }] });

    await setBar(id, [
      { itemName: 'Juice pitcher', quantity: 1 },
      { itemName: 'Mocktail', quantity: 4 },
    ]);
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:15'));
    rows = await changesOf(id);
    expect(shape(rows).slice(2)).toEqual([[2, 'bar', 'updated', 'printed']]);
    expect(docOf(rows[2]!).lines).toEqual([
      { qty: 1, name: 'Juice pitcher', note: PARTY_NOT_ON_TILL_MENU },
      { qty: 4, name: 'Mocktail', note: PARTY_NOT_ON_TILL_MENU },
    ]);

    await setBar(id, [
      { itemName: 'Juice pitcher', quantity: 3 },
      { itemName: 'Mocktail', quantity: 4 },
    ]);
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:16'));
    rows = await changesOf(id);
    expect(shape(rows).slice(3)).toEqual([[3, 'bar', 'updated', 'printed']]);
    // Two ticks more change nothing, and the kitchen never heard a word.
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:17'));
    expect(await changesOf(id)).toHaveLength(4);
    expect((await changesOf(id)).every((r) => r.station === 'bar')).toBe(true);
  });

  it('the party cancelled: every station holding lines gets its VOID slip and nothing else, once', async () => {
    const id = await appParty({ id: newId(), title: 'Called off late', date: T });
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:18'));
    await ctx.db.execute(sql`update otoapp.core_events set status = 'cancelled' where id = ${id}`);
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:19'));
    const rows = await changesOf(id);
    expect(shape(rows)).toEqual([
      [1, 'kitchen', 'void', 'printed'],
      [1, 'bar', 'void', 'printed'],
    ]);
    expect(docOf(rows[0]!)).toMatchObject({
      details: [PARTY_CANCELLED],
      lines: [
        { qty: 3, name: 'Pizza: Margherita' },
        { qty: 2, name: 'French fries' },
        { qty: 2, name: 'Fruit skewers', note: PARTY_NOT_ON_TILL_MENU },
      ],
    });
    expect(docOf(rows[1]!)).toMatchObject({
      details: [PARTY_CANCELLED],
      lines: [{ qty: 2, name: 'Juice pitcher', note: PARTY_NOT_ON_TILL_MENU }],
    });
    const [audited] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'party.slips_change'), eq(auditLog.entityId, id)));
    expect(audited?.after).toMatchObject({ cancelled: true });
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:20'));
    expect(await changesOf(id)).toHaveLength(2);
  });

  it('a change before the slips printed sends nothing extra: the slip time prints the plan as it then is', async () => {
    const id = await appParty({ id: newId(), title: 'Changed early', date: T, slipsTime: '16:00' });
    await choose(id, ['Pepperoni']);
    await runPartySlipsJob(ctx.db, atBangkok(T, '15:59'));
    expect(await slipsOf(id)).toEqual([]);
    expect(await changesOf(id)).toEqual([]);
    await runPartySlipsJob(ctx.db, atBangkok(T, '16:00'));
    const printed = await slipsOf(id);
    expect(printed.map((r) => r.status)).toEqual(['printed', 'printed']);
    expect((printed[0]!.document as PartySlipDocument).lines[0]).toEqual({ qty: 3, name: 'Pizza: Pepperoni' });
    expect(await changesOf(id)).toEqual([]);
  });

  it('the OTO App’s plans view away for a tick is not a cancellation: nothing is sent while it is away, nor when it is back', async () => {
    const id = await appParty({ id: newId(), title: 'Seam away', date: T });
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:24'));
    expect((await slipsOf(id)).map((r) => r.status)).toEqual(['printed', 'printed']);
    const allBefore = (await ctx.db.select({ id: prepSlipPrint.id }).from(prepSlipPrint)).length;

    // A staging restore or an OTO App migration window: the view is not there.
    await ctx.db.execute(sql`alter view otoapp_v.event_packages rename to event_packages_861_away`);
    try {
      const summary = await runPartySlipsJob(ctx.db, atBangkok(T, '11:25'));
      expect(summary.failed).toBe(0);
      expect(summary.changes).toBe(0);
      expect(summary.changesUnknown).toBeGreaterThanOrEqual(1);
      expect((await ctx.db.select({ id: prepSlipPrint.id }).from(prepSlipPrint)).length).toBe(allBefore);
    } finally {
      await ctx.db.execute(sql`alter view otoapp_v.event_packages_861_away rename to event_packages`);
    }
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:26'));
    expect(await changesOf(id)).toEqual([]);
  });

  it('the OTO App’s events view away for a tick says nothing of the party either: no slip is sent', async () => {
    const id = await appParty({ id: newId(), title: 'Events away', date: T });
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:27'));
    expect((await slipsOf(id)).map((r) => r.status)).toEqual(['printed', 'printed']);
    const allBefore = (await ctx.db.select({ id: prepSlipPrint.id }).from(prepSlipPrint)).length;

    await ctx.db.execute(sql`alter view otoapp_v.events rename to events_861_away`);
    try {
      // Another party of the day may fail its own slip-time look meanwhile;
      // what matters here is that no change slip is written.
      await runPartySlipsJob(ctx.db, atBangkok(T, '11:28')).catch(() => undefined);
      expect((await ctx.db.select({ id: prepSlipPrint.id }).from(prepSlipPrint)).length).toBe(allBefore);
    } finally {
      await ctx.db.execute(sql`alter view otoapp_v.events_861_away rename to events`);
    }
    await runPartySlipsJob(ctx.db, atBangkok(T, '11:29'));
    expect(await changesOf(id)).toEqual([]);
  });

  it('SCRUM-1200: with no station named, the slips and a change go through the till online, the change once', async () => {
    await nameStation(null);
    try {
      const id = await appParty({ id: newId(), title: 'Unnamed change', date: T });
      await runPartySlipsJob(ctx.db, atBangkok(T, '11:21'));
      expect((await slipsOf(id)).map((r) => r.status)).toEqual(['printed', 'printed']);
      await setBar(id, []);
      await runPartySlipsJob(ctx.db, atBangkok(T, '11:22'));
      const rows = await changesOf(id);
      expect(rows.map((r) => [r.station, r.variant, r.status])).toEqual([['bar', 'void', 'printed']]);
      const [job] = await ctx.db.select().from(printJob).where(eq(printJob.id, rows[0]!.printJobId!));
      expect(job?.stationId).toBe(t1.id);
      await runPartySlipsJob(ctx.db, atBangkok(T, '11:23'));
      expect(await changesOf(id)).toHaveLength(1);
    } finally {
      await nameStation(t1.id);
    }
  });
});

// =============================================================================
// SCRUM-906 — the whole kitchen plan reaches the till
// =============================================================================

describe('SCRUM-906 — the slip composed from the whole kitchen plan', () => {
  it('the cake prints on the kitchen slip as the BEO says it; none when the BEO says no cake', () => {
    const withCake = compose({ ...plan({ barItems: [] }), cake: { type: 'our', qty: 2, time: '15:30', note: 'chocolate, "Mali 6"' } });
    expect(withCake.kitchen?.lines.at(-1)).toEqual({ qty: 2, name: 'Our Cake', note: 'Cake time 15:30 · chocolate, "Mali 6"' });
    expect(PARTY_CAKE_NAMES).toEqual({ our: 'Our Cake', own: 'Own Cake' });
    expect(partyCakeSlipLine({ type: 'own', qty: 1, time: null, note: null })).toEqual({ qty: 1, name: 'Own Cake' });
    // A cake and nothing else is still a kitchen slip.
    expect(compose({ ...plan({ setMenu: [], barItems: [] }), cake: { type: 'own', qty: 1, time: '16:00', note: null } }).kitchen?.lines).toEqual([
      { qty: 1, name: 'Own Cake', note: 'Cake time 16:00' },
    ]);
    expect(compose({ ...plan({ setMenu: [], barItems: [] }), cake: null })).toEqual({ kitchen: null, bar: null });
  });

  it('a bar line goes where its own till code prints, the bar when it has none, with its note; a typed line is marked', () => {
    const slips = compose(
      plan({
        setMenu: [],
        barItems: [
          { productCode: 'CF-66-1', name: 'Kids juice', qty: 10, note: 'no ice' },
          // A dish the bar plan names by a kitchen code: the kitchen's.
          { productCode: 'CF-11', name: 'French fries', qty: 2 },
          { productCode: 'AO-BOTTLE', name: 'Water bottle', qty: 10 },
          { productCode: null, name: 'Juice pitcher', qty: 2, note: 'orange' },
          { productCode: 'CF-999', name: 'Old mocktail', qty: 1 },
        ],
      }),
    );
    expect(slips.bar?.lines).toEqual([
      { qty: 10, name: 'Kids juice', note: 'no ice' },
      // A till item that prints nowhere on a sale is still the bar's to bring.
      { qty: 10, name: 'Water bottle' },
      { qty: 2, name: 'Juice pitcher', note: `orange · ${PARTY_NOT_ON_TILL_MENU}` },
      { qty: 1, name: 'Old mocktail', note: PARTY_NOT_ON_TILL_MENU },
    ]);
    expect(slips.kitchen?.lines).toEqual([{ qty: 2, name: 'French fries' }]);
  });

  it('a bar line whose till item prints nowhere is never dropped: it is on the bar slip, and alone it still makes one', () => {
    const slips = compose(
      plan({
        setMenu: [],
        barItems: [{ productCode: 'AO-BOTTLE', name: 'Water bottle', qty: 12, note: 'cold' }],
      }),
    );
    expect(slips.bar?.lines).toEqual([{ qty: 12, name: 'Water bottle', note: 'cold' }]);
    expect(slips.kitchen).toBeNull();
    // A set-menu line of the same product still prints nowhere, as on a sale.
    const setMenuOnly = compose(
      plan({
        setMenu: [{ productCode: 'AO-BOTTLE', name: 'Water bottle', qty: 12, choiceGroup: null, chosenOption: null, note: null }],
        barItems: [],
      }),
    );
    expect(setMenuOnly).toEqual({ kitchen: null, bar: null });
  });

  it('a line’s quantity past the view’s bound is held to it, never failing the plan; the bound is the view’s, 999,999', () => {
    const row = {
      eventId: newId(),
      branchId: newId(),
      partyDate: '2026-11-20',
      startTime: '13:00:00',
      endTime: '16:00:00',
      package: { name: 'Floresta Birthday', price_weekday_satang: 1_690_000, price_weekend_satang: 1_690_000 },
      counts: { kids_expected: 10, adults_expected: 4 },
      addOns: [],
      entertainment: [],
      setMenu: [],
      barItems: [],
      kitchen: { kids_food_time: '14:00:00', slips_time: '11:00:00' },
      settlement: {},
      kitchenPlan: {
        version: 1,
        lines: [
          { line_id: 'k1', source: 'extra', name: 'Mango sticky rice', qty: 999_999 },
          { line_id: 'k2', source: 'extra', name: 'Spring rolls', qty: 5_000_000 },
        ],
        bar_lines: [{ line_id: 'b1', source: 'extra', name: 'Juice pitcher', qty: 2_000_000 }],
        cake: { mode: 'INTERNAL', qty: 3_000_000 },
      },
    };
    const planned = partyPlanOfRow(row);
    expect(planned).not.toBeNull();
    expect(planned?.setMenu.map((m) => m.qty)).toEqual([999_999, PARTY_PLAN_LINE_QTY_MAX]);
    expect(planned?.barItems.map((b) => b.qty)).toEqual([PARTY_PLAN_LINE_QTY_MAX]);
    expect(planned?.cake?.qty).toBe(PARTY_PLAN_LINE_QTY_MAX);
    // With no package, the kitchen plan alone is just as whole.
    expect(partyKitchenOfRow({ ...row, package: null })?.setMenu.map((m) => m.qty)).toEqual([999_999, PARTY_PLAN_LINE_QTY_MAX]);
  });

  it('a chosen dish under its group, "Fried rice: Veggie"; an open choice is not marked off the menu; a typed extra is', () => {
    const slips = compose(
      plan({
        setMenu: [
          { productCode: null, name: 'Fried rice', qty: 3, choiceGroup: 'Fried rice', chosenOption: 'Veggie', note: null, origin: 'set_menu' },
          { productCode: null, name: 'Hot dish', qty: 2, choiceGroup: 'Hot dish', chosenOption: null, note: null, origin: 'set_menu' },
          { productCode: null, name: 'Mango sticky rice', qty: 2, choiceGroup: null, chosenOption: null, note: 'no nuts', origin: 'extra' },
        ],
        barItems: [],
      }),
    );
    expect(partyChoiceName(' Fried rice ', 'Veggie ')).toBe('Fried rice: Veggie');
    expect(slips.kitchen?.lines).toEqual([
      { qty: 3, name: 'Fried rice: Veggie', note: PARTY_NOT_ON_TILL_MENU },
      { qty: 2, name: 'Hot dish', note: PARTY_CHOICE_NOT_MADE },
      { qty: 2, name: 'Mango sticky rice', note: `no nuts · ${PARTY_NOT_ON_TILL_MENU}` },
    ]);
  });
});

describe('SCRUM-906 — the whole kitchen plan, through the OTO App view (0050)', () => {
  const ORDER = { kitchen: 0, bar: 2 } as const;
  const changesOf = async (eventId: string) =>
    (await ctx.db.select().from(prepSlipPrint).where(eq(prepSlipPrint.eventId, eventId))).sort(
      (a, b) =>
        a.run! - b.run! || ORDER[a.station] + (a.variant === 'void' ? 0 : 1) - (ORDER[b.station] + (b.variant === 'void' ? 0 : 1)),
    );
  const docOf = (row: typeof prepSlipPrint.$inferSelect) => row.document as PrepSlipDocument;
  /** Staff change the pizza in the BEO's set-menu block: the kitchen plan's line, and only it. */
  const staffChoose = (id: string, options: string[]) =>
    ctx.db.execute(sql`
      update otoapp.beo_kitchen_plans
         set menus = jsonb_set(menus, '{kids}', ${JSON.stringify(resolvedLines(options))}::jsonb)
       where event_id = ${id}`);
  const baselinesOf = (id: string) =>
    ctx.db.select().from(partySlipBaseline).where(eq(partySlipBaseline.eventId, id)).orderBy(asc(partySlipBaseline.station));
  /**
   * When the park's job began printing a party with no package
   * (`pos.party_slip_schedule_start`): at a given clock, or, with none, not
   * yet — the release's first tick writes it.
   */
  const scheduleStartAt = async (at: Date | null) => {
    await ctx.db.delete(partySlipScheduleStart).where(eq(partySlipScheduleStart.branchId, central));
    if (at) {
      await ctx.db
        .insert(partySlipScheduleStart)
        .values({ id: newId(), operatorId, branchId: central, kind: 'no_package', startedAt: at });
    }
  };
  /** A party with a kitchen plan and no package: one dish typed by hand. Slips at 11:00, as for any party naming none. */
  const noPackageParty = async (title: string, times?: [string, string]) => {
    const id = await appParty({ id: newId(), title, date: T, withPackage: false, ...(times ? { times } : {}) });
    await ctx.db.execute(sql`
      insert into otoapp.beo_kitchen_plans (id, event_id, set_menu_enabled, menus, kitchen_ready_offset_minutes)
      values (${newId()}, ${id}, false,
              ${JSON.stringify({ kidsFoodTime: '14:00', kids: [{ id: 'k1', itemName: 'Chicken nuggets', quantity: 10, notes: '', included: false, price: 0 }], adults: [] })}::jsonb, 20)`);
    return id;
  };

  it('decision 3: a choice staff change after the parent submitted reaches the till and the slip; the latest wins', async () => {
    const id = await appParty({ id: newId(), title: "Mint's 6th", date: T, slipsTime: '16:00', chosen: ['Margherita'] });
    // The parent submitted Margherita; staff change it to Hawaiian in the BEO. The submission row still says Margherita.
    await staffChoose(id, ['Hawaiian']);
    const page = await detail(id);
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    const pizza = page.body.kitchenPlan?.setMenu.find((m) => m.choiceGroup === 'Pizza');
    expect(pizza).toMatchObject({ name: 'Pizza', chosenOption: 'Hawaiian', productCode: 'CF-27', qty: 3, origin: 'set_menu', onTillMenu: true });
    // The plan the settlement prices reads the same line.
    expect(page.body.plan?.setMenu.find((m) => m.choiceGroup === 'Pizza')?.chosenOption).toBe('Hawaiian');
    await runPartySlipsJob(ctx.db, atBangkok(T, '16:00'));
    const rows = await slipsOf(id);
    expect((rows[0]!.document as PartySlipDocument).lines[0]).toEqual({ qty: 3, name: 'Pizza: Hawaiian' });
  });

  it('a very large quantity on one BEO line (a typo) shows on that line and never blanks the party’s plan', async () => {
    const id = await appParty({
      id: newId(),
      title: "Lek's 5th",
      date: T,
      bar: [{ itemName: 'Juice pitcher', quantity: 999_999 }],
    });
    // A typed EXTRA line staff meant as 25 and saved as 250000, and one past what the view reads (seven digits).
    await ctx.db.execute(sql`
      update otoapp.beo_kitchen_plans
         set menus = jsonb_set(menus, '{kids}', (menus -> 'kids') || ${JSON.stringify([
           { id: 'k-typo', itemName: 'Mango sticky rice', quantity: 250_000, notes: '', included: false, price: 120 },
           { id: 'k-past', itemName: 'Spring rolls', quantity: 1_000_000, notes: '', included: false, price: 0 },
         ])}::jsonb)
       where event_id = ${id}`);
    const page = await detail(id);
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body.planStatus).toBe('ready');
    expect(page.body.plan).not.toBeNull();
    expect(page.body.kitchenPlan).not.toBeNull();
    // The schema takes every quantity the view can publish; the view reads a longer one as its default, 1.
    expect(PARTY_PLAN_LINE_QTY_MAX).toBe(999_999);
    expect(page.body.kitchenPlan?.setMenu.find((m) => m.lineId === 'k-typo')).toMatchObject({ name: 'Mango sticky rice', qty: 250_000 });
    expect(page.body.kitchenPlan?.setMenu.find((m) => m.lineId === 'k-past')).toMatchObject({ name: 'Spring rolls', qty: 1 });
    expect(page.body.kitchenPlan?.barItems).toMatchObject([{ name: 'Juice pitcher', qty: 999_999 }]);
    expect(page.body.plan?.setMenu.find((m) => m.lineId === 'k-typo')?.qty).toBe(250_000);
    // The rest of the plan is all there: the chosen pizza still reaches the till.
    expect(page.body.kitchenPlan?.setMenu.find((m) => m.choiceGroup === 'Pizza')).toMatchObject({ chosenOption: 'Margherita', qty: 3 });
    expect(page.body.slips).not.toBeNull();
  });

  it('decision 8: a party with a kitchen plan and no package shows it, prints its slips with the cake and the typed lines marked', async () => {
    const id = await appParty({ id: newId(), title: "Nok's 4th", date: T, withPackage: false, slipsTime: '16:01', bar: [] });
    const kids = [
      { id: 'k1', itemName: 'French fries', quantity: 2, notes: '', included: false, price: 0, productCode: 'CF-11' },
      { id: 'k2', itemName: 'Mango sticky rice', quantity: 2, notes: 'no nuts', included: false, price: 120 },
    ];
    await ctx.db.execute(sql`
      insert into otoapp.beo_kitchen_plans (id, event_id, set_menu_enabled, menus, kitchen_ready_offset_minutes,
                                            cake_mode, cake_quantity, cake_time, cake_notes)
      values (${newId()}, ${id}, false, ${JSON.stringify({ kidsFoodTime: '14:00', kids, adults: [] })}::jsonb, 20,
              'EXTERNAL', 1, '15:30', 'the family brings it')`);
    await ctx.db.execute(sql`
      insert into otoapp.beo_bar_plans (id, event_id, service_time, items)
      values (${newId()}, ${id}, '14:00', ${JSON.stringify([{ id: 'b1', itemName: 'Kids juice', quantity: 6, productCode: 'CF-66-1', source: 'set_menu' }])}::jsonb)`);
    const page = await detail(id);
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(PartyDetailWithSlipsAnswerSchema.safeParse(page.body).success).toBe(true);
    expect(page.body.plan).toBeNull();
    expect(page.body.planStatus).toBe('no_package');
    expect(page.body.kitchenPlan).toMatchObject({
      partyDate: T,
      setMenu: [
        { name: 'French fries', productCode: 'CF-11', origin: 'extra', onTillMenu: true, lineId: 'k1' },
        { name: 'Mango sticky rice', productCode: null, origin: 'extra', onTillMenu: false, unitPriceSatang: 12_000, note: 'no nuts' },
      ],
      barItems: [{ name: 'Kids juice', productCode: 'CF-66-1', qty: 6, origin: 'set_menu', onTillMenu: true }],
      cake: { type: 'own', qty: 1, time: '15:30', note: 'the family brings it' },
      kitchen: { kidsFoodTime: '14:00', slipsTime: '10:00', barServiceTime: '14:00' },
    });
    expect(page.body.slips).toMatchObject({ slipsTime: '10:00', latest: { kitchen: null, bar: null } });
    // The park's job began printing parties with no package before this one's slip time (see the next tests).
    await scheduleStartAt(atBangkok(T, '09:00'));
    await runPartySlipsJob(ctx.db, atBangkok(T, '16:01'));
    const rows = await slipsOf(id);
    expect(rows.map((r) => [r.station, r.status])).toEqual([
      ['kitchen', 'printed'],
      ['bar', 'printed'],
    ]);
    expect((rows[0]!.document as PartySlipDocument).lines).toEqual([
      { qty: 2, name: 'French fries' },
      { qty: 2, name: 'Mango sticky rice', note: `no nuts · ${PARTY_NOT_ON_TILL_MENU}` },
      { qty: 1, name: 'Own Cake', note: 'Cake time 15:30 · the family brings it' },
    ]);
    expect((rows[1]!.document as PartySlipDocument).lines).toEqual([{ qty: 6, name: 'Kids juice' }]);
    // A party with no package, no kitchen plan and no bar plan has nothing, as before.
    const none = await appParty({ id: newId(), title: 'Nothing planned', date: T, withPackage: false });
    await ctx.db.execute(sql`delete from otoapp.beo_bar_plans where event_id = ${none}`);
    const empty = await detail(none);
    expect([empty.body.plan, empty.body.kitchenPlan, empty.body.slips]).toEqual([null, null, null]);
  });

  /**
   * A RELEASE DOES NOT CATCH UP. Before this release only a party with a
   * package printed, so no party with no package has a scheduled run; caught
   * up, every one of the day whose slip time had passed would print at the
   * release's first tick, parties already over among them. The park's job
   * records when it began printing them (`pos.party_slip_schedule_start`, its
   * first tick) and leaves alone one whose slip time came before.
   */
  it('a release does not catch up (1): its first tick records when the park began printing parties with no package; one due then prints', async () => {
    await nameStation(t1.id);
    await scheduleStartAt(null);
    const id = await noPackageParty("Ploy's 3rd");
    const summary = await runPartySlipsJob(ctx.db, atBangkok(T, '10:00'));
    expect(summary.failed).toBe(0);
    const started = () => ctx.db.select().from(partySlipScheduleStart).where(eq(partySlipScheduleStart.branchId, central));
    expect(await started()).toMatchObject([{ kind: 'no_package', startedAt: atBangkok(T, '10:00') }]);
    const audited = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'party.slips_schedule_start'), eq(auditLog.entityId, central)));
    expect(audited.map((a) => a.after)).toContainEqual({ kind: 'no_package', startedAt: atBangkok(T, '10:00').toISOString() });
    expect((await slipsOf(id)).map((r) => [r.station, r.trigger, r.status])).toEqual([
      ['kitchen', 'schedule', 'printed'],
      ['bar', 'schedule', 'nothing_to_print'],
    ]);
    // The ticks after it keep the moment it began.
    await runPartySlipsJob(ctx.db, atBangkok(T, '10:30'));
    expect(await started()).toMatchObject([{ startedAt: atBangkok(T, '10:00') }]);
  });

  it('a release does not catch up (2): a party with no package whose slip time passed before it is not printed by the schedule, over or not; a press prints it; a party with a package is caught up as before', async () => {
    await nameStation(t1.id);
    await scheduleStartAt(null);
    const over = await noPackageParty('Over before the release', ['09:00', '13:00']);
    const on = await noPackageParty('Still on at the release', ['13:00', '16:00']);
    const packaged = await appParty({ id: newId(), title: 'A package, its slip time missed', date: T, slipsTime: '11:31' });
    // The release's first tick at the park, at 15:00: both parties with no package were due at 10:00.
    const summary = await runPartySlipsJob(ctx.db, atBangkok(T, '15:00'));
    expect(summary.failed).toBe(0);
    expect(summary.notCaughtUp).toBe(2);
    expect(await slipsOf(over)).toEqual([]);
    expect(await slipsOf(on)).toEqual([]);
    expect((await slipsOf(packaged)).map((r) => [r.station, r.trigger])).toEqual([
      ['kitchen', 'schedule'],
      ['bar', 'schedule'],
    ]);
    // Nor on the ticks after it.
    await runPartySlipsJob(ctx.db, atBangkok(T, '15:01'));
    expect([await slipsOf(over), await slipsOf(on)]).toEqual([[], []]);
    // "Print party slips now" prints it; the schedule still leaves it alone after.
    const pressed = await printNow(over, { actionId: newId() });
    expect(pressed.status, JSON.stringify(pressed.body)).toBe(200);
    await runPartySlipsJob(ctx.db, atBangkok(T, '15:02'));
    expect((await slipsOf(over)).map((r) => [r.station, r.trigger])).toEqual([
      ['kitchen', 'reprint'],
      ['bar', 'reprint'],
    ]);
    expect(await slipsOf(on)).toEqual([]);
  });

  /**
   * THE REPRINT RISK. A party whose slips printed before this release holds a
   * slip composed the old way ("Margherita", no marks, no typed lines). Were
   * that slip compared with what the plan composes now, every such party would
   * be sent a VOID and an UPDATED slip the moment the release lands. Each slip
   * this release prints is marked with its composer (pos.party_slip_baseline);
   * a slip with no mark of the composer the plan is read under now is taken as
   * the plan composes now, and nothing prints. The test makes the old slip as
   * the old release left it: its document as the old composer wrote it, and no
   * mark.
   */
  const asPrintedBeforeTheRelease = async (id: string) => {
    await ctx.db.delete(partySlipBaseline).where(eq(partySlipBaseline.eventId, id));
    const printed = await slipsOf(id);
    const legacy: Record<string, PartySlipDocument['lines']> = {
      kitchen: [
        { qty: 3, name: 'Margherita' },
        { qty: 2, name: 'French fries' },
        { qty: 2, name: 'Fruit skewers' },
      ],
      bar: [{ qty: 2, name: 'Juice pitcher' }],
    };
    for (const row of printed) {
      const document = { ...(row.document as PartySlipDocument), lines: legacy[row.station] };
      await ctx.db.update(partySlipPrint).set({ document }).where(eq(partySlipPrint.id, row.id));
    }
  };

  it('a release is not a change: a party printed before it is sent no VOID and no UPDATED slip; its next real change is', async () => {
    await nameStation(t1.id);
    const id = await appParty({ id: newId(), title: "Lek's 9th", date: T, slipsTime: '16:02' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '16:02'));
    expect((await slipsOf(id)).map((r) => r.status)).toEqual(['printed', 'printed']);
    // Every slip this release prints is marked with its composer and the run that printed it.
    expect((await baselinesOf(id)).map((b) => [b.station, b.composer, b.source, b.rebased])).toEqual([
      ['bar', `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`, 'print:1', false],
      ['kitchen', `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`, 'print:1', false],
    ]);
    await asPrintedBeforeTheRelease(id);

    // The first look after the release: the plan composes differently, and nothing prints.
    const summary = await runPartySlipsJob(ctx.db, atBangkok(T, '16:03'));
    expect(summary.failed).toBe(0);
    expect(summary.changesRebased).toBeGreaterThanOrEqual(1);
    expect(await changesOf(id)).toEqual([]);
    const rebased = await baselinesOf(id);
    expect(rebased.map((b) => [b.station, b.composer, b.source, b.rebased])).toEqual([
      ['bar', `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`, 'print:1', true],
      ['kitchen', `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`, 'print:1', true],
    ]);
    expect((rebased[1]!.held as { lines: unknown[] }).lines).toEqual([
      { qty: 3, name: 'Pizza: Margherita' },
      { qty: 2, name: 'French fries' },
      { qty: 2, name: 'Fruit skewers', note: PARTY_NOT_ON_TILL_MENU },
    ]);
    const [audited] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'party.slips_rebase'), eq(auditLog.entityId, id)));
    expect(audited?.after).toMatchObject({ partyDate: T, composer: `${PARTY_SLIP_COMPOSER}:kitchen_plan_1` });
    // Nor on the looks after it.
    await runPartySlipsJob(ctx.db, atBangkok(T, '16:04'));
    expect(await changesOf(id)).toEqual([]);

    // A real change in the BEO: the kitchen is told, from what it was taken to hold.
    await staffChoose(id, ['Hawaiian']);
    await runPartySlipsJob(ctx.db, atBangkok(T, '16:05'));
    const rows = await changesOf(id);
    expect(rows.map((r) => [r.run, r.station, r.variant, r.status])).toEqual([
      [1, 'kitchen', 'void', 'printed'],
      [1, 'kitchen', 'updated', 'printed'],
    ]);
    expect(docOf(rows[0]!).lines).toEqual([{ qty: 3, name: 'Pizza: Margherita' }]);
    expect(docOf(rows[1]!).lines[0]).toEqual({ qty: 3, name: 'Pizza: Hawaiian' });
    expect((await baselinesOf(id)).map((b) => [b.station, b.source, b.rebased])).toEqual([
      ['bar', 'print:1', true],
      ['kitchen', 'change:1', false],
    ]);
    await runPartySlipsJob(ctx.db, atBangkok(T, '16:06'));
    expect(await changesOf(id)).toHaveLength(2);
  });

  it('a party printed before the release and then cancelled is still voided, with the lines the kitchen holds', async () => {
    const id = await appParty({ id: newId(), title: 'Called off after the release', date: T, slipsTime: '16:07' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '16:07'));
    await asPrintedBeforeTheRelease(id);
    await ctx.db.execute(sql`update otoapp.core_events set status = 'cancelled' where id = ${id}`);
    await runPartySlipsJob(ctx.db, atBangkok(T, '16:08'));
    const rows = await changesOf(id);
    expect(rows.map((r) => [r.station, r.variant])).toEqual([
      ['kitchen', 'void'],
      ['bar', 'void'],
    ]);
    expect(docOf(rows[0]!)).toMatchObject({ details: [PARTY_CANCELLED], lines: [{ qty: 3, name: 'Margherita' }, { qty: 2, name: 'French fries' }, { qty: 2, name: 'Fruit skewers' }] });
  });


  // Independent review: a release normalizes previous semantic inputs, never the current edit.
  const olderComposer = async (id: string) => ctx.db.update(partySlipBaseline)
    .set({ composer: '2:kitchen_plan_1' }).where(eq(partySlipBaseline.eventId, id));

  it('HIGH SCRUM-966: an edit before the first upgraded tick is compared with the previous semantic choice', async () => {
    const id = await appParty({ id: newId(), title: 'ZZ TEST old composer real edit', date: T, slipsTime: '17:10' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:10'));
    await olderComposer(id);
    await staffChoose(id, ['Hawaiian']);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:11'));
    const rows = await changesOf(id);
    expect(rows.map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void'], ['kitchen', 'updated']]);
    expect(docOf(rows[0]!).lines).toEqual([{ qty: 3, name: 'Pizza: Margherita' }]);
    expect(docOf(rows[1]!).lines[0]).toEqual({ qty: 3, name: 'Pizza: Hawaiian' });
    const marks = await baselinesOf(id);
    expect(marks.map((m) => [m.station, m.composer, m.source])).toEqual([
      ['bar', `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`, 'print:1'], ['kitchen', `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`, 'change:1'],
    ]);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:12'));
    expect(await changesOf(id)).toHaveLength(2);
  });

  it('HIGH SCRUM-945: saved routing is the before side when a product moves stations across an upgrade', async () => {
    const id = await appParty({ id: newId(), title: 'ZZ TEST routing changed over release', date: T, slipsTime: '17:13' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:13'));
    await olderComposer(id);
    const [item] = await ctx.db.select().from(product).where(and(eq(product.operatorId, operatorId), eq(product.code, 'CF-24')));
    try {
      await ctx.db.update(product).set({ prepStationOverride: 'bar' }).where(eq(product.id, item!.id));
      await runPartySlipsJob(ctx.db, atBangkok(T, '17:14'));
      const rows = await changesOf(id);
      expect(rows.map((r) => [r.station, r.variant])).toEqual([
        ['kitchen', 'void'], ['kitchen', 'updated'], ['bar', 'updated'],
      ]);
      expect(docOf(rows[0]!).lines).toEqual([{ qty: 3, name: 'Pizza: Margherita' }]);
      expect(docOf(rows.find((r) => r.station === 'bar')!).lines).toContainEqual({ qty: 3, name: 'Pizza: Margherita' });
    } finally {
      await ctx.db.update(product).set({ prepStationOverride: item!.prepStationOverride }).where(eq(product.id, item!.id));
    }
  });

  it('HIGH SCRUM-966: an unchanged upgrade normalizes once and leaves the following real edit visible', async () => {
    const id = await appParty({ id: newId(), title: 'ZZ TEST unchanged upgrade', date: T, slipsTime: '17:15' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:15'));
    await olderComposer(id);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:16'));
    expect(await changesOf(id)).toEqual([]);
    expect((await baselinesOf(id)).every((m) => m.composer === `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`)).toBe(true);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:17'));
    expect(await changesOf(id)).toEqual([]);
    await staffChoose(id, ['Hawaiian']);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:18'));
    expect((await changesOf(id)).map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void'], ['kitchen', 'updated']]);
  });

  it.each([false, true])('HIGH SCRUM-945: a missing row creates no composer epoch; returned plan changed=%s is not swallowed', async (changed) => {
    const id = await appParty({ id: newId(), title: `ZZ TEST returned plan ${changed}`, date: T, slipsTime: '17:20' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:20'));
    await ctx.db.execute(sql`alter view otoapp_v.event_packages rename to event_packages_slip_review_original`);
    try {
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      await ctx.db.execute(sql.raw(`create view otoapp_v.event_packages as select * from otoapp_v.event_packages_slip_review_original where event_id::text <> '${id}'`));
      const missing = await readPartyPlan(ctx.db, { branchId: central, eventId: id });
      expect(missing.status).toBe('no_package');
      await runPartySlipsJob(ctx.db, atBangkok(T, '17:21'));
      expect((await changesOf(id)).map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void'], ['bar', 'void']]);
      expect((await baselinesOf(id)).every((m) => m.composer === `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`)).toBe(true);
    } finally {
      await ctx.db.execute(sql`drop view if exists otoapp_v.event_packages`);
      await ctx.db.execute(sql`alter view otoapp_v.event_packages_slip_review_original rename to event_packages`);
    }
    if (changed) await staffChoose(id, ['Hawaiian']);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:22'));
    const returned = (await changesOf(id)).filter((r) => r.run === 2);
    expect(returned.map((r) => [r.station, r.variant])).toEqual([['kitchen', 'updated'], ['bar', 'updated']]);
    expect(docOf(returned[0]!).lines[0]).toEqual({ qty: 3, name: changed ? 'Pizza: Hawaiian' : 'Pizza: Margherita' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:23'));
    expect(await changesOf(id)).toHaveLength(4);
  });


  it.each(['missing', 'version', 'routing'] as const)('HIGH SCRUM-966: %s historical snapshot takes the explicit fallback once, then protects later edits', async (invalid) => {
    const id = await appParty({ id: newId(), title: `ZZ TEST historical fallback ${invalid}`, date: T, slipsTime: '17:25' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:25'));
    for (const mark of await baselinesOf(id)) {
      const held = mark.held as Record<string, unknown>;
      const input = held.composeInput as Record<string, unknown> | undefined;
      const composeInput = invalid === 'missing' ? undefined
        : invalid === 'version' ? { ...input, version: 99 } : { ...input, prepStations: {} };
      await ctx.db.update(partySlipBaseline).set({ composer: '2:kitchen_plan_1', held: { ...held, composeInput } })
        .where(eq(partySlipBaseline.id, mark.id));
    }
    await staffChoose(id, ['Hawaiian']);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:26'));
    // An original semantic choice cannot be guessed from old/malformed JSON.
    expect(await changesOf(id)).toEqual([]);
    const [audit] = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'party.slips_rebase'), eq(auditLog.entityId, id)));
    expect(audit?.after).toMatchObject({ stations: expect.arrayContaining([expect.objectContaining({ reason: 'historical_without_snapshot' })]) });
    await staffChoose(id, ['Pepperoni']);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:27'));
    expect((await changesOf(id)).map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void'], ['kitchen', 'updated']]);
    expect(docOf((await changesOf(id))[0]!).lines).toEqual([{ qty: 3, name: 'Pizza: Hawaiian' }]);
  });

  it('HIGH SCRUM-945: a historical unmarked disappearance records empty change state without inventing a format', async () => {
    const id = await appParty({ id: newId(), title: 'ZZ TEST unmarked return', date: T, slipsTime: '17:30' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:30'));
    await ctx.db.delete(partySlipBaseline).where(eq(partySlipBaseline.eventId, id));
    await ctx.db.execute(sql`alter view otoapp_v.event_packages rename to event_packages_slip_review_original`);
    try {
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      await ctx.db.execute(sql.raw(`create view otoapp_v.event_packages as select * from otoapp_v.event_packages_slip_review_original where event_id::text <> '${id}'`));
      await runPartySlipsJob(ctx.db, atBangkok(T, '17:31'));
      expect((await changesOf(id)).map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void'], ['bar', 'void']]);
      expect(await baselinesOf(id)).toEqual([]);
    } finally {
      await ctx.db.execute(sql`drop view if exists otoapp_v.event_packages`);
      await ctx.db.execute(sql`alter view otoapp_v.event_packages_slip_review_original rename to event_packages`);
    }
    await staffChoose(id, ['Hawaiian']);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:32'));
    expect((await changesOf(id)).filter((r) => r.run === 2).map((r) => [r.station, r.variant]))
      .toEqual([['kitchen', 'updated'], ['bar', 'updated']]);
  });


  it('HIGH SCRUM-945: cancellation after a silent upgrade voids the actual old paper, not normalized presentation', async () => {
    const id = await appParty({ id: newId(), title: 'ZZ TEST actual cancelled paper', date: T, slipsTime: '17:35' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:35'));
    const kitchen = (await slipsOf(id)).find((r) => r.station === 'kitchen')!;
    const document = kitchen.document as PartySlipDocument;
    const originalLines = [{ qty: 3, name: 'Margherita' }, ...document.lines.slice(1)];
    await ctx.db.update(partySlipPrint).set({ document: { ...document, lines: originalLines } }).where(eq(partySlipPrint.id, kitchen.id));
    await olderComposer(id);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:36'));
    expect(await changesOf(id)).toEqual([]);
    await ctx.db.execute(sql`update otoapp.core_events set status = 'cancelled' where id = ${id}`);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:37'));
    const rows = await changesOf(id);
    expect(rows.every((r) => r.variant === 'void')).toBe(true);
    expect(docOf(rows.find((r) => r.station === 'kitchen')!).lines).toEqual(originalLines);
  });


  it('HIGH SCRUM-945: a real legacy row has known source, distinct from absence', async () => {
    const id = await appParty({ id: newId(), title: 'ZZ TEST real legacy source', date: T, slipsTime: '17:45' });
    expect((await readPartyPlan(ctx.db, { branchId: central, eventId: id })).rowPresent).toBe(true);
    await ctx.db.execute(sql`alter view otoapp_v.event_packages rename to event_packages_slip_review_original`);
    try {
      await ctx.db.execute(sql`create view otoapp_v.event_packages as
        select event_id, core_branch_id, party_date, start_time, end_time, package,
               counts, add_ons, entertainment, set_menu, bar_items, kitchen, settlement,
               null::jsonb as kitchen_plan from otoapp_v.event_packages_slip_review_original`);
      const read = await readPartyPlan(ctx.db, { branchId: central, eventId: id });
      expect(read).toMatchObject({ status: 'ready', source: 'legacy', rowPresent: true });
      expect(read.plan).not.toBeNull();
      expect((await readPartyPlan(ctx.db, { branchId: central, eventId: newId() })).rowPresent).toBe(false);
    } finally {
      await ctx.db.execute(sql`drop view if exists otoapp_v.event_packages`);
      await ctx.db.execute(sql`alter view otoapp_v.event_packages_slip_review_original rename to event_packages`);
    }
  });


  it('HIGH SCRUM-966: a snapshot tied to a different given run cannot replace the actual held source', async () => {
    const id = await appParty({ id: newId(), title: 'ZZ TEST stale source snapshot', date: T, slipsTime: '17:50' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:50'));
    await ctx.db.update(partySlipBaseline).set({ composer: '2:kitchen_plan_1', source: 'print:0' })
      .where(eq(partySlipBaseline.eventId, id));
    await staffChoose(id, ['Hawaiian']);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:51'));
    expect(await changesOf(id)).toEqual([]);
    const [audit] = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'party.slips_rebase'), eq(auditLog.entityId, id)));
    expect(audit?.after).toMatchObject({ stations: expect.arrayContaining([expect.objectContaining({ source: 'print:1', reason: 'historical_without_snapshot' })]) });
    await staffChoose(id, ['Pepperoni']);
    await runPartySlipsJob(ctx.db, atBangkok(T, '17:52'));
    const rows = await changesOf(id);
    expect(rows.map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void'], ['kitchen', 'updated']]);
    expect(docOf(rows[0]!).lines).toEqual([{ qty: 3, name: 'Pizza: Hawaiian' }]);
  });


  it('HIGH S1: a publication-format expansion alone sends no false UPDATED, then protects a real later edit', async () => {
    const id = await appParty({ id: newId(), title: 'ZZ TEST publication format release', date: T, slipsTime: '18:00' });
    const extra = [{ id: 'format-extra', itemName: 'ZZ TEST newly exposed dish', quantity: 2, notes: '', included: false, price: 0, source: 'extra' }];
    const addExtra = () => ctx.db.execute(sql`update otoapp.beo_kitchen_plans
      set menus = jsonb_set(menus, '{kids}', (menus->'kids') || ${JSON.stringify(extra)}::jsonb) where event_id = ${id}`);
    await addExtra();
    await ctx.db.execute(sql`alter view otoapp_v.event_packages rename to event_packages_slip_review_original`);
    try {
      await ctx.db.execute(sql`create view otoapp_v.event_packages as
        select event_id, core_branch_id, party_date, start_time, end_time, package,
               counts, add_ons, entertainment, set_menu, bar_items, kitchen, settlement,
               null::jsonb as kitchen_plan from otoapp_v.event_packages_slip_review_original`);
      const old = await readPartyPlan(ctx.db, { branchId: central, eventId: id });
      expect(old).toMatchObject({ source: 'legacy', rowPresent: true });
      expect(old.kitchen!.setMenu.some((m) => m.name === extra[0]!.itemName)).toBe(false);
      await runPartySlipsJob(ctx.db, atBangkok(T, '18:00'));
      expect((await baselinesOf(id)).every((m) => m.composer === `${PARTY_SLIP_COMPOSER}:legacy`)).toBe(true);
    } finally {
      await ctx.db.execute(sql`drop view if exists otoapp_v.event_packages`);
      await ctx.db.execute(sql`alter view otoapp_v.event_packages_slip_review_original rename to event_packages`);
    }
    const published = await readPartyPlan(ctx.db, { branchId: central, eventId: id });
    expect(published.kitchen!.setMenu.some((m) => m.name === extra[0]!.itemName)).toBe(true);
    // No BEO write occurred between the old print and the expanded publication.
    await runPartySlipsJob(ctx.db, atBangkok(T, '18:01'));
    expect(await changesOf(id)).toEqual([]);
    const audits = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'party.slips_rebase'), eq(auditLog.entityId, id)));
    expect(audits.at(-1)?.after).toMatchObject({ stations: expect.arrayContaining([expect.objectContaining({ reason: 'historical_publication_transition' })]) });
    expect((await baselinesOf(id)).every((m) => m.composer === `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`)).toBe(true);
    await staffChoose(id, ['Hawaiian']);
    await addExtra();
    await runPartySlipsJob(ctx.db, atBangkok(T, '18:02'));
    const rows = await changesOf(id);
    expect(rows.map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void'], ['kitchen', 'updated']]);
    expect(docOf(rows[0]!).lines).toEqual([{ qty: 3, name: 'Pizza: Margherita' }]);
    expect(docOf(rows[1]!).lines.some((m) => m.name === extra[0]!.itemName)).toBe(true);
  });


  it.each([false, true])('HIGH S1: an empty non-cancelled station still rebases a format-only expansion, historical=%s', async (historical) => {
    const id = await appParty({ id: newId(), title: `ZZ TEST empty publication ${historical}`, date: T, slipsTime: '18:10', setMenu: false });
    const hidden = { id: 'hidden', itemName: 'ZZ TEST previously hidden dish', quantity: 2, source: 'extra', included: false, price: 0, notes: '' };
    const coded = { id: 'old-code', itemName: 'Margherita', productCode: 'CF-24', quantity: 3, source: 'extra', included: false, price: 0, notes: '' };
    await ctx.db.execute(sql`insert into otoapp.beo_kitchen_plans (id, event_id, set_menu_enabled, menus, kitchen_ready_offset_minutes)
      values (${newId()}, ${id}, false, ${JSON.stringify({ kidsFoodTime: '14:00', kids: [coded, hidden], adults: [] })}::jsonb, 20)`);
    await ctx.db.execute(sql`alter view otoapp_v.event_packages rename to event_packages_slip_review_original`);
    try {
      await ctx.db.execute(sql`create view otoapp_v.event_packages as
        select event_id, core_branch_id, party_date, start_time, end_time, package,
               counts, add_ons, entertainment, set_menu, bar_items, kitchen, settlement,
               null::jsonb as kitchen_plan from otoapp_v.event_packages_slip_review_original`);
      const legacy = await readPartyPlan(ctx.db, { branchId: central, eventId: id });
      expect(legacy.kitchen!.setMenu.map((m) => m.name)).toEqual(['Margherita']);
      await runPartySlipsJob(ctx.db, atBangkok(T, '18:10'));
      // Staff remove the only published food; this genuine removal already gets its VOID.
      await ctx.db.execute(sql`update otoapp.beo_kitchen_plans set menus = jsonb_set(menus, '{kids}', ${JSON.stringify([hidden])}::jsonb) where event_id = ${id}`);
      await runPartySlipsJob(ctx.db, atBangkok(T, '18:11'));
      const rows = await changesOf(id);
      expect(rows.map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void']]);
      expect(docOf(rows[0]!).details).toEqual([PARTY_PLAN_CHANGED]);
      const mark = (await baselinesOf(id)).find((m) => m.station === 'kitchen')!;
      expect((mark.held as { composeInput: { plan: unknown } }).composeInput.plan).not.toBeNull();
      if (historical) {
        const held = mark.held as Record<string, unknown>;
        await ctx.db.update(partySlipBaseline).set({ held: { ...held, composeInput: undefined } }).where(eq(partySlipBaseline.id, mark.id));
      }
    } finally {
      await ctx.db.execute(sql`drop view if exists otoapp_v.event_packages`);
      await ctx.db.execute(sql`alter view otoapp_v.event_packages_slip_review_original rename to event_packages`);
    }
    // Only the publication expanded. Empty paper is not proof that this hidden line was newly requested.
    expect((await readPartyPlan(ctx.db, { branchId: central, eventId: id })).kitchen!.setMenu.some((m) => m.name === hidden.itemName)).toBe(true);
    await runPartySlipsJob(ctx.db, atBangkok(T, '18:12'));
    expect((await changesOf(id)).map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void']]);
  });
});

// =============================================================================
// SCRUM-1200 — the till that made the booking sends its slips; either till can
// =============================================================================

describe('SCRUM-1200 — a party’s slips go through the till that made the booking; either till can send them', () => {
  /** The booking's audit row, as POST /parties/bookings writes it at a till. */
  const bookedAt = (eventId: string, stationId: string) =>
    ctx.db.insert(auditLog).values({
      id: newId(),
      operatorId,
      branchId: central,
      action: PARTY_BOOKED_AT_TILL_ACTION,
      entityType: 'party',
      entityId: eventId,
      after: { id: eventId, stationId },
    });
  /** The stations each of a party's printed slips went through. */
  const jobStationsOf = async (eventId: string) => {
    const rows = await slipsOf(eventId);
    const jobs = await ctx.db.select().from(printJob).where(inArray(printJob.id, rows.map((r) => r.printJobId!).filter(Boolean)));
    return rows.map((r) => [r.run, r.station, r.status, jobs.find((j) => j.id === r.printJobId)?.stationId ?? null]);
  };
  const c2Roles: string[] = [];

  beforeAll(async () => {
    // Counter 2 reaches the same kitchen printer as Till 1: here, its own receipt printer (its bar printer it has).
    const roles = await ctx.db.select().from(stationDevice).where(eq(stationDevice.stationId, c2.id));
    const receipt = roles.find((r) => r.role === 'receipt');
    for (const role of ['kitchen', 'bar'] as const) {
      if (roles.some((r) => r.role === role)) continue;
      const id = newId();
      await ctx.db.insert(stationDevice).values({ id, stationId: c2.id, role, deviceId: receipt!.deviceId });
      c2Roles.push(id);
    }
  });

  afterAll(async () => {
    await ctx.db.delete(stationDevice).where(inArray(stationDevice.id, c2Roles));
    await setBoxUp(c2.boxId!, false);
    await setBoxUp(t1.boxId!, true);
    await nameStation(t1.id);
  });

  it('the action the booking is recorded under is the one the routing reads', () => {
    expect(PARTY_BOOKED_AT_TILL_ACTION).toBe(PARTY_BOOKING_ACTION);
  });

  it('booked at Counter 2: the job prints through Counter 2, whatever station the branch names; the page names it', async () => {
    await nameStation(t1.id);
    await setBoxUp(c2.boxId!, true);
    const id = await appParty({ id: newId(), title: 'ZZ TEST booked at Counter 2', date: T, slipsTime: '12:00' });
    await bookedAt(id, c2.id);
    await runPartySlipsJob(ctx.db, atBangkok(T, '12:00'));
    expect(await jobStationsOf(id)).toEqual([
      [1, 'kitchen', 'printed', c2.id],
      [1, 'bar', 'printed', c2.id],
    ]);
    // The box told to print them is Counter 2's.
    const commands = await ctx.db.select().from(boxCommand).where(eq(boxCommand.boxId, c2.boxId!));
    for (const r of await slipsOf(id)) {
      expect(commands.some((c) => (c.payload as { printJobId?: string }).printJobId === r.printJobId)).toBe(true);
    }
    const page = await detail(id);
    expect(page.body.slips).toMatchObject({
      station: { id: c2.id, name: c2.name },
      waitingForTill: false,
      latest: { kitchen: { status: 'printed', tillName: c2.name }, bar: { status: 'printed', tillName: c2.name } },
    });
  });

  it('booked at Counter 2 with its box down: the job prints through the other till online, once', async () => {
    await setBoxUp(c2.boxId!, false);
    const id = await appParty({ id: newId(), title: 'ZZ TEST Counter 2 down', date: T, slipsTime: '12:01' });
    await bookedAt(id, c2.id);
    await runPartySlipsJob(ctx.db, atBangkok(T, '12:01'));
    expect(await jobStationsOf(id)).toEqual([
      [1, 'kitchen', 'printed', t1.id],
      [1, 'bar', 'printed', t1.id],
    ]);
    // The next tick, with Counter 2 back, prints nothing again.
    await setBoxUp(c2.boxId!, true);
    const again = await runPartySlipsJob(ctx.db, atBangkok(T, '12:02'));
    expect(again.alreadyPrinted).toBeGreaterThanOrEqual(1);
    expect(await slipsOf(id)).toHaveLength(2);
  });

  it('booked at Counter 2, online but without a kitchen printer: the run goes through the till online that has every printer it needs', async () => {
    await setBoxUp(c2.boxId!, true);
    const [kitchenRole] = await ctx.db
      .select()
      .from(stationDevice)
      .where(and(eq(stationDevice.stationId, c2.id), eq(stationDevice.role, 'kitchen')));
    await ctx.db.delete(stationDevice).where(eq(stationDevice.id, kitchenRole!.id));
    try {
      const id = await appParty({ id: newId(), title: 'ZZ TEST Counter 2 no kitchen', date: T, slipsTime: '12:07' });
      await bookedAt(id, c2.id);
      await runPartySlipsJob(ctx.db, atBangkok(T, '12:07'));
      expect(await jobStationsOf(id)).toEqual([
        [1, 'kitchen', 'printed', t1.id],
        [1, 'bar', 'printed', t1.id],
      ]);
    } finally {
      await ctx.db.insert(stationDevice).values(kitchenRole!);
    }
  });

  it('two tills online and two ticks at once: one run, through one till', async () => {
    await setBoxUp(c2.boxId!, true);
    const id = await appParty({ id: newId(), title: 'ZZ TEST both up', date: T, slipsTime: '12:03' });
    await bookedAt(id, c2.id);
    await Promise.all([runPartySlipsJob(ctx.db, atBangkok(T, '12:03')), runPartySlipsJob(ctx.db, atBangkok(T, '12:03'))]);
    expect(await jobStationsOf(id)).toEqual([
      [1, 'kitchen', 'printed', c2.id],
      [1, 'bar', 'printed', c2.id],
    ]);
  });

  it('booked in the OTO App: the station the branch names goes first; with none named, the lowest-named till online', async () => {
    await setBoxUp(c2.boxId!, true);
    await nameStation(t1.id);
    const named = await appParty({ id: newId(), title: 'ZZ TEST app booked, named', date: T, slipsTime: '12:04' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '12:04'));
    expect((await jobStationsOf(named)).map((r) => r[3])).toEqual([t1.id, t1.id]);
    expect((await detail(named)).body.slips?.station).toEqual({ id: t1.id, name: t1.name });

    await nameStation(null);
    const unnamed = await appParty({ id: newId(), title: 'ZZ TEST app booked, none named', date: T, slipsTime: '12:05' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '12:05'));
    // "Counter 2" before "Reception Till 1".
    expect((await jobStationsOf(unnamed)).map((r) => r[3])).toEqual([c2.id, c2.id]);
    const page = await detail(unnamed);
    expect(page.body.slips).toMatchObject({ station: null, waitingForTill: false });

    // The named station's box down: the lowest-named till online.
    await nameStation(t1.id);
    await setBoxUp(t1.boxId!, false);
    try {
      const down = await appParty({ id: newId(), title: 'ZZ TEST named down', date: T, slipsTime: '12:06' });
      await runPartySlipsJob(ctx.db, atBangkok(T, '12:06'));
      expect((await jobStationsOf(down)).map((r) => r[3])).toEqual([c2.id, c2.id]);
    } finally {
      await setBoxUp(t1.boxId!, true);
    }
  });

  it('"Print party slips now" goes through the till it is pressed at, wherever the party was booked', async () => {
    await setBoxUp(c2.boxId!, true);
    await nameStation(t1.id);
    const id = await appParty({ id: newId(), title: 'ZZ TEST pressed', date: T, slipsTime: '23:59' });
    await bookedAt(id, t1.id);
    const atCounter = await printNow(id, { stationId: c2.id });
    expect(atCounter.status, JSON.stringify(atCounter.body)).toBe(200);
    expect(atCounter.body.printed.map((r) => [r.status, r.tillName])).toEqual([
      ['printed', c2.name],
      ['printed', c2.name],
    ]);
    // Pressed at Counter 2 with its box down: still Counter 2's, queued for when it is back.
    await setBoxUp(c2.boxId!, false);
    const down = await printNow(id, { stationId: c2.id });
    expect(down.body.printed.map((r) => [r.run, r.status, r.tillName])).toEqual([
      [2, 'printed', c2.name],
      [2, 'printed', c2.name],
    ]);
    // Pressed at Till 1.
    const atTill = await printNow(id, { stationId: t1.id });
    expect(atTill.body.printed.map((r) => [r.run, r.status, r.tillName])).toEqual([
      [3, 'printed', t1.name],
      [3, 'printed', t1.name],
    ]);
    expect((await jobStationsOf(id)).map((r) => r[3])).toEqual([c2.id, c2.id, c2.id, c2.id, t1.id, t1.id]);
    // A press is never the job's run: the slip time still prints once.
    expect((await slipsOf(id)).every((r) => r.trigger === 'reprint')).toBe(true);
  });

  it('pressed at a station with no kitchen or bar printer: recorded no printer there, nothing queued, the station named', async () => {
    const [booth] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'B1')));
    const id = await appParty({ id: newId(), title: 'ZZ TEST booth press', date: T, slipsTime: '23:59' });
    const res = await printNow(id, { stationId: booth!.id });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.printed.map((r) => [r.status, r.printJobId, r.tillName])).toEqual([
      ['no_printer', null, booth!.name],
      ['no_printer', null, booth!.name],
    ]);
  });

  it('a station of another park named on a press is not this park’s: the press goes the automatic way', async () => {
    await setBoxUp(c2.boxId!, false);
    await nameStation(t1.id);
    const [away] = await ctx.db.select().from(station).where(eq(station.branchId, chalong)).limit(1);
    const id = await appParty({ id: newId(), title: 'ZZ TEST away station', date: T, slipsTime: '23:59' });
    const res = await printNow(id, { stationId: away!.id });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.printed.map((r) => [r.status, r.tillName])).toEqual([
      ['printed', t1.name],
      ['printed', t1.name],
    ]);
  });
});
