import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, box, branch, eventCheckin, partyAdditionalBill, partyCharge, partyPayment, partySettlement, paymentAttempt, refund, saleLine, sale, station } from '@oto/db';
import {
  PARTY_GUESTS_ARRIVED_REFUSAL,
  businessDate,
  newId,
  parseDayStart,
  type BandDiscardAnswer,
  type PartyArrivalAnswer,
  type PartySettleAnswer,
  type PartySettlePreviewAnswer,
  type SalePartyArrivalsAnswer,
} from '@oto/shared';
import type {
  DirectoryAttendeeAnswer,
  DirectoryAttendeeBody,
  DirectoryCheckinAnswer,
  DirectoryCheckinBody,
  DirectoryEventEditAnswer,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { partyRefundNoticeOf } from '../src/services/party-refund-notice';
import { ADMIN, CENTRAL_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1200 — A SETTLED PARTY'S REFUND AFTER ITS GUESTS ARRIVED.
 *
 * The refund window of a party's settlement reads how many of its guests were
 * banded, how many bands are still active, and the guests on the party's tab
 * (`GET /sales/:id/party-arrivals`). With any guest banded, the refund is
 * refused unless the window's tick was given; with it, the refund goes ahead,
 * discards nothing, and its audit row says what was left on the tab. A party
 * settled with no arrivals refunds exactly as before. Every name here is
 * invented test data.
 */

let ctx: TestContext;
let central: string;
let till: string;
let reception: string;
let admin: string;
let today: string;

const appTenant = newId();
const appCentral = newId();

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
};

/** 2 children and 1 adult included, so a fourth press goes beyond it. */
const SMALL = {
  template_id: 'zz-test-refund-party',
  name: 'ZZ TEST Refund Party',
  hours: 3,
  kids_included: 2,
  adults_included: 1,
  socks_included: 0,
  price_weekday_satang: 500_000,
  price_weekend_satang: 600_000,
  extra_child_weekday_satang: 30_000,
  extra_child_weekend_satang: 40_000,
  extra_adult_weekday_satang: 10_000,
  extra_adult_weekend_satang: 20_000,
  included_lines: [{ label: 'Table reservation' }],
};

async function call<T>(cookie: string, method: 'GET' | 'POST', url: string, payload?: unknown) {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie, 'x-oto-action-id': newId() },
  });
  return { status: res.statusCode, body: res.json() as T };
}

async function appParty(id: string) {
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Party', ${today}, '13:00', '16:00',
      5000, 0, 'ZZ TEST Child', 'ZZ TEST Host', 2, 1, 'upcoming',
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
  await ctx.db.execute(sql`
    insert into zz_party_contract.event_packages values (
      ${id}, ${central}::uuid, ${today}::date, '13:00'::time, '16:00'::time,
      ${JSON.stringify(SMALL)}::jsonb,
      ${JSON.stringify({ kids_expected: 2, adults_expected: 1 })}::jsonb,
      '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      ${JSON.stringify({ kids_food_time: null, adults_food_time: null, ready_offset_minutes: 20, slips_time: null })}::jsonb,
      ${JSON.stringify({ deposit_satang: 0, pos_sale_id: null })}::jsonb)`);
}

const arrive = (eventId: string, kind: 'kid' | 'adult') =>
  call<PartyArrivalAnswer>(reception, 'POST', `/parties/${eventId}/arrivals`, { branchId: central, stationId: till, kind, arrivalId: newId() });

const settleForm = { kids: 2, adults: 1, socksGiven: 0, addOnIds: [], entertainmentIds: [] };

/** Settle the party and pay its balance in cash: the settlement sale, closed. */
async function settleAndPay(eventId: string): Promise<{ saleId: string; settlementId: string }> {
  const preview = await call<PartySettlePreviewAnswer>(reception, 'POST', `/parties/${eventId}/settle/preview`, {
    branchId: central,
    stationId: till,
    ...settleForm,
  });
  expect(preview.status, JSON.stringify(preview.body)).toBe(200);
  const settled = await call<PartySettleAnswer>(reception, 'POST', `/parties/${eventId}/settle`, {
    branchId: central,
    stationId: till,
    settlementId: newId(),
    saleId: newId(),
    ...settleForm,
    expectedTotalSatang: preview.body.quote.totalSatang,
  });
  expect(settled.status, JSON.stringify(settled.body)).toBe(200);
  const fin = await call<{ finalised: boolean }>(reception, 'POST', `/sales/${settled.body.sale.id}/finalise`, {
    method: 'cash',
    tenderedSatang: settled.body.sale.grossSatang,
  });
  expect(fin.status, JSON.stringify(fin.body)).toBe(200);
  return { saleId: settled.body.sale.id, settlementId: settled.body.settlement.id };
}

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  today = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-refund-arrived')`);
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

describe("a settled party's refund after its guests arrived", () => {
  const party = newId();
  let saleId = '';
  let lateBandId = '';
  let kidPrice = 0;

  it('the refund window reads the guests banded, those still active, and the late guest on the tab with their band and unpaid charge', async () => {
    await appParty(party);
    await arrive(party, 'kid');
    await arrive(party, 'kid');
    await arrive(party, 'adult');
    ({ saleId } = await settleAndPay(party));
    const [row] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.otoappEventId, party));
    kidPrice = row!.rateMode === 'weekend' ? 40_000 : 30_000;
    const late = await arrive(party, 'kid');
    expect(late.status, JSON.stringify(late.body)).toBe(200);
    const [checkin] = await ctx.db.select().from(eventCheckin).where(eq(eventCheckin.id, late.body.arrival.id));
    lateBandId = checkin!.kidBandId!;

    const read = await call<SalePartyArrivalsAnswer>(admin, 'GET', `/sales/${saleId}/party-arrivals`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.party).toMatchObject({ eventId: party, settlementId: row!.id, bandsIssued: 4, bandsActive: 4 });
    expect(read.body.party!.onTab).toEqual([
      expect.objectContaining({
        guestName: 'Guest 3',
        bandId: lateBandId,
        bandKind: 'kid',
        bandStatus: 'active',
        priceSatang: kidPrice,
        unpaid: true,
      }),
    ]);
  });

  it('the refund without the tick is refused in words, and nothing is written', async () => {
    const res = await call<{ error: { code: string; message: string } }>(admin, 'POST', `/sales/${saleId}/refunds`, {
      mode: 'whole',
      reason: 'ZZ TEST changed their mind',
      actionId: newId(),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error).toMatchObject({ code: PARTY_GUESTS_ARRIVED_REFUSAL.code, message: PARTY_GUESTS_ARRIVED_REFUSAL.message });
    const [s] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(s!.status).toBe('finalised');
    expect(await ctx.db.select().from(refund).where(eq(refund.saleId, saleId))).toHaveLength(0);
  });

  it("with the tick the refund goes ahead, discards no guest's band, and its audit row says the guests had arrived and what stayed on the tab", async () => {
    const res = await call<{ refund: { id: string; amountSatang: number } }>(admin, 'POST', `/sales/${saleId}/refunds`, {
      mode: 'whole',
      reason: 'ZZ TEST changed their mind',
      actionId: newId(),
      arrivalsAcknowledged: true,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const [s] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(s!.status).toBe('refunded');
    const [audit] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, saleId), eq(auditLog.action, 'sale.refund')));
    expect((audit!.after as Record<string, unknown>).partyGuestsArrived).toEqual({
      acknowledged: true,
      bandsIssued: 4,
      bandsActive: 4,
      chargesLeftOnTab: 1,
      unpaidChargesLeftOnTab: 1,
      unpaidLeftOnTabSatang: kidPrice,
    });
    const [late] = await ctx.db.select().from(band).where(eq(band.id, lateBandId));
    expect(late!.status).toBe('active');
  });

  it('the guest left on the tab refuses Settle party until their band is discarded, which takes the unpaid charge off', async () => {
    const before = await call<PartySettlePreviewAnswer>(reception, 'POST', `/parties/${party}/settle/preview`, {
      branchId: central,
      stationId: till,
      ...settleForm,
    });
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    expect(before.body.quote.walkUps).toBe(1);
    const discarded = await call<BandDiscardAnswer>(reception, 'POST', `/bands/${lateBandId}/discard`, { reason: 'ZZ TEST refunded party' });
    expect(discarded.status, JSON.stringify(discarded.body)).toBe(200);
    expect(discarded.body.tabCharge).toMatchObject({ priceSatang: kidPrice, takenOff: true });
    const read = await call<SalePartyArrivalsAnswer>(admin, 'GET', `/sales/${saleId}/party-arrivals`);
    expect(read.body.party).toMatchObject({ bandsIssued: 4, bandsActive: 3, onTab: [] });
    const after = await call<PartySettlePreviewAnswer>(reception, 'POST', `/parties/${party}/settle/preview`, {
      branchId: central,
      stationId: till,
      ...settleForm,
    });
    expect(after.body.quote.walkUps).toBe(0);
  });
});

describe('SCRUM-1211 charge shown beside a late guest', () => {
  it.each(['balance payment', 'deposit above the package'])('shows the result a real discard returns after a %s', async source => {
    const party = newId();
    await appParty(party);
    for (const kind of ['kid', 'kid', 'adult'] as const) expect((await arrive(party, kind)).status).toBe(200);
    const { saleId } = await settleAndPay(party);
    expect((await arrive(party, 'kid')).status).toBe(200);
    const guest = async () => {
      const receipt = await call<SalePartyArrivalsAnswer>(admin, 'GET', `/sales/${saleId}/party-arrivals`);
      expect(receipt.status).toBe(200);
      return receipt.body.party!.onTab[0]!;
    };
    const first = await guest();
    expect(first.discardChargeState).toBe('unpaid');
    if (source === 'balance payment') {
      const taken = await call(reception, 'POST', `/parties/${party}/payments`, {
        branchId: central, stationId: till, paymentId: newId(), actionId: newId(), amountSatang: first.priceSatang,
        tender: { method: 'cash', kind: 'cash' },
      });
      expect(taken.status, JSON.stringify(taken.body)).toBe(200);
    } else {
      const reversal = await call(admin, 'POST', `/sales/${saleId}/refunds`, {
        mode: 'whole', reason: 'ZZ TEST deposit', actionId: newId(), arrivalsAcknowledged: true,
      });
      expect(reversal.status, JSON.stringify(reversal.body)).toBe(200);
      await ctx.db.execute(sql`update otoapp.core_events set prepayment_amount = total_value + 2000 where id = ${party}`);
    }
    expect((await guest()).discardChargeState).toBe('paid');
    const discarded = await call<BandDiscardAnswer>(reception, 'POST', `/bands/${first.bandId}/discard`, { reason: 'ZZ TEST balance check' });
    expect(discarded.status, JSON.stringify(discarded.body)).toBe(200);
    expect(discarded.body.tabCharge?.takenOff).toBe(false);
  });
});

describe('SCRUM-1211 a replacement settlement preserves separately paid guests', () => {
  async function setup() {
    const id = newId();
    await appParty(id);
    for (const kind of ['kid', 'kid', 'adult'] as const) expect((await arrive(id, kind)).status).toBe(200);
    const original = await settleAndPay(id);
    expect((await arrive(id, 'kid')).status).toBe(200);
    const notice = () => call<SalePartyArrivalsAnswer>(admin, 'GET', `/sales/${original.saleId}/party-arrivals`);
    const guest = (await notice()).body.party!.onTab[0]!;
    const pay = async (amountSatang: number) => {
      const paymentId = newId();
      const res = await call(reception, 'POST', `/parties/${id}/payments`, {
        branchId: central, stationId: till, paymentId, actionId: newId(), amountSatang, tender: { method: 'cash', kind: 'cash' },
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return paymentId;
    };
    const form = { branchId: central, stationId: till, ...settleForm, kids: 3 };
    const quote = async () => {
      const res = await call<PartySettlePreviewAnswer>(reception, 'POST', `/parties/${id}/settle/preview`, form);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return res.body.quote;
    };
    const refundOriginal = async () => {
      const res = await call(admin, 'POST', `/sales/${original.saleId}/refunds`, {
        mode: 'whole', reason: 'ZZ TEST replacement', actionId: newId(), arrivalsAcknowledged: true,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    };
    const settle = (body: { saleId: string; settlementId: string; expectedTotalSatang: number }) =>
      call<PartySettleAnswer>(reception, 'POST', `/parties/${id}/settle`, { ...form, ...body });
    const ids = (expectedTotalSatang: number) => ({ saleId: newId(), settlementId: newId(), expectedTotalSatang });
    return { id, original, guest, pay, quote, refundOriginal, settle, ids, notice };
  }

  it('retains a full late payment after the refund, excludes the band from the receipt and serialises competing replacements', async () => {
    const p = await setup();
    const paymentId = await p.pay(p.guest.priceSatang);
    await p.refundOriginal();
    const q = await p.quote();
    expect(q).toMatchObject({ walkUps: 0, extraChildrenSatang: 0, extraChildren: 0,
      paidTabGuests: { count: 1, satang: p.guest.priceSatang, packageKids: 2, packageAdults: 1 } });
    expect((await p.notice()).body.party!.onTab[0]).toMatchObject({ unpaid: false, discardChargeState: 'paid' });
    const requests = [p.ids(q.totalSatang), p.ids(q.totalSatang)];
    const results = await Promise.all(requests.map(p.settle));
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    const winner = results.findIndex(r => r.status === 200);
    const saved = results[winner]!.body;
    expect(saved.sale).toMatchObject({ grossSatang: q.totalSatang, outstandingSatang: q.totalSatang });
    expect(saved.quote.paidTabGuests).toEqual(q.paidTabGuests);
    const replay = await p.settle(requests[winner]!);
    expect(replay.body).toMatchObject({ replayed: true, sale: { id: saved.sale.id } });
    const paid = await call(reception, 'POST', `/sales/${saved.sale.id}/finalise`, { method: 'cash', tenderedSatang: q.balanceSatang });
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    const [original] = await ctx.db.select().from(sale).where(eq(sale.id, p.original.saleId));
    const [replacement] = await ctx.db.select().from(sale).where(eq(sale.id, saved.sale.id));
    expect(replacement!.receiptNumber).toBeTruthy();
    expect(replacement!.grossSatang).toBe(original!.grossSatang);
    const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saved.sale.id));
    expect(lines.reduce((n, line) => n + line.grossSatang, 0)).toBe(original!.grossSatang);
    expect(await ctx.db.select().from(band).where(eq(band.saleId, saved.sale.id))).toHaveLength(0);
    expect((await p.notice()).body.party).toMatchObject({ bandsActive: 4 });
    expect(await ctx.db.select().from(partyPayment).where(eq(partyPayment.otoappEventId, p.id))).toEqual([expect.objectContaining({ id: paymentId })]);
    expect(await ctx.db.select().from(partySettlement).where(eq(partySettlement.otoappEventId, p.id))).toHaveLength(2);

    // A later, unrelated balance must never turn the guest's settled admission into an unpaid charge.
    await ctx.db.insert(partyCharge).values({ id: newId(), operatorId: original!.operatorId, branchId: central, otoappEventId: p.id,
      kind: 'fnb', items: [{ name: 'ZZ TEST late item', qty: 1, lineTotalSatang: p.guest.priceSatang }],
      totalSatang: p.guest.priceSatang, chargedAt: new Date() });
    const stopped = await call<BandDiscardAnswer>(reception, 'POST', `/bands/${p.guest.bandId}/discard`, { reason: 'ZZ TEST paid band replaced' });
    expect(stopped.body.tabCharge).toMatchObject({ takenOff: false });

  });

  it('refuses a partial or reversed tab payment, then honours the completed payment and keeps its charge on discard', async () => {
    const p = await setup();
    await p.pay(p.guest.priceSatang - 100);
    await p.refundOriginal();
    const partial = await p.quote();
    expect(partial.walkUps).toBe(1);
    expect((await p.settle(p.ids(partial.totalSatang))).status).toBe(409);
    const lastId = await p.pay(100);
    const [last] = await ctx.db.select().from(partyPayment).where(eq(partyPayment.id, lastId));
    expect((await p.quote()).paidTabGuests?.count).toBe(1);
    await ctx.db.update(paymentAttempt).set({ status: 'inquiring' }).where(eq(paymentAttempt.id, last!.paymentAttemptId));
    expect((await p.quote()).walkUps).toBe(1);
    await ctx.db.update(paymentAttempt).set({ status: 'cancelled' }).where(eq(paymentAttempt.id, last!.paymentAttemptId));
    expect((await p.quote()).walkUps).toBe(1);
    expect((await p.settle(p.ids(partial.totalSatang))).status).toBe(409);
    await p.pay(100);
    const discarded = await call<BandDiscardAnswer>(reception, 'POST', `/bands/${p.guest.bandId}/discard`, { reason: 'ZZ TEST retained payment' });
    expect(discarded.body.tabCharge).toMatchObject({ takenOff: false });
    expect((await p.quote()).paidTabGuests).toMatchObject({ count: 1, packageKids: 2 });
  });

  it('a later unpaid guest blocks replacement without undoing the earlier guest payment', async () => {
    const p = await setup();
    await p.pay(p.guest.priceSatang);
    expect((await arrive(p.id, 'adult')).status).toBe(200);
    await p.refundOriginal();
    expect((await p.quote()).walkUps).toBeGreaterThan(0);
    const guests = (await p.notice()).body.party!.onTab;
    expect(guests.map(g => g.discardChargeState)).toEqual(['paid', 'unpaid']);
    const last = guests.find(g => g.discardChargeState === 'unpaid')!;
    const removed = await call<BandDiscardAnswer>(reception, 'POST', `/bands/${last.bandId}/discard`, { reason: 'ZZ TEST late guest left' });
    expect(removed.body.tabCharge?.takenOff).toBe(true);
    expect((await p.quote()).paidTabGuests).toMatchObject({ count: 1, packageKids: 2, packageAdults: 1 });
  });

  it('does not cross-credit an additional bill or a separate package payment', async () => {
    const p = await setup();
    const first = await p.pay(p.guest.priceSatang);
    await p.refundOriginal();
    await p.pay(100);
    const [original] = await ctx.db.select().from(sale).where(eq(sale.id, p.original.saleId));
    const [bill] = await ctx.db.insert(partyAdditionalBill).values({ id: newId(), operatorId: original!.operatorId, branchId: central,
      otoappEventId: p.id, mainSettlementId: p.original.settlementId }).returning();
    await ctx.db.update(partyPayment).set({ additionalBillId: bill!.id }).where(eq(partyPayment.id, first));
    expect((await p.quote()).walkUps).toBe(1);
    await ctx.db.update(partyPayment).set({ additionalBillId: null }).where(eq(partyPayment.id, first));
    await ctx.db.insert(partyCharge).values({ id: newId(), operatorId: original!.operatorId, branchId: central, otoappEventId: p.id,
      additionalBillId: bill!.id, kind: 'fnb', items: [{ name: 'ZZ TEST other bill', qty: 1, lineTotalSatang: 2 * p.guest.priceSatang }],
      totalSatang: 2 * p.guest.priceSatang, chargedAt: new Date() });
    const q = await p.quote();
    expect(q.paidTabGuests?.packagePaymentOnTab).toBe(true);
    const blocked = await p.settle(p.ids(q.totalSatang));
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ error: { code: 'PARTY_PAID_ON_TAB' } });
  });

  it('requires a full refund of the original package before replacing it', async () => {
    const p = await setup();
    await p.pay(p.guest.priceSatang);
    const partial = await call(admin, 'POST', `/sales/${p.original.saleId}/refunds`, {
      mode: 'custom', amountSatang: 100, reason: 'ZZ TEST partial refund', actionId: newId(), arrivalsAcknowledged: true,
    });
    expect(partial.status, JSON.stringify(partial.body)).toBe(200);
    const q = await p.quote();
    expect(q.paidTabGuests).toBeUndefined();
    expect((await p.settle(p.ids(q.totalSatang))).status).toBe(409);
  });

  it('does not treat a surplus booking deposit as a separate payment for a guest', async () => {
    const p = await setup();
    await p.refundOriginal();
    await ctx.db.execute(sql`update otoapp.core_events set prepayment_amount = total_value + 2000 where id = ${p.id}`);
    const q = await p.quote();
    expect(q.walkUps).toBe(1);
    expect(q.paidTabGuests).toBeUndefined();
    expect((await p.settle(p.ids(q.totalSatang))).status).toBe(409);
  });
});

describe('a party settled with no arrivals, and any other sale', () => {
  it('a settlement with no guest banded reads no arrivals and refunds without the tick, as before', async () => {
    const party = newId();
    await appParty(party);
    const { saleId } = await settleAndPay(party);
    const read = await call<SalePartyArrivalsAnswer>(admin, 'GET', `/sales/${saleId}/party-arrivals`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.party).toMatchObject({ bandsIssued: 0, bandsActive: 0, onTab: [] });
    const res = await call<{ refund: { id: string } }>(admin, 'POST', `/sales/${saleId}/refunds`, {
      mode: 'whole',
      reason: 'ZZ TEST changed their mind',
      actionId: newId(),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const [audit] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, saleId), eq(auditLog.action, 'sale.refund')));
    expect(audit!.after as Record<string, unknown>).not.toHaveProperty('partyGuestsArrived');
  });

  it('a sale that is no party settlement reads null; a sale that does not exist is not found', async () => {
    expect(await partyRefundNoticeOf(ctx.db, newId())).toBeNull();
    const missing = await call<{ error: { code: string } }>(admin, 'GET', `/sales/${newId()}/party-arrivals`);
    expect(missing.status).toBe(404);
  });
});
