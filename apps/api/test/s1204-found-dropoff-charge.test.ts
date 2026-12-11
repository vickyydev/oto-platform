import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, bandEvent, branch, checkin, fileObject, registration, sale, saleSupervisionAddition, station, ticketPackage } from '@oto/db';
import { newId } from '@oto/shared';
import { startStayOnEntry } from '../src/services/gate-checkin';
import { ADMIN, RECEPTION, createTestContext, leaveTestStation, signInAs, takeStation, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1204 — AN ADD DROP-OFF CHARGE FOUND AGAIN AFTER A RELOAD IS PAID ON
 * THE SAME CHARGE. The till reads the charge's sale detail, which now names its
 * addition (the child, the band, the stay its form wrote, the admission) and
 * whether it may be paid now; Pay it then takes the payment on that charge,
 * and what the add does on payment happens once. A child who has left, a
 * visit that has closed, a form no longer waiting or a play time that has
 * ended is refused in plain words, and the charge keeps its Cancel. Driven
 * through the real routes, on the seeded branch.
 */

let ctx: TestContext;
let cookie: string;
let stationId: string;
let branchId: string;
let operatorId: string;
let twoHoursId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  cookie = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  branchId = hkt!.id;
  operatorId = hkt!.operatorId;
  const tills = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.kind, 'till')));
  stationId = (tills.find((s) => s.codePrefix === 'T1') ?? tills[0]!).id;
  const packages = await ctx.db.select().from(ticketPackage).where(eq(ticketPackage.branchId, branchId));
  twoHoursId = packages.find((p) => p.name === '2 Hours Play')!.id;
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

async function admission() {
  await takeStation(ctx.app, cookie, stationId);
  const made = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie },
    payload: { stationId, id: newId(), lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }] } });
  expect(made.statusCode, made.body).toBe(200);
  const id = made.json().sale.id as string;
  const closed = await ctx.app.inject({ method: 'POST', url: `/sales/${id}/finalise`, headers: { cookie }, payload: { actionId: newId() } });
  expect(closed.statusCode, closed.body).toBe(200);
  const bands = await ctx.db.select().from(band).where(eq(band.saleId, id)).orderBy(asc(band.createdAt), asc(band.id));
  return { id, receiptNumber: closed.json().sale.receiptNumber as string | null, kid: bands.find((b) => b.kind === 'kid')! };
}

async function passage(bandId: string, at: Date) {
  const eventId = newId();
  await ctx.db.transaction(async (tx) => {
    await tx.insert(bandEvent).values({ id: eventId, bandId, kind: 'entry', stationId,
      detail: { direction: 'entry', clockTrusted: true }, createdAt: at });
    await startStayOnEntry(tx, { operatorId, branchId },
      { eventId, bandId, kind: 'entry', direction: 'entry', side: 'left', occurredAt: at.toISOString() });
  });
}

/** The supervision form as the till writes it: the registration, then the child-with-guardian photo. */
async function form(opts: { photo?: boolean } = {}) {
  const checkinId = newId();
  const registrationId = newId();
  const registered = await ctx.app.inject({ method: 'POST', url: '/checkin/registrations', headers: { cookie }, payload: {
    id: registrationId, branchId, stationId, guardianName: 'ZZ TEST Guardian', guardianPhone: '0800000101', contactChannel: 'whatsapp',
    consentAcknowledged: true, acknowledgedConfirmationIds: ['confirm-15min', 'confirm-no-refund', 'confirm-evac'],
    children: [{ checkinId, name: 'ZZ TEST Child', ageYears: 6, service: 'drop_off',
      allergies: null, foodRestrictions: null, foodProvision: { mode: 'none', paidSatang: 0 } }] } });
  expect(registered.statusCode, registered.body).toBe(200);
  if (opts.photo !== false) {
    const photo = newId();
    await ctx.db.insert(fileObject).values({ id: photo, operatorId, bucket: 'test', contentType: 'image/jpeg',
      objectKey: `${registrationId}/${photo}.jpg`, ownerEntityType: 'registration', ownerEntityId: registrationId });
    const attach = await ctx.app.inject({ method: 'POST', url: `/checkin/registrations/${registrationId}/photo`,
      headers: { cookie, 'idempotency-key': newId() }, payload: { fileId: photo, checkinIds: [checkinId] } });
    expect(attach.statusCode, attach.body).toBe(200);
  }
  return { checkinId, registrationId };
}

/** An admission, its Drop-Off form and the unpaid charge a reload left behind. */
async function leftBehindCharge(opts: { entered?: Date; photo?: boolean } = {}) {
  const source = await admission();
  if (opts.entered) await passage(source.kid.id, opts.entered);
  const f = await form({ photo: opts.photo ?? true });
  const made = await ctx.app.inject({ method: 'POST', url: `/sales/${source.id}/supervision-additions`, headers: { cookie },
    payload: { actionId: newId(), stationId, bandId: source.kid.id, registrationId: f.registrationId, checkinId: f.checkinId } });
  expect(made.statusCode, made.body).toBe(200);
  return { source, form: f, chargeId: made.json().sale.id as string };
}

function detail(saleId: string) {
  return ctx.app.inject({ method: 'GET', url: `/sales/${saleId}`, headers: { cookie } });
}

describe('a found Add Drop-Off charge', () => {
  it('names its addition on its sale detail, payable, with the child, the band and the admission', async () => {
    const { source, form: f, chargeId } = await leftBehindCharge({ entered: new Date(Date.now() - 10 * 60_000) });
    const read = await detail(chargeId);
    expect(read.statusCode, read.body).toBe(200);
    expect(read.json().supervisionAddition).toMatchObject({
      status: 'pending', sourceSaleId: source.id, sourceReceiptNumber: source.receiptNumber, bandId: source.kid.id,
      checkinId: f.checkinId, registrationId: f.registrationId, childName: 'ZZ TEST Child', service: 'drop_off',
      stayStatus: 'registered', payable: true, resumable: true, missing: [], refusal: null,
      guardianName: 'ZZ TEST Guardian', guardianPhone: expect.stringContaining('800000101'), contactChannel: 'whatsapp',
    });
    expect(read.json().supervisionAddition.bandShortCode).toEqual(expect.any(String));
    // Any other sale answers none: the admission itself is not a charge.
    expect((await detail(source.id)).json().supervisionAddition).toBeNull();
  });

  it('paid on the same charge starts the stay once, and a second close changes nothing', async () => {
    const { source, form: f, chargeId } = await leftBehindCharge({ entered: new Date(Date.now() - 10 * 60_000) });
    const closed = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/finalise`, headers: { cookie }, payload: { actionId: newId() } });
    expect(closed.statusCode, closed.body).toBe(200);
    expect(closed.json().sale.id).toBe(chargeId);
    const again = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/finalise`, headers: { cookie }, payload: { actionId: newId() } });
    expect(again.statusCode).toBeLessThan(500);
    const [stay] = await ctx.db.select().from(checkin).where(eq(checkin.id, f.checkinId));
    expect(stay).toMatchObject({ status: 'in_park', bandId: source.kid.id, saleId: chargeId });
    const additions = await ctx.db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.sourceSaleId, source.id));
    expect(additions).toEqual([expect.objectContaining({ chargeSaleId: chargeId, status: 'applied' })]);
    const applied = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'sale.supervision_addition.apply'), eq(auditLog.entityId, additions[0]!.id)));
    expect(applied).toHaveLength(1);
    // No second charge was made for the child.
    const charges = await ctx.db.select({ id: sale.id }).from(sale).where(eq(sale.note, `Drop-off for ZZ TEST Child on ${source.receiptNumber ?? source.id}`));
    expect(charges.map((row) => row.id)).toEqual([chargeId]);
    // Paid, it is no longer offered to pay.
    expect((await detail(chargeId)).json().supervisionAddition).toBeNull();
  });

  it('part-paid before the reload, it asks only for the rest, and its close starts the stay once', async () => {
    const { source, form: f, chargeId } = await leftBehindCharge({ entered: new Date(Date.now() - 10 * 60_000) });
    const part = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/finalise`, headers: { cookie }, payload: { actionId: newId(), amountSatang: 10_000 } });
    expect(part.statusCode, part.body).toBe(200);
    expect(part.json().finalised).toBe(false);
    // Found again: still payable, the money taken counted on the same charge.
    const found = await detail(chargeId);
    expect(found.json().supervisionAddition).toMatchObject({ payable: true, status: 'pending' });
    expect(found.json().attempts).toEqual(expect.arrayContaining([expect.objectContaining({ method: 'cash', amountSatang: 10_000, status: 'approved' })]));
    expect((await ctx.db.select().from(checkin).where(eq(checkin.id, f.checkinId)))[0]).toMatchObject({ status: 'registered', bandId: null });
    const gross = found.json().sale.totals.grossSatang as number;
    const rest = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/finalise`, headers: { cookie }, payload: { actionId: newId(), amountSatang: gross - 10_000 } });
    expect(rest.statusCode, rest.body).toBe(200);
    expect(rest.json().finalised).toBe(true);
    expect((await ctx.db.select().from(checkin).where(eq(checkin.id, f.checkinId)))[0]).toMatchObject({ status: 'in_park', bandId: source.kid.id, saleId: chargeId });
    const [addition] = await ctx.db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.chargeSaleId, chargeId));
    expect(await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'sale.supervision_addition.apply'), eq(auditLog.entityId, addition!.id)))).toHaveLength(1);
  });

  it('part-paid, its play time ending meanwhile does not refuse it: the money taken is never stranded', async () => {
    const { chargeId } = await leftBehindCharge({ entered: new Date(Date.now() - 10 * 60_000) });
    const part = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/finalise`, headers: { cookie }, payload: { actionId: newId(), amountSatang: 10_000 } });
    expect(part.statusCode, part.body).toBe(200);
    const [row] = await ctx.db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.chargeSaleId, chargeId));
    await ctx.db.update(bandEvent).set({ createdAt: new Date(Date.now() - 3 * 3_600_000) }).where(eq(bandEvent.bandId, row!.bandId));
    expect((await detail(chargeId)).json().supervisionAddition).toMatchObject({ payable: true, refusal: null });
  });

  it('cannot be paid once the child has left: the wristband is no longer active', async () => {
    const { source, chargeId } = await leftBehindCharge();
    await ctx.db.update(band).set({ status: 'revoked' }).where(eq(band.id, source.kid.id));
    const found = (await detail(chargeId)).json().supervisionAddition;
    expect(found).toMatchObject({ payable: false, refusal: { code: 'SUPERVISION_ADDITION_BAND_INACTIVE' } });
    expect(found.refusal.message).toBe("ZZ TEST Child's wristband is no longer active: the child has left or the wristband was replaced. Cancel this charge.");
    // Its Cancel stays: the unpaid charge is voided and the form let go.
    const voided = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/void`, headers: { cookie }, payload: { reason: 'Left unpaid' } });
    expect(voided.statusCode, voided.body).toBe(200);
  });

  it('cannot be paid once the visit has closed: the ticket sale was refunded', async () => {
    const admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
    const { source, chargeId } = await leftBehindCharge();
    const refunded = await ctx.app.inject({ method: 'POST', url: `/sales/${source.id}/refunds`, headers: { cookie: admin },
      payload: { actionId: newId(), mode: 'whole', reason: 'Family went home' } });
    expect(refunded.statusCode, refunded.body).toBe(200);
    const found = (await detail(chargeId)).json().supervisionAddition;
    expect(found).toMatchObject({ payable: false, refusal: { code: 'SUPERVISION_ADDITION_SOURCE_UNAVAILABLE' } });
    expect(found.refusal.message).toContain('Cancel this charge.');
  });

  it('cannot be paid once the play time has ended, before any money was taken', async () => {
    const { chargeId } = await leftBehindCharge({ entered: new Date(Date.now() - 10 * 60_000) });
    // The child went in three hours ago on a 2-hour ticket.
    const [charge] = await ctx.db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.chargeSaleId, chargeId));
    await ctx.db.update(bandEvent).set({ createdAt: new Date(Date.now() - 3 * 3_600_000) }).where(eq(bandEvent.bandId, charge!.bandId));
    const found = (await detail(chargeId)).json().supervisionAddition;
    expect(found).toMatchObject({ payable: false, refusal: { code: 'SUPERVISION_ADDITION_TIME_ENDED' } });
  });

  it('cannot be resumed when its form is no longer waiting, or the guardian gave no consent', async () => {
    const first = await leftBehindCharge();
    await ctx.db.update(checkin).set({ status: 'cancelled', cancelledAt: new Date() }).where(eq(checkin.id, first.form.checkinId));
    expect((await detail(first.chargeId)).json().supervisionAddition).toMatchObject({ payable: false, refusal: { code: 'SUPERVISION_ADDITION_STAY_TAKEN' } });

    const second = await leftBehindCharge();
    await ctx.db.update(registration).set({ consentRecordedAt: null }).where(eq(registration.id, second.form.registrationId));
    const found = (await detail(second.chargeId)).json().supervisionAddition;
    expect(found).toMatchObject({ payable: false, refusal: { code: 'CONSENT_REQUIRED' } });
    expect(found.refusal.message).toContain('start Add Drop-Off again: the form is asked again');

    expect(found).toMatchObject({ resumable: false });
  });

  it('its photo never saved: resumed, not refused; the photo is taken on the SAME form, then paid on the SAME charge once', async () => {
    const { source, form: f, chargeId } = await leftBehindCharge({ photo: false, entered: new Date(Date.now() - 10 * 60_000) });
    const noPhoto = (await detail(chargeId)).json().supervisionAddition;
    expect(noPhoto).toMatchObject({ resumable: true, payable: false, refusal: null, missing: ['photo'], registrationId: f.registrationId, checkinId: f.checkinId });
    // The safety step is never skipped: the platform's own answer is not payable until the photo is on file.
    const photo = newId();
    await ctx.db.insert(fileObject).values({ id: photo, operatorId, bucket: 'test', contentType: 'image/jpeg',
      objectKey: `${f.registrationId}/${photo}.jpg`, ownerEntityType: 'registration', ownerEntityId: f.registrationId });
    const attach = await ctx.app.inject({ method: 'POST', url: `/checkin/registrations/${f.registrationId}/photo`,
      headers: { cookie, 'idempotency-key': newId() }, payload: { fileId: photo, checkinIds: [f.checkinId] } });
    expect(attach.statusCode, attach.body).toBe(200);
    expect((await detail(chargeId)).json().supervisionAddition).toMatchObject({ resumable: true, payable: true, missing: [], refusal: null });
    const closed = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/finalise`, headers: { cookie }, payload: { actionId: newId() } });
    expect(closed.statusCode, closed.body).toBe(200);
    expect((await ctx.db.select().from(checkin).where(eq(checkin.id, f.checkinId)))[0]).toMatchObject({ status: 'in_park', bandId: source.kid.id, saleId: chargeId });
    const additions = await ctx.db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.sourceSaleId, source.id));
    expect(additions).toEqual([expect.objectContaining({ chargeSaleId: chargeId, status: 'applied' })]);
  });

  it('a colleague at the same till resumes and pays it: the charge keeps who rang it up, the records name who resumed and who took the money', async () => {
    const { form: f, chargeId } = await leftBehindCharge({ entered: new Date(Date.now() - 10 * 60_000) });
    const [rungUp] = await ctx.db.select({ by: sale.createdByAccountId }).from(sale).where(eq(sale.id, chargeId));
    const colleague = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
    await leaveTestStation(ctx.app, cookie);
    await takeStation(ctx.app, colleague, stationId);
    const read = await ctx.app.inject({ method: 'GET', url: `/sales/${chargeId}`, headers: { cookie: colleague } });
    expect(read.json().supervisionAddition).toMatchObject({ resumable: true, payable: true });
    const actionId = newId();
    const resumed = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/supervision-addition/resume`,
      headers: { cookie: colleague }, payload: { actionId, stationId } });
    expect(resumed.statusCode, resumed.body).toBe(200);
    expect(resumed.json()).toMatchObject({ replay: false, supervisionAddition: { payable: true, missing: [] } });
    // The same press again answers the same, and records nothing more.
    const again = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/supervision-addition/resume`,
      headers: { cookie: colleague }, payload: { actionId, stationId } });
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json()).toMatchObject({ replay: true });
    const closed = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/finalise`, headers: { cookie: colleague }, payload: { actionId: newId() } });
    expect(closed.statusCode, closed.body).toBe(200);
    const [after] = await ctx.db.select({ by: sale.createdByAccountId, status: sale.status }).from(sale).where(eq(sale.id, chargeId));
    expect(after).toEqual({ by: rungUp!.by, status: 'finalised' });
    const me = await ctx.app.inject({ method: 'GET', url: '/me', headers: { cookie: colleague } });
    const colleagueId = (me.json().account?.id ?? me.json().id) as string;
    expect(colleagueId).not.toBe(rungUp!.by);
    const [addition] = await ctx.db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.chargeSaleId, chargeId));
    const resumes = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'sale.supervision_addition.resume'), eq(auditLog.entityId, addition!.id)));
    expect(resumes.map((row) => [row.actorAccountId, (row.after as { rungUpByAccountId: string }).rungUpByAccountId])).toEqual([[colleagueId, rungUp!.by]]);
    const applied = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'sale.supervision_addition.apply'), eq(auditLog.entityId, addition!.id)));
    expect(applied.map((row) => row.actorAccountId)).toEqual([colleagueId]);
    await leaveTestStation(ctx.app, colleague);
    await takeStation(ctx.app, cookie, stationId);
    expect((await ctx.db.select().from(checkin).where(eq(checkin.id, f.checkinId)))[0]).toMatchObject({ status: 'in_park', saleId: chargeId });
  });

  it('resume is refused in plain words at another till and for a child who has left, records nothing, and needs a signed-in account', async () => {
    const { source, chargeId } = await leftBehindCharge();
    const tills = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.kind, 'till')));
    const other = tills.find((s) => s.id !== stationId);
    if (other) {
      const elsewhere = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/supervision-addition/resume`,
        headers: { cookie }, payload: { actionId: newId(), stationId: other.id } });
      expect(elsewhere.statusCode).toBe(409);
    }
    await ctx.db.update(band).set({ status: 'revoked' }).where(eq(band.id, source.kid.id));
    const left = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/supervision-addition/resume`,
      headers: { cookie }, payload: { actionId: newId(), stationId } });
    expect(left.statusCode).toBe(409);
    expect(left.json().error).toMatchObject({ code: 'SUPERVISION_ADDITION_BAND_INACTIVE' });
    expect(left.json().error.message).toContain('Cancel this charge.');
    const [addition] = await ctx.db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.chargeSaleId, chargeId));
    expect(await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'sale.supervision_addition.resume'), eq(auditLog.entityId, addition!.id)))).toHaveLength(0);
    // Signed out: the route is guarded.
    const anonymous = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/supervision-addition/resume`, payload: { actionId: newId(), stationId } });
    expect(anonymous.statusCode).toBe(401);
  });
});
