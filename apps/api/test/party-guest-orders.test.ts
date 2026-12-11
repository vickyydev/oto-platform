import { and, eq, sql } from 'drizzle-orm';
import { createWalletWithGrant } from '../src/services/wallet';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, auditLog, band, branch, eventCheckin, partyCharge, partyGuestSale, sale, station } from '@oto/db';
import {
  PARTY_BAND_REFUSALS,
  addDaysToIsoDate,
  businessDate,
  parseDayStart,
  mintBandCode,
  mintVoucherQr,
  newId,
  partyOrderPayerOf,
  ulidFromUuid,
  type EventDetailAnswer,
  type PartyBandAnswer,
  type PartyGuestOrderAnswer,
  type PartyWriteAnswer,
} from '@oto/shared';
import { currentBandKey } from '../src/services/bands';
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
 * SCRUM-1200 (wave 2) — GUESTS' ORDERS DURING A PARTY, BY THE HOST'S CHOICE.
 *
 * A party wristband is a band of one of the party's event check-ins. Scanned at
 * the food counter it resolves to its party and the default payer from the
 * host's answer at booking; the host pays: the order goes on the party bill
 * with the band; the guest pays: a normal paid sale, recorded under the party
 * and never in the host's bill.
 */

let ctx: TestContext;
let central: string;
let operatorId: string;
let reception: string;
let receptionId: string;
let till: string;

const appTenant = newId();
const appCentral = newId();
/** The party's day: today at the branch, the only day its bands order on the host's bill (SCRUM-1200). */
let DATE = '';
const hostParty = newId();
const guestParty = newId();
const plainParty = newId();
const cancelledParty = newId();

type Bands = { kid: { id: string; code: string }; adult: { id: string; code: string } };
const bandsOf: Record<string, Bands> = {};
let revoked: { id: string; code: string };
let ticketBand: { id: string; code: string };

function minted(): { id: string; code: string } {
  const id = newId();
  return { id, code: mintBandCode('T1', ulidFromUuid(id), currentBandKey()!) };
}

async function call<T>(method: 'GET' | 'POST', url: string, payload?: unknown) {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie: reception },
  });
  return { status: res.statusCode, body: res.json() as T, headers: res.headers };
}

async function appParty(id: string, title: string, rule: 'host_pays' | 'guests_pay' | null, status = 'upcoming', booking: string | null = null, date: string = DATE) {
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at,
      booking_number, guest_orders_paid_by)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', ${title}, ${date}, '14:00', '16:00',
      10000, 2000, 'ZZ TEST Child', 'ZZ TEST Host', 10, 4, ${status},
      (now() at time zone 'UTC'), (now() at time zone 'UTC'), ${booking}, ${rule})`);
}

/** One child checked in at the party, wearing a kid band, with a parent band beside it. */
async function checkedIn(eventId: string): Promise<Bands> {
  const checkinId = newId();
  await ctx.db.insert(eventCheckin).values({
    id: checkinId,
    operatorId,
    branchId: central,
    otoappEventId: eventId,
    attendeeId: newId(),
    eventType: 'party',
    attendanceDate: DATE,
    childName: 'ZZ TEST Guest Child',
    parentName: 'ZZ TEST Guest Parent',
    parentAttending: true,
    eventTitle: 'ZZ TEST party',
    startTime: '14:00',
    endTime: '16:00',
    checkedInAt: new Date(),
  });
  const kid = minted();
  const adult = minted();
  await ctx.db.insert(band).values([
    { id: kid.id, operatorId, branchId: central, eventCheckinId: checkinId, kind: 'kid', code: kid.code },
    { id: adult.id, operatorId, branchId: central, eventCheckinId: checkinId, kind: 'adult', code: adult.code },
  ]);
  return { kid, adult };
}

let receiptSeq = 0;
/** A normal food sale, as the counter's payment step closes it. */
async function foodSale(grossSatang: number, status: 'finalised' | 'tendering' = 'finalised'): Promise<string> {
  const id = newId();
  receiptSeq += 1;
  await ctx.db.insert(sale).values({
    id,
    operatorId,
    branchId: central,
    stationId: till,
    businessDate: DATE,
    businessDayStart: '05:00',
    timezone: 'Asia/Bangkok',
    occurredAt: new Date(),
    origin: 'cloud',
    salesChannel: 'till',
    createdByAccountId: receptionId,
    pricingMode: 'weekday',
    pricingModeReason: 'Weekday pricing',
    customerTier: 'tourist',
    engineVersion: 'party-guest-orders',
    taxConfig: {},
    taxBreakdown: {},
    subtotalSatang: grossSatang,
    netSatang: grossSatang,
    grossSatang,
    ...(status === 'finalised'
      ? { receiptSeries: 'PG1', receiptSeq, receiptNumber: `PG1-${receiptSeq}`, finalisedAt: new Date() }
      : {}),
    status,
  });
  return id;
}

const resolve = (code: string) =>
  call<PartyBandAnswer>('GET', `/parties/band?branchId=${central}&band=${encodeURIComponent(code)}`);
const getParty = (id: string) => call<EventDetailAnswer>('GET', `/parties/${id}?branchId=${central}`);

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  const [hktClock] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  DATE = businessDate(new Date(), hktClock!.timezone, parseDayStart(hktClock!.businessDayStart));
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  operatorId = hkt!.operatorId;
  const [som] = await ctx.db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.operatorId, operatorId), eq(account.phone, RECEPTION.phone)));
  receptionId = som!.id;
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;

  // The OTO App's 0074 (wave 1, on this branch) already publishes the booking
  // number and the host's answer on `otoapp_v.events`.
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-orders')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Central', 'Phuket', ${central})`);
  await appParty(hostParty, 'ZZ TEST host pays', 'host_pays', 'upcoming', 'B-2001');
  await appParty(guestParty, 'ZZ TEST guests pay', 'guests_pay', 'upcoming', 'B-2002');
  await appParty(plainParty, 'ZZ TEST no answer', null);
  await appParty(cancelledParty, 'ZZ TEST cancelled', 'guests_pay', 'cancelled', 'B-2003');
  for (const id of [hostParty, guestParty, plainParty, cancelledParty]) bandsOf[id] = await checkedIn(id);

  revoked = (await checkedIn(hostParty)).kid;
  await ctx.db.update(band).set({ status: 'revoked' }).where(eq(band.id, revoked.id));

  const ticketSale = await foodSale(50_000);
  ticketBand = minted();
  await ctx.db.insert(band).values({ id: ticketBand.id, operatorId, branchId: central, saleId: ticketSale, kind: 'kid', code: ticketBand.code });
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('a party wristband at the food counter', () => {
  it('resolves a party band to its party, with the default payer from the host answer', async () => {
    const host = await resolve(bandsOf[hostParty]!.kid.code);
    expect(host.status).toBe(200);
    expect(host.body).toMatchObject({
      status: 'party',
      party: { eventId: hostParty, bookingNumber: 'B-2001', date: DATE, startTime: '14:00', guestOrdersPaidBy: 'host_pays', payer: 'host' },
      band: { id: bandsOf[hostParty]!.kid.id, kind: 'kid' },
    });
    expect((host.body as Extract<PartyBandAnswer, { status: 'party' }>).band.label).toContain('ZZ TEST Guest Child');

    const guests = await resolve(bandsOf[guestParty]!.adult.code);
    expect(guests.body).toMatchObject({ status: 'party', party: { eventId: guestParty, payer: 'guest' }, band: { kind: 'adult' } });
    expect((guests.body as Extract<PartyBandAnswer, { status: 'party' }>).band.label).toContain('ZZ TEST Guest Parent');

    // No stored answer: the host pays, as parties always have.
    const plain = await resolve(bandsOf[plainParty]!.kid.code);
    expect(plain.body).toMatchObject({ status: 'party', party: { guestOrdersPaidBy: null, payer: 'host' } });
  });

  it('changes nothing for an ordinary band, and refuses a revoked band and a cancelled party in plain words', async () => {
    expect((await resolve(ticketBand.code)).body).toEqual({ status: 'not_party' });
    expect((await resolve('NOT-A-BAND')).body).toEqual({ status: 'not_party' });
    expect((await resolve(revoked.code)).body).toMatchObject({
      status: 'refused',
      code: 'BAND_NOT_ACTIVE',
      message: PARTY_BAND_REFUSALS.BAND_NOT_ACTIVE,
    });
    expect((await resolve(bandsOf[cancelledParty]!.kid.code)).body).toMatchObject({
      status: 'refused',
      code: 'PARTY_CANCELLED',
      message: PARTY_BAND_REFUSALS.PARTY_CANCELLED,
    });
  });

  it('takes the default from the host answer, and one order may be switched either way', () => {
    expect(partyOrderPayerOf('host_pays')).toBe('host');
    expect(partyOrderPayerOf('guests_pay')).toBe('guest');
    expect(partyOrderPayerOf(null)).toBe('host');
    expect(partyOrderPayerOf(undefined)).toBe('host');
  });
});

describe('the host pays: the order goes on the party bill with the band', () => {
  it('charges the party tab by the party page path and records which band ordered', async () => {
    const before = await getParty(hostParty);
    const billBefore = before.body.event.party!.bill!.totalSatang;
    const chargeId = newId();
    const res = await call<PartyWriteAnswer>('POST', `/parties/${hostParty}/charges`, {
      branchId: central,
      stationId: till,
      chargeId,
      actionId: newId(),
      kind: 'fnb',
      items: [{ name: 'ZZ TEST Fries', qty: 2, lineTotalSatang: 18_000 }],
      totalSatang: 18_000,
      bandId: bandsOf[hostParty]!.kid.id,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.charge).toMatchObject({ id: chargeId, totalSatang: 18_000, bandId: bandsOf[hostParty]!.kid.id });
    expect(res.body.charge?.bandLabel).toContain('ZZ TEST Guest Child');
    expect(res.body.party.party!.bill!.totalSatang).toBe(billBefore + 18_000);
    const [row] = await ctx.db.select().from(partyCharge).where(eq(partyCharge.id, chargeId));
    expect(row!.bandId).toBe(bandsOf[hostParty]!.kid.id);
    const [audit] = await ctx.db.select().from(auditLog).where(eq(auditLog.entityId, chargeId));
    expect(audit!.action).toBe('party.charge');
  });

  it("refuses another party's band on the charge", async () => {
    const res = await call<{ error: { code: string } }>('POST', `/parties/${hostParty}/charges`, {
      branchId: central,
      chargeId: newId(),
      kind: 'fnb',
      items: [{ name: 'ZZ TEST Juice', qty: 1, lineTotalSatang: 6_000 }],
      totalSatang: 6_000,
      bandId: bandsOf[guestParty]!.kid.id,
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PARTY_BAND_NOT_OF_PARTY');
  });
});

describe('the guest pays: a paid sale linked to the party, never on its bill', () => {
  it('links the sale under the party and leaves the bill and the settlement total alone', async () => {
    const before = await getParty(guestParty);
    const bill = before.body.event.party!.bill!;
    const saleId = await foodSale(24_000);
    const linkId = newId();
    const body = { branchId: central, linkId, saleId, bandId: bandsOf[guestParty]!.adult.id, stationId: till, actionId: newId() };
    const res = await call<PartyGuestOrderAnswer>('POST', `/parties/${guestParty}/guest-orders`, body);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({
      replayed: false,
      guestOrder: { id: linkId, saleId, state: 'paid', totalSatang: 24_000, bandId: bandsOf[guestParty]!.adult.id },
    });

    // The same press again is the same link, and writes nothing.
    const again = await call<PartyGuestOrderAnswer>('POST', `/parties/${guestParty}/guest-orders`, body);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(again.headers['x-oto-replay']).toBe('true');
    expect(await ctx.db.select().from(partyGuestSale).where(eq(partyGuestSale.saleId, saleId))).toHaveLength(1);

    const after = await getParty(guestParty);
    const party = after.body.event.party!;
    expect(party.guestOrders?.map((o) => o.saleId)).toEqual([saleId]);
    // Counted once: the sale is its own revenue, the host's bill is unchanged.
    expect(party.bill).toEqual(bill);
    expect(party.charges ?? []).toHaveLength(0);
    const [audit] = await ctx.db.select().from(auditLog).where(eq(auditLog.entityId, linkId));
    expect(audit!.action).toBe('party.guest_order.link');
  });

  it('pays one party guest order with two bands and links only the ordering guest to the party', async () => {
    const partyId = newId();
    await appParty(partyId, 'ZZ TEST wristband credit party', 'guests_pay');
    const guest = await checkedIn(partyId);
    const id = await foodSale(24_000, 'tendering');
    await ctx.db.update(sale).set({ salesChannel: 'fnb' }).where(eq(sale.id, id));
    const wallets = [];
    for (const amount of [10_000, 18_000]) {
      const key = mintVoucherQr();
      await ctx.db.transaction(tx => createWalletWithGrant(tx, { accountId: null, operatorId },
        { actionId: newId(), branchId: central, source: 'ticket_sale', amountSatang: amount, keys: [{ kind: 'voucher_qr', value: key }] }));
      wallets.push({ key, playCreditOnly: true });
    }
    const before = (await getParty(partyId)).body.event.party!.bill;
    const paid = await call<{ walletSpends: { amountSatang: number }[] }>('POST', '/sales/' + id + '/finalise', { actionId: newId(), wallets });
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect(paid.body.walletSpends.map(w => w.amountSatang)).toEqual([10000, 14000]);
    const bandId = guest.adult.id;
    const link = await call<PartyGuestOrderAnswer>('POST', `/parties/${partyId}/guest-orders`, {
      branchId: central, linkId: newId(), saleId: id, bandId, stationId: till, actionId: newId(),
    });
    expect(link.status, JSON.stringify(link.body)).toBe(200);
    expect((await getParty(partyId)).body.event.party!.bill).toEqual(before);
    expect(await ctx.db.select({ bandId: partyGuestSale.bandId }).from(partyGuestSale).where(eq(partyGuestSale.saleId, id))).toEqual([{ bandId }]);
  });

  it('refuses a sale already linked to another party, a band of another party, and a cancelled party', async () => {
    const saleId = await foodSale(9_000);
    const first = await call('POST', `/parties/${guestParty}/guest-orders`, {
      branchId: central, linkId: newId(), saleId, bandId: bandsOf[guestParty]!.kid.id,
    });
    expect(first.status).toBe(200);
    const elsewhere = await call<{ error: { code: string } }>('POST', `/parties/${hostParty}/guest-orders`, {
      branchId: central, linkId: newId(), saleId, bandId: bandsOf[hostParty]!.kid.id,
    });
    expect(elsewhere.status).toBe(409);
    expect(elsewhere.body.error.code).toBe('SALE_ALREADY_LINKED');

    const wrongBand = await call<{ error: { code: string } }>('POST', `/parties/${guestParty}/guest-orders`, {
      branchId: central, linkId: newId(), saleId: await foodSale(5_000), bandId: bandsOf[hostParty]!.kid.id,
    });
    expect(wrongBand.status).toBe(409);
    expect(wrongBand.body.error.code).toBe('PARTY_BAND_NOT_OF_PARTY');

    const cancelled = await call<{ error: { code: string } }>('POST', `/parties/${cancelledParty}/guest-orders`, {
      branchId: central, linkId: newId(), saleId: await foodSale(5_000), bandId: bandsOf[cancelledParty]!.kid.id,
    });
    expect(cancelled.status).toBe(409);
    expect(cancelled.body.error.code).toBe('PARTY_CANCELLED');
  });

  it('one order switched to the host on a guests-pay party goes on the bill with its band', async () => {
    const res = await call<PartyWriteAnswer>('POST', `/parties/${guestParty}/charges`, {
      branchId: central,
      chargeId: newId(),
      kind: 'fnb',
      items: [{ name: 'ZZ TEST Cake slice', qty: 1, lineTotalSatang: 7_000 }],
      totalSatang: 7_000,
      bandId: bandsOf[guestParty]!.kid.id,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.party.party!.charges?.map((c) => c.bandId)).toContain(bandsOf[guestParty]!.kid.id);
    // The guest orders are still listed apart from the bill.
    expect(res.body.party.party!.guestOrders?.length).toBe(2);
  });
});

describe("SCRUM-1200 — a party wristband orders on its party only on the party's own day", () => {
  const charge = (eventId: string, bandId: string) =>
    call<PartyWriteAnswer & { error?: { code: string; message: string } }>('POST', `/parties/${eventId}/charges`, {
      branchId: central,
      stationId: till,
      chargeId: newId(),
      kind: 'fnb',
      totalSatang: 9_000,
      items: [{ name: 'ZZ TEST juice', qty: 1, lineTotalSatang: 9_000 }],
      bandId,
    });

  it("a band from a past party is an ordinary band at the counter: refused at the look-up and on the charge, nothing on that party's bill", async () => {
    const pastParty = newId();
    await appParty(pastParty, 'ZZ TEST past party', 'host_pays', 'upcoming', 'B-2009', addDaysToIsoDate(DATE, -38));
    const bands = await checkedIn(pastParty);
    const looked = await resolve(bands.kid.code);
    expect(looked.status, JSON.stringify(looked.body)).toBe(200);
    expect(looked.body).toMatchObject({ status: 'refused', code: 'PARTY_NOT_TODAY', message: PARTY_BAND_REFUSALS.PARTY_NOT_TODAY, eventId: pastParty });
    const charged = await charge(pastParty, bands.kid.id);
    expect(charged.status, JSON.stringify(charged.body)).toBe(409);
    expect(charged.body.error!.code).toBe('PARTY_NOT_TODAY');
    expect(await ctx.db.select().from(partyCharge).where(eq(partyCharge.otoappEventId, pastParty))).toHaveLength(0);
  });

  it('a party cancelled between the scan and the press: the charge is refused', async () => {
    const party = newId();
    await appParty(party, 'ZZ TEST cancelled at the press', 'host_pays');
    const bands = await checkedIn(party);
    expect((await resolve(bands.kid.code)).body).toMatchObject({ status: 'party' });
    await ctx.db.execute(sql`update otoapp.core_events set status = 'cancelled' where id = ${party}`);
    const charged = await charge(party, bands.kid.id);
    expect(charged.status, JSON.stringify(charged.body)).toBe(409);
    expect(charged.body.error!.code).toBe('PARTY_CANCELLED');
    expect(await ctx.db.select().from(partyCharge).where(eq(partyCharge.otoappEventId, party))).toHaveLength(0);
  });
});
