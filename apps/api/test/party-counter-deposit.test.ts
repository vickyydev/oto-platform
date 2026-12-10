import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auditLog,
  box,
  boxCommand,
  branch,
  partyEdit,
  partyPayment,
  partySettlement,
  paymentAttempt,
  paymentMethod,
  printJob,
  sale as saleTable,
  station,
} from '@oto/db';
import {
  PARTY_DEPOSIT_CARRY,
  PARTY_DEPOSIT_TENDER,
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  addDaysToIsoDate,
  applyEndOfDayEntries,
  expectedDrawerCash,
  businessDate,
  formatTHB,
  PARTY_DEPOSIT_SLIP_NOT_TAX_INVOICE,
  type PartyDepositSlipDocument,
  type PartyDepositSlipReprintAnswer,
  newId,
  parseDayStart,
  saleReceiptDocument,
  type EndOfDayRecord,
  type EventDetailAnswer,
  type PartySettleAnswer,
  type PartySettlePreviewAnswer,
  type PartyWriteAnswer,
} from '@oto/shared';
import type {
  DirectoryEventEditAnswer,
  DirectoryEventEditBody,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { partyFactsOf } from '../src/services/analytics-parties';
import { partyDepositOf } from '../src/services/party-deposit';
import { liveBill } from '../src/services/parties';
import { DEPOSIT_SLIP_NO_PRINTER, partyMoneyOf } from '../src/services/party-deposit-slip';
import { PARTY_DEPOSIT_CARRIED_ACTION } from '../src/services/party-settlement';
import { buildPrintDocument, salePrintSnapshotOf } from '../src/services/sale-printing';
import {
  ADMIN,
  CENTRAL_BRANCH_CODE,
  CHALONG_BRANCH_CODE,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1100 (H1, decision D32 A) — A DEPOSIT TAKEN AT THE POS.
 *
 * BUILD_PLAN.md §3.2 and the H risk row of §9 ("a counter deposit counted
 * twice (End of Day and settlement) or lost on refund"). The money rules, each
 * pinned here:
 *
 *   - one deposit, one figure: the POS party page, the settlement quote, the
 *     OTO App's record (its own write code, `eventWrites.ts`, run against its
 *     own tables) and the deposit answer the BEO reads all say the same;
 *   - never counted twice: End of Day counts it on `party_prepay` on the day it
 *     is taken; the settlement records it as "Deposit (paid in advance)" on a
 *     tender no line counts, and it is never tab money;
 *   - never lost: a write-back that waits, or a party the app changed since,
 *     keeps it in the deposit; a refund of the settlement keeps it with the party;
 *   - the same press again (offline retry, same id) records it once;
 *   - refused in words: zero, negative, part baht, more than is owed, a card or
 *     a QR, a deposit that moved, a cancelled or a settled party.
 *
 * The OTO App is as real as E4 makes it (`events-e4.test.ts`): its tables from
 * its own migrations, and the directory the api calls is the app's own write
 * code. The plan view is the contract's columns over a table, as the settlement
 * suites build it, with its deposit read from the app's own `otoapp_v.events`
 * so a write-back moves the plan's deposit exactly as on staging.
 */

let ctx: TestContext;
let central: string;
let operatorId: string;
let till: string;
let reception: string;
let admin: string;
let T: string;
let appPool: pg.Pool;

const appTenant = newId();
const appCentral = newId();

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
  included_lines: [{ label: "Kids' table reserved for 3 hours" }, { label: 'Birthday set menu' }],
};

// --- The OTO App's directory, from its own source ------------------------------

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

type Plan = 'app' | 'unreachable';
const editPlan: Plan[] = [];
const editCalls: Array<{ eventId: string; body: DirectoryEventEditBody }> = [];

const unused = async () =>
  ({ ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const });

const directory: OtoAppDirectory = {
  configured: true,
  checkinAttendee: unused,
  addAttendee: unused,
  async editEvent(eventId, body): Promise<DirectoryOutcome<DirectoryEventEditAnswer>> {
    editCalls.push({ eventId, body });
    if ((editPlan.shift() ?? 'app') === 'unreachable') {
      return { ok: false, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'The OTO App did not answer', retryable: true };
    }
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    const outcome = await appWrites.editPartyEvent(appPool, event, body);
    if (outcome.ok) return { ok: true, status: outcome.status, body: outcome.body };
    return { ok: false, status: outcome.status, code: `OTOAPP_${outcome.error.toUpperCase()}`, message: outcome.message, retryable: outcome.status >= 500 };
  },
};

// --- Helpers ---------------------------------------------------------------------

async function call<T>(
  method: 'GET' | 'POST',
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

/** A party in the OTO App, as the app writes it: a deposit already paid (by link) in whole baht. */
async function appParty(o: { id: string; title: string; date: string; totalThb: number; depositThb: number; status?: string }) {
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, prepayment_date, child_name, parent_name, whatsapp_phone_e164,
      kid_turning_age, num_children, num_adults, location_text, status, created_at, updated_at)
    values (
      ${o.id}, ${appTenant}, ${appCentral}, 'birthday', ${o.title}, ${o.date}, '13:00', '16:00',
      ${o.totalThb}, ${o.depositThb || null}, ${o.depositThb ? T : null}, 'ZZ TEST Mila', 'ZZ TEST Family', '+66800000000',
      6, 10, 4, 'Party room 1', ${o.status ?? 'upcoming'},
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
}

/** Its plan, in the contract's columns; the deposit is the app's own figure (the view joins it). */
async function appPlan(eventId: string, date: string) {
  await ctx.db.execute(sql`
    insert into zz_party_contract.event_packages values (
      ${eventId}, ${central}::uuid, ${date}::date, '13:00'::time, '16:00'::time,
      ${JSON.stringify(FLORESTA)}::jsonb,
      ${JSON.stringify({ kids_expected: 10, adults_expected: 4 })}::jsonb,
      '[]'::jsonb, '[]'::jsonb,
      ${JSON.stringify([{ product_code: 'CF-24', name: 'Margherita', qty: 1, choice_group: 'pizza', chosen_option: 'margherita', note: null }])}::jsonb,
      '[]'::jsonb,
      ${JSON.stringify({ kids_food_time: '14:00', adults_food_time: '14:30', ready_offset_minutes: 20, slips_time: '11:00' })}::jsonb)`);
}

async function newParty(o: { title: string; depositThb: number; status?: string; days?: number }) {
  const id = newId();
  const date = addDaysToIsoDate(T, o.days ?? 10);
  await appParty({ id, title: o.title, date, totalThb: 16_900, depositThb: o.depositThb, ...(o.status ? { status: o.status } : {}) });
  await appPlan(id, date);
  return id;
}

/** What the app holds: its own figure (the one deposit, as `otoapp_v.events` reads it). */
async function appDeposit(id: string): Promise<{ satang: number; day: string | null; billing: number | null }> {
  const res = await ctx.db.execute<{ satang: string | null; day: string | null; billing: number | null }>(sql`
    select ev.deposit_satang as satang, ev.deposit_date as day,
           (select b.deposit_paid_amount from otoapp.beo_event_billing b where b.event_id = ${id}) as billing
      from otoapp_v.events ev where ev.id = ${id}`);
  const row = res.rows[0]!;
  return { satang: Number(row.satang ?? 0), day: row.day, billing: row.billing };
}

function depositBody(o: {
  paymentId?: string;
  amount: number;
  method?: string;
  kind?: string;
  tendered?: number;
  expected?: number;
  reference?: string;
  stationId?: string;
}) {
  return {
    branchId: central,
    stationId: o.stationId ?? till,
    paymentId: o.paymentId ?? newId(),
    actionId: newId(),
    amountSatang: o.amount,
    tender: {
      method: o.method ?? 'cash',
      kind: o.kind ?? (o.method === 'card' ? 'card' : o.method === 'promptpay' ? 'qr' : o.method && o.method !== 'cash' ? 'other' : 'cash'),
      ...(o.tendered !== undefined ? { tenderedSatang: o.tendered } : {}),
      ...(o.reference ? { reference: o.reference } : {}),
    },
    ...(o.expected !== undefined ? { expectedDepositSatang: o.expected } : {}),
  };
}

const takeDeposit = (id: string, body: ReturnType<typeof depositBody>, headers: Record<string, string> = {}) =>
  call<PartyWriteAnswer & { error?: { code: string; message: string; details?: Record<string, unknown> } }>(
    'POST',
    reception,
    `/parties/${id}/deposits`,
    body,
    headers,
  );

const getParty = (id: string) => call<EventDetailAnswer>('GET', reception, `/parties/${id}?branchId=${central}`);

const preview = (id: string) =>
  call<PartySettlePreviewAnswer>('POST', reception, `/parties/${id}/settle/preview`, {
    branchId: central,
    stationId: till,
    kids: 10,
    adults: 4,
    socksGiven: 0,
    addOnIds: [],
    entertainmentIds: [],
  });

const settle = (id: string) =>
  call<PartySettleAnswer & { error?: { code: string } }>('POST', reception, `/parties/${id}/settle`, {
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

async function finalise(saleId: string, payload: Record<string, unknown>) {
  const res = await ctx.app.inject({
    method: 'POST',
    url: `/sales/${saleId}/finalise`,
    payload,
    headers: { cookie: reception, 'x-oto-action-id': newId() },
  });
  return { status: res.statusCode, body: res.json() as Record<string, unknown> & { finalised: boolean } };
}

async function endOfDay(date: string): Promise<EndOfDayRecord> {
  const res = await call<EndOfDayRecord>('GET', reception, `/branches/${central}/end-of-day?date=${date}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}
const line = (rec: EndOfDayRecord, channel: string) => rec.lines.find((l) => l.channel === channel)?.expectedSatang ?? 0;

async function depositRows(eventId: string) {
  return ctx.db
    .select({ payment: partyPayment, attempt: paymentAttempt })
    .from(partyPayment)
    .innerJoin(paymentAttempt, eq(paymentAttempt.id, partyPayment.paymentAttemptId))
    .where(eq(partyPayment.otoappEventId, eventId));
}

/** The deposit's own audit rows: its slip's (SCRUM-1200) are asserted on their own below. */
async function auditOf(entityId: string) {
  return (await ctx.db.select().from(auditLog).where(eq(auditLog.entityId, entityId))).filter(
    (row) => !row.action.startsWith('party.deposit_slip'),
  );
}

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  operatorId = hkt!.operatorId;
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));

  // The park's bank transfer: a configured "Other" tender, as the Console sets one up.
  await ctx.db.insert(paymentMethod).values({ id: newId(), operatorId, code: 'zz_bank_transfer', label: 'ZZ TEST Bank transfer', kind: 'other', enabled: true, sortOrder: 90 });

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1100')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central})`);
  // The plan's columns over a table; its deposit is the app's own one figure, read live.
  await ctx.db.execute(
    sql.raw(`
    create schema zz_party_contract;
    create table zz_party_contract.event_packages (
      event_id varchar not null, core_branch_id uuid, party_date date, start_time time, end_time time,
      package jsonb, counts jsonb, add_ons jsonb, entertainment jsonb, set_menu jsonb, bar_items jsonb,
      kitchen jsonb);
    drop view if exists otoapp_v.event_packages;
    create view otoapp_v.event_packages as
      select p.*, jsonb_build_object('deposit_satang', coalesce(ev.deposit_satang, 0), 'pos_sale_id', null) as settlement
        from zz_party_contract.event_packages p
        left join otoapp_v.events ev on ev.id::varchar = p.event_id;`),
  );
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;
}, 300_000);

afterAll(async () => {
  await appPool?.end();
  await ctx?.close();
  await teardownAll();
});

beforeEach(() => {
  editPlan.length = 0;
  editCalls.length = 0;
});

// =============================================================================

describe('SCRUM-1100 H1 — a cash deposit at the POS is the one deposit, counted once', () => {
  let id: string;
  let eodBefore: EndOfDayRecord;
  let quoteBefore: PartySettlePreviewAnswer['quote'];
  const paymentId = newId();
  let firstAnswer: PartyWriteAnswer;

  beforeAll(async () => {
    // ฿2,000 already paid by link: the app's one deposit.
    id = await newParty({ title: 'ZZ TEST H1 Mila turns 6', depositThb: 2_000 });
  });

  it('takes ฿3,000 in cash at the counter: a real tender, the drawer opens, the deposit becomes ฿5,000 everywhere', async () => {
    eodBefore = await endOfDay(T);
    const shown = await preview(id);
    expect(shown.status, JSON.stringify(shown.body)).toBe(200);
    quoteBefore = shown.body.quote;
    expect(quoteBefore.depositSatang).toBe(200_000);

    const res = await takeDeposit(id, depositBody({ paymentId, amount: 300_000, tendered: 500_000, expected: 200_000 }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    firstAnswer = res.body;
    expect(res.body.replayed).toBe(false);
    expect(res.body.deposit).toMatchObject({ id: paymentId, amountSatang: 300_000, method: 'cash', kind: 'cash' });
    expect(res.body.deposit!.writeBack).toMatchObject({ syncState: 'synced' });
    // The POS party page: the deposit is ฿5,000, once, and never tab money.
    expect(res.body.party.party).toMatchObject({ depositSatang: 500_000, payments: [] });
    expect(res.body.party.party!.deposits).toHaveLength(1);
    expect(res.body.party.party!.bill).toMatchObject({ depositSatang: 500_000, paidSatang: 0 });

    // The money: one attempt at this counter, cash, its change; the drawer opens once.
    const rows = await depositRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payment).toMatchObject({ kind: 'deposit', stationId: till, additionalBillId: null });
    expect(rows[0]!.attempt).toMatchObject({
      method: 'cash',
      methodCode: 'cash',
      stationId: till,
      saleId: null,
      amountSatang: 300_000,
      tenderedSatang: 500_000,
      changeSatang: 200_000,
      businessDate: T,
      status: 'approved',
    });
    const kicks = await ctx.db
      .select()
      .from(boxCommand)
      .where(and(eq(boxCommand.kind, 'drawer_kick'), sql`${boxCommand.payload}->>'attemptId' = ${rows[0]!.attempt.id}`));
    expect(kicks).toHaveLength(1);

    // Written back to the OTO App as part of the ONE deposit: ฿2,000 by link + ฿3,000 at the POS.
    expect(editCalls).toHaveLength(1);
    expect(editCalls[0]!.body).toMatchObject({ fact: 'pos_deposit', fields: { prepaymentAmountThb: 5_000 } });
    expect(Object.keys(editCalls[0]!.body.fields).sort()).toEqual(['prepaymentAmountThb', 'prepaymentDate']);
    expect(await appDeposit(id)).toMatchObject({ satang: 500_000 });
  });

  it('the audit row names the money and the deposit before and after', async () => {
    const rows = await auditOf(paymentId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: 'party.deposit', entityType: 'party_payment', branchId: central });
    expect(rows[0]!.before).toMatchObject({ depositSatang: 200_000 });
    expect(rows[0]!.after).toMatchObject({
      eventId: id,
      amountSatang: 300_000,
      method: 'cash',
      depositSatang: 500_000,
      stationId: till,
      businessDate: T,
    });
  });

  it('End of Day counts it on party prepayments on the day it is taken, never on the cash line', async () => {
    const after = await endOfDay(T);
    expect(line(after, 'party_prepay')).toBe(line(eodBefore, 'party_prepay') + 300_000);
    expect(line(after, 'cash')).toBe(line(eodBefore, 'cash'));
    expect(expectedDrawerCash(after.lines)).toBe(expectedDrawerCash(eodBefore.lines) + 300_000);
    const balanced = applyEndOfDayEntries(after, {
      actuals: after.lines.map(l => ({ channel: l.channel, actualSatang: l.expectedSatang })),
      countedSatang: after.cashCount.floatSatang! + expectedDrawerCash(after.lines),
      floatLeftSatang: after.floatLeftSatang,
      vouchers: after.vouchers,
    });
    expect(balanced.cashCount.cashIncomeSatang).toBe(expectedDrawerCash(after.lines));
    expect(balanced.totalDifferenceSatang).toBe(0);
    expect(balanced.totalActualSatang).toBe(balanced.totalExpectedSatang);
    // The party is held ten days on: nothing lands on its day.
    expect(line(await endOfDay(addDaysToIsoDate(T, 10)), 'party_prepay')).toBe(0);
  });

  it('the settlement quote and the BEO read the same ฿5,000', async () => {
    const shown = await preview(id);
    expect(shown.status).toBe(200);
    expect(shown.body.quote.depositSatang).toBe(500_000);
    expect(shown.body.quote.balanceSatang).toBe(quoteBefore.balanceSatang - 300_000);
    const answer = await partyDepositOf(ctx.db, { operatorId, eventId: id });
    expect(answer.posDeposits).toEqual([
      expect.objectContaining({ id: paymentId, amountSatang: 300_000, methodCode: 'cash', businessDate: T, writeBack: expect.objectContaining({ syncState: 'synced' }) }),
    ]);
  });

  it('the same press again (an offline retry, the same id) records it once', async () => {
    const eod = await endOfDay(T);
    const again = await takeDeposit(id, depositBody({ paymentId, amount: 300_000, tendered: 500_000, expected: 200_000 }));
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.headers['x-oto-replay']).toBe('true');
    expect(again.body.replayed).toBe(true);
    expect(again.body.deposit).toMatchObject({ id: paymentId, amountSatang: 300_000 });
    expect(await depositRows(id)).toHaveLength(1);
    expect(await auditOf(paymentId)).toHaveLength(1);
    expect(await appDeposit(id)).toMatchObject({ satang: 500_000 });
    expect(line(await endOfDay(T), 'party_prepay')).toBe(line(eod, 'party_prepay'));
    // The same Idempotency-Key twice answers the first answer.
    const key = newId();
    const body = depositBody({ amount: 10_000, expected: 500_000 });
    const one = await takeDeposit(id, body, { 'idempotency-key': key });
    const two = await takeDeposit(id, body, { 'idempotency-key': key });
    expect(one.status, JSON.stringify(one.body)).toBe(200);
    expect(two.status).toBe(200);
    expect(two.body.deposit).toEqual(one.body.deposit);
    expect(await depositRows(id)).toHaveLength(2);
    expect(await appDeposit(id)).toMatchObject({ satang: 510_000 });
    expect(firstAnswer.deposit!.id).toBe(paymentId);
  });

  it('settling records it as "Deposit (paid in advance)", never as tab money, and End of Day does not count it again', async () => {
    const eod = await endOfDay(T);
    const shown = await preview(id);
    const res = await settle(id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.quote.depositSatang).toBe(510_000);
    const sale = res.body.sale;
    const attempts = await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, sale.id));
    const deposit = attempts.filter((a) => a.methodCode === PARTY_DEPOSIT_TENDER.code);
    expect(deposit).toHaveLength(1);
    expect(deposit[0]).toMatchObject({ amountSatang: 510_000, stationId: null });
    expect(sale.outstandingSatang).toBe(shown.body.quote.balanceSatang);
    const paid = await finalise(sale.id, { method: 'cash', tenderedSatang: sale.outstandingSatang });
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect(paid.body.finalised).toBe(true);
    const after = await endOfDay(T);
    // The deposit stays where it was counted, once; the balance is on the cash line.
    expect(line(after, 'party_prepay')).toBe(line(eod, 'party_prepay'));
    expect(line(after, 'cash')).toBe(line(eod, 'cash') + sale.outstandingSatang);
  });

  it('a settled party takes no deposit', async () => {
    const res = await takeDeposit(id, depositBody({ amount: 10_000 }));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'PARTY_DEPOSIT_SETTLED' });
  });

  it('a refund of the settlement keeps the POS deposit with the party, for the next settlement', async () => {
    const eod = await endOfDay(T);
    const [held] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.otoappEventId, id));
    const refund = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${held!.saleId}/refunds`,
      headers: { cookie: admin, 'idempotency-key': newId() },
      payload: { mode: 'whole', reason: 'ZZ TEST H1 party cancelled', actionId: newId() },
    });
    expect(refund.statusCode, refund.body).toBe(200);
    expect(refund.json().refund).toMatchObject({ retainedPartyDepositSatang: 510_000 });
    // The deposit is the party's, whole: the next settlement records it again.
    const again = await preview(id);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.quote.depositSatang).toBe(510_000);
    expect(await appDeposit(id)).toMatchObject({ satang: 510_000 });
    // End of Day: the refund gives back the cash the till took; the deposit's line is untouched.
    const after = await endOfDay(T);
    expect(line(after, 'party_prepay')).toBe(line(eod, 'party_prepay'));
  });
});

describe('SCRUM-1100 H1 — refused in words, nothing taken', () => {
  let id: string;
  beforeAll(async () => {
    id = await newParty({ title: 'ZZ TEST H1 refusals', depositThb: 0 });
  });

  async function refused(body: ReturnType<typeof depositBody>, status: number, code: string) {
    const before = (await depositRows(id)).length;
    const res = await takeDeposit(id, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    expect(res.body.error?.code).toBe(code);
    expect(res.body.error?.message).toMatch(/Nothing was taken|deposit/);
    expect((await depositRows(id)).length).toBe(before);
    return res;
  }

  it('zero, negative and part-baht amounts', async () => {
    await refused(depositBody({ amount: 0 }), 400, 'PARTY_DEPOSIT_AMOUNT');
    await refused(depositBody({ amount: -100_000 }), 400, 'PARTY_DEPOSIT_AMOUNT');
    await refused(depositBody({ amount: 100_050 }), 400, 'PARTY_DEPOSIT_AMOUNT');
  });

  it('more than is still to pay, with the figure the till should show', async () => {
    const owed = (await preview(id)).body.quote.balanceSatang;
    const res = await refused(depositBody({ amount: owed + 100 }), 409, 'PARTY_DEPOSIT_TOO_MUCH');
    expect(res.body.error?.details).toMatchObject({ stillToPaySatang: owed });
    expect(res.body.error?.message).toContain(`฿${(owed / 100).toLocaleString('en-US')}`);
  });

  it('a QR, or a card with no approval code off its slip (they go by the payment link)', async () => {
    await refused(depositBody({ amount: 100_000, method: 'card' }), 409, 'PARTY_DEPOSIT_TENDER');
    await refused(depositBody({ amount: 100_000, method: 'promptpay' }), 409, 'PARTY_DEPOSIT_TENDER');
  });

  it('a deposit that moved since the till showed it', async () => {
    await refused(depositBody({ amount: 100_000, expected: 50_000 }), 409, 'PARTY_DEPOSIT_CHANGED');
  });

  it('a cancelled party', async () => {
    const cancelled = await newParty({ title: 'ZZ TEST H1 cancelled', depositThb: 0, status: 'cancelled' });
    const res = await takeDeposit(cancelled, depositBody({ amount: 100_000 }));
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error?.code).toBe('PARTY_DEPOSIT_CANCELLED');
    expect(await depositRows(cancelled)).toHaveLength(0);
  });

  it('an id already used by a payment of another party', async () => {
    const other = await newParty({ title: 'ZZ TEST H1 other', depositThb: 0 });
    const paymentId = newId();
    expect((await takeDeposit(other, depositBody({ paymentId, amount: 100_000 }))).status).toBe(200);
    const res = await takeDeposit(id, depositBody({ paymentId, amount: 100_000 }));
    expect(res.status).toBe(409);
    expect(res.body.error?.code).toBe('PAYMENT_ID_IN_USE');
  });
});

describe("SCRUM-1200 — a deposit pays towards the party's whole bill: beyond the package it is carried to the tab", () => {
  let id: string;
  let packageTotal: number;
  let wholeDeposit: number;
  let saleId: string;
  let settlementId: string;
  const carryOf = (party: EventDetailAnswer['event']['party']) =>
    (party?.payments ?? []).filter((p) => p.method === PARTY_DEPOSIT_CARRY.code);

  beforeAll(async () => {
    id = await newParty({ title: 'ZZ TEST deposit carried to the tab', depositThb: 2_000 });
    const charged = await call('POST', reception, `/parties/${id}/charges`, {
      branchId: central,
      stationId: till,
      chargeId: newId(),
      kind: 'fnb',
      totalSatang: 300_000,
      items: [{ name: 'ZZ TEST guests food', qty: 1, lineTotalSatang: 300_000 }],
    });
    expect(charged.status, JSON.stringify(charged.body)).toBe(200);
  });

  it("refuses a deposit above the whole bill (the package's balance and the tab's orders), and takes one above the package", async () => {
    const quote = (await preview(id)).body.quote;
    packageTotal = quote.totalSatang;
    const packageBalance = packageTotal - 200_000;
    expect(quote.depositSatang).toBe(200_000);
    expect(quote.depositCarriedSatang).toBeUndefined();
    const wholeLeft = packageBalance + 300_000;

    // Above the whole bill as it stands: refused in plain words, nothing taken.
    const over = await takeDeposit(id, depositBody({ amount: wholeLeft + 100 }));
    expect(over.status, JSON.stringify(over.body)).toBe(409);
    expect(over.body.error?.code).toBe('PARTY_DEPOSIT_TOO_MUCH');
    expect(over.body.error?.message).toContain(`more than the ฿${(wholeLeft / 100).toLocaleString('en-US')} still to pay`);
    expect(over.body.error?.details).toMatchObject({ stillToPaySatang: wholeLeft });
    expect(await depositRows(id)).toHaveLength(0);

    // Above the package's balance, inside the whole bill: taken.
    const amount = packageBalance + 100_000;
    const taken = await takeDeposit(id, depositBody({ amount, tendered: amount }));
    expect(taken.status, JSON.stringify(taken.body)).toBe(200);
    wholeDeposit = 200_000 + amount;

    // What is left is the tab's ฿2,000: a deposit above it is refused, the figure named.
    const more = await takeDeposit(id, depositBody({ amount: 200_100 }));
    expect(more.status, JSON.stringify(more.body)).toBe(409);
    expect(more.body.error?.details).toMatchObject({ stillToPaySatang: 200_000 });

    // The preview: the package's total from the deposit, the rest to be carried.
    const after = (await preview(id)).body.quote;
    expect(after).toMatchObject({ depositSatang: packageTotal, depositCarriedSatang: 100_000, balanceSatang: 0 });
  });

  it('settling pays the package from the deposit and carries the rest onto the tab as a payment, once and audited', async () => {
    const settled = await settle(id);
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    expect(settled.body.quote).toMatchObject({ depositSatang: packageTotal, depositCarriedSatang: 100_000, balanceSatang: 0 });
    saleId = settled.body.sale.id;
    settlementId = settled.body.settlement.id;
    // Closed at once: the deposit pays the whole sale, and only the package's part is on it.
    expect(settled.body.sale.status).toBe('finalised');
    const onSale = (await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, saleId))).filter(
      (a) => a.methodCode === PARTY_DEPOSIT_TENDER.code,
    );
    expect(onSale.map((a) => a.amountSatang)).toEqual([packageTotal]);

    const party = (await getParty(id)).body.event.party!;
    expect(carryOf(party)).toEqual([expect.objectContaining({ amountSatang: 100_000, takenBy: expect.any(String) })]);
    expect(party.settlement).toMatchObject({ id: settlementId, depositCarriedSatang: 100_000 });
    // Take balance asks only for what is left: the tab's ฿3,000 less the ฿1,000 carried.
    expect(party.bill).toMatchObject({ outstandingSatang: 200_000 });

    const audits = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, PARTY_DEPOSIT_CARRIED_ACTION), eq(auditLog.entityId, settlementId)));
    expect(audits).toHaveLength(1);
    expect(audits[0]!.after).toMatchObject({ saleId, wholeDepositSatang: wholeDeposit, onSaleSatang: packageTotal, carriedSatang: 100_000 });

    // A deposit slip composed now (a late QR deposit, a first slip at a reprint) reads the same figure:
    // the carry is counted once, as the tab's payment, never again from the preview.
    const money = await partyMoneyOf(ctx.db, { accountId: audits[0]!.actorAccountId!, operatorId }, central, await liveBill(ctx.db, central, id));
    expect(money.stillToPaySatang).toBe(200_000);

    // The settlement's receipt says it, under the deposit.
    const [saleRow] = await ctx.db.select().from(saleTable).where(eq(saleTable.id, saleId));
    const paper = saleReceiptDocument(await salePrintSnapshotOf(ctx.db, saleRow!));
    expect(paper.tenders).toContainEqual({ label: "Deposit carried to the party's tab", amount: formatTHB(100_000) });
  });

  it('Take balance takes only what is left, once; the carry is never counted as takings', async () => {
    const eod = await endOfDay(T);
    const takeBalance = (amountSatang: number) =>
      call<{ error?: { code: string }; payment?: { amountSatang: number } }>('POST', reception, `/parties/${id}/payments`, {
        branchId: central,
        stationId: till,
        paymentId: newId(),
        actionId: newId(),
        amountSatang,
        tender: { method: 'cash', kind: 'cash' },
      });
    const paid = await takeBalance(200_000);
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect(paid.body.payment).toMatchObject({ amountSatang: 200_000 });
    expect((await getParty(id)).body.event.party!.bill).toMatchObject({ outstandingSatang: 0 });
    // Nothing more is owed: a second press takes nothing.
    const again = await takeBalance(100_000);
    expect(again.status, JSON.stringify(again.body)).toBe(409);
    const after = await endOfDay(T);
    expect(line(after, 'cash')).toBe(line(eod, 'cash') + 200_000);
  });

  it("a refund of the settlement undoes the carry: the deposit is the party's again, whole", async () => {
    const refund = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/refunds`,
      headers: { cookie: admin, 'idempotency-key': newId() },
      payload: { mode: 'whole', reason: 'ZZ TEST carry refunded', actionId: newId() },
    });
    expect(refund.statusCode, refund.body).toBe(200);
    const party = (await getParty(id)).body.event.party!;
    expect(carryOf(party)).toEqual([]);
    const again = (await preview(id)).body.quote;
    expect(again.depositSatang + (again.depositCarriedSatang ?? 0)).toBe(wholeDeposit);
  });
});

describe('SCRUM-1100 H1 — bank transfer, and a write-back that waits', () => {
  it('a bank transfer: an "Other" tender with its reference, no drawer, counted once on its day', async () => {
    const id = await newParty({ title: 'ZZ TEST H1 transfer', depositThb: 0 });
    const eod = await endOfDay(T);
    const res = await takeDeposit(id, depositBody({ amount: 150_000, method: 'zz_bank_transfer', reference: 'ZZ TEST REF 1' }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const [row] = await depositRows(id);
    expect(row!.attempt).toMatchObject({ method: 'other', methodCode: 'zz_bank_transfer', stationId: till });
    const kicks = await ctx.db
      .select()
      .from(boxCommand)
      .where(and(eq(boxCommand.kind, 'drawer_kick'), sql`${boxCommand.payload}->>'attemptId' = ${row!.attempt.id}`));
    expect(kicks).toHaveLength(0);
    const after = await endOfDay(T);
    expect(line(after, 'party_prepay')).toBe(line(eod, 'party_prepay') + 150_000);
    expect(line(after, 'cash')).toBe(line(eod, 'cash'));
    expect(expectedDrawerCash(after.lines)).toBe(expectedDrawerCash(eod.lines));
    expect(after.lines.find(l => l.channel === 'party_prepay')?.partyTenders).toContainEqual({
      channel: 'method:zz_bank_transfer', amountSatang: 150_000,
    });
    expect(await appDeposit(id)).toMatchObject({ satang: 150_000 });
  });

  // SCRUM-1200: a card, as the till's party payment takes one by hand — the slip's approval code is the record.
  it('a card with its slip: settled with the approval code and TID, no drawer, counted once on party prepayments, never on a card line', async () => {
    const id = await newParty({ title: 'ZZ TEST 1200 card', depositThb: 0 });
    const eod = await endOfDay(T);
    const base = depositBody({ amount: 120_000, method: 'card' });
    const body = { ...base, tender: { ...base.tender, approvalCode: 'ZZ1200', tid: 'ZZTID01', last4: '4242' } };
    const res = await takeDeposit(id, body);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const [row] = await depositRows(id);
    expect(row!.payment.kind).toBe('deposit');
    expect(row!.attempt).toMatchObject({ method: 'card', stationId: till, approvalCode: 'ZZ1200', tid: 'ZZTID01' });
    expect(PAYMENT_ATTEMPT_TAKEN_STATUSES).toContain(row!.attempt.status);
    const kicks = await ctx.db
      .select()
      .from(boxCommand)
      .where(and(eq(boxCommand.kind, 'drawer_kick'), sql`${boxCommand.payload}->>'attemptId' = ${row!.attempt.id}`));
    expect(kicks).toHaveLength(0);
    const after = await endOfDay(T);
    expect(line(after, 'party_prepay')).toBe(line(eod, 'party_prepay') + 120_000);
    const cardLines = (rec: EndOfDayRecord) =>
      rec.lines.filter((l) => l.channel !== 'party_prepay' && l.channel.includes('card')).reduce((sum, l) => sum + (l.expectedSatang ?? 0), 0);
    expect(cardLines(after)).toBe(cardLines(eod));
    expect(expectedDrawerCash(after.lines)).toBe(expectedDrawerCash(eod.lines));
    expect(await appDeposit(id)).toMatchObject({ satang: 120_000 });
    const [audit] = (await auditOf(body.paymentId)).filter((a) => a.action === 'party.deposit');
    expect(audit!.after).toMatchObject({ kind: 'card', provider: 'manual', approvalCode: 'ZZ1200', tid: 'ZZTID01' });

    const again = await takeDeposit(id, body);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(await depositRows(id)).toHaveLength(1);
  });

  // SCRUM-1224: one press once the card machine shows it approved — no TID; who and when are the record.
  // SCRUM-1238: with the reference number from its payment receipt, required, kept as the approval code was.
  it('a card confirmed by staff: refused without its receipt reference; with it, settled with the reference and no TID, who and when kept', async () => {
    const id = await newParty({ title: 'ZZ TEST 1224 card', depositThb: 0 });
    const eod = await endOfDay(T);
    const base = depositBody({ amount: 80_000, method: 'card' });
    for (const approvalCode of [undefined, 'Z']) {
      const refusedBody = { ...base, paymentId: newId(), tender: { ...base.tender, staffConfirmed: true as const, ...(approvalCode ? { approvalCode } : {}) } };
      const refused = await takeDeposit(id, refusedBody);
      expect(refused.status, JSON.stringify(refused.body)).toBe(400);
      expect((refused.body as unknown as { error: { code: string } }).error.code).toBe('CARD_REFERENCE_REQUIRED');
    }
    expect(await depositRows(id)).toHaveLength(0);
    const body = { ...base, tender: { ...base.tender, staffConfirmed: true as const, approvalCode: ' ZZ 1238 ' } };
    const res = await takeDeposit(id, body);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const [row] = await depositRows(id);
    expect(row!.attempt).toMatchObject({ method: 'card', stationId: till, approvalCode: 'ZZ 1238', tid: null });
    expect(PAYMENT_ATTEMPT_TAKEN_STATUSES).toContain(row!.attempt.status);
    const payload = row!.attempt.payload as { manual?: { accountId?: string; at?: string }; takenByAccountId?: string };
    expect(payload.manual?.accountId).toBeTruthy();
    expect(Number.isNaN(Date.parse(payload.manual?.at ?? ''))).toBe(false);
    const after = await endOfDay(T);
    expect(line(after, 'party_prepay')).toBe(line(eod, 'party_prepay') + 80_000);
    // SCRUM-1238 — End of Day lists it, with its reference, beside Party prepayments.
    expect(after.lines.find((l) => l.channel === 'party_prepay')?.confirmedCards).toContainEqual(
      expect.objectContaining({ amountSatang: 80_000, reference: 'ZZ 1238' }),
    );
    const [audit] = (await auditOf(body.paymentId)).filter((a) => a.action === 'party.deposit');
    expect(audit!.actorAccountId).toBe(payload.manual?.accountId);
    expect(audit!.after).toMatchObject({ kind: 'card', provider: 'manual', approvalCode: 'ZZ 1238', tid: null, takenByAccountId: payload.manual?.accountId });
  });

  it('the OTO App not answering: the deposit stays in the bill and the quote, and the retry writes it once', async () => {
    const id = await newParty({ title: 'ZZ TEST H1 waiting', depositThb: 1_000 });
    const paymentId = newId();
    editPlan.push('unreachable');
    const res = await takeDeposit(id, depositBody({ paymentId, amount: 200_000 }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.deposit!.writeBack).toMatchObject({ syncState: 'pending' });
    expect(await appDeposit(id)).toMatchObject({ satang: 100_000 });
    // Someone saves the BEO meanwhile: the app changed after the deposit was taken.
    await ctx.db.execute(sql`update otoapp.core_events set updated_at = (now() at time zone 'UTC') + interval '1 minute' where id = ${id}`);
    const party = await getParty(id);
    expect(party.body.event.party).toMatchObject({ depositSatang: 300_000 });
    expect(party.body.event.party!.bill).toMatchObject({ depositSatang: 300_000 });
    expect((await preview(id)).body.quote.depositSatang).toBe(300_000);
    // The same press again: the write-back is finished, once.
    const again = await takeDeposit(id, depositBody({ paymentId, amount: 200_000 }));
    expect(again.status).toBe(200);
    expect(again.body.deposit!.writeBack).toMatchObject({ syncState: 'synced' });
    expect(await appDeposit(id)).toMatchObject({ satang: 300_000 });
    expect((await preview(id)).body.quote.depositSatang).toBe(300_000);
    const [edit] = await ctx.db.select().from(partyEdit).where(eq(partyEdit.id, again.body.deposit!.writeBack!.editId));
    expect(edit).toMatchObject({ syncState: 'synced' });
  });

  it('a deposit fact never lowers what the app holds (a later link payment landed first)', async () => {
    const id = await newParty({ title: 'ZZ TEST H1 never lower', depositThb: 4_000 });
    const event = await appWrites.findTenantEvent(appPool, appTenant, id);
    const out = await appWrites.editPartyEvent(appPool, event!, {
      id: newId(),
      editedAt: new Date(Date.now() - 60_000).toISOString(),
      fact: 'pos_deposit',
      fields: { prepaymentAmountThb: 3_000, prepaymentDate: T },
    });
    expect(out.ok).toBe(true);
    expect(out.ok && out.body.replayed).toBe(true);
    expect(await appDeposit(id)).toMatchObject({ satang: 400_000 });
  });

  it('a deposit taken on the party day is not counted again as party takings in Performance', async () => {
    const id = await newParty({ title: 'ZZ TEST H1 same day', depositThb: 0, days: 0 });
    const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
    const before = await partyFactsOf(ctx.db, { id: central, operatorId, timezone: hkt!.timezone }, T);
    expect((await takeDeposit(id, depositBody({ amount: 100_000 }))).status).toBe(200);
    const after = await partyFactsOf(ctx.db, { id: central, operatorId, timezone: hkt!.timezone }, T);
    expect(after.payments.reduce((n, p) => n + p.amountSatang, 0)).toBe(before.payments.reduce((n, p) => n + p.amountSatang, 0));
  });
});

/**
 * SCRUM-1100 review — a deposit taken before the party moved to another park,
 * its write-back still waiting there (the OTO App did not answer). The money
 * is the party's wherever it was taken: the party page, the settlement and the
 * next deposit's figure all count it, as the quote and a link payment's
 * confirmation already do (`waitingDepositFactsOf`).
 */
describe('SCRUM-1100 review — a deposit fact waiting at the park the party left', () => {
  let chalong: string;
  beforeAll(async () => {
    chalong = await branchIdByCode(ctx.db, CHALONG_BRANCH_CODE);
  });

  /** ฿2,000 taken at the other park on top of the app's ฿1,000: the fact names ฿3,000 and waits. */
  async function factLeftBehind(id: string) {
    const at = new Date(Date.now() - 60_000);
    await ctx.db.insert(partyEdit).values({
      id: newId(),
      operatorId,
      branchId: chalong,
      otoappEventId: id,
      fields: { depositSatang: 300_000, depositDate: T, fact: 'pos_deposit' },
      syncState: 'pending',
      createdAt: at,
      updatedAt: at,
    });
  }

  it('the party page and the settlement count it, as the quote does', async () => {
    const id = await newParty({ title: 'ZZ TEST H1 moved park settle', depositThb: 1_000 });
    await factLeftBehind(id);
    const page = await getParty(id);
    expect(page.body.event.party).toMatchObject({ depositSatang: 300_000 });
    const shown = await preview(id);
    expect(shown.body.quote.depositSatang).toBe(300_000);
    const res = await settle(id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.quote.depositSatang).toBe(300_000);
    expect(res.body.sale.outstandingSatang).toBe(shown.body.quote.balanceSatang);
  });

  it('a deposit taken here names the figure with it, so the app never drops either', async () => {
    const id = await newParty({ title: 'ZZ TEST H1 moved park deposit', depositThb: 1_000 });
    await factLeftBehind(id);
    const res = await takeDeposit(id, depositBody({ amount: 50_000, expected: 300_000 }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.party.party).toMatchObject({ depositSatang: 350_000 });
    // The older fact first, then this one: ฿1,000 + ฿2,000 + ฿500.
    expect(await appDeposit(id)).toMatchObject({ satang: 350_000 });
  });
});

/**
 * SCRUM-1100 review — a manager's Edit party never sets the deposit below the
 * money the family paid by link and at the POS (the BEO's own SCRUM-840 floor,
 * which the till's door did not keep): the cash is already counted at End of
 * Day, so a lower deposit would bill the family for it again at settlement.
 */
describe('SCRUM-1100 review — Edit party never lowers the deposit below what was paid', () => {
  const patchParty = async (id: string, body: Record<string, unknown>, editId = newId()) => {
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/parties/${id}`,
      payload: { branchId: central, editId, stationId: till, ...body },
      headers: { cookie: admin },
    });
    return {
      status: res.statusCode,
      body: res.json() as PartyWriteAnswer & { error?: { code: string; message: string; details?: Record<string, unknown> } },
    };
  };

  it('below the money taken at the POS: refused in words, nothing saved or sent; at it or above: saved', async () => {
    const id = await newParty({ title: 'ZZ TEST H1 floor', depositThb: 1_000 });
    expect((await takeDeposit(id, depositBody({ amount: 200_000, expected: 100_000 }))).status).toBe(200);
    expect(await appDeposit(id)).toMatchObject({ satang: 300_000 });

    const editId = newId();
    const sent = editCalls.length;
    const low = await patchParty(id, { depositSatang: 150_000 }, editId);
    expect(low.status, JSON.stringify(low.body)).toBe(409);
    expect(low.body.error).toMatchObject({ code: 'PARTY_DEPOSIT_BELOW_PAID' });
    expect(low.body.error!.message).toContain('฿2,000');
    expect(low.body.error!.message).toContain('Nothing was changed');
    expect(await ctx.db.select().from(partyEdit).where(eq(partyEdit.id, editId))).toHaveLength(0);
    expect(editCalls.length).toBe(sent);
    expect(await appDeposit(id)).toMatchObject({ satang: 300_000 });

    // The typed part of the deposit is the manager's to correct, down to what was paid.
    const ok = await patchParty(id, { depositSatang: 200_000 });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(await appDeposit(id)).toMatchObject({ satang: 200_000 });
  });
});

// =============================================================================

describe('SCRUM-1200 — a deposit prints its slip on the counter receipt printer, once', () => {
  let id: string;
  let date: string;
  const paymentId = newId();
  let firstJobId: string;

  const slipJobs = (depositId: string) =>
    ctx.db
      .select()
      .from(printJob)
      .where(and(eq(printJob.subjectType, 'booking'), eq(printJob.subjectId, depositId)));
  const slipOf = async (jobId: string) => {
    const [job] = await ctx.db.select().from(printJob).where(eq(printJob.id, jobId));
    const doc = await buildPrintDocument(ctx.db, { boxId: job!.boxId, operatorId }, jobId);
    expect(doc.job.kind).toBe('receipt');
    return doc.job.data as unknown as PartyDepositSlipDocument['data'];
  };
  const row = (data: PartyDepositSlipDocument['data'], label: string) => data.tenders.find((t) => t.label === label)?.amount;
  const printAgain = (depositId: string, body: { stationId?: string; actionId?: string } = {}) =>
    call<PartyDepositSlipReprintAnswer & { error?: { code: string } }>('POST', reception, `/parties/${id}/deposits/${depositId}/slip`, {
      branchId: central,
      stationId: body.stationId ?? till,
      ...(body.actionId ? { actionId: body.actionId } : {}),
    });

  beforeAll(async () => {
    id = await newParty({ title: 'ZZ TEST Slip party', depositThb: 1_000 });
    date = addDaysToIsoDate(T, 10);
  });

  it('a cash deposit at Till 1 queues one slip to its receipt printer, saying what was taken and what is left', async () => {
    const res = await takeDeposit(id, depositBody({ paymentId, amount: 300_000, tendered: 500_000, expected: 100_000 }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.receiptNotes).toBeUndefined();

    const jobs = await slipJobs(paymentId);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: 'receipt', role: 'receipt', status: 'queued', stationId: till, reprintOf: null });
    firstJobId = jobs[0]!.id;
    // The box's one print command, carrying no sale: it fetches the slip by the job's id.
    const commands = await ctx.db
      .select()
      .from(boxCommand)
      .where(and(eq(boxCommand.kind, 'test_print'), sql`${boxCommand.payload}->>'printJobId' = ${firstJobId}`));
    expect(commands).toHaveLength(1);
    expect(commands[0]!.payload).toMatchObject({ kind: 'receipt', role: 'receipt', document: 'platform' });
    expect((commands[0]!.payload as Record<string, unknown>).saleId).toBeUndefined();

    // The party's figures as the party page prices them, after the deposit.
    const after = await preview(id);
    expect(after.status, JSON.stringify(after.body)).toBe(200);
    const total = after.body.quote.totalSatang;
    expect(after.body.quote.depositSatang).toBe(400_000);

    const data = await slipOf(firstJobId);
    expect(data.title).toBe('Party deposit');
    expect(data.taxInvoiceLines?.[0]).toContain(' · ');
    expect(data.taxInvoiceLines?.join(' ')).not.toContain('TAX INVOICE');
    expect(data.receiptNumber).toBe('ZZ TEST Slip party');
    expect(data.dateTime).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(data.staffName).toBeTruthy();
    expect(data.lines).toEqual([{ qty: 1, name: 'Deposit taken now', price: formatTHB(300_000), note: 'ZZ TEST Slip party' }]);
    expect(data.total).toBe(formatTHB(300_000));
    expect(row(data, 'Party date')).toBe(date);
    expect(row(data, 'Party time')).toBe('13:00');
    expect(row(data, 'Cash')).toBe(formatTHB(300_000));
    expect(row(data, 'Cash tendered')).toBe(formatTHB(500_000));
    expect(row(data, 'Change')).toBe(formatTHB(200_000));
    expect(row(data, 'Party total')).toBe(formatTHB(total));
    expect(row(data, 'Paid so far')).toBe(formatTHB(400_000));
    expect(row(data, 'Balance')).toBe(formatTHB(total - 400_000));
    expect(data.orderNote).toBe(PARTY_DEPOSIT_SLIP_NOT_TAX_INVOICE);

    // Kept on its own audit row, beside the deposit's.
    const slips = (await ctx.db.select().from(auditLog).where(eq(auditLog.entityId, paymentId))).filter((a) => a.action === 'party.deposit_slip');
    expect(slips).toHaveLength(1);
    expect(slips[0]!.after).toMatchObject({ eventId: id, status: 'printed', printJobId: firstJobId, stationId: till });
  });

  it('the same deposit again (a retry) prints nothing more', async () => {
    const again = await takeDeposit(id, depositBody({ paymentId, amount: 300_000, tendered: 500_000, expected: 100_000 }));
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(await slipJobs(paymentId)).toHaveLength(1);
    const slips = (await ctx.db.select().from(auditLog).where(eq(auditLog.entityId, paymentId))).filter((a) => a.action === 'party.deposit_slip');
    expect(slips).toHaveLength(1);
  });

  it('"Print again" queues a copy of the same slip at this till; the same press again prints nothing more', async () => {
    const actionId = newId();
    const res = await printAgain(paymentId, { actionId });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ replayed: false, printed: true, note: null });
    const jobs = await slipJobs(paymentId);
    expect(jobs).toHaveLength(2);
    const copy = jobs.find((j) => j.id === res.body.printJobId)!;
    expect(copy).toMatchObject({ kind: 'receipt', status: 'queued', reprintOf: firstJobId, reprintReason: 'Print again from the party page' });
    const first = await slipOf(firstJobId);
    const again = await slipOf(copy.id);
    expect(again.title).toBe('Party deposit (copy)');
    expect({ ...again, title: first.title }).toEqual(first);

    const replay = await printAgain(paymentId, { actionId });
    expect(replay.status).toBe(200);
    expect(replay.headers['x-oto-replay']).toBe('true');
    expect(replay.body).toMatchObject({ replayed: true, printed: true, printJobId: copy.id });
    expect(await slipJobs(paymentId)).toHaveLength(2);
    const reprints = (await ctx.db.select().from(auditLog).where(eq(auditLog.entityId, paymentId))).filter(
      (a) => a.action === 'party.deposit_slip_reprint',
    );
    expect(reprints).toHaveLength(1);
  });

  it('a till with no receipt printer records the deposit and says no slip was printed; Print again at Till 1 prints it', async () => {
    const [t1] = await ctx.db.select().from(station).where(eq(station.id, till));
    const bare = newId();
    await ctx.db.insert(station).values({
      id: bare,
      operatorId,
      branchId: central,
      boxId: t1!.boxId,
      name: 'ZZ TEST till without printers',
      kind: 'till',
      codePrefix: 'ZS',
    });
    const depositId = newId();
    const res = await takeDeposit(id, depositBody({ paymentId: depositId, amount: 100_000, stationId: bare, expected: 400_000 }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.deposit).toMatchObject({ id: depositId, amountSatang: 100_000 });
    expect(res.body.receiptNotes).toEqual([DEPOSIT_SLIP_NO_PRINTER]);
    const jobs = await slipJobs(depositId);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ status: 'skipped', errorCode: 'NO_DEVICE_FOR_ROLE' });

    const there = await printAgain(depositId, { stationId: bare });
    expect(there.body).toMatchObject({ printed: false, note: DEPOSIT_SLIP_NO_PRINTER });
    const here = await printAgain(depositId);
    expect(here.status, JSON.stringify(here.body)).toBe(200);
    expect(here.body).toMatchObject({ printed: true, note: null });
    // Nothing reached a printer before: this is the family's first slip, not a copy.
    const firstPaper = await slipOf(here.body.printJobId!);
    expect(firstPaper.title).toBe('Party deposit');
    expect(firstPaper.tenders.find((t) => t.label === 'Paid so far')?.amount).toBe(formatTHB(500_000));
    const copy = await printAgain(depositId);
    expect(copy.body).toMatchObject({ printed: true });
    expect((await slipOf(copy.body.printJobId!)).title).toBe('Party deposit (copy)');
    const [copyJob] = await ctx.db.select().from(printJob).where(eq(printJob.id, copy.body.printJobId!));
    expect(copyJob!.reprintOf).toBe(here.body.printJobId);
  });

  it('Print again for a deposit that is not this party\'s is 404', async () => {
    const res = await printAgain(newId());
    expect(res.status).toBe(404);
  });
});

describe("SCRUM-1200 — a Custom Party's deposit slip lists the party's lines", () => {
  const CUSTOM = {
    template_id: newId(),
    custom: true,
    name: 'Custom Party',
    hours: 3,
    kids_included: 0,
    adults_included: 4,
    socks_included: 0,
    price_weekday_satang: 0,
    price_weekend_satang: 0,
    extra_child_weekday_satang: 50_000,
    extra_child_weekend_satang: 50_000,
    extra_adult_weekday_satang: 20_000,
    extra_adult_weekend_satang: 20_000,
    included_lines: [{ label: 'ZZ TEST Balloons' }],
  };
  const addOns = (tablePrice: number) => [
    { template_id: null, name: 'ZZ TEST Adult Table', qty: 1, unit_price_satang: tablePrice, fnb_credit_satang: null, prints_voucher: false },
  ];
  const shows = [
    { template_id: newId(), name: 'ZZ TEST Magic show', category: 'show', duration_minutes: 45, age_range: null, max_kids: null, price_satang: 300_000, extra_children: 0, extra_child_price_satang: null },
  ];
  const publish = async (id: string, date: string, tablePrice: number) => {
    await ctx.db.execute(sql`delete from zz_party_contract.event_packages where event_id = ${id}`);
    await ctx.db.execute(sql`
      insert into zz_party_contract.event_packages values (
        ${id}, ${central}::uuid, ${date}::date, '13:00'::time, '16:00'::time,
        ${JSON.stringify(CUSTOM)}::jsonb,
        ${JSON.stringify({ kids_expected: 10, adults_expected: 4 })}::jsonb,
        ${JSON.stringify(addOns(tablePrice))}::jsonb, ${JSON.stringify(shows)}::jsonb, '[]'::jsonb, '[]'::jsonb,
        ${JSON.stringify({ kids_food_time: null, adults_food_time: null, ready_offset_minutes: 20, slips_time: null })}::jsonb)`);
  };
  const slipOf = async (jobId: string) => {
    const [job] = await ctx.db.select().from(printJob).where(eq(printJob.id, jobId));
    const doc = await buildPrintDocument(ctx.db, { boxId: job!.boxId, operatorId }, jobId);
    return doc.job.data as unknown as PartyDepositSlipDocument['data'];
  };
  const money = (text: string | undefined) => Math.round(Number(String(text).replace(/[^0-9.]/g, '')) * 100);

  it('lists each line with its quantity and total, a free line as Free, then the party total, this deposit, and what is still to pay; Print again prints the lines as they were', async () => {
    const id = newId();
    const date = addDaysToIsoDate(T, 12);
    await appParty({ id, title: 'ZZ TEST Custom slip party', date, totalThb: 0, depositThb: 0 });
    await publish(id, date, 500_000);
    const paymentId = newId();
    const res = await takeDeposit(id, depositBody({ paymentId, amount: 100_000, expected: 0 }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const [job] = await ctx.db.select().from(printJob).where(and(eq(printJob.subjectType, 'booking'), eq(printJob.subjectId, paymentId)));
    expect(job).toBeTruthy();

    const data = await slipOf(job!.id);
    expect(data.title).toBe('Party deposit');
    const names = data.lines.map((l) => l.name);
    expect(names).toEqual(expect.arrayContaining(['ZZ TEST Adult Table', 'ZZ TEST Magic show', 'ZZ TEST Balloons']));
    expect(names).not.toContain('Deposit taken now');
    expect(data.lines.find((l) => l.name === 'ZZ TEST Adult Table')).toEqual({ qty: 1, name: 'ZZ TEST Adult Table', price: formatTHB(500_000) });
    expect(data.lines.find((l) => l.name === 'ZZ TEST Balloons')).toEqual({ qty: 1, name: 'ZZ TEST Balloons', price: 'Free' });
    // The paper adds up: the lines make the TOTAL, and TOTAL less what is paid is what is still to pay.
    const linesSum = data.lines.reduce((s, l) => s + (l.price === 'Free' ? 0 : money(l.price)), 0);
    expect(money(data.total)).toBe(linesSum);
    const row = (label: string) => data.tenders.find((t) => t.label === label)?.amount;
    expect(row('Paid with this deposit (Cash)')).toBe(formatTHB(100_000));
    expect(row('Paid so far')).toBe(formatTHB(100_000));
    expect(row('Still to pay')).toBe(formatTHB(linesSum - 100_000));
    expect(data.orderNote).toBe(PARTY_DEPOSIT_SLIP_NOT_TAX_INVOICE);

    // The lines change after the deposit; Print again prints the slip as it was, with its own lines.
    await publish(id, date, 900_000);
    await ctx.db.update(box).set({ registeredAt: new Date() }).where(eq(box.id, job!.boxId));
    const again = await call<PartyDepositSlipReprintAnswer>('POST', reception, `/parties/${id}/deposits/${paymentId}/slip`, {
      branchId: central,
      stationId: till,
    });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    const copy = await slipOf(again.body.printJobId!);
    expect(copy.title).toBe('Party deposit (copy)');
    expect(copy.lines).toEqual(data.lines);
    expect(copy.total).toBe(data.total);
  });
});
