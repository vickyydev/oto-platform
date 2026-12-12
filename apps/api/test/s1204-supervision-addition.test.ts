import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, bandEvent, branch, checkin, sale, saleLine, saleSupervisionAddition, station, ticketPackage } from '@oto/db';
import { childPickupReference, newId, saleBandDocument, saleReceiptDocument } from '@oto/shared';
import { startStayOnEntry } from '../src/services/gate-checkin';
import { salePrintSnapshotOf } from '../src/services/sale-printing';
import { countAt } from '../src/services/occupancy';
import { checkinCacheItem } from '../src/services/sync-checkin';
import { ADMIN, RECEPTION, createTestContext, signInAs, takeStation, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1204 — DROP-OFF ADDED TO A VISIT ALREADY INSIDE. A family is in the
 * park on a paid ticket sale; the parent leaves. Reception takes the same
 * supervision form (`POST /checkin/registrations`) and a separate charge for
 * the service fee only, and the child's stay is tied to the band they already
 * wear. Driven through the real routes; the seeded branch's VAT is 7 %
 * inclusive with no service charge and the seeded drop-off fee is ฿225.
 */

let ctx: TestContext;
let cookie: string;
let stationId: string;
let branchId: string;
let operatorId: string;
let twoHoursId: string;
let fullDayId: string;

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
  fullDayId = packages.find((p) => p.name === 'Full Day Pass')!.id;
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

/** A family's admission paid at the till: one child and one adult on 2 Hours Play. */
async function admission(packageId = twoHoursId, memberId?: string) {
  await takeStation(ctx.app, cookie, stationId);
  const made = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie },
    payload: { stationId, ...(memberId ? { memberId } : {}), id: newId(), lines: [{ id: newId(), packageId, kids: 1, adults: 1 }] } });
  expect(made.statusCode, made.body).toBe(200);
  const id = made.json().sale.id as string;
  const closed = await ctx.app.inject({ method: 'POST', url: `/sales/${id}/finalise`, headers: { cookie }, payload: { actionId: newId() } });
  expect(closed.statusCode, closed.body).toBe(200);
  const bands = await ctx.db.select().from(band).where(eq(band.saleId, id)).orderBy(asc(band.createdAt), asc(band.id));
  return { id, kid: bands.find((b) => b.kind === 'kid')!, adult: bands.find((b) => b.kind === 'adult')!, bands };
}

/** A trusted gate passage, recorded as the box's upload records it, and the stay start it triggers. */
async function passage(bandId: string, at: Date, direction: 'entry' | 'exit' = 'entry') {
  const eventId = newId();
  await ctx.db.transaction(async (tx) => {
    await tx.insert(bandEvent).values({ id: eventId, bandId, kind: direction, stationId,
      detail: { direction, clockTrusted: true }, createdAt: at });
    await startStayOnEntry(tx, { operatorId, branchId },
      { eventId, bandId, kind: direction, direction, side: 'left', occurredAt: at.toISOString() });
  });
}

/** The supervision form, as the fresh unaccompanied flow writes it. */
async function form(input: { ageYears?: number; service?: 'drop_off' | 'nanny' | 'none' } = {}) {
  const checkinId = newId();
  const registrationId = newId();
  const registered = await ctx.app.inject({ method: 'POST', url: '/checkin/registrations', headers: { cookie }, payload: {
    id: registrationId, branchId, stationId, guardianName: 'ZZ TEST Guardian', guardianPhone: '0812345678', contactChannel: 'whatsapp',
    consentAcknowledged: true, acknowledgedConfirmationIds: ['confirm-15min', 'confirm-no-refund', 'confirm-evac'],
    children: [{ checkinId, name: 'ZZ TEST Child', ageYears: input.ageYears ?? 6, service: input.service ?? 'drop_off',
      allergies: null, foodRestrictions: null, foodProvision: { mode: 'none', paidSatang: 0 } }] } });
  expect(registered.statusCode, registered.body).toBe(200);
  return { checkinId, registrationId };
}

function read(sourceId: string) {
  return ctx.app.inject({ method: 'GET', url: `/sales/${sourceId}/supervision-additions`, headers: { cookie } });
}

function add(sourceId: string, bandId: string, f: { checkinId: string; registrationId: string }, actionId = newId(), nannyHours?: number) {
  return ctx.app.inject({ method: 'POST', url: `/sales/${sourceId}/supervision-additions`, headers: { cookie },
    payload: { actionId, stationId, bandId, registrationId: f.registrationId, checkinId: f.checkinId, nannyHours } });
}

function finalise(chargeId: string) {
  return ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/finalise`, headers: { cookie }, payload: { actionId: newId() } });
}

async function stayOf(checkinId: string) {
  const [row] = await ctx.db.select().from(checkin).where(eq(checkin.id, checkinId));
  return row!;
}

describe('SCRUM-1275 — family History reads', () => {
  it('includes the rest of the family outside the first page while an ordinary list keeps its page size', async () => {
    const db = await import('@oto/db');
    const [savedMember] = await ctx.db.select({ id: db.member.id }).from(db.member)
      .where(eq(db.member.operatorId, operatorId)).limit(1);
    expect(savedMember).toBeDefined();
    const first = await admission(twoHoursId, savedMember!.id);
    const next = await admission(twoHoursId, savedMember!.id);
    const path = `/sales?branchId=${branchId}&limit=1`;
    const single = await ctx.app.inject({ method: 'GET', url: path, headers: { cookie } });
    expect(single.json().sales).toHaveLength(1);
    const family = await ctx.app.inject({ method: 'GET', url: path + '&familyHistory=true', headers: { cookie } });
    expect(family.statusCode, family.body).toBe(200);
    const rows = family.json().sales as {id: string; familyId?: string}[];
    const a = rows.find(row => row.id === first.id), b = rows.find(row => row.id === next.id);
    expect(a?.familyId).toBeTruthy();
    expect(b?.familyId).toBe(a?.familyId);
    const [receipt] = await ctx.db.select({ number: db.sale.receiptNumber }).from(db.sale).where(eq(db.sale.id, first.id));
    expect(receipt?.number).toBeTruthy();
    const search = await ctx.app.inject({ method: 'GET', headers: { cookie },
      url: `/sales/lookup?branchId=${branchId}&familyHistory=true&receipt=${encodeURIComponent(receipt!.number!)}` });
    expect(search.statusCode, search.body).toBe(200);
    expect(search.json().sales.map((row: {id: string}) => row.id)).toEqual([first.id]);
    expect(search.json().relatedSales).toContainEqual(expect.objectContaining({ id: next.id, familyId: a!.familyId }));

  });
});

describe('adding Drop-Off to a child already inside', () => {
  it('books four nanny hours on a full-day pass, keeps admission and prices one care booking on retry', async () => {
    const source = await admission(fullDayId);
    const f = await form({ service: 'nanny', ageYears: 2 });
    const action = newId();
    const made = await add(source.id, source.kid.id, f, action, 4);
    expect(made.statusCode, made.body).toBe(200);
    expect(made.json().addition).toMatchObject({ hours: 4, feeSatang: 132_000, amountSatang: 132_000 });
    const chargeId = made.json().sale.id as string;
    const duplicate = await add(source.id, source.kid.id, f, action, 4);
    expect(duplicate.json()).toMatchObject({ replay: true, sale: { id: chargeId } });
    expect((await add(source.id, source.kid.id, f, action, 3)).statusCode).toBe(409);
    const result = await finalise(chargeId);
    expect(result.statusCode, result.body).toBe(200);
    expect(await stayOf(f.checkinId)).toMatchObject({ bandId: source.kid.id, bookedMinutes: 240 });
    const [admissionLine] = await ctx.db.select().from(saleLine).where(eq(saleLine.id, source.kid.saleLineId!));
    expect(admissionLine).toMatchObject({ ticketPackageId: fullDayId, stayHours: 8 });
    const [originalSale] = await ctx.db.select().from(sale).where(eq(sale.id, source.id));
    const snapshot = await salePrintSnapshotOf(ctx.db, originalSale!);
    expect(snapshot.bands).toHaveLength(2);
    for (const band of snapshot.bands) {
      expect(saleBandDocument(snapshot, band, new Date()).ticketTiming?.stayHours).toBe(8);
    }
  });

  it('rejects three nanny hours on a two-hour ticket and allows one', async () => {
    const source = await admission();
    const f = await form({ service: 'nanny', ageYears: 2 });
    const tooLong = await add(source.id, source.kid.id, f, newId(), 3);
    expect(tooLong.statusCode, tooLong.body).toBe(400);
    expect(await ctx.db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.checkinId, f.checkinId))).toEqual([]);
    const shorter = await add(source.id, source.kid.id, f, newId(), 1);
    expect(shorter.statusCode, shorter.body).toBe(200);
    expect(shorter.json().addition).toMatchObject({ hours: 1, feeSatang: 33_000 });
    const chargeId = shorter.json().sale.id as string;
    const payment = { saleId: chargeId, method: 'card', amountSatang: 33_000, approvalCode: newId(), actionId: newId() };
    const pay = () => ctx.app.inject({ method: 'POST', url: '/payments/manual', headers: { cookie }, payload: payment });
    expect((await pay()).statusCode).toBe(200);
    expect((await pay()).statusCode).toBe(200);
    const closed = await finalise(chargeId);
    expect(closed.statusCode, closed.body).toBe(200);
    const history = await read(source.id);
    expect(history.statusCode, history.body).toBe(200);
    expect(history.json().additions).toEqual([expect.objectContaining({
      chargeSaleId: chargeId, service: 'nanny', hours: 1, amountSatang: 33_000, status: 'applied',
      receiptNumber: closed.json().sale.receiptNumber, paymentMethods: ['card'],
    })]);
    expect(await ctx.db.select().from(band).where(eq(band.saleId, chargeId))).toHaveLength(0);
    for (const receiptSaleId of [chargeId, source.id]) {
      const [row] = await ctx.db.select().from(sale).where(eq(sale.id, receiptSaleId));
      const snapshot = await salePrintSnapshotOf(ctx.db, row!);
      const first = saleReceiptDocument(snapshot);
      expect(first.childPickupReference).toBe(childPickupReference(receiptSaleId));
      expect(saleReceiptDocument(snapshot, true).childPickupReference).toBe(first.childPickupReference);
      expect(first.childPickupTimes).toHaveLength(1);
    }
    const scanned = await ctx.app.inject({ method: 'GET', url: `/sales/${chargeId}`, headers: { cookie } });
    expect(scanned.statusCode, scanned.body).toBe(200);
    expect(scanned.json().lines).toContainEqual(expect.objectContaining({
      kind: 'service_fee', cartLineId: f.checkinId, pickupStay: expect.objectContaining({ service: 'nanny', bookedMinutes: 60 }),
    }));
  });

  it('saves three hours of care with a full-day admission and restores them for a later check-in', async () => {
    const f = await form({ service: 'nanny', ageYears: 2 });
    const saleId = newId();
    const made = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie }, payload: {
      id: saleId, stationId, lines: [{ id: f.checkinId, packageId: fullDayId, kids: 1, adults: 0,
        doorChoice: { service: 'nanny', nannyHours: 3, arrival: 'later' },
        serviceFee: { label: 'Nanny (3h)', amountSatang: 99_000 } }],
    } });
    expect(made.statusCode, made.body).toBe(200);
    const waiting = await ctx.app.inject({ method: 'GET', url: `/sales/${saleId}`, headers: { cookie } });
    expect(waiting.statusCode, waiting.body).toBe(200);
    expect(waiting.json().lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'kids', stayHours: 8,
        doorChoice: expect.objectContaining({ service: 'nanny', nannyHours: 3 }) }),
    ]));
    const paid = await finalise(saleId);
    expect(paid.statusCode, paid.body).toBe(200);
    const left = await ctx.app.inject({ method: 'POST', url: '/checkin/leave-as-booked', headers: { cookie },
      payload: { saleId, entries: [{ checkinId: f.checkinId }] } });
    expect(left.statusCode, left.body).toBe(200);
    expect(await stayOf(f.checkinId)).toMatchObject({ status: 'registered', bookedMinutes: 180 });
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const receipt = saleReceiptDocument(await salePrintSnapshotOf(ctx.db, row!));
    expect(receipt.childPickupReference).toBe(childPickupReference(saleId));
    expect(receipt.childPickupTimes).toEqual([expect.stringMatching(/3 hours after entry$/)]);
    const detail = await ctx.app.inject({ method: 'GET', url: `/sales/${saleId}`, headers: { cookie } });
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json().lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'kids', ticketPackageId: fullDayId, stayHours: 8,
        pickupStay: expect.objectContaining({ service: 'nanny', bookedMinutes: 180 }) }),
      expect.objectContaining({ kind: 'service_fee', label: 'Nanny (3h)', grossSatang: 99_000 }),
    ]));
  });

  it('quotes the chosen hours on a new sale and rejects an incorrect fee or duration', async () => {
    const quote = (packageId: string, hours: number, amountSatang: number) =>
      ctx.app.inject({ method: 'POST', url: '/sales/quote', headers: { cookie }, payload: {
        stationId, lines: [{ id: newId(), packageId, kids: 1, adults: 0,
          doorChoice: { service: 'nanny', nannyHours: hours }, serviceFee: { label: `Nanny (${hours}h)`, amountSatang } }],
      } });
    const correct = await quote(fullDayId, 3, 99_000);
    expect(correct.statusCode, correct.body).toBe(200);
    const wrongPrice = await quote(fullDayId, 3, 33_000);
    expect(wrongPrice.statusCode, wrongPrice.body).toBe(409);
    expect(wrongPrice.json().error.code).toBe('NANNY_PRICE_CHANGED');
    expect((await quote(twoHoursId, 3, 99_000)).statusCode).toBe(400);
  });

  it('charges the fee only, makes no band, and ties the stay to the existing band at once', async () => {
    const source = await admission();
    const entered = new Date(Date.now() - 30 * 60_000);
    await passage(source.kid.id, entered);
    await passage(source.adult.id, entered);
    const before = await read(source.id);
    expect(before.statusCode, before.body).toBe(200);
    expect(before.json().bands).toEqual([expect.objectContaining({ id: source.kid.id, eligible: true, refusal: null })]);

    const f = await form();
    const made = await add(source.id, source.kid.id, f);
    expect(made.statusCode, made.body).toBe(200);
    const chargeId = made.json().sale.id as string;
    expect(made.json().addition).toMatchObject({ service: 'drop_off', feeSatang: 22_500, foodSatang: 0, amountSatang: 22_500, status: 'pending' });
    const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, chargeId));
    expect(lines).toEqual([expect.objectContaining({ kind: 'service_fee', cartLineId: f.checkinId, grossSatang: 22_500,
      taxableCategory: 'drop_off', ticketPackageId: null, kidCount: 0 })]);
    // Not paid yet: the child is still only on the form.
    expect(await stayOf(f.checkinId)).toMatchObject({ status: 'registered', saleId: null, bandId: null });

    const closed = await finalise(chargeId);
    expect(closed.statusCode, closed.body).toBe(200);
    const stay = await stayOf(f.checkinId);
    expect(stay).toMatchObject({ status: 'in_park', saleId: chargeId, bandId: source.kid.id, service: 'drop_off' });
    expect(stay.checkedInAt).not.toBeNull();
    // Booked until the band's end: two hours from the first entrance, 30 minutes of which are gone.
    expect(stay.bookedMinutes).toBeGreaterThanOrEqual(89);
    expect(stay.bookedMinutes).toBeLessThanOrEqual(91);
    // No new band anywhere, and every band of the admission unchanged.
    expect(await ctx.db.select().from(band).where(eq(band.saleId, chargeId))).toEqual([]);
    const after = await ctx.db.select().from(band).where(eq(band.saleId, source.id)).orderBy(asc(band.createdAt), asc(band.id));
    expect(after.map((b) => [b.id, b.code, b.status])).toEqual(source.bands.map((b) => [b.id, b.code, b.status]));
    const [addition] = await ctx.db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.chargeSaleId, chargeId));
    expect(addition).toMatchObject({ status: 'applied', sourceSaleId: source.id, bandId: source.kid.id });
    const events = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityType, 'checkin'), eq(auditLog.entityId, f.checkinId)));
    expect(events.some((row) => (row.after as { event?: string } | null)?.event === 'supervision_added_inside')).toBe(true);

    // The charge's receipt carries the pickup code, and the sale it names shows this child.
    const [chargeRow] = await ctx.db.select().from(sale).where(eq(sale.id, chargeId));
    const receipt = saleReceiptDocument(await salePrintSnapshotOf(ctx.db, chargeRow!));
    expect(receipt.childPickupReference).toBe(childPickupReference(chargeId));
    expect(receipt.childPickupTimes).toHaveLength(1);
    const scanned = await ctx.app.inject({ method: 'GET', url: `/sales/${chargeId}`, headers: { cookie } });
    expect(scanned.statusCode, scanned.body).toBe(200);
    expect((scanned.json().lines as Array<{ kind: string; pickupStay?: { service: string; status: string } }>)
      .find((line) => line.kind === 'service_fee')?.pickupStay).toMatchObject({ service: 'drop_off', status: 'in_park' });

    // On the board's copy like any drop-off child.
    const copy = await checkinCacheItem(ctx.db, operatorId, branchId);
    expect(copy.families.flatMap((family) => family.children).find((c) => c.id === f.checkinId)).toMatchObject({ status: 'in_park' });

    // The parent leaves through the exit: the child is still counted inside, once.
    const exitAt = new Date(Date.now() - 1_000);
    await passage(source.adult.id, exitAt, 'exit');
    const count = await countAt(ctx.db, branchId, new Date(Date.now() - 6 * 3_600_000), new Date());
    expect(count.adultBandIds).not.toContain(source.adult.id);
    const fresh = await ctx.db.select({ id: checkin.id }).from(checkin).where(and(eq(checkin.bandId, source.kid.id), eq(checkin.status, 'in_park')));
    expect(fresh).toHaveLength(1);
    expect(count.kids).toBeGreaterThanOrEqual(1);

    // A second Drop-Off on the same child is refused.
    const again = await add(source.id, source.kid.id, await form());
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('SUPERVISION_ADDITION_ALREADY_SUPERVISED');

    // Add time bought later on the admission moves the drop-off clock as it does today.
    const booked = (await stayOf(f.checkinId)).bookedMinutes!;
    const extended = await ctx.app.inject({ method: 'POST', url: `/sales/${source.id}/extensions`, headers: { cookie },
      payload: { actionId: newId(), stationId, optionId: 'ext-60', selection: { mode: 'bands', bandIds: [source.kid.id] } } });
    expect(extended.statusCode, extended.body).toBe(200);
    expect((await finalise(extended.json().sale.id as string)).statusCode).toBe(200);
    expect((await stayOf(f.checkinId)).bookedMinutes).toBe(booked + 60);
  });

  it('a band not yet through the entrance waits and starts the stay at its first entrance scan', async () => {
    const source = await admission();
    const f = await form();
    const made = await add(source.id, source.kid.id, f);
    expect(made.statusCode, made.body).toBe(200);
    expect((await finalise(made.json().sale.id as string)).statusCode).toBe(200);
    expect(await stayOf(f.checkinId)).toMatchObject({ status: 'registered', bandId: source.kid.id, checkedInAt: null, bookedMinutes: 120 });
    const at = new Date(Date.now() - 1_000);
    await passage(source.kid.id, at);
    expect(await stayOf(f.checkinId)).toMatchObject({ status: 'in_park', checkedInAt: at });
  });

  it('a band not yet through the entrance is checked in from the board on that band, with no new band', async () => {
    const source = await admission();
    const f = await form();
    const made = await add(source.id, source.kid.id, f);
    expect(made.statusCode, made.body).toBe(200);
    const chargeId = made.json().sale.id as string;
    expect((await finalise(chargeId)).statusCode).toBe(200);

    // The board names it as a child who keeps the wristband they wear.
    const board = await ctx.app.inject({ method: 'GET', url: `/checkin/board?branchId=${branchId}`, headers: { cookie } });
    expect(board.statusCode, board.body).toBe(200);
    const onBoard = (board.json().families as Array<{ children: Array<{ id: string; keepsBand?: boolean; status: string }> }>)
      .flatMap((family) => family.children).find((c) => c.id === f.checkinId);
    expect(onBoard).toMatchObject({ status: 'registered', keepsBand: true });

    const checked = await ctx.app.inject({ method: 'POST', url: '/checkin/check-in-booked', headers: { cookie },
      payload: { entries: [{ checkinId: f.checkinId }] } });
    expect(checked.statusCode, checked.body).toBe(200);
    expect(checked.json().bands).toEqual([{ id: source.kid.id, checkinId: f.checkinId, childName: 'ZZ TEST Child' }]);
    expect(checked.json().printJobs).toEqual([]);
    expect((checked.json().notes as string[]).join(' ')).toContain('keeps the wristband they already have');
    const stay = await stayOf(f.checkinId);
    expect(stay).toMatchObject({ status: 'in_park', saleId: chargeId, bandId: source.kid.id });
    expect(stay.checkedInAt).not.toBeNull();
    // No band minted on either sale; the admission's bands are as they were.
    expect(await ctx.db.select().from(band).where(eq(band.saleId, chargeId))).toEqual([]);
    const after = await ctx.db.select().from(band).where(eq(band.saleId, source.id)).orderBy(asc(band.createdAt), asc(band.id));
    expect(after.map((b) => [b.id, b.code, b.status])).toEqual(source.bands.map((b) => [b.id, b.code, b.status]));
    const events = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityType, 'checkin'), eq(auditLog.entityId, f.checkinId)));
    expect(events.some((row) => (row.after as { keptBand?: boolean } | null)?.keptBand === true)).toBe(true);

    // The band's later first entrance keeps the moment the park took the child over.
    const startedAt = stay.checkedInAt;
    await passage(source.kid.id, new Date(Date.now() - 1_000));
    expect((await stayOf(f.checkinId)).checkedInAt).toEqual(startedAt);
    // A second press is refused as a child already in the park, and mints nothing.
    const again = await ctx.app.inject({ method: 'POST', url: '/checkin/check-in-booked', headers: { cookie },
      payload: { entries: [{ checkinId: f.checkinId }] } });
    expect(again.statusCode).toBe(409);
    expect(await ctx.db.select().from(band).where(eq(band.saleId, chargeId))).toEqual([]);
  });

  it("the till's Check in now on the charge starts the stay on the worn band too, and mints none", async () => {
    const source = await admission();
    const f = await form();
    const made = await add(source.id, source.kid.id, f);
    const chargeId = made.json().sale.id as string;
    expect((await finalise(chargeId)).statusCode).toBe(200);
    const now = await ctx.app.inject({ method: 'POST', url: '/checkin/check-in-now', headers: { cookie },
      payload: { saleId: chargeId, entries: [{ checkinId: f.checkinId }] } });
    expect(now.statusCode, now.body).toBe(200);
    expect(now.json().bands).toEqual([{ id: source.kid.id, checkinId: f.checkinId, childName: 'ZZ TEST Child' }]);
    expect(await stayOf(f.checkinId)).toMatchObject({ status: 'in_park', bandId: source.kid.id });
    expect(await ctx.db.select().from(band).where(eq(band.saleId, chargeId))).toEqual([]);
  });

  it("the chooser names the ticket as sold, and History's card names the charge's receipt", async () => {
    const source = await admission();
    const listed = await read(source.id);
    expect(listed.json().bands[0]).toMatchObject({ ticketLabel: '2 Hours Play' });
    const made = await add(source.id, source.kid.id, await form());
    const chargeId = made.json().sale.id as string;
    expect((await finalise(chargeId)).statusCode).toBe(200);
    const [charge] = await ctx.db.select().from(sale).where(eq(sale.id, chargeId));
    expect(charge!.receiptNumber).toBeTruthy();
    expect((await read(source.id)).json().additions[0]).toMatchObject({ chargeSaleId: chargeId, receiptNumber: charge!.receiptNumber });
  });

  it('a form cancelled while its charge waits is not paid for', async () => {
    const source = await admission();
    const f = await form();
    const made = await add(source.id, source.kid.id, f);
    expect(made.statusCode, made.body).toBe(200);
    await ctx.db.update(checkin).set({ status: 'cancelled', cancelledAt: new Date() }).where(eq(checkin.id, f.checkinId));
    const closed = await finalise(made.json().sale.id as string);
    expect(closed.statusCode).toBe(409);
    expect(closed.json().error.code).toBe('SUPERVISION_ADDITION_STAY_TAKEN');
    expect(await ctx.db.select().from(band).where(eq(band.id, source.kid.id))).toEqual([expect.objectContaining({ status: 'active' })]);
  });

  it('a replayed press answers with the same charge', async () => {
    const source = await admission();
    const f = await form();
    const actionId = newId();
    const first = await add(source.id, source.kid.id, f, actionId);
    const second = await add(source.id, source.kid.id, f, actionId);
    expect(second.statusCode, second.body).toBe(200);
    expect(second.json().sale.id).toBe(first.json().sale.id);
    expect(await ctx.db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.sourceSaleId, source.id))).toHaveLength(1);
  });
});

describe('what is refused', () => {
  it('a band of another sale', async () => {
    const source = await admission();
    const other = await admission();
    const answer = await add(source.id, other.kid.id, await form());
    expect(answer.statusCode).toBe(409);
    expect(answer.json().error.code).toBe('SUPERVISION_ADDITION_BAND_NOT_ON_SALE');
    // An adult's band of the same sale is not a child's band either.
    const adult = await add(source.id, source.adult.id, await form());
    expect(adult.json().error.code).toBe('SUPERVISION_ADDITION_BAND_NOT_ON_SALE');
  });

  it('a revoked band', async () => {
    const source = await admission();
    await ctx.db.update(band).set({ status: 'revoked' }).where(eq(band.id, source.kid.id));
    const answer = await add(source.id, source.kid.id, await form());
    expect(answer.statusCode).toBe(409);
    expect(answer.json().error.code).toBe('SUPERVISION_ADDITION_BAND_INACTIVE');
  });

  it('a band whose time has ended, until time is added', async () => {
    const source = await admission();
    await passage(source.kid.id, new Date(Date.now() - 3 * 3_600_000));
    const listed = await read(source.id);
    expect(listed.json().bands[0]).toMatchObject({ eligible: false, refusal: { code: 'SUPERVISION_ADDITION_TIME_ENDED' } });
    const answer = await add(source.id, source.kid.id, await form());
    expect(answer.statusCode).toBe(409);
    expect(answer.json().error.code).toBe('SUPERVISION_ADDITION_TIME_ENDED');
    expect(answer.json().error.message).toContain('Add time first');
  });

  it('a child whose age needs no service', async () => {
    const source = await admission();
    const answer = await add(source.id, source.kid.id, await form({ ageYears: 10, service: 'none' }));
    expect(answer.statusCode).toBe(409);
    expect(answer.json().error.code).toBe('SUPERVISION_ADDITION_NO_SERVICE');
  });

  it('a service the age does not give, at the form as for a fresh sale', async () => {
    const registered = await ctx.app.inject({ method: 'POST', url: '/checkin/registrations', headers: { cookie }, payload: {
      id: newId(), branchId, stationId, guardianName: 'ZZ TEST Guardian', guardianPhone: '0812345678', contactChannel: 'whatsapp',
      consentAcknowledged: true, acknowledgedConfirmationIds: ['confirm-15min', 'confirm-no-refund', 'confirm-evac'],
      children: [{ checkinId: newId(), name: 'ZZ TEST Toddler', ageYears: 3, service: 'drop_off', allergies: null,
        foodRestrictions: null, foodProvision: { mode: 'none', paidSatang: 0 } }] } });
    expect(registered.statusCode).toBe(409);
    expect(registered.json().error.code).toBe('SERVICE_MISMATCH');
  });
});

describe('refunding the charge before pickup', () => {
  it('ends the supervision and lets go of the band, which stays the ticket band it was', async () => {
    const admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
    const source = await admission();
    await passage(source.kid.id, new Date(Date.now() - 10 * 60_000));
    const f = await form();
    const made = await add(source.id, source.kid.id, f);
    const chargeId = made.json().sale.id as string;
    expect((await finalise(chargeId)).statusCode).toBe(200);
    expect(await stayOf(f.checkinId)).toMatchObject({ status: 'in_park', bandId: source.kid.id });

    const refunded = await ctx.app.inject({ method: 'POST', url: `/sales/${chargeId}/refunds`, headers: { cookie: admin },
      payload: { actionId: newId(), mode: 'whole', reason: 'Parent came back' } });
    expect(refunded.statusCode, refunded.body).toBe(200);
    const ended = await stayOf(f.checkinId);
    expect(ended).toMatchObject({ status: 'cancelled', bandId: null });
    expect(ended.checkedOutAt).not.toBeNull();
    const [addition] = await ctx.db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.chargeSaleId, chargeId));
    expect(addition!.status).toBe('voided');
    const [kept] = await ctx.db.select().from(band).where(eq(band.id, source.kid.id));
    expect(kept).toMatchObject({ status: 'active', code: source.kid.code });
    const [admissionSale] = await ctx.db.select().from(sale).where(eq(sale.id, source.id));
    expect(admissionSale!.status).toBe('finalised');
    // The child can take a Drop-Off again later.
    expect((await read(source.id)).json().bands[0]).toMatchObject({ eligible: true });
  });

  it('a pending charge voided before payment leaves the form unused', async () => {
    const source = await admission();
    const f = await form();
    const made = await add(source.id, source.kid.id, f);
    const voided = await ctx.app.inject({ method: 'POST', url: `/sales/${made.json().sale.id as string}/void`, headers: { cookie },
      payload: { reason: 'Changed their mind' } });
    expect(voided.statusCode, voided.body).toBe(200);
    expect(await stayOf(f.checkinId)).toMatchObject({ status: 'cancelled', bandId: null, checkedOutAt: null });
  });
});
