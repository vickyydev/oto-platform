import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auditLog,
  box,
  boxCommand,
  branch,
  partyCancellation,
  partyPayment,
  paymentAttempt,
  paymentMethod,
  printJob,
  station,
} from '@oto/db';
import {
  addDaysToIsoDate,
  businessDate,
  expectedDrawerCash,
  newId,
  parseDayStart,
  partyCancelReceiptDocument,
  partyCancelSummaryOf,
  type EndOfDayRecord,
  type EventDetailAnswer,
  type PartyCancelAnswer,
  type PartyWriteAnswer,
} from '@oto/shared';
import type {
  DirectoryApprovalRequest,
  DirectoryEventEditAnswer,
  DirectoryEventEditBody,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { partyCancelReceiptDocumentOf } from '../src/services/party-cancel-receipt-document';
import {
  ADMIN,
  BRANCH_MANAGER,
  CENTRAL_BRANCH_CODE,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1200 — CANCELLING A PARTY BOOKING AT THE TILL, and what happens to its
 * deposit: a manager decides each time (the park's rule of 9 December).
 *
 *   - no deposit: staff who may book cancel it after a reason;
 *   - a deposit: refused without the permission a refund takes; a manager
 *     hands back an amount (newest deposit first, each by its own tender) and
 *     the park keeps the rest, which stays the deposit payments it already is;
 *   - cash handed back leaves this till's drawer: the drawer opens, End of Day
 *     takes it off the cash line on the day of the cancellation, the refund
 *     receipt and its signed drawer copy are queued;
 *   - the OTO App is told first, through its own edit code: an app that cannot
 *     be reached cancels nothing and hands nothing back; the same key again
 *     finishes it once;
 *   - refused in words: too much, part baht, settled, already cancelled.
 *
 * The OTO App is as real as the counter deposit's suite makes it: its tables
 * from its own migrations, and the directory the api calls is the app's own
 * write code (`eventWrites.ts`).
 */

let ctx: TestContext;
let central: string;
let operatorId: string;
let till: string;
let reception: string;
let manager: string;
let admin: string;
let T: string;
let appPool: pg.Pool;

const appTenant = newId();
const appCentral = newId();

const PACKAGE = {
  template_id: '391b269d-159a-4039-89a2-51ac132da747',
  name: 'ZZ TEST Birthday',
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
  included_lines: [{ label: "Kids' table reserved for 3 hours" }],
};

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

/** Approval requests as the OTO App holds them, by id: what a manager decided in the bell's popup. */
const approvals = new Map<string, DirectoryApprovalRequest>();

const directory: OtoAppDirectory = {
  configured: true,
  checkinAttendee: unused,
  addAttendee: unused,
  async readApprovalRequest(id) {
    const request = approvals.get(id);
    if (!request) return { ok: false, status: 404, code: 'OTOAPP_APPROVAL_REQUEST_NOT_FOUND', message: 'not found', retryable: false };
    return { ok: true, status: 200, body: { request } };
  },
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

type Failure = { error?: { code: string; message: string; details?: Record<string, unknown> } };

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

/** A party in the OTO App, as the app writes it, with no deposit of its own. */
async function newParty(title: string, status = 'upcoming', date = addDaysToIsoDate(T, 10)): Promise<string> {
  const id = newId();
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, child_name, parent_name, whatsapp_phone_e164,
      kid_turning_age, num_children, num_adults, location_text, status, created_at, updated_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', ${title}, ${date}, '13:00', '16:00',
      16900, 'ZZ TEST Mila', 'ZZ TEST Family', '+66800000000',
      6, 10, 4, 'Party room 1', ${status},
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
  await ctx.db.execute(sql`
    insert into zz_cancel_contract.event_packages values (
      ${id}, ${central}::uuid, ${date}::date, '13:00'::time, '16:00'::time,
      ${JSON.stringify(PACKAGE)}::jsonb,
      ${JSON.stringify({ kids_expected: 10, adults_expected: 4 })}::jsonb,
      '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      ${JSON.stringify({ kids_food_time: '14:00', adults_food_time: '14:30', ready_offset_minutes: 20, slips_time: '11:00' })}::jsonb)`);
  return id;
}

async function appStatus(id: string): Promise<string> {
  const res = await ctx.db.execute<{ status: string }>(sql`select status from otoapp.core_events where id = ${id}`);
  return res.rows[0]!.status;
}

const deposit = (id: string, amount: number, method = 'cash') =>
  call<PartyWriteAnswer & Failure>('POST', reception, `/parties/${id}/deposits`, {
    branchId: central,
    stationId: till,
    paymentId: newId(),
    actionId: newId(),
    amountSatang: amount,
    tender: { method, kind: method === 'cash' ? 'cash' : 'other', ...(method === 'cash' ? { tenderedSatang: amount } : {}) },
  });

const cancel = (cookie: string, id: string, body: Record<string, unknown>) =>
  call<PartyCancelAnswer & Failure>('POST', cookie, `/parties/${id}/cancel`, {
    branchId: central,
    stationId: till,
    cancellationId: newId(),
    reason: 'ZZ TEST the family moved abroad',
    ...body,
  });

const getParty = (id: string) => call<EventDetailAnswer>('GET', reception, `/parties/${id}?branchId=${central}`);

async function endOfDay(date: string): Promise<EndOfDayRecord> {
  const res = await call<EndOfDayRecord>('GET', reception, `/branches/${central}/end-of-day?date=${date}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}
const line = (rec: EndOfDayRecord, channel: string) => rec.lines.find((l) => l.channel === channel)?.expectedSatang ?? 0;

const cancellationsOf = (eventId: string) =>
  ctx.db.select().from(partyCancellation).where(eq(partyCancellation.otoappEventId, eventId));

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  operatorId = hkt!.operatorId;
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));
  await ctx.db.insert(paymentMethod).values({ id: newId(), operatorId, code: 'zz_bank_transfer', label: 'ZZ TEST Bank transfer', kind: 'other', enabled: true, sortOrder: 90 });

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-cancel')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central})`);
  await ctx.db.execute(
    sql.raw(`
    create schema zz_cancel_contract;
    create table zz_cancel_contract.event_packages (
      event_id varchar not null, core_branch_id uuid, party_date date, start_time time, end_time time,
      package jsonb, counts jsonb, add_ons jsonb, entertainment jsonb, set_menu jsonb, bar_items jsonb,
      kitchen jsonb);
    drop view if exists otoapp_v.event_packages;
    create view otoapp_v.event_packages as
      select p.*, jsonb_build_object('deposit_satang', coalesce(ev.deposit_satang, 0), 'pos_sale_id', null) as settlement
        from zz_cancel_contract.event_packages p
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

describe('SCRUM-1200 — a party with no deposit is cancelled by staff who may book', () => {
  it('cancels it in the OTO App and records who and why; the same key again does nothing twice', async () => {
    const id = await newParty('ZZ TEST no deposit');
    const cancellationId = newId();
    const res = await cancel(reception, id, { cancellationId });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.replayed).toBe(false);
    expect(res.body.party.status).toBe('cancelled');
    expect(res.body.cancellation).toMatchObject({ id: cancellationId, depositSatang: 0, handedBackSatang: 0, keptSatang: 0, decidedBy: null, slices: [] });
    expect(res.body.party.party?.cancellation).toMatchObject({ id: cancellationId, reason: 'ZZ TEST the family moved abroad' });
    expect(await appStatus(id)).toBe('cancelled');
    expect(editCalls).toHaveLength(1);
    expect(editCalls[0]!.body.fields).toEqual({ status: 'cancelled' });

    const audits = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, id), eq(auditLog.action, 'party.cancel')));
    expect(audits).toHaveLength(1);
    expect(audits[0]!.before).toMatchObject({ status: 'upcoming', depositSatang: 0 });
    expect(audits[0]!.after).toMatchObject({ status: 'cancelled', cancellationId, handedBackSatang: 0 });

    const again = await cancel(reception, id, { cancellationId });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.headers['x-oto-replay']).toBe('true');
    expect(again.body.replayed).toBe(true);
    expect(editCalls).toHaveLength(1);
    expect(await cancellationsOf(id)).toHaveLength(1);

    // Another press with another key: already cancelled.
    const other = await cancel(reception, id, {});
    expect(other.status).toBe(409);
    expect(other.body.error?.code).toBe('PARTY_CANCEL_ALREADY');
    // A cancelled party takes no deposit.
    const late = await deposit(id, 10_000);
    expect(late.status).toBe(409);
    expect(late.body.error?.code).toBe('PARTY_DEPOSIT_CANCELLED');
  });

  it('an OTO App that cannot be reached cancels nothing; the same key again finishes it once', async () => {
    const id = await newParty('ZZ TEST app down');
    const cancellationId = newId();
    editPlan.push('unreachable');
    const down = await cancel(reception, id, { cancellationId });
    expect(down.status).toBe(503);
    expect(down.body.error?.code).toBe('PARTY_CANCEL_UNAVAILABLE');
    expect(await appStatus(id)).toBe('upcoming');
    expect(await cancellationsOf(id)).toHaveLength(0);

    const retry = await cancel(reception, id, { cancellationId });
    expect(retry.status, JSON.stringify(retry.body)).toBe(200);
    expect(await appStatus(id)).toBe('cancelled');
    expect(await cancellationsOf(id)).toHaveLength(1);
  });
});

describe('SCRUM-1200 — a party with deposits: a manager decides what happens to the money', () => {
  let id: string;
  let cashDepositAttempt: string;
  let eodBefore: EndOfDayRecord;
  const cancellationId = newId();

  beforeAll(async () => {
    id = await newParty('ZZ TEST deposit cancel');
    const cash = await deposit(id, 300_000);
    expect(cash.status, JSON.stringify(cash.body)).toBe(200);
    cashDepositAttempt = cash.body.deposit!.attemptId;
    const transfer = await deposit(id, 100_000, 'zz_bank_transfer');
    expect(transfer.status, JSON.stringify(transfer.body)).toBe(200);
  });

  it('refuses staff without the permission a refund takes, with nothing cancelled', async () => {
    const res = await cancel(reception, id, { handBackSatang: 0 });
    expect(res.status).toBe(403);
    expect(res.body.error?.code).toBe('PARTY_CANCEL_NEEDS_MANAGER');
    expect(res.body.error?.message).toContain('ask a manager to sign in at this till');
    expect(await appStatus(id)).toBe('upcoming');
    expect(editCalls).toHaveLength(0);
    expect(await cancellationsOf(id)).toHaveLength(0);
  });

  it('refuses a manager with no amount, too much, or part baht', async () => {
    const none = await cancel(manager, id, {});
    expect(none.status).toBe(400);
    expect(none.body.error?.code).toBe('PARTY_CANCEL_HAND_BACK_REQUIRED');
    const tooMuch = await cancel(manager, id, { handBackSatang: 400_100 });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error?.code).toBe('PARTY_CANCEL_HAND_BACK_TOO_MUCH');
    const part = await cancel(manager, id, { handBackSatang: 150_050 });
    expect(part.status).toBe(400);
    expect(part.body.error?.code).toBe('PARTY_CANCEL_HAND_BACK_BAHT');
    const moved = await cancel(manager, id, { handBackSatang: 0, expectedDepositSatang: 300_000 });
    expect(moved.status).toBe(409);
    expect(moved.body.error?.code).toBe('PARTY_CANCEL_DEPOSIT_CHANGED');
    expect(editCalls).toHaveLength(0);
    expect(await appStatus(id)).toBe('upcoming');
  });

  it('hands back ฿2,500 newest deposit first, each by its own tender, and the park keeps ฿1,500', async () => {
    eodBefore = await endOfDay(T);
    const res = await cancel(manager, id, { cancellationId, handBackSatang: 250_000, expectedDepositSatang: 400_000 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.party.status).toBe('cancelled');
    const c = res.body.cancellation;
    expect(c).toMatchObject({ depositSatang: 400_000, handedBackSatang: 250_000, keptSatang: 150_000 });
    expect(c.decidedBy).not.toBeNull();
    // Newest first: the ฿1,000 bank transfer, recorded for staff to reverse by hand; then ฿1,500 of the cash, from the drawer.
    expect(c.slices).toEqual([
      expect.objectContaining({ methodCode: 'zz_bank_transfer', route: 'manual', amountSatang: 100_000, status: 'done' }),
      expect.objectContaining({ methodCode: 'cash', route: 'cash', amountSatang: 150_000, status: 'done', attemptId: cashDepositAttempt }),
    ]);
    // The deposits stay listed as paid: the money kept is the payments it already is.
    expect(res.body.party.party?.deposits).toHaveLength(2);
    expect(await appStatus(id)).toBe('cancelled');
  });

  it('the drawer opens once, and the refund receipt and its signed drawer copy are queued at this till', async () => {
    const kicks = await ctx.db
      .select()
      .from(boxCommand)
      .where(and(eq(boxCommand.kind, 'drawer_kick'), sql`${boxCommand.payload}->>'attemptId' = ${cashDepositAttempt}`));
    // One for the deposit taken, one for the cash handed back.
    expect(kicks).toHaveLength(2);
    const jobs = await ctx.db.select().from(printJob).where(eq(printJob.subjectId, cancellationId));
    expect(jobs.map((j) => j.subjectType).sort()).toEqual(['party_cancel', 'party_cancel_drawer']);
    expect(jobs.every((j) => j.kind === 'receipt' && j.stationId === till)).toBe(true);
    const paper = await partyCancelReceiptDocumentOf(ctx.db, operatorId, cancellationId, false, true);
    expect(paper?.data.title).toBe('REFUND — DRAWER COPY');
    expect(paper?.data.total).toBe('฿2,500');
    expect(paper?.data.tenders?.map((t) => t.label)).toEqual(
      expect.arrayContaining(['Deposit paid', 'Kept by the park']),
    );
  });

  it('End of Day takes the cash off the cash line and the drawer on the day of the cancellation', async () => {
    const after = await endOfDay(T);
    expect(line(after, 'cash')).toBe(line(eodBefore, 'cash') - 150_000);
    expect(expectedDrawerCash(after.lines)).toBe(expectedDrawerCash(eodBefore.lines) - 150_000);
    expect(line(after, 'method:zz_bank_transfer')).toBe(line(eodBefore, 'method:zz_bank_transfer') - 100_000);
    // The deposits stay counted where they were taken.
    expect(line(after, 'party_prepay')).toBe(line(eodBefore, 'party_prepay'));
  });

  it('the party page shows Cancelled, what went back, what was kept, who decided and when; one audit row', async () => {
    const page = await getParty(id);
    expect(page.status).toBe(200);
    expect(page.body.event.status).toBe('cancelled');
    expect(page.body.event.party?.cancellation).toMatchObject({ handedBackSatang: 250_000, keptSatang: 150_000, businessDate: T });
    const audits = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, id), eq(auditLog.action, 'party.cancel')));
    expect(audits).toHaveLength(1);
    expect(audits[0]!.after).toMatchObject({ keptOnCancellation: { amountSatang: 150_000 } });
    // The same key again: the same answer, nothing handed back twice.
    const again = await cancel(manager, id, { cancellationId, handBackSatang: 250_000 });
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(line(await endOfDay(T), 'cash')).toBe(line(eodBefore, 'cash') - 150_000);
    const attempts = await ctx.db
      .select()
      .from(partyPayment)
      .innerJoin(paymentAttempt, eq(paymentAttempt.id, partyPayment.paymentAttemptId))
      .where(eq(partyPayment.otoappEventId, id));
    expect(attempts.every((r) => r.payment_attempt.status === 'approved')).toBe(true);
  });
});

describe('SCRUM-1200 — staff without the permission ask a manager from the till; the approval stands in for them', () => {
  const approval = (o: { id: string; eventId: string; status: 'pending' | 'approved' | 'refused'; handBack: number; deposit: number }) =>
    approvals.set(o.id, {
      id: o.id,
      coreBranchId: central,
      requestType: 'party_cancel_deposit',
      reason: 'ZZ TEST the family moved abroad',
      subject: { type: 'party', id: o.eventId, label: 'ZZ TEST cancel' },
      payload: { eventId: o.eventId, handBackSatang: o.handBack, depositSatang: o.deposit },
      status: o.status,
      requestedByName: 'ZZ TEST reception',
      decidedByName: o.status === 'pending' ? null : 'ZZ TEST app manager',
      decisionNote: o.status === 'refused' ? 'Keep it all' : null,
      decidedAt: o.status === 'pending' ? null : new Date().toISOString(),
      createdAt: new Date().toISOString(),
    });

  it('waits for the decision, refuses a refusal or other amounts, and cancels exactly as approved', async () => {
    const id = await newParty('ZZ TEST approval from the app');
    expect((await deposit(id, 200_000)).status).toBe(200);
    editCalls.length = 0; // the deposit's own write-back to the app
    const requestId = newId();

    approval({ id: requestId, eventId: id, status: 'pending', handBack: 200_000, deposit: 200_000 });
    const waiting = await cancel(reception, id, { handBackSatang: 200_000, approvalRequestId: requestId });
    expect(waiting.status).toBe(409);
    expect(waiting.body.error?.code).toBe('PARTY_CANCEL_APPROVAL_WAITING');

    approval({ id: requestId, eventId: id, status: 'approved', handBack: 100_000, deposit: 200_000 });
    const other = await cancel(reception, id, { handBackSatang: 200_000, approvalRequestId: requestId });
    expect(other.status).toBe(409);
    expect(other.body.error?.code).toBe('PARTY_CANCEL_APPROVAL_MISMATCH');

    approval({ id: requestId, eventId: id, status: 'refused', handBack: 200_000, deposit: 200_000 });
    const refused = await cancel(reception, id, { handBackSatang: 200_000, approvalRequestId: requestId });
    expect(refused.status).toBe(409);
    expect(refused.body.error?.code).toBe('PARTY_CANCEL_APPROVAL_REFUSED');
    expect(editCalls).toHaveLength(0);
    expect(await appStatus(id)).toBe('upcoming');

    const approvedId = newId();
    approval({ id: approvedId, eventId: id, status: 'approved', handBack: 200_000, deposit: 200_000 });
    const res = await cancel(reception, id, { handBackSatang: 200_000, approvalRequestId: approvedId });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.cancellation).toMatchObject({ handedBackSatang: 200_000, keptSatang: 0, decidedBy: 'ZZ TEST app manager' });
    const [row] = await cancellationsOf(id);
    expect(row).toMatchObject({ approvalRequestId: approvedId, decidedByName: 'ZZ TEST app manager', decidedByAccountId: null });
    expect(await appStatus(id)).toBe('cancelled');
  });

  it('an approval for another party is refused', async () => {
    const id = await newParty('ZZ TEST approval for another');
    expect((await deposit(id, 100_000)).status).toBe(200);
    const requestId = newId();
    approval({ id: requestId, eventId: newId(), status: 'approved', handBack: 0, deposit: 100_000 });
    const res = await cancel(reception, id, { handBackSatang: 0, approvalRequestId: requestId });
    expect(res.status).toBe(409);
    expect(res.body.error?.code).toBe('PARTY_CANCEL_APPROVAL_MISMATCH');
  });
});

describe('SCRUM-1200 — a party the OTO App itself cancelled keeps its deposit until a manager decides', () => {
  it('a manager decides afterwards from the party page; the app is not written again', async () => {
    const id = await newParty('ZZ TEST cancelled in the app');
    expect((await deposit(id, 50_000)).status).toBe(200);
    await ctx.db.execute(sql`update otoapp.core_events set status = 'cancelled' where id = ${id}`);
    editCalls.length = 0;
    const res = await cancel(admin, id, { handBackSatang: 50_000 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(editCalls).toHaveLength(0);
    expect(res.body.cancellation).toMatchObject({ handedBackSatang: 50_000, keptSatang: 0 });
    const [row] = await cancellationsOf(id);
    expect(row!.writeBackEditId).toBeNull();
  });

  it('with no deposit there is nothing to decide', async () => {
    const id = await newParty('ZZ TEST cancelled no money', 'cancelled');
    const res = await cancel(reception, id, {});
    expect(res.status).toBe(409);
    expect(res.body.error?.code).toBe('PARTY_CANCEL_ALREADY');
  });
});

describe('SCRUM-1200 — a party whose guests have arrived is not cancelled', () => {
  it('a guest wristband issued refuses the cancel, for staff and a manager alike, with nothing cancelled', async () => {
    const id = await newParty('ZZ TEST guests arrived', 'upcoming', T);
    const arrived = await call<{ error?: { code: string } }>(
      'POST',
      reception,
      `/parties/${id}/arrivals`,
      { branchId: central, stationId: till, kind: 'kid', arrivalId: newId() },
      { 'x-oto-action-id': newId() },
    );
    expect(arrived.status, JSON.stringify(arrived.body)).toBe(200);
    expect((await deposit(id, 20_000)).status).toBe(200);
    // The deposit's own write-back to the OTO App is not a cancel.
    editCalls.length = 0;

    const staff = await cancel(reception, id, {});
    expect(staff.status).toBe(409);
    expect(staff.body.error?.code).toBe('PARTY_CANCEL_GUESTS_ARRIVED');
    const boss = await cancel(manager, id, { handBackSatang: 20_000 });
    expect(boss.status).toBe(409);
    expect(boss.body.error?.code).toBe('PARTY_CANCEL_GUESTS_ARRIVED');
    expect(editCalls).toHaveLength(0);
    expect(await appStatus(id)).toBe('upcoming');
    expect(await cancellationsOf(id)).toHaveLength(0);
  });
});

describe('SCRUM-1200 — what the window says and the paper', () => {
  it('says in plain words how much goes back and how, and how much the park keeps', () => {
    const baht = (s: number) => `฿${(s / 100).toLocaleString('en-US')}`;
    const said = partyCancelSummaryOf({
      depositSatang: 400_000,
      handBackSatang: 250_000,
      deposits: [
        { amountSatang: 100_000, tender: 'bank transfer' },
        { amountSatang: 300_000, tender: 'cash' },
      ],
      baht,
    });
    expect(said.back).toEqual(['฿1,000 goes back by bank transfer', '฿1,500 goes back by cash']);
    expect(said.kept).toBe('฿1,500 is kept by the park');
    expect(partyCancelSummaryOf({ depositSatang: 0, handBackSatang: 0, deposits: [], baht }).nothing).toBe(true);
  });

  it('the receipt names the booking and says what was kept', () => {
    const doc = partyCancelReceiptDocument({
      operatorName: 'OTO',
      branchName: 'HKT Central',
      timezone: 'Asia/Bangkok',
      bookingNumber: 'B-1001',
      partyTitle: "ZZ TEST Mila's birthday",
      at: new Date('2026-12-10T05:00:00Z'),
      staffName: 'ZZ TEST',
      depositSatang: 400_000,
      handedBackSatang: 250_000,
      keptSatang: 150_000,
      slices: [{ method: 'cash', methodCode: 'cash', route: 'cash', status: 'done', amountSatang: 250_000, detail: null }],
      reason: 'ZZ TEST moved',
      copy: false,
      drawerCopy: false,
    });
    expect(doc.data.title).toBe('REFUND');
    expect(doc.data.taxInvoiceLines).toEqual(expect.arrayContaining(['Booking B-1001']));
    expect(doc.data.tenders).toEqual([
      expect.objectContaining({ amount: '฿2,500' }),
      { label: 'Deposit paid', amount: '฿4,000' },
      { label: 'Kept by the park', amount: '฿1,500' },
    ]);
    expect(doc.data.orderNote).toContain('Booking cancelled: ZZ TEST moved');
  });
});
