import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, band, branch, partyCharge, partyGuestSale, partySettlement, prepSlipPrint, sale, station } from '@oto/db';
import {
  PARTY_BAND_REFUSALS,
  businessDate,
  parseDayStart,
  mintBandCode,
  newId,
  ulidFromUuid,
  type PartyBandAnswer,
  type PartyGuestOrderAnswer,
  type PartyOrderTicketDocument,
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
 * SCRUM-1200 — THE BANDS PRINTED WHEN A PARTY IS SETTLED ARE PARTY BANDS TOO.
 *
 * A settled party's guests wear the bands of the settlement's sale
 * (`pos.band.sale_id` → `pos.party_settlement`), not an event check-in's. Scanned
 * at the food station or the shop they resolve to their party exactly as a
 * check-in's band does; host pays puts the order on the party bill with that
 * band and prints its kitchen ticket; guest pays links the paid sale. A band of
 * a voided settlement is no party's, and an ordinary ticket band stays ordinary.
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
const settledParty = newId();
const voidedParty = newId();

type Minted = { id: string; code: string };
let settledAdult: Minted;
let settledKid: Minted;
let revokedAdult: Minted;
let voidedAdult: Minted;
let ticketBand: Minted;

function minted(): Minted {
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

async function appParty(id: string, title: string, rule: 'host_pays' | 'guests_pay', booking: string) {
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at,
      booking_number, guest_orders_paid_by)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', ${title}, ${DATE}, '14:00', '16:00',
      10000, 2000, 'ZZ TEST Child', 'ZZ TEST Host', 10, 4, 'upcoming',
      (now() at time zone 'UTC'), (now() at time zone 'UTC'), ${booking}, ${rule})`);
}

let receiptSeq = 0;
async function aSale(grossSatang: number, status: 'finalised' | 'voided' = 'finalised', channel: 'till' | 'shop' = 'till'): Promise<string> {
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
    salesChannel: channel,
    createdByAccountId: receptionId,
    pricingMode: 'weekday',
    pricingModeReason: 'Weekday pricing',
    customerTier: 'tourist',
    engineVersion: 'party-settlement-bands',
    taxConfig: {},
    taxBreakdown: {},
    subtotalSatang: grossSatang,
    netSatang: grossSatang,
    grossSatang,
    receiptSeries: 'PS1',
    receiptSeq,
    receiptNumber: `PS1-${receiptSeq}`,
    finalisedAt: new Date(),
    ...(status === 'voided' ? { voidedAt: new Date(), voidReason: 'ZZ TEST voided' } : {}),
    status,
  });
  return id;
}

/** A party settled at the till: its sale, the settlement row, and the bands the sale printed. */
async function settled(eventId: string, status: 'finalised' | 'voided', bands: Minted[]): Promise<void> {
  const saleId = await aSale(100_000, status);
  await ctx.db.insert(partySettlement).values({
    id: newId(),
    operatorId,
    branchId: central,
    otoappEventId: eventId,
    saleId,
    kids: 1,
    adults: 2,
    socksGiven: 0,
    rateMode: 'weekday',
    partyDate: DATE,
    plan: {},
    settledAt: new Date(),
  });
  await ctx.db.insert(band).values(
    bands.map((b, i) => ({ id: b.id, operatorId, branchId: central, saleId, kind: i === 0 ? ('kid' as const) : ('adult' as const), code: b.code })),
  );
}

const resolve = (code: string) =>
  call<PartyBandAnswer>('GET', `/parties/band?branchId=${central}&band=${encodeURIComponent(code)}`);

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

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-settlement-bands')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Central', 'Phuket', ${central})`);
  await appParty(settledParty, 'ZZ TEST settled party', 'host_pays', 'B-4001');
  await appParty(voidedParty, 'ZZ TEST voided settlement', 'guests_pay', 'B-4002');

  settledKid = minted();
  settledAdult = minted();
  revokedAdult = minted();
  await settled(settledParty, 'finalised', [settledKid, settledAdult, revokedAdult]);
  await ctx.db.update(band).set({ status: 'revoked' }).where(eq(band.id, revokedAdult.id));

  const voidedKid = minted();
  voidedAdult = minted();
  await settled(voidedParty, 'voided', [voidedKid, voidedAdult]);

  ticketBand = minted();
  const ticketSale = await aSale(50_000);
  await ctx.db.insert(band).values({ id: ticketBand.id, operatorId, branchId: central, saleId: ticketSale, kind: 'adult', code: ticketBand.code });
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('a settlement band scanned at the food station or the shop', () => {
  it('resolves to its party, with the default payer from the host answer', async () => {
    const res = await resolve(settledAdult.code);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'party',
      party: { eventId: settledParty, bookingNumber: 'B-4001', payer: 'host', guestOrdersPaidBy: 'host_pays' },
      band: { id: settledAdult.id, kind: 'adult' },
    });
    expect((res.body as Extract<PartyBandAnswer, { status: 'party' }>).band.label).toMatch(/^Adult · /);
    expect((await resolve(settledKid.code)).body).toMatchObject({ status: 'party', band: { kind: 'kid' } });
  });

  it('is no party band when the settlement was voided, and an ordinary ticket band stays ordinary', async () => {
    expect((await resolve(voidedAdult.code)).body).toEqual({ status: 'not_party' });
    expect((await resolve(ticketBand.code)).body).toEqual({ status: 'not_party' });
  });

  it('is refused in plain words once the band is revoked', async () => {
    expect((await resolve(revokedAdult.code)).body).toMatchObject({
      status: 'refused',
      code: 'BAND_NOT_ACTIVE',
      message: PARTY_BAND_REFUSALS.BAND_NOT_ACTIVE,
    });
  });
});

describe('the host pays with a settlement band', () => {
  it('puts the food order on the party bill with that band and prints its kitchen ticket', async () => {
    const chargeId = newId();
    const res = await call<PartyWriteAnswer>('POST', `/parties/${settledParty}/charges`, {
      branchId: central,
      stationId: till,
      chargeId,
      actionId: newId(),
      kind: 'fnb',
      items: [{ name: 'ZZ TEST Burger', qty: 1, lineTotalSatang: 18_000, prepStation: 'kitchen' }],
      totalSatang: 18_000,
      bandId: settledAdult.id,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.charge).toMatchObject({ id: chargeId, totalSatang: 18_000, bandId: settledAdult.id });
    expect(res.body.charge?.bandLabel).toMatch(/^Adult · /);
    const [row] = await ctx.db.select().from(partyCharge).where(eq(partyCharge.id, chargeId));
    expect(row!.bandId).toBe(settledAdult.id);

    const tickets = await ctx.db.select().from(prepSlipPrint).where(eq(prepSlipPrint.partyChargeId, chargeId));
    expect(tickets.map((t) => [t.station, t.source])).toEqual([['kitchen', 'party_order']]);
    const doc = tickets[0]!.document as PartyOrderTicketDocument;
    expect(doc.lines).toEqual([{ qty: 1, name: 'ZZ TEST Burger' }]);
    expect(doc.details.some((d) => d.startsWith('Band Adult · '))).toBe(true);
  });

  it("refuses a voided settlement's band, and a revoked one, on the charge", async () => {
    const charge = (bandId: string) =>
      call<{ error: { code: string } }>('POST', `/parties/${settledParty}/charges`, {
        branchId: central,
        chargeId: newId(),
        kind: 'fnb',
        items: [{ name: 'ZZ TEST Juice', qty: 1, lineTotalSatang: 6_000 }],
        totalSatang: 6_000,
        bandId,
      });
    const voided = await charge(voidedAdult.id);
    expect(voided.status).toBe(409);
    expect(voided.body.error.code).toBe('PARTY_BAND_NOT_OF_PARTY');
    const revoked = await charge(revokedAdult.id);
    expect(revoked.status).toBe(409);
    expect(revoked.body.error.code).toBe('BAND_NOT_ACTIVE');
  });
});

describe('the guest pays with a settlement band', () => {
  it('links a paid food sale and a paid shop sale under the party, named by that band', async () => {
    for (const channel of ['till', 'shop'] as const) {
      const saleId = await aSale(12_000, 'finalised', channel);
      const linkId = newId();
      const res = await call<PartyGuestOrderAnswer>('POST', `/parties/${settledParty}/guest-orders`, {
        branchId: central,
        linkId,
        saleId,
        bandId: settledAdult.id,
        stationId: till,
        actionId: newId(),
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.guestOrder).toMatchObject({ id: linkId, saleId, state: 'paid', bandId: settledAdult.id });
      expect(res.body.guestOrder.bandLabel).toMatch(/^Adult · /);
      expect(await ctx.db.select().from(partyGuestSale).where(eq(partyGuestSale.saleId, saleId))).toHaveLength(1);
    }
  });

  it("refuses to link with a voided settlement's band", async () => {
    const res = await call<{ error: { code: string } }>('POST', `/parties/${settledParty}/guest-orders`, {
      branchId: central,
      linkId: newId(),
      saleId: await aSale(5_000),
      bandId: voidedAdult.id,
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PARTY_BAND_NOT_OF_PARTY');
  });
});
