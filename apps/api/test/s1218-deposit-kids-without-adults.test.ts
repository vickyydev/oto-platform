import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, box, branch, station } from '@oto/db';
import {
  PARTY_DEPOSIT_TAKE_REFUSALS,
  addDaysToIsoDate,
  businessDate,
  formatTHB,
  newId,
  parseDayStart,
  partySettleFormDefaults,
  type PartyDepositSlipDocument,
  type PartyDetailWithSlipsAnswer,
  type PartySettlePreviewAnswer,
  type PartyWriteAnswer,
} from '@oto/shared';
import type {
  DirectoryEventEditAnswer,
  DirectoryEventEditBody,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { liveBill } from '../src/services/parties';
import { batchItemOf, partyBillingForOtoApp } from '../src/services/party-billing';
import { partyMoneyOf } from '../src/services/party-deposit-slip';
import { readPartyPlan } from '../src/services/party-plan';
import { CENTRAL_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1218 — A PARTY OF CHILDREN WITH NO ADULT TAKES ITS DEPOSIT.
 *
 * A Custom Party booked with one child, no adult and a ฿3,000 add-on read
 * "Still to pay ฿3,000" at the till, and the deposit was refused as "Nothing
 * is left to pay": the read of what a party owes priced it as Settle party
 * does, and Settle party refuses children with no adult (the party day's door
 * rule, `SALE_KIDS_WITHOUT_REGISTRATION`), so the read fell back to the tab's
 * empty bill. What a party owes is now priced without that rule; Settle party
 * and the preview its form asks still refuse it. The OTO App's BEO read the
 * same refusal as "No quote"; its read now quotes the party too.
 *
 * The OTO App's edit door is its own write code (`eventWrites.ts`) against its
 * own tables, as `party-counter-deposit.test.ts` runs it; the plan view is the
 * contract's columns over a table. Every name and number here is invented.
 */

let ctx: TestContext;
let central: string;
let operatorId: string;
let till: string;
let reception: string;
let T: string;
let appPool: pg.Pool;

const appTenant = newId();
const appCentral = newId();

const KID_SATANG = 50_000;
const ADD_ON_SATANG = 300_000;
const TOTAL = KID_SATANG + ADD_ON_SATANG;

/** A Custom Party's package, as the OTO App publishes one: nothing included, admission at the guests' own prices. */
const CUSTOM = {
  template_id: newId(),
  name: 'Custom Party',
  custom: true,
  hours: 3,
  kids_included: 0,
  adults_included: 0,
  socks_included: 0,
  price_weekday_satang: 0,
  price_weekend_satang: 0,
  extra_child_weekday_satang: KID_SATANG,
  extra_child_weekend_satang: KID_SATANG,
  extra_adult_weekday_satang: 20_000,
  extra_adult_weekend_satang: 20_000,
  included_lines: [],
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

const unused = async () =>
  ({ ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const });

const directory: OtoAppDirectory = {
  configured: true,
  checkinAttendee: unused,
  addAttendee: unused,
  async editEvent(eventId, body): Promise<DirectoryOutcome<DirectoryEventEditAnswer>> {
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    const outcome = await appWrites.editPartyEvent(appPool, event, body);
    if (outcome.ok) return { ok: true, status: outcome.status, body: outcome.body };
    return { ok: false, status: outcome.status, code: `OTOAPP_${outcome.error.toUpperCase()}`, message: outcome.message, retryable: outcome.status >= 500 };
  },
};

type Answer<T> = T & { error?: { code: string; message: string; details?: Record<string, unknown> } };

async function call<T>(method: 'GET' | 'POST', url: string, payload?: unknown): Promise<{ status: number; body: Answer<T> }> {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie: reception, 'idempotency-key': newId(), 'x-oto-action-id': newId() },
  });
  return { status: res.statusCode, body: res.json() as Answer<T> };
}

/** The party as the till booked it: one child, no adult, a ฿3,000 add-on, no deposit yet, ten days ahead. */
async function kidsOnlyParty(): Promise<string> {
  const id = newId();
  const date = addDaysToIsoDate(T, 10);
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, whatsapp_phone_e164,
      num_children, num_adults, status, created_at, updated_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Kids only', ${date}, '13:00', '16:00',
      0, null, 'ZZ TEST Child', 'ZZ TEST Host', '+66800000218',
      1, 0, 'upcoming',
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
  const addOns = [{ template_id: null, name: 'ZZ TEST Decoration', qty: 1, unit_price_satang: ADD_ON_SATANG, fnb_credit_satang: null, prints_voucher: false }];
  await ctx.db.execute(sql`
    insert into zz_party_contract.event_packages values (
      ${id}, ${central}::uuid, ${date}::date, '13:00'::time, '16:00'::time,
      ${JSON.stringify(CUSTOM)}::jsonb,
      ${JSON.stringify({ kids_expected: 1, adults_expected: 0 })}::jsonb,
      ${JSON.stringify(addOns)}::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      ${JSON.stringify({ kids_food_time: null, adults_food_time: null, ready_offset_minutes: 20, slips_time: null })}::jsonb)`);
  return id;
}

async function formOf(id: string) {
  const { plan } = await readPartyPlan(ctx.db, { branchId: central, eventId: id });
  expect(plan).not.toBeNull();
  return partySettleFormDefaults(plan!, { expectedKids: 1, expectedAdults: 0 });
}

const cashDeposit = (id: string, amountSatang: number, paymentId: string = newId()) =>
  call<PartyWriteAnswer>('POST', `/parties/${id}/deposits`, {
    branchId: central,
    stationId: till,
    paymentId,
    actionId: newId(),
    amountSatang,
    tender: { method: 'cash', kind: 'cash' },
  });

const moneyOf = async (id: string) =>
  partyMoneyOf(ctx.db, { accountId: newId(), operatorId }, central, await liveBill(ctx.db, central, id));

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  operatorId = hkt!.operatorId;
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1218')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Branch', 'ZZ TEST', ${central})`);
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

describe('SCRUM-1218 — a party of children with no adult takes a deposit; Settle party still refuses it', () => {
  let id: string;

  beforeAll(async () => {
    id = await kidsOnlyParty();
  });

  it('Settle party and the preview its form asks refuse children with no adult, as before', async () => {
    const body = { branchId: central, stationId: till, ...(await formOf(id)) };
    expect(body).toMatchObject({ kids: 1, adults: 0 });
    const preview = await call('POST', `/parties/${id}/settle/preview`, body);
    expect(preview.status, JSON.stringify(preview.body)).toBe(409);
    expect(preview.body.error?.code).toBe('SALE_KIDS_WITHOUT_REGISTRATION');
    const settle = await call('POST', `/parties/${id}/settle`, { ...body, settlementId: newId(), saleId: newId() });
    expect(settle.status, JSON.stringify(settle.body)).toBe(409);
    expect(settle.body.error?.code).toBe('SALE_KIDS_WITHOUT_REGISTRATION');
  });

  it('what it owes reads the same everywhere: the party page\'s bill, the bill preview and the deposit\'s ceiling', async () => {
    const detail = await call<PartyDetailWithSlipsAnswer>('GET', `/parties/${id}?branchId=${central}&stationId=${till}`);
    expect(detail.status, JSON.stringify(detail.body)).toBe(200);
    expect(detail.body.settleQuote?.quote).toMatchObject({ totalSatang: TOTAL, depositSatang: 0, balanceSatang: TOTAL });
    const bill = await call<PartySettlePreviewAnswer>('POST', `/parties/${id}/settle/preview`, {
      branchId: central,
      stationId: till,
      ...(await formOf(id)),
      bill: true,
    });
    expect(bill.status, JSON.stringify(bill.body)).toBe(200);
    expect(bill.body.quote).toMatchObject({ totalSatang: TOTAL, balanceSatang: TOTAL });
    expect(await moneyOf(id)).toMatchObject({ totalSatang: TOTAL, paidSatang: 0, stillToPaySatang: TOTAL, depositRoomSatang: TOTAL });
  });

  it('the OTO App\'s BEO reads its quote, not "No quote": the same total, nothing paid yet', async () => {
    const answer = await partyBillingForOtoApp(ctx.db, { operatorId, eventId: id });
    expect(answer.state).toBe('quote');
    expect(answer.noQuote).toBeNull();
    expect(answer.party).toMatchObject({ kids: 1, adults: 0 });
    expect(answer.quote).toMatchObject({ totalSatang: TOTAL, depositSatang: 0, balanceSatang: TOTAL });
    expect(answer.quote!.lines.map((l) => l.label)).toContain('ZZ TEST Decoration');
    // The Events page's figures for it are the same read's.
    expect(batchItemOf(answer)).toMatchObject({ state: 'quote', depositSatang: 0, stillToPaySatang: TOTAL, totalSatang: TOTAL, noQuote: null });
  });

  it('one baht over its total is refused as too much, and nothing is taken', async () => {
    const res = await cashDeposit(id, TOTAL + 100);
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error?.code).toBe(PARTY_DEPOSIT_TAKE_REFUSALS.TOO_MUCH.code);
    expect(res.body.error?.details).toMatchObject({ stillToPaySatang: TOTAL });
    expect(await moneyOf(id)).toMatchObject({ paidSatang: 0, stillToPaySatang: TOTAL });
  });

  it('takes a cash deposit of its whole total; its slip lists the party\'s lines and nothing is left to pay', async () => {
    const paymentId = newId();
    const res = await cashDeposit(id, TOTAL, paymentId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.deposit).toMatchObject({ id: paymentId, amountSatang: TOTAL, method: 'cash' });
    expect(await moneyOf(id)).toMatchObject({ totalSatang: TOTAL, paidSatang: TOTAL, stillToPaySatang: 0 });

    const [slip] = (await ctx.db.select().from(auditLog).where(eq(auditLog.entityId, paymentId))).filter((a) => a.action === 'party.deposit_slip');
    const document = (slip!.after as { document: PartyDepositSlipDocument }).document;
    expect(document.data.total).toBe(formatTHB(TOTAL));
    expect(document.data.lines.map((l) => l.name)).toContain('ZZ TEST Decoration');
    expect(document.data.tenders).toContainEqual({ label: 'Still to pay', amount: formatTHB(0) });

    const more = await cashDeposit(id, 100);
    expect(more.status, JSON.stringify(more.body)).toBe(409);
    expect(more.body.error?.code).toBe(PARTY_DEPOSIT_TAKE_REFUSALS.NOTHING_OWED.code);
  });
});
