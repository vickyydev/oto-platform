import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, bandEvent, checkin, sale, station, ticketPackage } from '@oto/db';
import { bandShortCode, newId } from '@oto/shared';
import { otoAppProvisionKeyDigest } from '../src/lib/otoapp-provision-keys';
import {
  CENTRAL_BRANCH_CODE,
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
 * SCRUM-1221 — THE OTO APP'S CHECK-INS READ A SCANNED WRISTBAND AS THE TILL SHOWS IT.
 *
 * A drop-off child is registered and paid for at the till as the counter does
 * it; the band the sale issued is then read through `GET /otoapp/bands/scan`
 * with the app's provisioning key: the till's wristband window (child, name,
 * status) and its pick-up window (drop-off, age, booked minutes, status), with
 * the ticket's receipt and line. Read only: nothing is written. Every name
 * here is invented.
 */

const KEY = 'zz-test-otoapp-band-scan-key-1221';
const ALL_CONFIRMATIONS = ['confirm-15min', 'confirm-no-refund', 'confirm-evac'];

let ctx: TestContext;
let reception: string;
let branchId: string;
let stationId: string;
let twoHoursId: string;

beforeAll(async () => {
  const env: Record<string, string> = {};
  ctx = await createTestContext({ env });
  const operatorId = await operatorIdByName(ctx.db, 'OTO');
  env.OTOAPP_PROVISION_KEYS = `${operatorId}:${otoAppProvisionKeyDigest(KEY)}`;
  await ctx.restart();
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  branchId = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  const [till] = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T1')));
  stationId = till!.id;
  const [pkg] = await ctx.db
    .select()
    .from(ticketPackage)
    .where(and(eq(ticketPackage.branchId, branchId), eq(ticketPackage.name, '2 Hours Play')));
  twoHoursId = pkg!.id;
}, 180_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

/** A drop-off child registered, rung up and paid in cash at the till, arriving now: the sale issues the band. */
async function droppedOffChild(): Promise<{ stayId: string; saleId: string; receiptNumber: string; code: string }> {
  const registrationId = newId();
  const stayId = newId();
  const registered = await ctx.app.inject({
    method: 'POST',
    url: '/checkin/registrations',
    headers: { cookie: reception },
    payload: {
      id: registrationId,
      branchId,
      stationId,
      guardianName: 'ZZ TEST Guardian',
      guardianPhone: '0812345678',
      contactChannel: 'whatsapp',
      consentAcknowledged: true,
      acknowledgedConfirmationIds: ALL_CONFIRMATIONS,
      children: [
        {
          checkinId: stayId,
          name: 'ZZ TEST Child',
          ageYears: 6,
          service: 'drop_off',
          allergies: null,
          foodRestrictions: null,
          foodProvision: { mode: 'none', paidSatang: 0 },
        },
      ],
    },
  });
  expect(registered.statusCode, registered.body).toBe(200);
  const saleId = newId();
  const commit = await ctx.app.inject({
    method: 'POST',
    url: '/sales',
    headers: { cookie: reception },
    payload: {
      id: saleId,
      stationId,
      lines: [
        {
          id: stayId,
          packageId: twoHoursId,
          kids: 1,
          adults: 0,
          serviceFee: { label: 'Drop-off service', amountSatang: 5_000 },
          doorChoice: { service: 'drop_off', arrival: 'now' },
        },
      ],
    },
  });
  expect(commit.statusCode, commit.body).toBe(200);
  const fin = await ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: reception }, payload: {} });
  expect(fin.statusCode, fin.body).toBe(200);
  const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
  const [stay] = await ctx.db.select().from(checkin).where(eq(checkin.id, stayId));
  const [issued] = await ctx.db.select().from(band).where(eq(band.id, stay!.bandId!));
  return { stayId, saleId, receiptNumber: row!.receiptNumber!, code: issued!.code };
}

const scan = (query: Record<string, string>, key: string | null = KEY) =>
  ctx.app.inject({
    method: 'GET',
    url: '/otoapp/bands/scan',
    query,
    ...(key ? { headers: { authorization: `Bearer ${key}` } } : {}),
  });

describe('SCRUM-1221 — a wristband scanned in the OTO App reads as the till shows it, and writes nothing', () => {
  it('a drop-off child\'s band: the child, the stay and the ticket, by its QR code and by its short code', async () => {
    const child = await droppedOffChild();
    const auditBefore = (await ctx.db.select().from(auditLog)).length;
    const eventsBefore = (await ctx.db.select().from(bandEvent)).length;

    const res = await scan({ branchId, band: child.code });
    expect(res.statusCode, res.body).toBe(200);
    const answer = res.json();
    expect(answer).toMatchObject({
      found: true,
      kind: 'kid',
      status: 'active',
      name: 'ZZ TEST Child',
      shortCode: bandShortCode(child.code),
      discarded: false,
      stay: { service: 'drop_off', status: 'registered', childAge: 6, nannyName: null, bookedMinutes: 120, checkedInAt: null },
      ticket: { receiptNumber: child.receiptNumber },
    });
    expect(answer.ticket.label).toBeTruthy();
    // No photo and no guardian are answered to the app.
    expect(JSON.stringify(answer)).not.toContain('ZZ TEST Guardian');
    expect(answer).not.toHaveProperty('photoFileId');

    const byShort = await scan({ branchId, band: bandShortCode(child.code)! });
    expect(byShort.statusCode, byShort.body).toBe(200);
    expect(byShort.json()).toMatchObject({ found: true, kind: 'kid', stay: { service: 'drop_off' } });

    expect((await ctx.db.select().from(auditLog)).length).toBe(auditBefore);
    expect((await ctx.db.select().from(bandEvent)).length).toBe(eventsBefore);
  });

  it('a code no band has is not found; no key is 401; another operator\'s park is 404', async () => {
    expect((await scan({ branchId, band: 'T1-ZZZZZZ' })).json()).toEqual({ found: false, ambiguous: false });
    expect((await scan({ branchId, band: 'T1-ZZZZZZ' }, null)).statusCode).toBe(401);
    const elsewhere = await branchIdByCode(ctx.db, SECOND_OPERATOR_BRANCH_CODE, SECOND_OPERATOR_NAME);
    expect((await scan({ branchId: elsewhere, band: 'T1-ZZZZZZ' })).statusCode).toBe(404);
  });

  it('is guarded by the app\'s provisioning key, not a session', () => {
    const route = ctx.app.routeRegistry.find((r) => r.method === 'GET' && r.url === '/otoapp/bands/scan');
    expect(route?.config.credential).toBe('otoapp-provision');
    expect(route?.config.permission).toBeUndefined();
  });
});
