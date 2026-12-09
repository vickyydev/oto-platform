import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { band, branch, product, sale, saleLine, station, voucher, voucherRedemption } from '@oto/db';
import { syncGoldenTicket } from '@oto/db/seed';
import { newId, saleReceiptDocument, type TicketCampaign } from '@oto/shared';
import { CENTRAL_BRANCH_CODE, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';
import { salePrintSnapshotOf } from '../src/services/sale-printing';

/**
 * SCRUM-1203 — REDEEM A GOLDEN TICKET ON ITS CODE (Campaigns, Golden Ticket,
 * Redeem, "The ticket has a code"), through the real routes.
 *
 *   - The till holds the ticket's code for the sale (as any voucher is held)
 *     and rings up the Golden Ticket Entry marked `voucherGift`: no collected
 *     tick is asked for, ฿0 to pay, the bands minted.
 *   - The code is used up by that sale, once, in the close's transaction; the
 *     same code again is refused.
 *   - The entry marked so without the code on the sale is refused, nothing saved.
 *
 * Every name here is invented test data ("ZZ TEST").
 */

let ctx: TestContext;
let till: string;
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
const tillLine = (p: Offered, kids: number, adults: number, extra: Record<string, unknown> = {}) => ({
  id: newId(), packageId: p.id, packageName: p.name, tier: 'tourist', kids, adults, socks: 0, addOns: [],
  serviceFee: null, foodProvision: null, promoItem: null, lineTotalSatang: 0,
  stayHours: p.hours, stayDurationLabel: p.durationLabel, ...extra,
});
const tillCart = (lines: Record<string, unknown>[], items: Record<string, unknown>[], promoCodes: string[] = []) => ({
  branchId, stationId, channel: 'till', tier: 'tourist', lines, items, promos: [], manualDiscounts: [], promoCodes,
  socks: { addOnId: socksId, unitSatang: 5000, label: 'Regular Socks' },
});
const tillCommit = (saleId: string, lines: Record<string, unknown>[], items: Record<string, unknown>[], promoCodes: string[] = []) => {
  const actionId = `pay-${saleId}`;
  return ctx.app.inject({
    method: 'POST',
    url: '/sales',
    headers: { cookie: till, 'idempotency-key': `sale:${saleId}`, 'x-oto-action-id': actionId },
    payload: { id: saleId, actionId, occurredAt: new Date().toISOString(), finalise: false, cart: tillCart(lines, items, promoCodes) },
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
const closeAtZero = (saleId: string) =>
  ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: till } });
const hold = (saleId: string, code: string) =>
  ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/vouchers`, headers: { cookie: till }, payload: { code } });

/** A Golden Ticket sold for later: its code, unused. */
async function soldForLater(): Promise<{ id: string; code: string }> {
  const saleId = newId();
  expect((await tillCommit(saleId, [], [{ id: newId(), productId: giftId, quantity: 1, modifiers: [], lineTotalSatang: GIFT_SATANG }])).statusCode).toBe(200);
  expect((await tillCash(saleId, GIFT_SATANG)).statusCode).toBe(200);
  const [v] = await ctx.db.select().from(voucher).where(eq(voucher.issuedSaleId, saleId));
  expect(v).toMatchObject({ status: 'issued' });
  return { id: v!.id, code: v!.code };
}

beforeAll(async () => {
  ctx = await createTestContext();
  till = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, CENTRAL_BRANCH_CODE)).limit(1);
  branchId = hkt!.id;
  const operatorId = hkt!.operatorId;
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T1'))).limit(1);
  stationId = t1!.id;
  const picked = await ctx.app.inject({ method: 'PUT', url: '/me/session/station', headers: { cookie: till }, payload: { stationId } });
  expect(picked.statusCode, picked.body).toBe(200);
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

describe('SCRUM-1203 — redeem a Golden Ticket on its code', () => {
  it('admits once at ฿0, uses the code up with that sale, and refuses the same code again', async () => {
    const v = await soldForLater();
    const saleId = newId();
    const held = await hold(saleId, v.code);
    expect(held.statusCode, held.body).toBe(200);
    const line = tillLine(pkg('Golden Ticket Child + Adult'), 1, 1, { voucherGift: true, socks: 1 });
    const rung = await tillCommit(saleId, [line], [], [v.code]);
    expect(rung.statusCode, rung.body).toBe(200);
    const closed = await closeAtZero(saleId);
    expect(closed.statusCode, closed.body).toBe(200);

    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row).toMatchObject({ status: 'finalised', grossSatang: 0 });
    const rows = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
    expect(rows.find((l) => l.kind === 'kids')!.payload).toMatchObject({
      campaign: { goldenOption: 'child_adult', goldenByCode: true, voucherCollected: false },
    });
    expect((await ctx.db.select().from(band).where(eq(band.saleId, saleId))).map((b) => b.kind).sort()).toEqual(['adult', 'kid']);
    expect((await ctx.db.select().from(voucher).where(eq(voucher.id, v.id)))[0]).toMatchObject({ status: 'redeemed', saleId });
    const used = await ctx.db.select().from(voucherRedemption).where(eq(voucherRedemption.voucherId, v.id));
    expect(used.filter((u) => u.kind === 'consumed')).toHaveLength(1);

    // The receipt names the code masked, never whole.
    const receipt = JSON.stringify(saleReceiptDocument(await salePrintSnapshotOf(ctx.db, row!)));
    expect(receipt).not.toContain(v.code);
    expect(receipt).toContain(v.code.slice(-4));

    // The same code again: refused at the look-up and at the hold.
    const looked = await ctx.app.inject({ method: 'GET', url: `/vouchers/lookup?code=${encodeURIComponent(v.code)}`, headers: { cookie: till } });
    expect(looked.statusCode, looked.body).toBe(409);
    expect(looked.json().error.code).toBe('ALREADY_REDEEMED');
    const again = await hold(newId(), v.code);
    expect(again.statusCode, again.body).toBe(409);
  });

  it('the entry marked for a code with no code on the sale is refused, nothing saved', async () => {
    const saleId = newId();
    const line = tillLine(pkg('Golden Ticket Child + Adult'), 1, 1, { voucherGift: true });
    const res = await tillCommit(saleId, [line], []);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe('GOLDEN_CODE_NOT_ON_SALE');
    expect(await ctx.db.select().from(sale).where(eq(sale.id, saleId))).toHaveLength(0);
  });

  it('the paper ticket with no code: the collected tick, as before', async () => {
    const saleId = newId();
    const line = tillLine(pkg('Golden Ticket Child + Adult'), 1, 1, { voucherCollected: true });
    const rung = await tillCommit(saleId, [line], []);
    expect(rung.statusCode, rung.body).toBe(200);
    const rows = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
    const campaign = (rows.find((l) => l.kind === 'kids')!.payload as { campaign: Record<string, unknown> }).campaign;
    expect(campaign).toMatchObject({ voucherCollected: true });
    expect(campaign.goldenByCode).toBeUndefined();
  });
});
