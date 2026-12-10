import { and, eq, isNull, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, box, branch, role, rolePermission, station } from '@oto/db';
import {
  addDaysToIsoDate,
  businessDate,
  newId,
  parseDayStart,
  partySettleFormDefaults,
  type EventDayAnswer,
  type EventView,
  type PartyBookingAnswer,
  type PartyDetailWithSlipsAnswer,
  type PartySettlePreviewAnswer,
  type PartyWriteAnswer,
} from '@oto/shared';
import type {
  DirectoryOutcome,
  DirectoryPartyBookingAnswer,
  DirectoryPartyBookingBody,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { branchClockOf, getPartyWithSeam, partyOf } from '../src/services/parties';
import { markTillMenu, readPartyPlan } from '../src/services/party-plan';
import { openingPartyQuote, quotePartySettlement } from '../src/services/party-settlement';
import { partySlipsView } from '../src/services/party-slips';
import type { SaleActor } from '../src/services/sale';
import { CENTRAL_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1200 — A PARTY'S PAGE SHOWS ITS BILL AFTER ONE READ OF ITS PLAN.
 *
 * The page read the party with its plan (`GET /parties/:id`) and only then
 * asked Settle party's preview on the plan's counts, which read the OTO App's
 * plan again: two reads of the OTO App, one after the other, before the bill
 * showed. The OTO App here answers its plan view (`otoapp_v.event_packages`,
 * the app's REAL view) only after a set time, as a slow app does, and counts
 * how often it is asked. The first read now answers the bill itself
 * (`settleQuote`), worked out by the preview's own code from the plan it has
 * just read; the figure is the preview's for the same plan, to the satang.
 * Every name is invented.
 */

let ctx: TestContext;
let central: string;
let till: string;
let reception: string;
let receptionAccount: string;
let operatorId: string;
let T: string;

const appTenant = newId();
const appCentral = newId();
let bookingSeq = 7000;
const SLOW_MS = 1_500;

const unused = async () =>
  ({ ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const });

const PACKAGE = {
  name: 'ZZ TEST One Read Party',
  kidsIncluded: 10,
  adultsIncluded: 10,
  price: 1_090_000,
  priceWeekend: 1_290_000,
  extraChild: 45_000,
  extraAdult: 15_000,
};

const directory: OtoAppDirectory = {
  configured: true,
  checkinAttendee: unused,
  addAttendee: unused,
  /** What the OTO App's booking door writes (`partyBookings.ts` createPartyBooking). */
  async createPartyBooking(body: DirectoryPartyBookingBody): Promise<DirectoryOutcome<DirectoryPartyBookingAnswer>> {
    const number = `B-${++bookingSeq}`;
    await ctx.db.execute(sql`
      insert into otoapp.core_events
        (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
         num_children, num_adults, child_name, booking_name, parent_name,
         whatsapp_phone_raw, whatsapp_phone_e164, whatsapp_parse_valid, status,
         booking_number, guest_orders_paid_by, pos_created_by_name, created_at, updated_at)
      values (${body.id}, ${appTenant}, ${appCentral}, 'birthday', ${`${body.childName}'s birthday`}, ${body.eventDate},
              ${body.startTime}, '16:00', ${body.kids ?? null}, ${body.adults ?? null}, ${body.childName ?? null},
              ${body.hostName ?? null}, ${body.hostName ?? null}, ${body.contactPhone}, ${body.contactPhone}, true, 'upcoming',
              ${number}, ${body.guestOrdersPaidBy}, ${body.createdByName},
              (now() at time zone 'UTC'), (now() at time zone 'UTC'))`);
    await ctx.db.execute(sql`insert into otoapp.beo_event_billing (event_id) values (${body.id}) on conflict (event_id) do nothing`);
    await ctx.db.execute(sql`
      insert into otoapp.beo_package_snapshots
        (event_id, package_name, base_price, kids_included, adults_included, socks_included, hours,
         price_weekday, price_weekend, extra_child_weekday, extra_child_weekend, extra_adult_weekday, extra_adult_weekend)
      values (${body.id}, ${PACKAGE.name}, ${PACKAGE.price}, ${PACKAGE.kidsIncluded}, ${PACKAGE.adultsIncluded}, 0, 2,
              ${PACKAGE.price}, ${PACKAGE.priceWeekend}, ${PACKAGE.extraChild}, ${PACKAGE.extraChild},
              ${PACKAGE.extraAdult}, ${PACKAGE.extraAdult})`);
    return {
      ok: true,
      status: 201,
      body: {
        event: {
          id: body.id,
          bookingNumber: number,
          branchId: appCentral,
          coreBranchId: body.coreBranchId,
          status: 'upcoming',
          statusName: 'Upcoming',
          eventDate: body.eventDate,
          startTime: body.startTime,
          endTime: '16:00',
          packageTemplateId: body.packageTemplateId,
          packageName: PACKAGE.name,
          guestOrdersPaidBy: body.guestOrdersPaidBy,
          createdAt: new Date().toISOString(),
        },
        overlapCount: 0,
        replayed: false,
      },
    };
  },
};

async function call<R>(method: 'GET' | 'POST', url: string, payload?: unknown, headers: Record<string, string> = {}) {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie: reception, ...headers },
  });
  return { status: res.statusCode, body: res.json() as R };
}

/**
 * The OTO App answering its plan view only after `ms`, once per query, and
 * counting each time it is asked (`otoapp_v.plan_reads`). The real view stays
 * under it, so the plan is the app's own.
 */
async function slowPlanView(ms: number): Promise<void> {
  await ctx.db.execute(sql.raw(`
    create sequence if not exists otoapp_v.plan_reads;
    do $$ begin
      if to_regclass('otoapp_v.event_packages_real') is null then
        alter view otoapp_v.event_packages rename to event_packages_real;
      end if;
    end $$;
    create or replace view otoapp_v.event_packages as
      select r.* from otoapp_v.event_packages_real r
       where (select count(*) from (select pg_sleep(${ms / 1000}), nextval('otoapp_v.plan_reads')) z) = 1;`));
}

async function planReads(): Promise<number> {
  const res = await ctx.db.execute<{ n: string }>(
    sql`select case when is_called then last_value else 0 end as n from otoapp_v.plan_reads`,
  );
  return Number(res.rows[0]!.n);
}

async function book(kids: number, adults: number): Promise<string> {
  const id = newId();
  const booked = await call<PartyBookingAnswer>(
    'POST',
    '/parties/bookings',
    {
      id,
      branchId: central,
      eventDate: addDaysToIsoDate(T, 30),
      startTime: '14:00',
      packageTemplateId: newId(),
      contactPhone: '0800000431',
      hostName: 'ZZ TEST Host',
      childName: 'ZZ TEST One Read Kid',
      kids,
      adults,
      guestOrdersPaidBy: 'host_pays',
    },
    { 'idempotency-key': newId() },
  );
  expect(booked.status, JSON.stringify(booked.body)).toBe(201);
  const deposit = await call<PartyWriteAnswer>('POST', `/parties/${id}/deposits`, {
    branchId: central,
    stationId: till,
    paymentId: newId(),
    actionId: newId(),
    amountSatang: 10_000,
    tender: { method: 'cash', kind: 'cash', tenderedSatang: 10_000 },
  });
  expect(deposit.status, JSON.stringify(deposit.body)).toBe(200);
  return id;
}

/** The counts the till's Settle form opens on, from the party as the read shows it (`toOtoEvent`'s 0 for none). */
function formOf(detail: PartyDetailWithSlipsAnswer) {
  return partySettleFormDefaults(detail.plan!, {
    expectedKids: detail.event.expectedKids ?? 0,
    expectedAdults: detail.event.expectedAdults ?? 0,
  });
}

/**
 * The party page's first open, as the till makes it: the party with its plan,
 * then — only where that read did not answer the bill for exactly these counts
 * at this till — Settle party's preview. How long until the bill, and how many
 * reads of the OTO App's plan it took.
 */
async function tillOpens(id: string) {
  const before = await planReads();
  const started = performance.now();
  const detail = await call<PartyDetailWithSlipsAnswer>('GET', `/parties/${id}?branchId=${central}&stationId=${till}`);
  expect(detail.status, JSON.stringify(detail.body)).toBe(200);
  const form = formOf(detail.body);
  const first = detail.body.settleQuote;
  let via: 'first read' | 'preview' = 'first read';
  let quote = first?.quote;
  if (!first || first.stationId !== till || JSON.stringify(first.form) !== JSON.stringify(form)) {
    via = 'preview';
    const preview = await call<PartySettlePreviewAnswer>('POST', `/parties/${id}/settle/preview`, { branchId: central, stationId: till, ...form });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    quote = preview.body.quote;
  }
  return { ms: Math.round(performance.now() - started), reads: (await planReads()) - before, via, quote: quote!, form, detail: detail.body };
}

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [acc] = await ctx.db.select().from(account).where(eq(account.phone, RECEPTION.phone));
  receptionAccount = acc!.id;
  operatorId = acc!.operatorId;
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-one-read')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Central', 'ZZ TEST', ${central})`);
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;
  await slowPlanView(SLOW_MS);
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('a party page opened with the OTO App answering its plan in 1.5 seconds', () => {
  it('shows its bill after ONE read of the plan, the figure the preview gives for the same plan', async () => {
    const id = await book(12, 3);
    const opened = await tillOpens(id);
    console.info(`[SCRUM-1200 party bill] first open: ${opened.ms} ms, ${opened.reads} plan read(s), bill from the ${opened.via}`);
    expect(opened.via).toBe('first read');
    expect(opened.reads).toBe(1);
    expect(opened.form).toMatchObject({ kids: 12, adults: 3 });

    // The party the page holds comes from the day's list: what the till matches the bill on (the
    // counts, the deposit, the settlement) reads the same there as in the party read.
    const day = await call<EventDayAnswer>('GET', `/events?branchId=${central}&date=${addDaysToIsoDate(T, 30)}`);
    const listed = day.body.events.find((e) => e.id === id)!;
    const matchedOn = (e: EventView) => ({
      kids: e.expectedKids,
      adults: e.expectedAdults,
      deposit: e.party?.depositSatang,
      bill: [e.party?.bill?.depositSatang, e.party?.bill?.depositReturnedSatang, e.party?.bill?.depositReviewRequired],
      settlement: e.party?.settlement ?? null,
    });
    expect(matchedOn(listed)).toEqual(matchedOn(opened.detail.event));

    // THE MONEY RULE: the figure shown from the first read is the preview's for the same plan, to the satang.
    const reads = await planReads();
    const t0 = performance.now();
    const preview = await call<PartySettlePreviewAnswer>('POST', `/parties/${id}/settle/preview`, {
      branchId: central,
      stationId: till,
      ...opened.form,
    });
    console.info(`[SCRUM-1200 party bill] the preview asked as before, alone: ${Math.round(performance.now() - t0)} ms`);
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect(await planReads()).toBe(reads + 1);
    expect(opened.quote).toEqual(preview.body.quote);
    // The extras of 2 children priced, the deposit taken, the balance owed.
    expect(opened.quote.extraChildren).toBe(2);
    expect(opened.quote.depositSatang).toBe(10_000);
    expect(opened.quote.balanceSatang).toBe(opened.quote.totalSatang - 10_000);
  });

  it('times each step of the two calls (the read of the plan is the slow one)', async () => {
    const id = await book(3, 2);
    const actor: SaleActor = { accountId: receptionAccount, operatorId, branchId: central, requestId: 'zz-test-timing' };
    const now = new Date();
    const steps: string[] = [];
    const time = async <R>(name: string, run: () => Promise<R>): Promise<R> => {
      const t0 = performance.now();
      const out = await run();
      steps.push(`${name} ${Math.round(performance.now() - t0)} ms`);
      return out;
    };
    // GET /parties/:id, as it was.
    const { answer, seam } = await time('GET: the party (getParty)', () =>
      getPartyWithSeam(ctx.db, { operatorId, branchId: central, partyId: id, now }),
    );
    const read = await time('GET: the plan (readPartyPlan)', () => readPartyPlan(ctx.db, { branchId: central, eventId: id }));
    const kitchen = read.kitchen ? await time('GET: the till menu marks (markTillMenu)', () => markTillMenu(ctx.db, operatorId, read.kitchen!)) : null;
    if (kitchen) {
      await time('GET: the slips (partySlipsView)', () =>
        partySlipsView(ctx.db, { operatorId, branchId: central, eventId: id, plan: kitchen }),
      );
    }
    // POST /parties/:id/settle/preview, as it was.
    await time('preview: the branch (branchClockOf)', () => branchClockOf(ctx.db, operatorId, central));
    const event = await time('preview: the party (partyOf)', () => partyOf(ctx.db, central, id));
    const again = await time('preview: the plan AGAIN (readPartyPlan)', () => readPartyPlan(ctx.db, { branchId: central, eventId: id }));
    const form = partySettleFormDefaults(again.plan!, { expectedKids: answer.event.expectedKids ?? 0, expectedAdults: answer.event.expectedAdults ?? 0 });
    const quoted = await time('preview: the price (quotePartySettlement)', () =>
      quotePartySettlement(ctx.db, actor, { branchId: central, event, plan: again.plan!, body: { branchId: central, stationId: till, ...form } }, now, { stock: true }),
    );
    // Now: the first read prices the plan it has just read.
    const opening = await time('GET now: the price from the same read (openingPartyQuote)', () =>
      openingPartyQuote(ctx.db, actor, { branchId: central, event: seam, shown: answer.event, plan: read.plan!, stationId: till }, now),
    );
    console.info(`[SCRUM-1200 party bill] steps:\n  ${steps.join('\n  ')}`);
    expect(opening?.quote).toEqual(quoted);
    expect(opening?.form).toEqual(form);
  });

  it('a read that names no station answers a bill at none, which a till at a station does not take', async () => {
    const id = await book(3, 2);
    // A till from before this change names no station: its read answers a bill it does not look for.
    const detail = await call<PartyDetailWithSlipsAnswer>('GET', `/parties/${id}?branchId=${central}`);
    expect(detail.status, JSON.stringify(detail.body)).toBe(200);
    expect(detail.body.settleQuote?.stationId).toBeNull();
    const preview = await call<PartySettlePreviewAnswer>('POST', `/parties/${id}/settle/preview`, { branchId: central, ...formOf(detail.body) });
    expect(detail.body.settleQuote?.quote).toEqual(preview.body.quote);
  });

  it('a plan changed in the OTO App moves the next read\'s bill with it, still the preview\'s figure', async () => {
    const id = await book(3, 2);
    const first = await tillOpens(id);
    await ctx.db.execute(sql`
      update otoapp.beo_package_snapshots set price_weekday = price_weekday + 50000, price_weekend = price_weekend + 50000,
             base_price = base_price + 50000
       where event_id = ${id}`);
    const next = await tillOpens(id);
    expect(next.via).toBe('first read');
    expect(next.quote.totalSatang).toBe(first.quote.totalSatang + 50_000);
    const preview = await call<PartySettlePreviewAnswer>('POST', `/parties/${id}/settle/preview`, { branchId: central, stationId: till, ...next.form });
    expect(next.quote).toEqual(preview.body.quote);
  });

  it('an account that may not ask the preview reads the party as before, with no bill in it', async () => {
    const id = await book(3, 2);
    const [reception_] = await ctx.db.select({ id: role.id }).from(role).where(and(eq(role.name, 'reception'), isNull(role.operatorId)));
    const [grant] = await ctx.db
      .select()
      .from(rolePermission)
      .where(and(eq(rolePermission.roleId, reception_!.id), eq(rolePermission.permission, 'pos:party:charge')));
    expect(grant).toBeDefined();
    await ctx.db.delete(rolePermission).where(eq(rolePermission.id, grant!.id));
    try {
      const reads = await planReads();
      const detail = await call<PartyDetailWithSlipsAnswer>('GET', `/parties/${id}?branchId=${central}&stationId=${till}`);
      expect(detail.status, JSON.stringify(detail.body)).toBe(200);
      expect(detail.body.planStatus).toBe('ready');
      expect(detail.body.settleQuote).toBeUndefined();
      expect(await planReads()).toBe(reads + 1);
      const refused = await call('POST', `/parties/${id}/settle/preview`, { branchId: central, stationId: till, ...formOf(detail.body) });
      expect(refused.status).toBe(403);
    } finally {
      await ctx.db.insert(rolePermission).values(grant!);
    }
  });

  it('a count the package names no price for: no bill in the read, the preview refuses in its words as before', async () => {
    const id = await book(12, 2);
    await ctx.db.execute(sql`
      update otoapp.beo_package_snapshots set extra_child_weekday = null, extra_child_weekend = null where event_id = ${id}`);
    const detail = await call<PartyDetailWithSlipsAnswer>('GET', `/parties/${id}?branchId=${central}&stationId=${till}`);
    expect(detail.status, JSON.stringify(detail.body)).toBe(200);
    expect(detail.body.settleQuote).toBeUndefined();
    const refused = await call<{ error: { code: string } }>('POST', `/parties/${id}/settle/preview`, {
      branchId: central,
      stationId: till,
      ...formOf(detail.body),
    });
    expect(refused.status).toBe(409);
  });
});
