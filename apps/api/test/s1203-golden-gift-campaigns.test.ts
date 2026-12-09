import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, branch, product, sale, station, visit, voucher } from '@oto/db';
import { syncGoldenTicket } from '@oto/db/seed';
import { GOLDEN_TICKET_DEFINITION_CODE, newId } from '@oto/shared';
import { ADMIN, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1203 — THE GOLDEN TICKET GIFT SALE UNDER CAMPAIGNS, through the real
 * routes.
 *
 *   - The till's menu read names the voucher type each item's sale mints
 *     (`soldVoucherCode`), so the Campaigns door finds the gift by that link.
 *   - "Sold from Campaigns" (`campaignOnly`) is set by an administrator on the
 *     item, audited, and refused to reception; the till's read still carries
 *     the item (the door sells it), only the Shop's grid leaves it out.
 *   - A sale of a flagged item is still the Shop's sale: accepted, priced, the
 *     voucher minted, no wristband and no visit.
 *
 * Every name here is invented test data ("ZZ TEST").
 */

let ctx: TestContext;
let till: string;
let admin: string;
let operatorId: string;
let hktId: string;
let t1: typeof station.$inferSelect;
let giftId: string;
let plainId: string;

const b = (baht: number): number => Math.round(baht * 100);

type MenuProduct = { id: string; kind: string; campaignOnly: boolean; soldVoucherCode: string | null; priceSatang: number };

const tillMenu = async (): Promise<MenuProduct[]> => {
  const res = await ctx.app.inject({ method: 'GET', url: `/branches/${hktId}/menu`, headers: { cookie: till } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { products: MenuProduct[] }).products;
};
const flag = (cookie: string, productId: string, campaignOnly: boolean) =>
  ctx.app.inject({
    method: 'PATCH',
    url: `/branches/${hktId}/menu/products/${productId}`,
    headers: { cookie, 'idempotency-key': newId() },
    payload: { campaignOnly },
  });

beforeAll(async () => {
  ctx = await createTestContext();
  const branches = await ctx.db.select().from(branch);
  const hkt = branches.find((row) => row.code === 'hkt-central')!;
  hktId = hkt.id;
  operatorId = hkt.operatorId;
  const stations = await ctx.db.select().from(station).where(eq(station.operatorId, operatorId));
  t1 = stations.find((s) => s.branchId === hktId && s.codePrefix === 'T1')!;
  const [plush] = await ctx.db
    .select()
    .from(product)
    .where(and(eq(product.operatorId, operatorId), eq(product.code, 'MR-PLUSH'), eq(product.branchId, hktId)));
  plainId = plush!.id;
  // The park's Golden Ticket shop item under its real code, named otherwise:
  // the door finds it by the voucher its sale mints, never by its name.
  giftId = newId();
  await ctx.db.insert(product).values({
    id: giftId,
    operatorId,
    branchId: hktId,
    categoryId: plush!.categoryId,
    kind: 'merch',
    code: 'CF-TK-GOLDEN',
    name: 'ZZ TEST Gift Voucher',
    priceSatang: b(1500),
  });
  await syncGoldenTicket(ctx.db);

  till = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const picked = await ctx.app.inject({ method: 'PUT', url: '/me/session/station', headers: { cookie: till }, payload: { stationId: t1.id } });
  expect(picked.statusCode, picked.body).toBe(200);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

describe('the till’s menu read names the voucher an item’s sale mints', () => {
  it('the Golden Ticket item answers golden-ticket; an ordinary shop item answers null; neither is sold from Campaigns yet', async () => {
    const products = await tillMenu();
    expect(products.find((p) => p.id === giftId)).toMatchObject({
      kind: 'merch',
      soldVoucherCode: GOLDEN_TICKET_DEFINITION_CODE,
      campaignOnly: false,
      priceSatang: b(1500),
    });
    expect(products.find((p) => p.id === plainId)).toMatchObject({ soldVoucherCode: null, campaignOnly: false });
  });
});

describe('"Sold from Campaigns"', () => {
  it('an administrator sets it, audited; the till’s read still carries the item; reception cannot set it', async () => {
    const res = await flag(admin, giftId, true);
    expect(res.statusCode, res.body).toBe(200);
    const [row] = await ctx.db.select().from(product).where(eq(product.id, giftId));
    expect(row!.campaignOnly).toBe(true);
    const trail = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, giftId), eq(auditLog.action, 'menu_item.update')));
    expect(trail.at(-1)!.before).toMatchObject({ campaignOnly: false });
    expect(trail.at(-1)!.after).toMatchObject({ campaignOnly: true });

    expect((await tillMenu()).find((p) => p.id === giftId)).toMatchObject({
      campaignOnly: true,
      soldVoucherCode: GOLDEN_TICKET_DEFINITION_CODE,
    });
    expect((await flag(till, giftId, false)).statusCode).toBe(403);
    // A body without the flag leaves it as it is.
    const rename = await ctx.app.inject({
      method: 'PATCH',
      url: `/branches/${hktId}/menu/products/${giftId}`,
      headers: { cookie: admin, 'idempotency-key': newId() },
      payload: { sortOrder: 3 },
    });
    expect(rename.statusCode, rename.body).toBe(200);
    expect((await ctx.db.select().from(product).where(eq(product.id, giftId)))[0]!.campaignOnly).toBe(true);
  });

  it('a sale of a flagged item is still the Shop’s sale: accepted, a voucher per unit, no wristband, no visit', async () => {
    const visitsBefore = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(visit).where(eq(visit.branchId, hktId));
    const saleId = newId();
    const rung = await ctx.app.inject({
      method: 'POST',
      url: '/sales',
      headers: { cookie: till },
      payload: { id: saleId, stationId: t1.id, channel: 'shop', items: [{ id: newId(), productId: giftId, quantity: 2 }] },
    });
    expect(rung.statusCode, rung.body).toBe(200);
    const [rungRow] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(rungRow).toMatchObject({ grossSatang: b(3000), salesChannel: 'shop' });
    const closed = await ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: till } });
    expect(closed.statusCode, closed.body).toBe(200);
    const issued = closed.json().issuedVouchers as Array<{ definitionCode: string; productId: string | null }>;
    expect(issued).toHaveLength(2);
    expect(issued.every((v) => v.definitionCode === GOLDEN_TICKET_DEFINITION_CODE && v.productId === giftId)).toBe(true);
    expect(await ctx.db.select().from(voucher).where(eq(voucher.issuedSaleId, saleId))).toHaveLength(2);
    expect(await ctx.db.select().from(band).where(eq(band.saleId, saleId))).toEqual([]);
    const visitsAfter = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(visit).where(eq(visit.branchId, hktId));
    expect(visitsAfter[0]!.n).toBe(visitsBefore[0]!.n);
  });

  it('turned off again, the item reads as an ordinary shop item', async () => {
    expect((await flag(admin, giftId, false)).statusCode).toBe(200);
    expect((await tillMenu()).find((p) => p.id === giftId)).toMatchObject({ campaignOnly: false });
  });
});
