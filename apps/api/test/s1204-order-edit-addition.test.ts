import { and, asc, eq, ne } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, branch, member, sale, saleAddition, saleLine, station, ticketPackage } from '@oto/db';
import { newId } from '@oto/shared';
import { ADMIN, RECEPTION, createTestContext, leaveTestStation, signInAs, takeStation, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1204 — "EDIT ORDER" ON A PAID SALE. Add to this order is an ordinary
 * sale of its own, paid the ordinary way, recorded as added to the original
 * (`POST /sales/:id/additions`); Replace an item is the existing item refund
 * followed by the same addition. The original sale is never changed. Driven
 * through the real routes.
 */

let ctx: TestContext;
let cookie: string;
let admin: string;
let stationId: string;
let branchId: string;
let twoHoursId: string;
let memberId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  cookie = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  branchId = hkt!.id;
  const tills = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.kind, 'till')));
  stationId = (tills.find((s) => s.codePrefix === 'T1') ?? tills[0]!).id;
  const packages = await ctx.db.select().from(ticketPackage).where(eq(ticketPackage.branchId, branchId));
  twoHoursId = packages.find((p) => p.name === '2 Hours Play')!.id;
  const members = await ctx.db.select().from(member).where(and(eq(member.operatorId, hkt!.operatorId), ne(member.tierCode, 'tourist')));
  memberId = members[0]!.id;
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

/** A paid ticket sale for the member: `kids` children and `adults` adults on 2 Hours Play. */
async function paidSale(kids: number, adults: number, asCookie = cookie) {
  await takeStation(ctx.app, asCookie, stationId);
  const made = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie: asCookie },
    payload: { stationId, id: newId(), memberId, lines: [{ id: newId(), packageId: twoHoursId, kids, adults }] } });
  expect(made.statusCode, made.body).toBe(200);
  const id = made.json().sale.id as string;
  const closed = await ctx.app.inject({ method: 'POST', url: `/sales/${id}/finalise`, headers: { cookie: asCookie }, payload: { actionId: newId() } });
  expect(closed.statusCode, closed.body).toBe(200);
  return id;
}

async function bandsOf(saleId: string) {
  return ctx.db.select().from(band).where(eq(band.saleId, saleId)).orderBy(asc(band.createdAt), asc(band.id));
}

function link(sourceId: string, addedSaleId: string, actionId = newId()) {
  return ctx.app.inject({ method: 'POST', url: `/sales/${sourceId}/additions`, headers: { cookie },
    payload: { actionId, addedSaleId } });
}

function read(saleId: string) {
  return ctx.app.inject({ method: 'GET', url: `/sales/${saleId}/additions`, headers: { cookie } });
}

describe('Edit order: Add to this order', () => {
  it('links an added sale to the original and reads the link both ways', async () => {
    const sourceId = await paidSale(1, 1);
    const sourceBefore = await bandsOf(sourceId);
    const [sourceRow] = await ctx.db.select().from(sale).where(eq(sale.id, sourceId));

    // The added sale: one more child and adult (a child alone is refused by the ordinary sale rule), for the same member, written and paid the ordinary way.
    const addedId = await paidSale(1, 1);
    const actionId = newId();
    const linked = await link(sourceId, addedId, actionId);
    expect(linked.statusCode, linked.body).toBe(200);
    expect(linked.json()).toMatchObject({ replay: false, addition: { sourceSaleId: sourceId, addedSaleId: addedId } });

    // Replays answer the same row; the same sale cannot join another order.
    const again = await link(sourceId, addedId, actionId);
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json().replay).toBe(true);
    const otherSource = await paidSale(1, 1);
    const elsewhere = await link(otherSource, addedId);
    expect(elsewhere.statusCode).toBe(409);
    expect(elsewhere.json().error.code).toBe('SALE_ADDITION_ALREADY_LINKED');
    expect(await ctx.db.select().from(saleAddition).where(eq(saleAddition.addedSaleId, addedId))).toHaveLength(1);

    // The original lists what was added to it.
    const fromSource = await read(sourceId);
    expect(fromSource.statusCode, fromSource.body).toBe(200);
    expect(fromSource.json().addedTo).toBeNull();
    expect(fromSource.json().added).toEqual([expect.objectContaining({ saleId: addedId, status: 'finalised',
      items: expect.arrayContaining([expect.objectContaining({ quantity: 1 })]) })]);
    expect(fromSource.json().added[0].totalSatang).toBeGreaterThan(0);

    // The added sale names the order it belongs to.
    const fromAdded = await read(addedId);
    expect(fromAdded.statusCode, fromAdded.body).toBe(200);
    expect(fromAdded.json().addedTo).toMatchObject({ saleId: sourceId, receiptNumber: sourceRow!.receiptNumber });
    expect(fromAdded.json().added).toEqual([]);

    // The added sale carries the original's customer and rate.
    const [addedRow] = await ctx.db.select().from(sale).where(eq(sale.id, addedId));
    expect(addedRow!.memberId).toBe(sourceRow!.memberId);
    expect(addedRow!.customerTier).toBe(sourceRow!.customerTier);

    // Bands only for the people added; the original's bands are untouched.
    const addedBands = await bandsOf(addedId);
    expect(addedBands.map((b) => b.kind).sort()).toEqual(['adult', 'kid']);
    const sourceAfter = await bandsOf(sourceId);
    expect(sourceAfter.map((b) => [b.id, b.status, b.code])).toEqual(sourceBefore.map((b) => [b.id, b.status, b.code]));

    // An audit row for the link.
    const audits = await ctx.db.select().from(auditLog)
      .where(and(eq(auditLog.action, 'sale.addition.link'), eq(auditLog.entityType, 'sale_addition')));
    expect(audits.some((row) => (row.after as { addedSaleId?: string } | null)?.addedSaleId === addedId)).toBe(true);
  });

  it('refuses an unpaid original, the sale itself, and a sale that was itself added', async () => {
    await takeStation(ctx.app, cookie, stationId);
    const open = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie },
      payload: { stationId, id: newId(), lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }] } });
    expect(open.statusCode, open.body).toBe(200);
    const openId = open.json().sale.id as string;
    const paid = await paidSale(1, 1);
    const unpaid = await link(openId, paid);
    expect(unpaid.statusCode).toBe(409);
    expect(unpaid.json().error.code).toBe('SALE_ADDITION_SOURCE_NOT_PAID');

    const self = await link(paid, paid);
    expect(self.statusCode).toBe(409);
    expect(self.json().error.code).toBe('SALE_ADDITION_SAME_SALE');

    const child = await paidSale(1, 1);
    expect((await link(paid, child)).statusCode).toBe(200);
    const grandchild = await paidSale(1, 1);
    const chained = await link(child, grandchild);
    expect(chained.statusCode).toBe(409);
    expect(chained.json().error.code).toBe('SALE_ADDITION_SOURCE_IS_ADDED');

    // An added cart still at the tender is not listed on the original yet.
    const pending = await link(paid, openId);
    expect(pending.statusCode, pending.body).toBe(200);
    expect((await read(paid)).json().added.map((row: { saleId: string }) => row.saleId)).toEqual([child]);
  });
});

describe('Edit order: Replace an item', () => {
  it('refunds the chosen ticket by the existing rules, then the replacement leaves the rest of the order untouched', async () => {
    // Two ticket lines on one order: the second is replaced.
    await leaveTestStation(ctx.app, cookie);
    await takeStation(ctx.app, admin, stationId);
    const made = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie: admin },
      payload: { stationId, id: newId(), memberId, lines: [
        { id: newId(), packageId: twoHoursId, kids: 1, adults: 1 },
        { id: newId(), packageId: twoHoursId, kids: 1, adults: 1 },
      ] } });
    expect(made.statusCode, made.body).toBe(200);
    const sourceId = made.json().sale.id as string;
    expect((await ctx.app.inject({ method: 'POST', url: `/sales/${sourceId}/finalise`, headers: { cookie: admin }, payload: { actionId: newId() } })).statusCode).toBe(200);
    const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, sourceId)).orderBy(asc(saleLine.lineNo));
    const cartLines = [...new Set(lines.map((l) => l.cartLineId))];
    const replaced = lines.filter((l) => l.cartLineId === cartLines[1]);
    const kept = lines.filter((l) => l.cartLineId === cartLines[0]);
    const bandsBefore = await bandsOf(sourceId);

    // The existing item refund, unchanged (it needs pos:refund:approve; the admin holds it).
    const refund = await ctx.app.inject({ method: 'POST', url: `/sales/${sourceId}/refunds`, headers: { cookie: admin },
      payload: { mode: 'items', lineIds: replaced.map((l) => l.id), reason: 'Wrong item', actionId: newId() } });
    expect(refund.statusCode, refund.body).toBe(200);

    // The replacement: an ordinary sale added to the order.
    await leaveTestStation(ctx.app, admin);
    await takeStation(ctx.app, cookie, stationId);
    const replacementId = await paidSale(1, 1);
    expect((await link(sourceId, replacementId)).statusCode).toBe(200);

    // The original's other lines and their bands are as they were; SCRUM-1206:
    // the replaced ticket's bands are switched off with its refund.
    const linesAfter = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, sourceId)).orderBy(asc(saleLine.lineNo));
    expect(linesAfter.filter((l) => l.cartLineId === cartLines[0])).toEqual(kept);
    const bandsAfter = await bandsOf(sourceId);
    const replacedIds = new Set(replaced.map((l) => l.id));
    expect(bandsAfter.map((b) => [b.id, b.status, b.code])).toEqual(
      bandsBefore.map((b) => [b.id, b.saleLineId && replacedIds.has(b.saleLineId) ? 'revoked' : b.status, b.code]),
    );
    expect(bandsAfter.some((b) => b.status === 'active')).toBe(true);
    expect(bandsAfter.some((b) => b.status === 'revoked')).toBe(true);
    // The replacement has its own bands only.
    expect((await bandsOf(replacementId)).map((b) => b.kind).sort()).toEqual(['adult', 'kid']);
    expect((await read(sourceId)).json().added).toEqual([expect.objectContaining({ saleId: replacementId })]);
  });
});
