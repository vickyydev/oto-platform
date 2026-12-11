import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  band,
  boxCommand,
  branch,
  device,
  eventCheckin,
  partyCharge,
  prepSlipPrint,
  printJob,
  product,
  station,
  stationDevice,
} from '@oto/db';
import {
  PARTY_ORDER_HEADING,
  PARTY_ORDER_ON_BILL,
  businessDate,
  parseDayStart,
  mintBandCode,
  newId,
  partyOrderTickets,
  ulidFromUuid,
  type EventDetailAnswer,
  type PartyChargeItem,
  type PartyOrderTicketDocument,
  type PartyWriteAnswer,
} from '@oto/shared';
import { currentBandKey } from '../src/services/bands';
import { nextPartyChangeRun, partySlipsLastGiven } from '../src/services/prep-slips';
import { buildPrintDocument } from '../src/services/sale-printing';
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
 * SCRUM-1200 (wave 2) — A PARTY GUEST'S ORDER THE HOST PAYS REACHES THE
 * KITCHEN AND THE BAR.
 *
 * At the food station a party guest's band is scanned and, the host paying,
 * the order is charged to the party bill with the band. Its items that name
 * the kitchen or the bar print there once, as a food sale's do, headed as a
 * party guest order. A charge from the party page (no band) prints nothing, a
 * retry prints nothing more, and the party's planned-menu slips never see it.
 */

let ctx: TestContext;
let central: string;
let operatorId: string;
let reception: string;
let t1: typeof station.$inferSelect;

const appTenant = newId();
const appCentral = newId();
/** The party's day: today at the branch, the only day its bands order on the host's bill (SCRUM-1200). */
let DATE = '';
const party = newId();
const PARTY_TITLE = 'ZZ TEST Birthday Party';
const BOOKING = 'B-3001';

let kidBand: { id: string; code: string };
let adultBand: { id: string; code: string };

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

const charge = (body: Record<string, unknown>) =>
  call<PartyWriteAnswer>('POST', `/parties/${party}/charges`, { branchId: central, kind: 'fnb', ...body });

const ticketsOf = (chargeId: string) =>
  ctx.db.select().from(prepSlipPrint).where(eq(prepSlipPrint.partyChargeId, chargeId));

const documentOf = async (printJobId: string) =>
  (await buildPrintDocument(ctx.db, { boxId: t1.boxId!, operatorId }, printJobId)).job.data as PartyOrderTicketDocument;

/** A guest's order as the food station sends it: a burger for the kitchen, a juice for the bar. */
const GUEST_ORDER: PartyChargeItem[] = [
  { name: 'ZZ TEST Burger (No onion)', qty: 1, lineTotalSatang: 18_000, prepStation: 'kitchen', note: 'well done' },
  { name: 'ZZ TEST Juice', qty: 2, lineTotalSatang: 12_000, prepStation: 'bar' },
  { name: 'ZZ TEST Water', qty: 1, lineTotalSatang: 2_000, prepStation: 'none' },
];

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  const [hktClock] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  DATE = businessDate(new Date(), hktClock!.timezone, parseDayStart(hktClock!.businessDayStart));
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  operatorId = hkt!.operatorId;
  const [till] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  t1 = till!;
  // The seed gives Reception Till 1 a kitchen printer; the park gives it a bar role too.
  const [receipt] = await ctx.db
    .select({ deviceId: stationDevice.deviceId })
    .from(stationDevice)
    .where(and(eq(stationDevice.stationId, t1.id), eq(stationDevice.role, 'receipt')));
  await ctx.db.insert(stationDevice).values({ id: newId(), stationId: t1.id, role: 'bar', deviceId: receipt!.deviceId });

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-order-tickets')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Central', 'Phuket', ${central})`);
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at,
      booking_number, guest_orders_paid_by)
    values (
      ${party}, ${appTenant}, ${appCentral}, 'birthday', ${PARTY_TITLE}, ${DATE}, '14:00', '16:00',
      10000, 2000, 'ZZ TEST Child', 'ZZ TEST Host', 10, 4, 'upcoming',
      (now() at time zone 'UTC'), (now() at time zone 'UTC'), ${BOOKING}, 'host_pays')`);

  const checkinId = newId();
  await ctx.db.insert(eventCheckin).values({
    id: checkinId,
    operatorId,
    branchId: central,
    otoappEventId: party,
    attendeeId: newId(),
    eventType: 'party',
    attendanceDate: DATE,
    childName: 'ZZ TEST Guest Child',
    parentName: 'ZZ TEST Guest Parent',
    parentAttending: true,
    allergy: 'ZZ TEST peanuts',
    eventTitle: PARTY_TITLE,
    startTime: '14:00',
    endTime: '16:00',
    checkedInAt: new Date(),
  });
  kidBand = minted();
  adultBand = minted();
  await ctx.db.insert(band).values([
    { id: kidBand.id, operatorId, branchId: central, eventCheckinId: checkinId, kind: 'kid', code: kidBand.code },
    { id: adultBand.id, operatorId, branchId: central, eventCheckinId: checkinId, kind: 'adult', code: adultBand.code },
  ]);
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('SCRUM-1200 — the composer: one ticket per station, only items that name one', () => {
  const base = {
    partyName: PARTY_TITLE,
    bookingNumber: BOOKING,
    bandLabel: 'ZZ TEST Guest Child · T1-ABCDEF',
    holderName: 'ZZ TEST Guest Child',
    allergiesMedical: 'ZZ TEST peanuts',
    orderNote: null,
    time: '14:30',
  };

  it('groups kitchen before bar, leaves `none` and unnamed items off, and carries no void or updated word', () => {
    const tickets = partyOrderTickets({ ...base, items: [...GUEST_ORDER, { name: 'ZZ TEST Cake', qty: 1, lineTotalSatang: 0 }] });
    expect(tickets.map((t) => t.station)).toEqual(['kitchen', 'bar']);
    expect(tickets[0]!.document).toEqual({
      title: 'Kitchen',
      heading: PARTY_ORDER_HEADING,
      orderRef: BOOKING,
      time: '14:30',
      holderName: 'ZZ TEST Guest Child',
      allergiesMedical: 'ZZ TEST peanuts',
      details: [PARTY_TITLE, 'Band ZZ TEST Guest Child · T1-ABCDEF', PARTY_ORDER_ON_BILL],
      lines: [{ qty: 1, name: 'ZZ TEST Burger (No onion)', note: 'well done' }],
    });
    expect(tickets[1]!.document.lines).toEqual([{ qty: 2, name: 'ZZ TEST Juice' }]);
    expect('variant' in tickets[0]!.document).toBe(false);
  });

  it('names the party by its name when it has no booking number, and prints nothing for items that name no station', () => {
    const [kitchen] = partyOrderTickets({ ...base, bookingNumber: null, items: GUEST_ORDER });
    expect(kitchen!.document.orderRef).toBe(PARTY_TITLE);
    expect(kitchen!.document.details).toEqual(['Band ZZ TEST Guest Child · T1-ABCDEF', PARTY_ORDER_ON_BILL]);
    expect(partyOrderTickets({ ...base, items: [{ name: 'ZZ TEST Fries', qty: 1, lineTotalSatang: 9_000 }] })).toEqual([]);
    expect(partyOrderTickets({ ...base, items: [{ name: 'ZZ TEST Water', qty: 1, lineTotalSatang: 2_000, prepStation: 'none' }] })).toEqual([]);
  });
});

describe('SCRUM-1200 — a host-paid order from the food station prints at the kitchen and the bar, once', () => {
  const chargeId = newId();
  const actionId = newId();
  const body = () => ({
    stationId: t1.id,
    chargeId,
    actionId,
    items: GUEST_ORDER,
    totalSatang: 32_000,
    bandId: kidBand.id,
    orderNote: 'ZZ TEST table 4',
  });

  it('makes one ticket per station with its items, notes and the party heading, and the bill is charged as before', async () => {
    const before = await call<EventDetailAnswer>('GET', `/parties/${party}?branchId=${central}`);
    const billBefore = before.body.event.party!.bill!.totalSatang;
    const givenBefore = await partySlipsLastGiven(ctx.db, { eventId: party, partyDate: DATE });
    const runBefore = await nextPartyChangeRun(ctx.db, { eventId: party, partyDate: DATE });

    const res = await charge(body());
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.charge).toMatchObject({ id: chargeId, totalSatang: 32_000, bandId: kidBand.id });
    expect(res.body.party.party!.bill!.totalSatang).toBe(billBefore + 32_000);
    // Both tickets are on their way: the food station's toast says so, with no note.
    expect(res.body.receiptNotes).toBeUndefined();
    // The charge keeps the bill's lines as they always were.
    const [row] = await ctx.db.select().from(partyCharge).where(eq(partyCharge.id, chargeId));
    expect(row!.items).toEqual(GUEST_ORDER.map(({ name, qty, lineTotalSatang }) => ({ name, qty, lineTotalSatang })));
    expect(row!.bandId).toBe(kidBand.id);

    const tickets = (await ticketsOf(chargeId)).sort((a, b) => (a.station === 'kitchen' ? -1 : 1) - (b.station === 'kitchen' ? -1 : 1));
    expect(tickets.map((t) => [t.station, t.source, t.variant, t.status])).toEqual([
      ['kitchen', 'party_order', 'order', 'printed'],
      ['bar', 'party_order', 'order', 'printed'],
    ]);
    // No event, day or run: never read as the party's planned-menu slips.
    expect(tickets.every((t) => t.eventId === null && t.partyDate === null && t.run === null && t.saleId === null)).toBe(true);

    // Routed as a food sale's tickets are: the station's kitchen and bar printers, on its box.
    const jobs = await ctx.db.select().from(printJob).where(inArray(printJob.id, tickets.map((t) => t.printJobId!)));
    expect(jobs).toHaveLength(2);
    const kitchenJob = jobs.find((j) => j.id === tickets[0]!.printJobId)!;
    const barJob = jobs.find((j) => j.id === tickets[1]!.printJobId)!;
    expect(kitchenJob).toMatchObject({ kind: 'kitchen_ticket', role: 'kitchen', status: 'queued', stationId: t1.id, boxId: t1.boxId, subjectType: 'prep_slip', subjectId: tickets[0]!.id });
    expect(barJob).toMatchObject({ kind: 'bar_ticket', role: 'bar', status: 'queued', stationId: t1.id, boxId: t1.boxId, subjectType: 'prep_slip', subjectId: tickets[1]!.id });
    const commands = (await ctx.db.select().from(boxCommand).where(eq(boxCommand.boxId, t1.boxId!))).filter((c) =>
      jobs.some((j) => (c.payload as { printJobId?: string }).printJobId === j.id),
    );
    expect(commands).toHaveLength(2);
    for (const c of commands) {
      expect(c.payload).toMatchObject({ document: 'platform', subjectType: 'prep_slip' });
      expect((c.payload as { saleId?: string }).saleId).toBeUndefined();
    }

    // What the box is handed for each.
    const kitchen = await documentOf(kitchenJob.id);
    expect(kitchen).toMatchObject({
      title: 'Kitchen',
      heading: PARTY_ORDER_HEADING,
      orderRef: BOOKING,
      holderName: 'ZZ TEST Guest Child',
      allergiesMedical: 'ZZ TEST peanuts',
      lines: [{ qty: 1, name: 'ZZ TEST Burger (No onion)', note: 'well done' }],
      orderNote: 'ZZ TEST table 4',
    });
    expect(kitchen.details[0]).toBe(PARTY_TITLE);
    expect(kitchen.details[1]).toMatch(/^Band ZZ TEST Guest Child · T1-/);
    expect(kitchen).not.toHaveProperty('variant');
    const bar = await documentOf(barJob.id);
    expect(bar).toMatchObject({ title: 'Bar', heading: PARTY_ORDER_HEADING, lines: [{ qty: 2, name: 'ZZ TEST Juice' }] });

    const [audited] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, chargeId), eq(auditLog.action, 'party.order_tickets')));
    expect(audited?.after).toMatchObject({ tickets: [{ station: 'kitchen', status: 'printed' }, { station: 'bar', status: 'printed' }] });

    // The party's planned-menu slips: what each station holds and the next change run are untouched.
    expect(await partySlipsLastGiven(ctx.db, { eventId: party, partyDate: DATE })).toEqual(givenBefore);
    expect(await nextPartyChangeRun(ctx.db, { eventId: party, partyDate: DATE })).toBe(runBefore);
    expect(await ctx.db.select().from(prepSlipPrint).where(eq(prepSlipPrint.eventId, party))).toEqual([]);
  });

  it('a retry of the same charge prints nothing more', async () => {
    const jobsBefore = await ctx.db.select({ id: printJob.id }).from(printJob).where(eq(printJob.boxId, t1.boxId!));
    const res = await charge(body());
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.replayed).toBe(true);
    expect(await ticketsOf(chargeId)).toHaveLength(2);
    expect(await ctx.db.select({ id: printJob.id }).from(printJob).where(eq(printJob.boxId, t1.boxId!))).toHaveLength(jobsBefore.length);
  });
});

describe('SCRUM-1200 — every other charge prints nothing, as before', () => {
  it('a charge from the party page (no band) prints nothing, whatever its items say', async () => {
    const chargeId = newId();
    const res = await charge({ stationId: t1.id, chargeId, actionId: newId(), items: GUEST_ORDER, totalSatang: 32_000 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await ticketsOf(chargeId)).toEqual([]);
    expect(await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, chargeId), eq(auditLog.action, 'party.order_tickets')))).toEqual([]);
  });

  it('a charge with a band but no preparation station on any item prints nothing', async () => {
    const chargeId = newId();
    const res = await charge({
      stationId: t1.id,
      chargeId,
      actionId: newId(),
      items: [{ name: 'ZZ TEST Fries', qty: 2, lineTotalSatang: 18_000 }],
      totalSatang: 18_000,
      bandId: adultBand.id,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.charge).toMatchObject({ id: chargeId, bandId: adultBand.id });
    expect(await ticketsOf(chargeId)).toEqual([]);
  });

  it('a charge at a station with no box records the tickets as not printed and charges the bill', async () => {
    const chargeId = newId();
    await ctx.db.update(station).set({ boxId: null }).where(eq(station.id, t1.id));
    try {
      const res = await charge({
        stationId: t1.id,
        chargeId,
        actionId: newId(),
        items: [GUEST_ORDER[0]!],
        totalSatang: 18_000,
        bandId: adultBand.id,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      // The food station is told, and told again on a retry of the same charge.
      expect(res.body.receiptNotes).toEqual(['Kitchen ticket not printed — this station is not attached to a box']);
      const again = await charge({ stationId: t1.id, chargeId, actionId: newId(), items: [GUEST_ORDER[0]!], totalSatang: 18_000, bandId: adultBand.id });
      expect(again.body).toMatchObject({ replayed: true, receiptNotes: ['Kitchen ticket not printed — this station is not attached to a box'] });
      const rows = await ticketsOf(chargeId);
      expect(rows.map((r) => [r.station, r.status, r.printJobId])).toEqual([['kitchen', 'no_printer', null]]);
      // An adult's band prints no child's allergy line.
      expect(rows[0]!.document).not.toHaveProperty('allergiesMedical');
      expect((rows[0]!.document as PartyOrderTicketDocument).holderName).toBe('ZZ TEST Guest Parent');
    } finally {
      await ctx.db.update(station).set({ boxId: t1.boxId }).where(eq(station.id, t1.id));
    }
  });

  it('a charge at a station with no bar printer says the bar ticket was not printed', async () => {
    const [bar] = await ctx.db.select().from(stationDevice).where(and(eq(stationDevice.stationId, t1.id), eq(stationDevice.role, 'bar')));
    await ctx.db.delete(stationDevice).where(eq(stationDevice.id, bar!.id));
    try {
      const chargeId = newId();
      const res = await charge({ stationId: t1.id, chargeId, actionId: newId(), items: GUEST_ORDER, totalSatang: 32_000, bandId: kidBand.id });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.receiptNotes).toEqual(['Bar ticket not printed — no bar printer at this station']);
    } finally {
      await ctx.db.insert(stationDevice).values(bar!);
    }
  });
});

describe('SCRUM-1200 — a normal food sale prints as before', () => {
  it('its kitchen ticket is the sale\'s own, with no party heading', async () => {
    const [juice] = await ctx.db.select().from(product).where(and(eq(product.operatorId, operatorId), eq(product.code, 'FB-HOTDOG')));
    const saleId = newId();
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/sales',
      headers: { cookie: reception },
      payload: {
        id: saleId,
        stationId: t1.id,
        channel: 'fnb',
        pickupCode: '61',
        items: [{ id: newId(), productId: juice!.id, quantity: 1, note: 'no onions' }],
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const done = await ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: reception }, payload: {} });
    expect(done.statusCode, done.body).toBe(200);
    const jobs = done.json().printing.jobs as { id: string; kind: string; status: string; subjectType: string }[];
    expect(jobs.map((j) => [j.kind, j.status, j.subjectType])).toEqual([
      ['receipt', 'queued', 'sale'],
      ['kitchen_ticket', 'queued', 'sale'],
    ]);
    const ticket = (await buildPrintDocument(ctx.db, { boxId: t1.boxId!, operatorId }, jobs[1]!.id)).job.data as PartyOrderTicketDocument;
    expect(ticket).toMatchObject({ title: 'Kitchen', orderRef: '61', lines: [{ qty: 1, name: 'Hot Dog', note: 'no onions' }] });
    expect(ticket).not.toHaveProperty('heading');
    // The party orders' own tickets only: two, one at a station with no box, two at a station with no bar printer.
    expect(await ctx.db.select().from(prepSlipPrint).where(isNotNull(prepSlipPrint.partyChargeId))).toHaveLength(5);
  });
});

describe('SCRUM-1246 — a party guest order is copied to the staff check printer of the till that has one', () => {
  it('one copy per ticket on the check printer, the same paper, and the order’s own record is unchanged', async () => {
    const checkPrinterId = newId();
    await ctx.db.insert(device).values({
      id: checkPrinterId,
      operatorId,
      branchId: central,
      boxId: t1.boxId!,
      kind: 'receipt_printer',
      label: 'ZZ TEST staff check printer',
      transport: 'lan',
      address: '192.0.2.10:9100',
    });
    const assignment = newId();
    await ctx.db.insert(stationDevice).values({ id: assignment, stationId: t1.id, role: 'order_check', deviceId: checkPrinterId });
    try {
      const chargeId = newId();
      const res = await charge({ stationId: t1.id, chargeId, actionId: newId(), items: GUEST_ORDER, totalSatang: 32_000, bandId: kidBand.id });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.receiptNotes).toBeUndefined();

      const tickets = (await ticketsOf(chargeId)).sort((a, b) => (a.station === 'kitchen' ? -1 : 1) - (b.station === 'kitchen' ? -1 : 1));
      expect(tickets.map((t) => [t.station, t.status])).toEqual([
        ['kitchen', 'printed'],
        ['bar', 'printed'],
      ]);
      const jobs = await ctx.db
        .select()
        .from(printJob)
        .where(and(eq(printJob.subjectType, 'prep_slip'), inArray(printJob.subjectId, tickets.map((t) => t.id))));
      expect(jobs.map((j) => [j.kind, j.role]).sort()).toEqual([
        ['bar_ticket', 'bar'],
        ['bar_ticket', 'order_check'],
        ['kitchen_ticket', 'kitchen'],
        ['kitchen_ticket', 'order_check'],
      ]);
      // The ticket's record names the ticket's own job, never the copy.
      const copies = jobs.filter((j) => j.role === 'order_check');
      expect(tickets.some((t) => copies.some((c) => c.id === t.printJobId))).toBe(false);
      expect(copies.every((c) => c.deviceId === checkPrinterId && c.status === 'queued')).toBe(true);
      const kitchenCopy = copies.find((c) => c.kind === 'kitchen_ticket')!;
      expect(await documentOf(kitchenCopy.id)).toEqual(await documentOf(tickets[0]!.printJobId!));
      const commands = (await ctx.db.select().from(boxCommand).where(eq(boxCommand.boxId, t1.boxId!))).filter((c) =>
        copies.some((j) => (c.payload as { printJobId?: string }).printJobId === j.id),
      );
      expect(commands).toHaveLength(2);
      for (const c of commands) expect(c.payload).toMatchObject({ role: 'order_check', deviceId: checkPrinterId, subjectType: 'prep_slip' });
    } finally {
      await ctx.db.delete(stationDevice).where(eq(stationDevice.id, assignment));
    }
  });
});
