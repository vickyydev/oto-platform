import { randomBytes } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { alert, auditLog, box, branch, partyPayment, partySettlement, paymentAttempt, paymentMethod, printJob, station } from '@oto/db';
import {
  addDaysToIsoDate,
  businessDate,
  formatTHB,
  newId,
  parseDayStart,
  type EndOfDayRecord,
  type EventDetailAnswer,
  type PartyDepositSlipDocument,
  type PartyWriteAnswer,
} from '@oto/shared';
import type {
  DirectoryEventEditAnswer,
  DirectoryEventEditBody,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { DEPOSIT_SLIP_NO_PRINTER } from '../src/services/party-deposit-slip';
import { simulateGatewayEvent } from '../src/services/payments/gateway';
import { buildPrintDocument } from '../src/services/sale-printing';
import { settlementSummary } from '../src/services/settlement';
import {
  CENTRAL_BRANCH_CODE,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1200 — A PARTY DEPOSIT BY QR AT THE COUNTER.
 *
 * The same gateway path a sale's QR takes, with the SIMULATOR only (no real
 * gateway is ever called). The rules pinned here:
 *
 *   - nothing is a deposit until the gateway confirms the money; then it is
 *     recorded exactly as a cash deposit (the party_payment deposit row, the
 *     pos_deposit fact to the OTO App, the party.deposit audit), once;
 *   - End of Day counts it once, on the party prepayments line under its QR
 *     channel, never on the QR line;
 *   - a cancel or an expiry records nothing; a QR paid after a cancel waits for
 *     a person, as a sale's late QR does, and a person's "taken" records it;
 *   - the same deposit id again is the same QR and, once paid, the same deposit;
 *   - more than is still to pay is refused before any QR is shown.
 *
 * The OTO App is as real as `party-counter-deposit.test.ts` makes it: its own
 * tables and its own write code behind the directory the api calls.
 */

const SECRET = randomBytes(32).toString('hex');
const MERCHANT = 'OTOTESTMERCHANT';

let ctx: TestContext;
let central: string;
let operatorId: string;
let till: string;
let reception: string;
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

interface AppEvent {
  id: string;
  tenantId: string;
  isCamp: boolean;
  branchTimezone: string;
  isParty?: boolean;
}
type AppOutcome<R> = { ok: true; status: number; body: R } | { ok: false; status: number; error: string; message: string };
interface AppWrites {
  findTenantEvent(db: pg.Pool, tenantId: string, eventId: string): Promise<AppEvent | null>;
  editPartyEvent(pool: pg.Pool, event: AppEvent, input: DirectoryEventEditBody): Promise<AppOutcome<DirectoryEventEditAnswer>>;
}
let appWrites: AppWrites;

const editCalls: Array<{ eventId: string; body: DirectoryEventEditBody }> = [];
const unused = async () =>
  ({ ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const });
const directory: OtoAppDirectory = {
  configured: true,
  checkinAttendee: unused,
  addAttendee: unused,
  async editEvent(eventId, body): Promise<DirectoryOutcome<DirectoryEventEditAnswer>> {
    editCalls.push({ eventId, body });
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    const outcome = await appWrites.editPartyEvent(appPool, event, body);
    if (outcome.ok) return { ok: true, status: outcome.status, body: outcome.body };
    return { ok: false, status: outcome.status, code: `OTOAPP_${outcome.error.toUpperCase()}`, message: outcome.message, retryable: outcome.status >= 500 };
  },
};

// --- Helpers ---------------------------------------------------------------------

type Refusal = { error?: { code: string; message: string; details?: Record<string, unknown> } };
interface QrAnswer {
  route: 'card_terminal' | 'manual' | 'gateway';
  attempt: { id: string; status: string; amountSatang: number; method: string } | null;
  replayed: boolean;
  outstandingSatang: number;
  qrPayload: string | null;
  expiresAt: string | null;
}

async function call<R>(method: 'GET' | 'POST', url: string, payload?: unknown): Promise<{ status: number; body: R; headers: Record<string, unknown> }> {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie: reception },
  });
  return { status: res.statusCode, body: res.json() as R, headers: res.headers };
}

async function newParty(title: string, depositThb: number): Promise<string> {
  const id = newId();
  const date = addDaysToIsoDate(T, 10);
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, prepayment_date, child_name, parent_name, whatsapp_phone_e164,
      kid_turning_age, num_children, num_adults, location_text, status, created_at, updated_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', ${title}, ${date}, '13:00', '16:00',
      16900, ${depositThb || null}, ${depositThb ? T : null}, 'ZZ TEST Mila', 'ZZ TEST Family', '+66800000000',
      6, 10, 4, 'Party room 1', 'upcoming',
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
  await ctx.db.execute(sql`
    insert into zz_party_contract.event_packages values (
      ${id}, ${central}::uuid, ${date}::date, '13:00'::time, '16:00'::time,
      ${JSON.stringify(FLORESTA)}::jsonb,
      ${JSON.stringify({ kids_expected: 10, adults_expected: 4 })}::jsonb,
      '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      ${JSON.stringify({ kids_food_time: '14:00', adults_food_time: '14:30', ready_offset_minutes: 20, slips_time: '11:00' })}::jsonb)`);
  return id;
}

async function appDeposit(id: string): Promise<number> {
  const res = await ctx.db.execute<{ satang: string | null }>(sql`select ev.deposit_satang as satang from otoapp_v.events ev where ev.id = ${id}`);
  return Number(res.rows[0]?.satang ?? 0);
}

function qrBody(o: { paymentId?: string; amount: number; expected?: number; stationId?: string }) {
  return {
    branchId: central,
    stationId: o.stationId ?? till,
    paymentId: o.paymentId ?? newId(),
    actionId: newId(),
    amountSatang: o.amount,
    tender: { method: 'promptpay', kind: 'qr' },
    ...(o.expected !== undefined ? { expectedDepositSatang: o.expected } : {}),
  };
}

const startQr = (id: string, body: ReturnType<typeof qrBody>) => call<QrAnswer & Refusal>('POST', `/parties/${id}/deposits/tender`, body);
/** The till's read of the deposit once the QR is paid: `/deposits` under the same id. */
const depositAnswer = (id: string, body: ReturnType<typeof qrBody>) =>
  call<PartyWriteAnswer & Refusal>('POST', `/parties/${id}/deposits`, body);
const gatewaySays = (attemptId: string, event: 'paid' | 'expire' | 'late_paid') =>
  simulateGatewayEvent(ctx.db, ctx.app.env, ctx.app.log, { attemptId, event, operatorId });

async function depositRows(eventId: string) {
  return ctx.db
    .select({ payment: partyPayment, attempt: paymentAttempt })
    .from(partyPayment)
    .innerJoin(paymentAttempt, eq(paymentAttempt.id, partyPayment.paymentAttemptId))
    .where(eq(partyPayment.otoappEventId, eventId));
}
const depositAudits = (paymentId: string) =>
  ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, paymentId), eq(auditLog.action, 'party.deposit')));
const attemptOf = async (attemptId: string) => (await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.id, attemptId)))[0]!;
/** The deposit's slip jobs (SCRUM-1200): a print job about the deposit, on the counter's receipt printer. */
const slipJobs = (depositId: string) =>
  ctx.db.select().from(printJob).where(and(eq(printJob.subjectType, 'booking'), eq(printJob.subjectId, depositId)));
const slipAudits = (depositId: string) =>
  ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, depositId), eq(auditLog.action, 'party.deposit_slip')));
async function slipOf(jobId: string) {
  const [job] = await ctx.db.select().from(printJob).where(eq(printJob.id, jobId));
  const doc = await buildPrintDocument(ctx.db, { boxId: job!.boxId, operatorId }, jobId);
  expect(doc.job.kind).toBe('receipt');
  return doc.job.data as unknown as PartyDepositSlipDocument['data'];
}
const slipRow = (data: PartyDepositSlipDocument['data'], label: string) => data.tenders.find((t) => t.label === label)?.amount;

async function endOfDay(): Promise<EndOfDayRecord> {
  const res = await call<EndOfDayRecord>('GET', `/branches/${central}/end-of-day?date=${T}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}
const line = (rec: EndOfDayRecord, channel: string) => rec.lines.find((l) => l.channel === channel)?.expectedSatang ?? 0;
const partyTender = (rec: EndOfDayRecord, channel: string) =>
  rec.lines.find((l) => l.channel === 'party_prepay')?.partyTenders?.find((t) => t.channel === channel)?.amountSatang ?? 0;

/** Nothing is a deposit: no row, no fact, no audit, the app's figure as it was. */
async function expectNothingRecorded(id: string, paymentId: string, appSatang: number) {
  expect(await depositRows(id)).toHaveLength(0);
  expect(await depositAudits(paymentId)).toHaveLength(0);
  expect(editCalls.filter((c) => c.eventId === id)).toHaveLength(0);
  expect(await appDeposit(id)).toBe(appSatang);
  const party = await call<EventDetailAnswer>('GET', `/parties/${id}?branchId=${central}`);
  expect(party.body.event.party!.deposits ?? []).toHaveLength(0);
}

beforeAll(async () => {
  ctx = await createTestContext({
    otoapp: true,
    env: {
      PGW_PROVIDER: 'simulator',
      PGW_MERCHANT_ID: MERCHANT,
      PGW_SECRET_KEY: SECRET,
      PGW_WEBHOOK_SECRET: 'a-path-filter-not-a-credential',
    },
  });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  operatorId = hkt!.operatorId;
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));
  // This counter's QR goes through the payment gateway (the simulator here), as the park's does.
  await ctx.db.update(station).set({ paymentRouting: { qr: 'gateway', card: 'manual' } }).where(eq(station.id, till));
  await ctx.db.insert(paymentMethod).values({ id: newId(), operatorId, code: 'zz_bank_transfer', label: 'ZZ TEST Bank transfer', kind: 'other', enabled: true, sortOrder: 90 });

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central})`);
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
  editCalls.length = 0;
});

// =============================================================================

describe('SCRUM-1200 — a QR deposit the gateway confirms is the deposit, recorded once', () => {
  let id: string;
  let attemptId: string;
  let eodBefore: EndOfDayRecord;
  const paymentId = newId();
  let body: ReturnType<typeof qrBody>;

  beforeAll(async () => {
    // ฿2,000 already paid by link: the app's one deposit; ฿14,900 still to pay.
    id = await newParty('ZZ TEST QR Mila turns 6', 2_000);
    body = qrBody({ paymentId, amount: 300_000, expected: 200_000 });
  });

  it('shows a real QR through the gateway and records nothing while it waits', async () => {
    eodBefore = await endOfDay();
    const res = await startQr(id, body);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ route: 'gateway', replayed: false });
    expect(res.body.attempt).toMatchObject({ amountSatang: 300_000, method: 'qr' });
    expect(res.body.qrPayload).toBeTruthy();
    expect(res.body.expiresAt).toBeTruthy();
    attemptId = res.body.attempt!.id;
    const attempt = await attemptOf(attemptId);
    expect(attempt).toMatchObject({ saleId: null, stationId: till, businessDate: T });
    expect(attempt.payload).toMatchObject({ partyDepositQr: true, partyEventId: id, partyPaymentId: paymentId });
    await expectNothingRecorded(id, paymentId, 200_000);
    // The till asked for the deposit before it was paid: refused, nothing recorded.
    const early = await depositAnswer(id, body);
    expect(early.status).toBe(409);
    await expectNothingRecorded(id, paymentId, 200_000);
  });

  it('the same press again is the same QR: one attempt, no second invoice', async () => {
    const again = await startQr(id, { ...body, actionId: newId() });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(again.body.attempt!.id).toBe(attemptId);
    const opened = await ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.actionId, `party-deposit:${paymentId}`));
    expect(opened).toHaveLength(1);
  });

  it('the gateway confirms: the deposit is recorded as a cash deposit is, with QR as its tender, and the OTO App has it', async () => {
    const outcome = await gatewaySays(attemptId, 'paid');
    expect(outcome.webhookOutcome, JSON.stringify(outcome)).toBe('settled');
    expect((await attemptOf(attemptId)).status).toBe('approved');
    const rows = await depositRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payment).toMatchObject({ id: paymentId, kind: 'deposit', stationId: till, additionalBillId: null });
    expect(rows[0]!.payment.writeBackEditId).toBeTruthy();
    expect(editCalls).toHaveLength(1);
    expect(editCalls[0]!.body).toMatchObject({ fact: 'pos_deposit', fields: { prepaymentAmountThb: 5_000 } });
    expect(await appDeposit(id)).toBe(500_000);
    const audits = await depositAudits(paymentId);
    expect(audits).toHaveLength(1);
    expect(audits[0]!.before).toMatchObject({ depositSatang: 200_000 });
    expect(audits[0]!.after).toMatchObject({ eventId: id, amountSatang: 300_000, kind: 'qr', provider: 'gateway', depositSatang: 500_000, attemptId });
  });

  it('the confirmation queues ONE deposit slip on the receipt printer of the counter that showed the QR, saying QR and what is left', async () => {
    const jobs = await slipJobs(paymentId);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: 'receipt', role: 'receipt', status: 'queued', stationId: till, reprintOf: null });
    const [qr] = await ctx.db
      .select({ label: paymentMethod.label })
      .from(paymentMethod)
      .where(and(eq(paymentMethod.operatorId, operatorId), eq(paymentMethod.code, 'promptpay')));
    const data = await slipOf(jobs[0]!.id);
    expect(data.title).toBe('Party deposit');
    expect(data.receiptNumber).toBe('ZZ TEST QR Mila turns 6');
    expect(data.lines).toEqual([{ qty: 1, name: 'Deposit taken now', price: formatTHB(300_000), note: 'ZZ TEST QR Mila turns 6' }]);
    expect(data.total).toBe(formatTHB(300_000));
    // The tender row is the QR's own label, with nothing tendered and no change.
    expect(qr?.label).toBeTruthy();
    expect(slipRow(data, qr!.label)).toBe(formatTHB(300_000));
    expect(slipRow(data, 'Cash')).toBeUndefined();
    expect(slipRow(data, 'Change')).toBeUndefined();
    // ฿2,000 by link and ฿3,000 by this QR: ฿5,000 paid so far, the rest the balance.
    expect(slipRow(data, 'Paid so far')).toBe(formatTHB(500_000));
    const total = Number(String(slipRow(data, 'Party total')).replace(/[^\d.]/g, ''));
    const balance = Number(String(slipRow(data, 'Balance')).replace(/[^\d.]/g, ''));
    expect(total).toBeGreaterThan(5_000);
    expect(total - balance).toBe(5_000);
    // The person who showed the QR, on the slip.
    expect(data.staffName).toBeTruthy();
    const slips = await slipAudits(paymentId);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.after).toMatchObject({ eventId: id, status: 'printed', printJobId: jobs[0]!.id, stationId: till });
  });

  it('the till reads it under the same id: the deposit as received, once', async () => {
    const res = await depositAnswer(id, body);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.replayed).toBe(true);
    expect(res.body.deposit).toMatchObject({ id: paymentId, amountSatang: 300_000, kind: 'qr' });
    expect(res.body.party.party).toMatchObject({ depositSatang: 500_000, payments: [] });
    expect(res.body.party.party!.deposits).toHaveLength(1);
    const qrAgain = await startQr(id, body);
    expect(qrAgain.status).toBe(200);
    expect(qrAgain.body).toMatchObject({ replayed: true });
    expect(qrAgain.body.attempt!.id).toBe(attemptId);
  });

  it('a second confirmation of the same money records nothing more', async () => {
    const again = await gatewaySays(attemptId, 'paid');
    expect(again.webhookOutcome).not.toBe('settled');
    expect(await depositRows(id)).toHaveLength(1);
    expect(await depositAudits(paymentId)).toHaveLength(1);
    expect(await appDeposit(id)).toBe(500_000);
  });

  it('a repeated confirmation, and the till reading the deposit again, queue no second slip; the till hears nothing to warn of', async () => {
    const before = await slipJobs(paymentId);
    expect(before).toHaveLength(1);
    await gatewaySays(attemptId, 'paid');
    // The confirmation itself, called again in a transaction of its own: nothing more.
    const { confirmCounterDepositQr } = await import('../src/services/party-counter-deposit');
    const repeated = await ctx.db.transaction((tx) => confirmCounterDepositQr(tx, { attemptId, source: 'test' }));
    expect(repeated).toBeNull();
    const read = await depositAnswer(id, body);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    // The slip went to a printer: "Deposit recorded" says it is printing (no note).
    expect(read.body.receiptNotes).toBeUndefined();
    expect(await slipJobs(paymentId)).toEqual(before);
    expect(await slipAudits(paymentId)).toHaveLength(1);
    expect(await depositRows(id)).toHaveLength(1);
  });

  it('End of Day counts it once, on party prepayments under its QR channel, never on the QR line', async () => {
    const after = await endOfDay();
    expect(line(after, 'party_prepay')).toBe(line(eodBefore, 'party_prepay') + 300_000);
    expect(partyTender(after, 'promptpay')).toBe(partyTender(eodBefore, 'promptpay') + 300_000);
    expect(line(after, 'promptpay')).toBe(line(eodBefore, 'promptpay'));
    expect(line(after, 'cash')).toBe(line(eodBefore, 'cash'));
  });

  it("is in the day's gateway reconciliation as any QR is: its invoice, waiting for the gateway's file", async () => {
    const attempt = await attemptOf(attemptId);
    expect(attempt.invoiceNo).toBeTruthy();
    expect(attempt.provider).toBe('simulator');
    const summary = await settlementSummary(ctx.db, operatorId, central, T);
    expect(summary.unmatchedAttempts).toContainEqual(
      expect.objectContaining({ id: attemptId, method: 'qr', amountSatang: 300_000, invoiceNo: attempt.invoiceNo }),
    );
  });
});

describe('SCRUM-1200 — a cancelled or expired QR deposit records nothing', () => {
  it('cancelled at the till: nothing recorded, and the same id is never a deposit', async () => {
    const id = await newParty('ZZ TEST QR cancelled', 2_000);
    const paymentId = newId();
    const body = qrBody({ paymentId, amount: 100_000 });
    const started = await startQr(id, body);
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    const attemptId = started.body.attempt!.id;
    const cancelled = await call<{ attempt: { status: string } }>('POST', `/payments/attempts/${attemptId}/cancel`, {});
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(cancelled.body.attempt.status).toBe('cancelled');
    await expectNothingRecorded(id, paymentId, 200_000);
    const asked = await depositAnswer(id, body);
    expect(asked.status).toBe(409);
    await expectNothingRecorded(id, paymentId, 200_000);
    // The room it held is free again: a new QR for the whole of what is still to pay.
    const next = await startQr(id, qrBody({ amount: 1_490_000 }));
    expect(next.status, JSON.stringify(next.body)).toBe(200);
  });

  it('expired: nothing recorded', async () => {
    const id = await newParty('ZZ TEST QR expired', 2_000);
    const paymentId = newId();
    const started = await startQr(id, qrBody({ paymentId, amount: 100_000 }));
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    const attemptId = started.body.attempt!.id;
    await gatewaySays(attemptId, 'expire');
    expect(['cancelled', 'expired', 'declined']).toContain((await attemptOf(attemptId)).status);
    await expectNothingRecorded(id, paymentId, 200_000);
  });
});

describe('SCRUM-1200 — a QR deposit paid after its cancel goes to a person, as a sale\'s late QR does', () => {
  let id: string;
  let attemptId: string;
  const paymentId = newId();

  it('is not a deposit: it waits for a person, with an alert in the deposit window\'s words', async () => {
    id = await newParty('ZZ TEST QR late', 2_000);
    const started = await startQr(id, qrBody({ paymentId, amount: 100_000 }));
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    attemptId = started.body.attempt!.id;
    expect((await call('POST', `/payments/attempts/${attemptId}/cancel`, {})).status).toBe(200);
    const late = await gatewaySays(attemptId, 'late_paid');
    expect(late.webhookOutcome).toBe('late_paid');
    expect((await attemptOf(attemptId)).status).toBe('awaiting_staff_confirmation');
    await expectNothingRecorded(id, paymentId, 200_000);
    const [raised] = await ctx.db.select().from(alert).where(eq(alert.key, `payments.late_payment:${attemptId}`));
    expect(raised!.summary).toContain('Take a deposit');
  });

  it('holds its amount: a new QR over the rest is refused and names it, so the window brings it back', async () => {
    const blocked = await startQr(id, qrBody({ amount: 5_000_000 }));
    expect(blocked.status).toBe(409);
    expect(blocked.body.error!.code).toBe('PAYMENT_IN_FLIGHT');
    expect(blocked.body.error!.details).toMatchObject({ waiting: [{ attemptId, paymentId, stationId: till }] });
  });

  it("a person's \"taken\" records it as the deposit, once", async () => {
    const said = await call<{ attempt: { status: string } }>('POST', `/payments/attempts/${attemptId}/confirm`, { took: true });
    expect(said.status, JSON.stringify(said.body)).toBe(200);
    expect(said.body.attempt.status).toBe('approved');
    expect(await depositRows(id)).toHaveLength(1);
    expect(await depositAudits(paymentId)).toHaveLength(1);
    const res = await depositAnswer(id, qrBody({ paymentId, amount: 100_000 }));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.deposit).toMatchObject({ id: paymentId, amountSatang: 100_000, kind: 'qr' });
    expect(await appDeposit(id)).toBe(300_000);
  });
});

describe('SCRUM-1200 — a QR deposit paid late and marked taken by a person on a party already cancelled', () => {
  it("is recorded, and raises the same alert for a person as the gateway's confirmation does", async () => {
    const id = await newParty('ZZ TEST QR late on a cancelled party', 2_000);
    const paymentId = newId();
    const started = await startQr(id, qrBody({ paymentId, amount: 100_000 }));
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    const attemptId = started.body.attempt!.id;
    expect((await call('POST', `/payments/attempts/${attemptId}/cancel`, {})).status).toBe(200);
    expect((await gatewaySays(attemptId, 'late_paid')).webhookOutcome).toBe('late_paid');
    expect((await attemptOf(attemptId)).status).toBe('awaiting_staff_confirmation');
    await ctx.db.execute(sql`update otoapp.core_events set status = 'cancelled' where id = ${id}`);

    const said = await call<{ attempt: { status: string } }>('POST', `/payments/attempts/${attemptId}/confirm`, { took: true });
    expect(said.status, JSON.stringify(said.body)).toBe(200);
    expect(await depositRows(id)).toHaveLength(1);
    const [raised] = await ctx.db.select().from(alert).where(eq(alert.key, `payments.party_deposit_on_closed_party:${attemptId}`));
    expect(raised, 'an alert for a person').toBeDefined();
    expect(raised!.severity).toBe('critical');
    expect(raised!.summary).toContain('cancelled');
    expect(raised!.detail).toMatchObject({ eventId: id, paymentId, partyClosed: 'cancelled' });
  });
});

describe('SCRUM-1200 — a QR deposit still waiting holds back the balance and the settlement', () => {
  let id: string;
  let attemptId: string;
  const paymentId = newId();
  const settleBody = () => ({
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

  it('Take balance and Settle party are refused while it waits, with words that send staff to the QR', async () => {
    id = await newParty('ZZ TEST QR waiting balance', 2_000);
    const started = await startQr(id, qrBody({ paymentId, amount: 300_000 }));
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    attemptId = started.body.attempt!.id;

    const balance = await call<Refusal>('POST', `/parties/${id}/payments`, {
      branchId: central,
      stationId: till,
      paymentId: newId(),
      amountSatang: 100_000,
      tender: { method: 'cash' },
    });
    expect(balance.status, JSON.stringify(balance.body)).toBe(409);
    expect(balance.body.error!.code).toBe('PARTY_DEPOSIT_QR_WAITING');
    expect(balance.body.error!.message).toContain('Take a deposit');
    expect(balance.body.error!.details).toMatchObject({ depositQrSatang: 300_000, depositQrs: [{ attemptId, paymentId, stationId: till }] });

    const settled = await call<Refusal>('POST', `/parties/${id}/settle`, settleBody());
    expect(settled.status, JSON.stringify(settled.body)).toBe(409);
    expect(settled.body.error!.code).toBe('PARTY_DEPOSIT_QR_WAITING');
    expect(await ctx.db.select().from(partySettlement).where(eq(partySettlement.otoappEventId, id))).toHaveLength(0);
  });

  it('paid after the party was cancelled: recorded, and a person is told rather than the money parked silently', async () => {
    await ctx.db.execute(sql`update otoapp.core_events set status = 'cancelled' where id = ${id}`);
    const outcome = await gatewaySays(attemptId, 'paid');
    expect(outcome.webhookOutcome, JSON.stringify(outcome)).toBe('settled');
    expect(await depositRows(id)).toHaveLength(1);
    const [raised] = await ctx.db.select().from(alert).where(eq(alert.key, `payments.party_deposit_on_closed_party:${attemptId}`));
    expect(raised, 'an alert for a person').toBeDefined();
    expect(raised!.summary).toContain('cancelled');
    expect(raised!.detail).toMatchObject({ eventId: id, paymentId, partyClosed: 'cancelled' });
  });

  it('a QR deposit paid on an open party raises no such alert', async () => {
    const open = await newParty('ZZ TEST QR open party', 2_000);
    const started = await startQr(open, qrBody({ amount: 100_000 }));
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    const paid = started.body.attempt!.id;
    expect((await gatewaySays(paid, 'paid')).webhookOutcome).toBe('settled');
    expect(await ctx.db.select().from(alert).where(eq(alert.key, `payments.party_deposit_on_closed_party:${paid}`))).toHaveLength(0);
  });
});

describe('SCRUM-1200 — refused before any QR is shown', () => {
  it('more than is still to pay, part baht, and a counter whose QR is not the gateway\'s', async () => {
    const id = await newParty('ZZ TEST QR refused', 2_000);
    const before = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(paymentAttempt);
    const tooMuch = await startQr(id, qrBody({ amount: 5_000_000 }));
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error!.code).toBe('PARTY_DEPOSIT_TOO_MUCH');
    const partBaht = await startQr(id, qrBody({ amount: 100_050 }));
    expect(partBaht.status).toBe(400);
    expect(partBaht.body.error!.code).toBe('PARTY_DEPOSIT_AMOUNT');
    const moved = await startQr(id, qrBody({ amount: 100_000, expected: 0 }));
    expect(moved.status).toBe(409);
    expect(moved.body.error!.code).toBe('PARTY_DEPOSIT_CHANGED');
    await ctx.db.update(station).set({ paymentRouting: { qr: 'qr_terminal', card: 'manual' } }).where(eq(station.id, till));
    try {
      const terminal = await startQr(id, qrBody({ amount: 100_000 }));
      expect(terminal.status).toBe(409);
      expect(terminal.body.error!.code).toBe('PARTY_DEPOSIT_QR_ROUTE');
    } finally {
      await ctx.db.update(station).set({ paymentRouting: { qr: 'gateway', card: 'manual' } }).where(eq(station.id, till));
    }
    const after = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(paymentAttempt);
    expect(after[0]!.n).toBe(before[0]!.n);
    await expectNothingRecorded(id, newId(), 200_000);
  });
});

describe('SCRUM-1200 — a QR deposit at a counter with no receipt printer', () => {
  it('is still recorded when the gateway confirms it; no slip comes out, and the till says why', async () => {
    const [t1] = await ctx.db.select().from(station).where(eq(station.id, till));
    const bare = newId();
    await ctx.db.insert(station).values({
      id: bare,
      operatorId,
      branchId: central,
      boxId: t1!.boxId,
      name: 'ZZ TEST QR till without printers',
      kind: 'till',
      codePrefix: 'ZQ',
      paymentRouting: { qr: 'gateway', card: 'manual' },
    });
    const id = await newParty('ZZ TEST QR no printer', 2_000);
    const paymentId = newId();
    const body = qrBody({ paymentId, amount: 100_000, stationId: bare });
    const started = await startQr(id, body);
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    const attemptId = started.body.attempt!.id;
    expect((await attemptOf(attemptId)).stationId).toBe(bare);

    const outcome = await gatewaySays(attemptId, 'paid');
    expect(outcome.webhookOutcome, JSON.stringify(outcome)).toBe('settled');
    expect((await attemptOf(attemptId)).status).toBe('approved');
    // The money is the deposit, exactly as with a printer.
    const rows = await depositRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payment).toMatchObject({ id: paymentId, kind: 'deposit', stationId: bare });
    expect(await depositAudits(paymentId)).toHaveLength(1);
    expect(await appDeposit(id)).toBe(300_000);
    // Nothing reached a printer: the one job is skipped, and the slip is kept for "Print again".
    const jobs = await slipJobs(paymentId);
    expect(jobs.filter((j) => j.status === 'queued')).toHaveLength(0);
    const slips = await slipAudits(paymentId);
    expect(slips).toHaveLength(1);
    expect(slips[0]!.after).toMatchObject({ status: 'no_printer', stationId: bare });

    const read = await depositAnswer(id, body);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.deposit).toMatchObject({ id: paymentId, amountSatang: 100_000, kind: 'qr' });
    expect(read.body.receiptNotes).toEqual([DEPOSIT_SLIP_NO_PRINTER]);
  });
});
