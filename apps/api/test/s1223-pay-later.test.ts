import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, branch, checkin, sale, saleExtension, station, ticketPackage } from '@oto/db';
import { newId, type PayLaterOwed } from '@oto/shared';
import { BRANCH_MANAGER, RECEPTION, createTestContext, signInAs, takeStation, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1223 — PAY LATER ON EXTRA DROP-OFF TIME, the owner's five answers of
 * 11 Dec 2026: any reception staff may give it (who and when kept); only for
 * a child in Drop-Off or Nanny care; several may wait; release waits for the
 * money unless a manager gives a reason; End of Day lists it and will not
 * close until it is paid or a manager marks it not collected with a reason.
 * Driven through the real routes.
 */

let ctx: TestContext;
let reception: string;
let manager: string;
let stationId: string;
let branchId: string;
let oneHourId: string;

/** Presigning is local arithmetic: no MinIO is needed for the pickup photo's row (as release.test.ts). */
const STORAGE_ENV = {
  MINIO_ENDPOINT: 'localhost', MINIO_PORT: '9000', MINIO_USE_SSL: 'false',
  MINIO_ACCESS_KEY: 'oto', MINIO_SECRET_KEY: 'otosecret123', MINIO_BUCKET: 'oto-files-test',
};

beforeAll(async () => {
  ctx = await createTestContext({ files: true, env: STORAGE_ENV });
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  branchId = hkt!.id;
  const tills = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.kind, 'till')));
  stationId = (tills.find((s) => s.codePrefix === 'T1') ?? tills[0]!).id;
  const packages = await ctx.db.select().from(ticketPackage).where(eq(ticketPackage.branchId, branchId));
  oneHourId = packages.find((p) => p.name === '1 Hour Play')!.id;
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

/** A drop-off child on 1 Hour Play, paid and checked in: the Drop-Off board's timer. */
async function dropOffInPark() {
  await takeStation(ctx.app, reception, stationId);
  const checkinId = newId();
  const registrationId = newId();
  const registered = await ctx.app.inject({ method: 'POST', url: '/checkin/registrations', headers: { cookie: reception }, payload: {
    id: registrationId, branchId, stationId, guardianName: 'Guardian', guardianPhone: '0812345678', contactChannel: 'whatsapp',
    consentAcknowledged: true, acknowledgedConfirmationIds: ['confirm-15min', 'confirm-no-refund', 'confirm-evac'],
    children: [{ checkinId, name: 'Child', ageYears: 6, service: 'drop_off', allergies: null, foodRestrictions: null,
      foodProvision: { mode: 'none', paidSatang: 0 } }] } });
  expect(registered.statusCode, registered.body).toBe(200);
  const id = newId();
  const made = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie: reception }, payload: { id, stationId, lines: [
    { id: checkinId, packageId: oneHourId, kids: 1, adults: 0, serviceFee: { label: 'Drop-off service', amountSatang: 22_500 } },
  ] } });
  expect(made.statusCode, made.body).toBe(200);
  const closed = await ctx.app.inject({ method: 'POST', url: `/sales/${id}/finalise`, headers: { cookie: reception }, payload: {} });
  expect(closed.statusCode, closed.body).toBe(200);
  const inPark = await ctx.app.inject({ method: 'POST', url: '/checkin/check-in-now', headers: { cookie: reception },
    payload: { saleId: id, entries: [{ checkinId }] } });
  expect(inPark.statusCode, inPark.body).toBe(200);
  return { id, checkinId, registrationId };
}

/** An ordinary ticket with no drop-off. */
async function plainTicket() {
  await takeStation(ctx.app, reception, stationId);
  const id = newId();
  const made = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie: reception },
    payload: { id, stationId, lines: [{ id: newId(), packageId: oneHourId, kids: 1, adults: 1 }] } });
  expect(made.statusCode, made.body).toBe(200);
  const closed = await ctx.app.inject({ method: 'POST', url: `/sales/${id}/finalise`, headers: { cookie: reception }, payload: {} });
  expect(closed.statusCode, closed.body).toBe(200);
  return { id };
}

async function addTime(sourceId: string) {
  const made = await ctx.app.inject({ method: 'POST', url: `/sales/${sourceId}/extensions`, headers: { cookie: reception },
    payload: { actionId: newId(), stationId, optionId: 'ext-60', selection: { mode: 'count', braceletCount: 1 } } });
  expect(made.statusCode, made.body).toBe(200);
  return { extensionId: made.json().extension.id as string, chargeId: made.json().sale.id as string };
}

function payLater(sourceId: string, extensionId: string, cookie = reception) {
  return ctx.app.inject({ method: 'POST', url: `/sales/${sourceId}/extensions/${extensionId}/pay-later`, headers: { cookie },
    payload: { actionId: newId(), stationId } });
}

async function bookedMinutes(checkinId: string) {
  const [row] = await ctx.db.select({ bookedMinutes: checkin.bookedMinutes }).from(checkin).where(eq(checkin.id, checkinId));
  return row!.bookedMinutes;
}

async function photo(registrationId: string): Promise<string> {
  const id = newId();
  const res = await ctx.app.inject({ method: 'POST', url: '/files', headers: { cookie: reception },
    payload: { id, contentType: 'image/jpeg', ownerEntityType: 'registration', ownerEntityId: registrationId, filename: 'pickup.jpg' } });
  expect(res.statusCode, res.body).toBe(200);
  return id;
}

function releaseCall(checkinId: string, payload: Record<string, unknown>, cookie = reception) {
  return ctx.app.inject({ method: 'POST', url: `/checkin/pickups/stays/${checkinId}/release`, headers: { cookie }, payload });
}

describe('giving Pay later', () => {
  it('applies the time now, keeps the charge open and names who gave it', async () => {
    const family = await dropOffInPark();
    expect(await bookedMinutes(family.checkinId)).toBe(60);
    const { extensionId, chargeId } = await addTime(family.id);
    const read = await ctx.app.inject({ method: 'GET', url: `/sales/${family.id}/extensions`, headers: { cookie: reception } });
    expect(read.json().payLater).toEqual({ offered: true, reason: null });
    const given = await payLater(family.id, extensionId);
    expect(given.statusCode, given.body).toBe(200);
    expect(given.json()).toMatchObject({ replay: false, extensionId });
    expect(await bookedMinutes(family.checkinId)).toBe(120);
    const [row] = await ctx.db.select().from(saleExtension).where(eq(saleExtension.id, extensionId));
    expect(row).toMatchObject({ status: 'applied' });
    expect(row!.payLaterAt).not.toBeNull();
    const [charge] = await ctx.db.select().from(sale).where(eq(sale.id, chargeId));
    expect(charge!.status).toBe('tendering');
    const after = await ctx.app.inject({ method: 'GET', url: `/sales/${family.id}/extensions`, headers: { cookie: reception } });
    const entry = (after.json().extensions as Array<{ id: string; owed: boolean; payLater: unknown }>).find((e) => e.id === extensionId)!;
    expect(entry.owed).toBe(true);
    expect(entry.payLater).toMatchObject({ at: expect.any(String) });
    const audits = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, extensionId), eq(auditLog.action, 'sale.extension.pay_later')));
    expect(audits).toHaveLength(1);
    // The same press again answers the first and moves nothing.
    const again = await payLater(family.id, extensionId);
    expect(again.json()).toMatchObject({ replay: true });
    expect(await bookedMinutes(family.checkinId)).toBe(120);
  });

  it('is refused on an ordinary ticket with no Drop-Off or Nanny child', async () => {
    const ticket = await plainTicket();
    const { extensionId } = await addTime(ticket.id);
    const read = await ctx.app.inject({ method: 'GET', url: `/sales/${ticket.id}/extensions`, headers: { cookie: reception } });
    expect(read.json().payLater.offered).toBe(false);
    const refused = await payLater(ticket.id, extensionId);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.code).toBe('PAY_LATER_NOT_SUPERVISED');
    const [row] = await ctx.db.select().from(saleExtension).where(eq(saleExtension.id, extensionId));
    expect(row).toMatchObject({ status: 'pending', payLaterAt: null });
  });

  it('lets more than one wait on the same child', async () => {
    const family = await dropOffInPark();
    const first = await addTime(family.id);
    expect((await payLater(family.id, first.extensionId)).statusCode).toBe(200);
    const second = await addTime(family.id);
    expect((await payLater(family.id, second.extensionId)).statusCode).toBe(200);
    expect(await bookedMinutes(family.checkinId)).toBe(180);
    const context = await ctx.app.inject({ method: 'GET', url: `/checkin/pickups/stays/${family.checkinId}`, headers: { cookie: reception } });
    const owed = context.json().payLaterOwed as PayLaterOwed;
    expect(owed.items.map((item) => item.extensionId).sort()).toEqual([first.extensionId, second.extensionId].sort());
    expect(owed.totalSatang).toBe(60_000);
  });
});

describe('release while money is owed', () => {
  it('refuses reception, lets a manager release with a reason, and audits it', async () => {
    const family = await dropOffInPark();
    const { extensionId } = await addTime(family.id);
    expect((await payLater(family.id, extensionId)).statusCode).toBe(200);
    const pickupPhotoFileId = await photo(family.registrationId);
    const refused = await releaseCall(family.checkinId, { collector: { kind: 'dropper_off' }, pickupPhotoFileId });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.code).toBe('PAY_LATER_OWED');
    expect(refused.json().error.message).toContain('฿300');
    const notManager = await releaseCall(family.checkinId,
      { collector: { kind: 'dropper_off' }, pickupPhotoFileId, payLaterOverride: { reason: 'Parent will transfer' } });
    expect(notManager.statusCode).toBe(403);
    const byManager = await releaseCall(family.checkinId,
      { collector: { kind: 'dropper_off' }, pickupPhotoFileId, payLaterOverride: { reason: 'Parent will transfer' } }, manager);
    expect(byManager.statusCode, byManager.body).toBe(200);
    const audits = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, family.checkinId), eq(auditLog.action, 'release.pay_later_override')));
    expect(audits).toHaveLength(1);
    expect(audits[0]!.after).toMatchObject({ reason: 'Parent will transfer' });
  });

  it('releases normally once the Pay later is paid', async () => {
    const family = await dropOffInPark();
    const { extensionId, chargeId } = await addTime(family.id);
    expect((await payLater(family.id, extensionId)).statusCode).toBe(200);
    const paid = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/finalise`, headers: { cookie: reception }, payload: {} });
    expect(paid.statusCode, paid.body).toBe(200);
    // Paying applies nothing twice: the clock moved once, at Pay later.
    expect(await bookedMinutes(family.checkinId)).toBe(120);
    const pickupPhotoFileId = await photo(family.registrationId);
    const released = await releaseCall(family.checkinId, { collector: { kind: 'dropper_off' }, pickupPhotoFileId });
    expect(released.statusCode, released.body).toBe(200);
  });
});

describe('End of Day: Owed, Pay later', () => {
  it('lists what is owed, refuses the close, and a manager marks each not collected with a reason', async () => {
    const family = await dropOffInPark();
    const { chargeId } = await addTime(family.id).then(async (made) => {
      expect((await payLater(family.id, made.extensionId)).statusCode).toBe(200);
      return made;
    });
    const [charge] = await ctx.db.select().from(sale).where(eq(sale.id, chargeId));
    const date = charge!.businessDate;
    const day = await ctx.app.inject({ method: 'GET', url: `/branches/${branchId}/end-of-day?date=${date}`, headers: { cookie: reception } });
    expect(day.statusCode, day.body).toBe(200);
    const owed = day.json().payLater as PayLaterOwed;
    expect(owed.items.some((item) => item.chargeSaleId === chargeId)).toBe(true);
    await takeStation(ctx.app, reception, stationId);
    const close = await ctx.app.inject({ method: 'POST', url: `/branches/${branchId}/end-of-day/close`, headers: { cookie: reception },
      payload: { date, countedSatang: 0, floatLeftSatang: 0, actuals: [], vouchers: { handedOut: 0, redeemed: 0 } } });
    expect(close.statusCode).toBe(409);
    expect(close.json().error.code).toBe('PAY_LATER_OWED');
    const target = owed.items[0]!;
    const byReception = await ctx.app.inject({ method: 'POST',
      url: `/branches/${branchId}/end-of-day/pay-later/${target.extensionId}/not-collected`, headers: { cookie: reception },
      payload: { reason: 'Family left' } });
    expect(byReception.statusCode).toBe(403);
    const noReason = await ctx.app.inject({ method: 'POST',
      url: `/branches/${branchId}/end-of-day/pay-later/${target.extensionId}/not-collected`, headers: { cookie: manager },
      payload: { reason: '  ' } });
    expect(noReason.statusCode).toBe(400);
    for (const item of owed.items) {
      const marked = await ctx.app.inject({ method: 'POST',
        url: `/branches/${branchId}/end-of-day/pay-later/${item.extensionId}/not-collected`, headers: { cookie: manager },
        payload: { reason: 'Family left' } });
      expect(marked.statusCode, marked.body).toBe(200);
    }
    const audits = await ctx.db.select().from(auditLog).where(eq(auditLog.action, 'sale.extension.not_collected')).orderBy(asc(auditLog.createdAt));
    expect(audits.length).toBe(owed.items.length);
    const after = await ctx.app.inject({ method: 'GET', url: `/branches/${branchId}/end-of-day?date=${date}`, headers: { cookie: reception } });
    expect((after.json().payLater as PayLaterOwed).items).toEqual([]);
    const again = await ctx.app.inject({ method: 'POST', url: `/branches/${branchId}/end-of-day/close`, headers: { cookie: reception },
      payload: { date, countedSatang: 0, floatLeftSatang: 0, actuals: [], vouchers: { handedOut: 0, redeemed: 0 } } });
    if (again.statusCode !== 200) expect(again.json().error.code).not.toBe('PAY_LATER_OWED');
  });
});
