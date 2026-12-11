import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, branch, product, refund, sale, saleLine, station, visit, voucher, voucherRedemption } from '@oto/db';
import { syncGoldenTicket } from '@oto/db/seed';
import { GOLDEN_TICKET_DEFINITION_CODE, newId, saleReceiptDocument, type TicketCampaign } from '@oto/shared';
import { BRANCH_MANAGER, CENTRAL_BRANCH_CODE, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';
import { salePrintSnapshotOf } from '../src/services/sale-printing';
import { GOLDEN_SOLD_NOW_REFUND_WHOLE, GOLDEN_SOLD_NOW_WITHOUT_TICKET } from '../src/services/golden-sold-now';

/**
 * SCRUM-1203 — SELL AND ENTER NOW: the Golden Ticket bought and used on one
 * sale, through the real routes.
 *
 *   - One sale, one payment: the Golden Ticket gift item at its own price and
 *     the Golden Ticket Entry at ฿0, with its free socks and its bands.
 *   - The code the item mints is used up by that same sale: nothing
 *     redeemable is left, and no code prints on the receipt.
 *   - Without the gift item on the cart, an entry marked sold-now is refused
 *     and nothing is saved; on a regular ticket the mark is refused.
 *   - Selling for later is unchanged: the code minted and left to use.
 *
 * Every name here is invented test data ("ZZ TEST").
 */

let ctx: TestContext;
let till: string;
let operatorId: string;
let branchId: string;
let stationId: string;
let giftId: string;
let socksId: string;
type Offered = { id: string; name: string; hours: number; durationLabel: string; campaign: TicketCampaign | null };
let offered: Offered[] = [];
const execFileAsync = promisify(execFile);

const GIFT_SATANG = 150_000;

const pkg = (name: string): Offered => {
  const found = offered.find((p) => p.name === name);
  if (!found) throw new Error(`the till's catalogue does not offer ${name}`);
  return found;
};
/** One ticket line as the till's `buildCartPayload` writes it. */
const tillLine = (p: Offered, kids: number, adults: number, extra: Record<string, unknown> = {}) => ({
  id: newId(), packageId: p.id, packageName: p.name, tier: 'tourist', kids, adults, socks: 0, addOns: [],
  serviceFee: null, foodProvision: null, promoItem: null, lineTotalSatang: 0,
  stayHours: p.hours, stayDurationLabel: p.durationLabel, ...extra,
});
const giftItem = (quantity = 1) => ({ id: newId(), productId: giftId, quantity, modifiers: [], lineTotalSatang: GIFT_SATANG * quantity });
const tillCart = (lines: Record<string, unknown>[], items: Record<string, unknown>[]) => ({
  branchId, stationId, channel: 'till', tier: 'tourist', lines, items, promos: [], manualDiscounts: [],
  socks: { addOnId: socksId, unitSatang: 5000, label: 'Regular Socks' },
});
const tillQuote = (lines: Record<string, unknown>[], items: Record<string, unknown>[]) =>
  ctx.app.inject({ method: 'POST', url: '/sales/quote', headers: { cookie: till }, payload: tillCart(lines, items) });
const tillCommit = (saleId: string, lines: Record<string, unknown>[], items: Record<string, unknown>[]) => {
  const actionId = `pay-${saleId}`;
  return ctx.app.inject({
    method: 'POST',
    url: '/sales',
    headers: { cookie: till, 'idempotency-key': `sale:${saleId}`, 'x-oto-action-id': actionId },
    payload: { id: saleId, actionId, occurredAt: new Date().toISOString(), finalise: false, cart: tillCart(lines, items) },
  });
};
const tillCash = (saleId: string, amountSatang: number) => {
  const actionId = `cash-${saleId}`;
  return ctx.app.inject({
    method: 'POST',
    url: `/sales/${saleId}/finalise`,
    headers: { cookie: till, 'idempotency-key': `sale:${saleId}:finalise:${actionId}`, 'x-oto-action-id': actionId },
    payload: { actionId, tender: { method: 'cash', kind: 'cash', amountSatang, tenderedSatang: amountSatang, changeSatang: 0 } },
  });
};
const visitCount = async () => (await ctx.db.select().from(visit).where(eq(visit.branchId, branchId))).length;

beforeAll(async () => {
  ctx = await createTestContext();
  till = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, CENTRAL_BRANCH_CODE)).limit(1);
  branchId = hkt!.id;
  operatorId = hkt!.operatorId;
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T1'))).limit(1);
  stationId = t1!.id;
  const picked = await ctx.app.inject({ method: 'PUT', url: '/me/session/station', headers: { cookie: till }, payload: { stationId } });
  expect(picked.statusCode, picked.body).toBe(200);

  // The park's Golden Ticket shop item under its real code, named otherwise.
  const [plush] = await ctx.db
    .select()
    .from(product)
    .where(and(eq(product.operatorId, operatorId), eq(product.code, 'MR-PLUSH'), eq(product.branchId, branchId)));
  giftId = newId();
  await ctx.db.insert(product).values({
    id: giftId, operatorId, branchId, categoryId: plush!.categoryId, kind: 'merch',
    code: 'CF-TK-GOLDEN', name: 'ZZ TEST Golden Gift', priceSatang: GIFT_SATANG,
  });
  await syncGoldenTicket(ctx.db);
  const [socks] = await ctx.db.select().from(product).where(eq(product.code, 'AO-SOCKS')).limit(1);
  socksId = socks!.id;

  // The campaigns as the set-up job lays them: the two Golden Ticket entries at ฿0.
  const url = (ctx.db as unknown as { $client: { options: { connectionString: string } } }).$client.options.connectionString;
  const script = fileURLToPath(new URL('../../../tools/data/campaign-tickets-setup.mjs', import.meta.url));
  const { stdout } = await execFileAsync(process.execPath, [script, '--branch', CENTRAL_BRANCH_CODE, '--apply'], {
    env: { ...process.env, DATABASE_URL: url },
  });
  expect(stdout).toContain('APPLIED');
  const read = await ctx.app.inject({ method: 'GET', url: `/branches/${branchId}/ticket-packages?includeSupervision=1`, headers: { cookie: till } });
  expect(read.statusCode, read.body).toBe(200);
  offered = read.json().packages as Offered[];
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

describe('SCRUM-1203 — sell and enter now', () => {
  it('Child + Adult: the gift item paid once, the entry and its socks at ฿0, two bands, a visit, and no code left to use or print', async () => {
    const adult = pkg('Golden Ticket Child + Adult');
    const line = tillLine(adult, 1, 1, { goldenSoldNow: true, socks: 1 });
    const quoted = await tillQuote([line], [giftItem()]);
    expect(quoted.statusCode, quoted.body).toBe(200);
    expect(Number(quoted.json().totals.grossSatang)).toBe(GIFT_SATANG);

    const visitsBefore = await visitCount();
    const saleId = newId();
    const rung = await tillCommit(saleId, [line], [giftItem()]);
    expect(rung.statusCode, rung.body).toBe(200);
    const paid = await tillCash(saleId, GIFT_SATANG);
    expect(paid.statusCode, paid.body).toBe(200);

    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row).toMatchObject({ status: 'finalised', grossSatang: GIFT_SATANG });
    const rows = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
    // The money is the gift item's line; the entry and its socks are ฿0.
    const giftRow = rows.find((l) => l.productId === giftId)!;
    expect(Number(giftRow.grossSatang)).toBe(GIFT_SATANG);
    for (const l of rows.filter((r) => r.productId !== giftId)) expect(Number(l.grossSatang), l.kind).toBe(0);
    expect(rows.find((l) => l.kind === 'socks')).toBeDefined();
    expect(rows.find((l) => l.kind === 'kids')!.payload).toMatchObject({ campaign: { goldenOption: 'child_adult', goldenSoldNow: true } });
    // The entry is the bands, as on any walk-in Golden Ticket Entry (no member, so no visit row).
    expect((await ctx.db.select().from(band).where(eq(band.saleId, saleId))).map((b) => b.kind).sort()).toEqual(['adult', 'kid']);
    expect(await visitCount()).toBe(visitsBefore);

    // The one code minted is used up by this same sale: nothing left to admit anyone.
    const minted = await ctx.db.select().from(voucher).where(eq(voucher.issuedSaleId, saleId));
    expect(minted).toHaveLength(1);
    expect(minted[0]).toMatchObject({ status: 'redeemed', saleId, redeemedBranchId: branchId, redeemedStationId: stationId });
    const used = await ctx.db.select().from(voucherRedemption).where(eq(voucherRedemption.voucherId, minted[0]!.id));
    expect(used.map((u) => u.kind)).toEqual(['consumed']);
    const trail = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, minted[0]!.id), eq(auditLog.action, 'voucher.redeem')));
    expect(trail).toHaveLength(1);
    expect(JSON.stringify(trail[0]!.after)).not.toContain(minted[0]!.code);

    // A second use of that code is refused as a used voucher.
    const looked = await ctx.app.inject({ method: 'GET', url: `/vouchers/lookup?code=${encodeURIComponent(minted[0]!.code)}`, headers: { cookie: till } });
    expect(looked.statusCode, looked.body).toBe(409);
    expect(looked.json().error.code).toBe('ALREADY_REDEEMED');

    // The receipt: the Golden Ticket at its price, no code under it.
    const receipt = saleReceiptDocument(await salePrintSnapshotOf(ctx.db, row!));
    expect(JSON.stringify(receipt)).not.toContain(minted[0]!.code);
    expect(receipt.lines.find((l) => l.name === 'ZZ TEST Golden Gift')).toBeDefined();
  });

  it('as the till rings it: the Golden Ticket an add-on of the entry line, charged once, its code used up and not printed', async () => {
    const adult = pkg('Golden Ticket Child + Adult');
    const line = tillLine(adult, 1, 1, {
      goldenSoldNow: true, socks: 1, lineTotalSatang: GIFT_SATANG,
      addOns: [{ id: giftId, name: 'ZZ TEST Golden Gift', unitSatang: GIFT_SATANG, quantity: 1 }],
    });
    const quoted = await tillQuote([line], []);
    expect(quoted.statusCode, quoted.body).toBe(200);
    expect(Number(quoted.json().totals.grossSatang)).toBe(GIFT_SATANG);
    const saleId = newId();
    const rung = await tillCommit(saleId, [line], []);
    expect(rung.statusCode, rung.body).toBe(200);
    const paid = await tillCash(saleId, GIFT_SATANG);
    expect(paid.statusCode, paid.body).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row).toMatchObject({ status: 'finalised', grossSatang: GIFT_SATANG });
    const rows = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
    const giftRow = rows.find((l) => l.productId === giftId)!;
    expect(Number(giftRow.grossSatang)).toBe(GIFT_SATANG);
    expect((await ctx.db.select().from(band).where(eq(band.saleId, saleId))).map((b) => b.kind).sort()).toEqual(['adult', 'kid']);
    const minted = await ctx.db.select().from(voucher).where(eq(voucher.issuedSaleId, saleId));
    expect(minted).toHaveLength(1);
    expect(minted[0]).toMatchObject({ status: 'redeemed', saleId });
    const receipt = saleReceiptDocument(await salePrintSnapshotOf(ctx.db, row!));
    expect(JSON.stringify(receipt)).not.toContain(minted[0]!.code);
    // Without the Golden Ticket add-on, the same line is refused.
    const bare = tillLine(adult, 1, 1, { goldenSoldNow: true });
    const refused = await tillQuote([bare], []);
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.json().error.code).toBe(GOLDEN_SOLD_NOW_WITHOUT_TICKET);
  });

  it('Child left with us on the Nanny: the gift item\'s price only; the Nanny at ฿0', async () => {
    const drop = pkg('Golden Ticket Child + Drop-Off');
    const quoted = await tillQuote(
      [tillLine(drop, 1, 0, { goldenSoldNow: true, doorChoice: { service: 'nanny' } })],
      [giftItem()],
    );
    expect(quoted.statusCode, quoted.body).toBe(200);
    expect(Number(quoted.json().totals.grossSatang)).toBe(GIFT_SATANG);
  });

  it('without the Golden Ticket on the cart it is refused, in plain words, and nothing is saved', async () => {
    const adult = pkg('Golden Ticket Child + Adult');
    const saleId = newId();
    const refused = await tillCommit(saleId, [tillLine(adult, 1, 1, { goldenSoldNow: true })], []);
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.json().error.code).toBe(GOLDEN_SOLD_NOW_WITHOUT_TICKET);
    expect(refused.json().error.message).toContain('Nothing was saved');
    expect(await ctx.db.select().from(sale).where(eq(sale.id, saleId))).toHaveLength(0);
    // Two entries on one Golden Ticket: refused too.
    const two = await tillQuote(
      [tillLine(adult, 1, 1, { goldenSoldNow: true }), tillLine(adult, 1, 1, { goldenSoldNow: true })],
      [giftItem()],
    );
    expect(two.statusCode, two.body).toBe(409);
  });

  it('the mark on a regular ticket is refused', async () => {
    const regular = pkg('2 Hours Play');
    const res = await tillQuote([tillLine(regular, 1, 1, { goldenSoldNow: true })], [giftItem()]);
    expect(res.statusCode, res.body).toBe(400);
  });

  describe('a refund of a sell-and-enter-now sale', () => {
    let manager: string;
    const refundOf = (saleId: string, payload: Record<string, unknown>) =>
      ctx.app.inject({
        method: 'POST',
        url: `/sales/${saleId}/refunds`,
        headers: { cookie: manager, 'idempotency-key': newId() },
        payload: { actionId: newId(), reason: 'ZZ TEST Pressed the wrong choice', ...payload },
      });
    const sellAndEnter = async () => {
      const line = tillLine(pkg('Golden Ticket Child + Adult'), 1, 1, {
        goldenSoldNow: true, socks: 1, lineTotalSatang: GIFT_SATANG,
        addOns: [{ id: giftId, name: 'ZZ TEST Golden Gift', unitSatang: GIFT_SATANG, quantity: 1 }],
      });
      const saleId = newId();
      expect((await tillCommit(saleId, [line], [])).statusCode).toBe(200);
      const paid = await tillCash(saleId, GIFT_SATANG);
      expect(paid.statusCode, paid.body).toBe(200);
      const [v] = await ctx.db.select().from(voucher).where(eq(voucher.issuedSaleId, saleId));
      expect(v).toMatchObject({ status: 'redeemed', saleId });
      return { saleId, v: v! };
    };

    beforeAll(async () => {
      manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
      const [desk] = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T2')));
      const picked = await ctx.app.inject({ method: 'PUT', url: '/me/session/station', headers: { cookie: manager }, payload: { stationId: desk!.id } });
      expect(picked.statusCode, picked.body).toBe(200);
    });

    it('the whole sale: the money back once, the bands off, the code void (never unused again)', async () => {
      const { saleId, v } = await sellAndEnter();
      const res = await refundOf(saleId, { mode: 'whole' });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().refundStatus).toBe('refunded');
      const refunds = await ctx.db.select().from(refund).where(eq(refund.saleId, saleId));
      expect(refunds).toHaveLength(1);
      expect(refunds[0]!.amountSatang).toBe(GIFT_SATANG);
      expect((await ctx.db.select().from(sale).where(eq(sale.id, saleId)))[0]).toMatchObject({ status: 'refunded', refundedSatang: GIFT_SATANG });
      const bands = await ctx.db.select().from(band).where(eq(band.saleId, saleId));
      expect(bands).toHaveLength(2);
      for (const b of bands) expect(b.status).toBe('revoked');
      expect((await ctx.db.select().from(voucher).where(eq(voucher.id, v.id)))[0]).toMatchObject({ status: 'void' });
      const looked = await ctx.app.inject({ method: 'GET', url: `/vouchers/lookup?code=${encodeURIComponent(v.code)}`, headers: { cookie: till } });
      expect(looked.statusCode, looked.body).toBe(409);
      const trail = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, v.id), eq(auditLog.action, 'voucher.void')));
      expect(trail).toHaveLength(1);
      expect(trail[0]!.after).toMatchObject({ status: 'void', usedOnThisSale: true });
      expect(JSON.stringify(trail[0]!.after)).not.toContain(v.code);
      // Pressed twice: nothing more goes back.
      const again = await refundOf(saleId, { mode: 'whole' });
      expect(again.statusCode, again.body).toBe(409);
      expect(await ctx.db.select().from(refund).where(eq(refund.saleId, saleId))).toHaveLength(1);
    });

    it('only the Golden Ticket line, or only the entry line: refused in plain words, nothing written', async () => {
      const { saleId, v } = await sellAndEnter();
      const rows = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
      const giftRow = rows.find((l) => l.productId === giftId)!;
      const entryRow = rows.find((l) => l.kind === 'kids')!;
      for (const lineIds of [[giftRow.id], [entryRow.id]]) {
        const res = await refundOf(saleId, { mode: 'items', lineIds });
        expect(res.statusCode, res.body).toBe(409);
        expect(res.json().error.code).toBe(GOLDEN_SOLD_NOW_REFUND_WHOLE);
        expect(res.json().error.message).toContain('Refund the whole sale');
      }
      expect(await ctx.db.select().from(refund).where(eq(refund.saleId, saleId))).toEqual([]);
      expect((await ctx.db.select().from(voucher).where(eq(voucher.id, v.id)))[0]).toMatchObject({ status: 'redeemed', saleId });
      for (const b of await ctx.db.select().from(band).where(eq(band.saleId, saleId))) expect(b.status).not.toBe('revoked');
    });

    it('a Golden Ticket sold for later and used on another sale still blocks the refund of the sale that sold it', async () => {
      const sold = newId();
      expect((await tillCommit(sold, [], [giftItem()])).statusCode).toBe(200);
      expect((await tillCash(sold, GIFT_SATANG)).statusCode).toBe(200);
      const [v] = await ctx.db.select().from(voucher).where(eq(voucher.issuedSaleId, sold));
      // Used elsewhere (golden-ticket.test.ts drives the real second sale): not on the sale that sold it.
      await ctx.db.update(voucher).set({ status: 'redeemed', redeemedAt: new Date() }).where(eq(voucher.id, v!.id));
      const res = await refundOf(sold, { mode: 'whole' });
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json().error.code).toBe('SOLD_VOUCHER_USED');
      expect(await ctx.db.select().from(refund).where(eq(refund.saleId, sold))).toEqual([]);
    });
  });

  it('sell for later is unchanged: the code minted and left to use, no visit, no band', async () => {
    const visitsBefore = await visitCount();
    const saleId = newId();
    const rung = await tillCommit(saleId, [], [giftItem()]);
    expect(rung.statusCode, rung.body).toBe(200);
    const paid = await tillCash(saleId, GIFT_SATANG);
    expect(paid.statusCode, paid.body).toBe(200);
    const minted = await ctx.db.select().from(voucher).where(eq(voucher.issuedSaleId, saleId));
    expect(minted).toHaveLength(1);
    expect(minted[0]).toMatchObject({ status: 'issued', saleId: null });
    expect(await ctx.db.select().from(band).where(eq(band.saleId, saleId))).toEqual([]);
    expect(await visitCount()).toBe(visitsBefore);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const receipt = saleReceiptDocument(await salePrintSnapshotOf(ctx.db, row!));
    expect(receipt.lines.find((l) => l.name === 'ZZ TEST Golden Gift')?.note).toBe(`Voucher code: ${minted[0]!.code}`);
    expect(paid.json().issuedVouchers).toEqual([
      expect.objectContaining({ definitionCode: GOLDEN_TICKET_DEFINITION_CODE, status: 'issued', usedOnIssuingSale: false }),
    ]);
  });
});
