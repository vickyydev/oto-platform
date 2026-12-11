import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, branch, product, refund, sale, saleLine, station, stockItem, stockMovement, ticketPackage } from '@oto/db';
import { newId } from '@oto/shared';
import { salePrintSnapshotOf } from '../src/services/sale-printing';
import { ADMIN, RECEPTION, createTestContext, signInAs, takeStation, teardownAll, type TestContext } from './helpers';

let ctx: TestContext;
let cookie: string;
let stationId: string;
let packageId: string;
let freeProduct: string;
let socksConfig: { addOnId: string; unitSatang: number; label: string };

beforeAll(async () => {
  ctx = await createTestContext();
  cookie = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [park] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  const terminals = await ctx.db.select().from(station).where(and(eq(station.branchId, park!.id), eq(station.kind, 'till')));
  stationId = (terminals.find(s => s.codePrefix === 'T1') ?? terminals[0])!.id;
  const [pkg] = await ctx.db.select().from(ticketPackage).where(and(eq(ticketPackage.branchId, park!.id), eq(ticketPackage.name, '1 Hour Play')));
  packageId = pkg!.id;
  const [socks] = await ctx.db.select().from(product).where(and(eq(product.branchId, park!.id), eq(product.code, 'AO-SOCKS')));
  socksConfig = { addOnId: socks!.id, unitSatang: socks!.priceSatang, label: socks!.name };
  const [shelf] = await ctx.db.select().from(stockItem).where(eq(stockItem.productId, socks!.id));
  const made = await ctx.app.inject({ method: 'POST', url: `/branches/${park!.id}/menu/products`, headers: { cookie: admin },
    payload: { kind: 'addon', name: 'Free Socks', code: 'TEST-FREE-SOCKS', priceSatang: 0, categoryId: socks!.categoryId, stockShareItemId: shelf!.id } });
  expect(made.statusCode).toBe(200);
  freeProduct = made.json().id;
  await takeStation(ctx.app, cookie, stationId);
}, 240_000);

afterAll(async () => { await ctx?.close(); await teardownAll(); });

async function ring() {
  const id = newId();
  const created = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie },
    payload: { id, stationId, socks: socksConfig, lines: [{ id: newId(), packageId, kids: 2, adults: 2, socks: 2, addOns: [{ id: freeProduct, quantity: 2 }] }] } });
  expect(created.statusCode, created.body).toBe(200);
  const closed = await ctx.app.inject({ method: 'POST', url: `/sales/${id}/finalise`, headers: { cookie }, payload: { actionId: newId() } });
  expect(closed.statusCode, closed.body).toBe(200);
  const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, id));
  return { id, free: lines.find(l => l.productId === freeProduct)!, paid: lines.find(l => l.kind === 'socks')!,
    kids: lines.find(l => l.kind === 'kids')!, adults: lines.find(l => l.kind.startsWith('adults'))! };
}

function remove(id: string, line: string, returnToStock: boolean, session = cookie) {
  return ctx.app.inject({ method: 'POST', url: `/sales/${id}/lines/${line}/remove-free-socks`,
    headers: { cookie: session }, payload: { returnToStock } });
}

async function detail(id: string) {
  const result = await ctx.app.inject({ method: 'GET', url: `/sales/${id}`, headers: { cookie } });
  expect(result.statusCode).toBe(200);
  return result.json();
}

describe('complimentary socks on a paid order', () => {
  it('removes only the selected add-on in History and reprints, with no money or stock change', async () => {
    const { id, free, paid, kids, adults } = await ring();
    const before = await detail(id);
    expect(before.lines).toEqual(expect.arrayContaining([expect.objectContaining({ id: free.id, removableFreeSocks: true, quantity: 2 })]));
    const sold = await ctx.db.select().from(stockMovement).where(eq(stockMovement.saleId, id));
    expect(sold.filter(m => m.saleLineId === free.id).reduce((n, m) => n + m.quantity, 0)).toBe(-2);
    for (const wrong of [paid.id, kids.id, adults.id]) expect((await remove(id, wrong, false)).statusCode).toBe(409);
    expect((await remove(id, free.id, false, '')).statusCode).toBe(401);
    expect((await remove(newId(), free.id, false)).statusCode).toBe(404);
    const done = await remove(id, free.id, false);
    expect(done.statusCode, done.body).toBe(200);
    expect(done.json()).toMatchObject({ quantityRemoved: 2, stockUnitsRestored: 0, replay: false });
    expect((await remove(id, free.id, false)).json().replay).toBe(true);
    expect((await remove(id, free.id, true)).statusCode).toBe(409);
    const after = await detail(id);
    expect(after.lines).toEqual(before.lines.filter((line: { id: string }) => line.id !== free.id));
    expect(after.sale).toEqual(before.sale);
    expect(after.attempts).toEqual(before.attempts);
    const [original] = await ctx.db.select().from(sale).where(eq(sale.id, id));
    const snapshot = await salePrintSnapshotOf(ctx.db, original!);
    expect(snapshot.lines.map(line => line.label)).not.toContain('Free Socks');
    expect(snapshot.lines.map(line => line.label)).toContain(paid.label);
    expect(await ctx.db.select().from(saleLine).where(eq(saleLine.id, free.id))).toEqual([free]);
    expect(await ctx.db.select().from(stockMovement).where(eq(stockMovement.saleId, id))).toEqual(sold);
    expect(await ctx.db.select().from(band).where(eq(band.saleId, id))).toHaveLength(4);
    expect(await ctx.db.select().from(refund).where(eq(refund.saleId, id))).toHaveLength(0);
    expect(await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, free.id), eq(auditLog.action, 'sale.free_socks.remove')))).toHaveLength(1);
  });

  it('returns only the confirmed free pairs to their original shelf, once across concurrent requests', async () => {
    const { id, free, paid } = await ring();
    const results = await Promise.all([remove(id, free.id, true), remove(id, free.id, true)]);
    expect(results.map(r => r.statusCode)).toEqual([200, 200]);
    expect(results.map(r => r.json().replay).sort()).toEqual([false, true]);
    for (const r of results) expect(r.json().stockUnitsRestored).toBe(2);
    const rows = await ctx.db.select().from(stockMovement).where(eq(stockMovement.saleId, id));
    const issued = rows.find(m => m.saleLineId === free.id && m.kind === 'sale')!;
    expect(rows.filter(m => m.kind === 'adjust')).toEqual([expect.objectContaining({
      stockItemId: issued.stockItemId, stockLocationId: issued.stockLocationId, saleLineId: free.id, quantity: 2 })]);
    expect(rows.filter(m => m.saleLineId === paid.id).reduce((n, row) => n + row.quantity, 0)).toBe(-2);
  });
});
