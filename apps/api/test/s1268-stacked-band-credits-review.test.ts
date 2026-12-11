import { and, eq, ne } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { branch, paymentAttempt, product, station, wallet, walletEntry } from '@oto/db';
import { mintVoucherQr, newId } from '@oto/shared';
import { createWalletWithGrant, loadWallet, saleWalletsLeftOf } from '../src/services/wallet';
import { BRANCH_MANAGER, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

let ctx: TestContext;
let branchId: string, operatorId: string, stationId: string, foodId: string, cashier: string, manager: string;
beforeAll(async () => {
  ctx = await createTestContext();
  cashier = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  const [park] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  ({ id: branchId, operatorId } = park!);
  const [till] = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T1')));
  stationId = till!.id;
  const [food] = await ctx.db.select().from(product).where(and(eq(product.operatorId, operatorId), eq(product.code, 'FB-FRIES')));
  foodId = food!.id;
  await ctx.db.update(product).set({ priceSatang: 35_000 }).where(eq(product.id, foodId));
}, 180_000);
afterAll(async () => { await ctx?.close(); await teardownAll(); });

async function band(amount = 35_000, source: 'ticket_sale' | 'prepaid_food' = 'ticket_sale', expiresAt?: Date) {
  const key = mintVoucherQr(), alias = newId();
  const result = await ctx.db.transaction(tx => createWalletWithGrant(tx, { accountId: null, operatorId }, {
    actionId: newId(), branchId, source, amountSatang: amount, expiresAt, holderName: 'ZZ TEST wristband',
    keys: [{ kind: 'voucher_qr', value: key }, { kind: 'child', value: alias }],
  }));
  return { id: result.wallet.id, key, alias };
}

function post(path: string, payload: object, cookie = cashier) {
  return ctx.app.inject({ method: 'POST', url: path, headers: { cookie }, payload });
}
async function order(quantity = 2, creditGuestWalletId?: string) {
  const id = newId();
  const res = await post('/sales', { id, stationId, channel: 'fnb', creditGuestWalletId, pickupCode: '12', items: [{ id: newId(), productId: foodId, quantity }] });
  expect(res.statusCode, res.body).toBe(200);
  expect(res.json().sale.totals.grossSatang).toBe(35_000 * quantity);
  return id;
}
function collect(id: string, keys: string[], actionId = newId()) {
  return post(`/sales/${id}/finalise-band-credit`, { wallets: keys.map(key => ({ key })), actionId });
}
async function balance(id: string) {
  const [row] = await ctx.db.select({ amount: wallet.balanceSatang }).from(wallet).where(eq(wallet.id, id));
  return row!.amount;
}
const payments = (id: string) => ctx.db.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, id));

it('takes ฿350 from each band once, and refunds each original wallet', async () => {
  const a = await band(), b = await band(), id = await order(), press = newId();
  const first = await collect(id, [a.key, b.key], press);
  expect(first.statusCode, first.body).toBe(200);
  expect(first.json().walletAttempts.map((p: { amountSatang: number }) => p.amountSatang)).toEqual([35_000, 35_000]);
  const replay = await collect(id, [a.key, b.key], press);
  expect(replay.json().walletAttempts).toEqual(first.json().walletAttempts);
  expect(await payments(id)).toHaveLength(2);
  expect([await balance(a.id), await balance(b.id)]).toEqual([0, 0]);
  const receipt = await saleWalletsLeftOf(ctx.db, id);
  expect(receipt.map(r => [r.usedSatang, r.balanceAfterSatang])).toEqual([[35_000, 0], [35_000, 0]]);
  const refund = await post(`/sales/${id}/refunds`, { mode: 'whole', reason: 'ZZ TEST whole refund', actionId: newId() }, manager);
  expect(refund.statusCode, refund.body).toBe(200);
  expect([await balance(a.id), await balance(b.id)]).toEqual([35_000, 35_000]);
});

it('takes the first balance before using part of the next and leaves positive unused bands alone', async () => {
  const a = await band(20_000), b = await band(30_000), c = await band(), id = await order(1);
  const res = await collect(id, [a.key, b.key, c.key]);
  expect(res.statusCode, res.body).toBe(200);
  expect(res.json().walletSpends.map((p: { amountSatang: number }) => p.amountSatang)).toEqual([20_000, 15_000]);
  expect([await balance(a.id), await balance(b.id), await balance(c.id)]).toEqual([0, 15_000, 35_000]);
});

it('checks every scanned band, including after the total was already covered', async () => {
  const a = await band(), expired = await band(10_000, 'ticket_sale', new Date('2001-01-01'));
  const empty = await band(), emptied = await order(1);
  expect((await collect(emptied, [empty.key])).statusCode).toBe(200);
  const [foreign] = await ctx.db.select().from(branch).where(ne(branch.operatorId, operatorId));
  const foreignKey = mintVoucherQr();
  await ctx.db.transaction(tx => createWalletWithGrant(tx, { accountId: null, operatorId: foreign!.operatorId },
    { actionId: newId(), branchId: foreign!.id, amountSatang: 35_000, source: 'ticket_sale', keys: [{ kind: 'voucher_qr', value: foreignKey }] }));
  for (const [key, code] of [[a.alias, 'WALLET_DUPLICATE'], [expired.key, 'WALLET_EXPIRED'], [empty.key, 'WALLET_EMPTY'], [newId(), 'WALLET_NOT_FOUND'], [foreignKey, 'WALLET_NOT_FOUND']]) {
    const id = await order(1);
    const refusal = await collect(id, [a.key, key!]);
    expect(refusal.json().error).toMatchObject({ code, details: { bandNumber: 2 } });
    expect(await payments(id)).toHaveLength(0);
    expect(await balance(a.id)).toBe(35_000);
  }
});

it('keeps a partial press idempotent and refuses an empty or changed press without taking cash', async () => {
  const a = await band(5000), b = await band(10000), id = await order(), action = newId();
  const empty = await post(`/sales/${id}/finalise-band-credit`, {});
  expect(empty.statusCode).toBe(400);
  expect(await payments(id)).toHaveLength(0);
  const paid = await collect(id, [a.key, b.key], action);
  expect(paid.json().outstandingSatang).toBe(55_000);
  expect((await collect(id, [a.key, b.key], action)).json().walletAttempts).toEqual(paid.json().walletAttempts);
  expect((await collect(id, [b.key, a.key], action)).json().error.code).toBe('ACTION_ID_REUSED');
  expect(await payments(id)).toHaveLength(2);
});

it('spends play credit from a child while preserving the entire prepaid food load', async () => {
  const a = await band(10_000), child = await band(7_500);
  await ctx.db.transaction(tx => loadWallet(tx, { accountId: null, operatorId }, {
    actionId: newId(), branchId, walletId: child.id, amountSatang: 20_000, source: 'prepaid_food',
  }));
  const id = await order(1);
  const res = await collect(id, [a.key, child.key]);
  expect(res.statusCode, res.body).toBe(200);
  expect(res.json().outstandingSatang).toBe(17_500);
  expect(await balance(child.id)).toBe(20_000);
  const guest = await order(1);
  const refused = await post(`/sales/${guest}/finalise`, { actionId: newId(), wallets: [{ key: child.key, playCreditOnly: true }] });
  expect(refused.json().error.code).toBe('WALLET_PREPAID_ONLY');
  expect(await payments(guest)).toHaveLength(0);
  const adult = await band(30_000);
  const meal = await order(1, child.id);
  const own = await collect(meal, [child.key, adult.key]);
  expect(own.statusCode, own.body).toBe(200);
  expect(own.json().walletSpends.map((w: { amountSatang: number }) => w.amountSatang)).toEqual([20_000, 15_000]);
});

it('accepts the same multi-band payment at Shop', async () => {
  const [socks] = await ctx.db.select().from(product).where(and(eq(product.operatorId, operatorId), eq(product.code, 'MR-SOCKS')));
  const id = newId();
  const res = await post('/sales', { id, stationId, channel: 'shop', items: [
    { id: newId(), productId: socks!.id, quantity: 1, variant: { variantId: 'm', variantLabel: 'M' } },
  ] });
  expect(res.statusCode, res.body).toBe(200);
  const gross = res.json().sale.totals.grossSatang;
  const a = await band(100), b = await band(gross);
  const paid = await collect(id, [a.key, b.key]);
  expect(paid.statusCode, paid.body).toBe(200);
  expect(paid.json().walletSpends.map((w: { amountSatang: number }) => w.amountSatang)).toEqual([100, gross - 100]);
  const entries = await ctx.db.select().from(walletEntry).where(eq(walletEntry.saleId, id));
  expect(entries.filter(e => e.source === 'merch_order')).toHaveLength(2);
});

it('serialises different orders that scan the same two bands in opposite orders', async () => {
  const a = await band(), b = await band(), first = await order(), second = await order();
  const answers = await Promise.all([collect(first, [a.key, b.key]), collect(second, [b.key, a.key])]);
  expect(answers.map(r => r.statusCode).sort()).toEqual([200, 409]);
  expect([await balance(a.id), await balance(b.id)]).toEqual([0, 0]);
  for (const w of [a, b]) {
    expect(await ctx.db.select().from(walletEntry).where(and(eq(walletEntry.walletId, w.id), eq(walletEntry.kind, 'spend')))).toHaveLength(1);
  }
});
