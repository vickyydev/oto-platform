import { and, eq } from 'drizzle-orm';
import {
  account,
  branch,
  paymentAttempt,
  product,
  refund,
  sale,
  saleLine,
  station,
  ticketPackage,
} from '@oto/db';
import { newId, type AnalyticsSummary } from '@oto/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN,
  CENTRAL_BRANCH_CODE,
  CHALONG_BRANCH_CODE,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

let ctx: TestContext;
let cookie: string;
let left: string;
let right: string;
let operatorId: string;
let accountId: string;
const date = '2024-04-09';
let seq = 0;

async function receipt(
  park: string,
  kind: 'kids' | 'fnb_item',
  gross: number,
  quantity: number,
  status: 'finalised' | 'refunded' | 'tendering' = 'finalised',
  businessDay = date,
  shopGross = 0,
  productId?: string,
) {
  const [till] = await ctx.db.select().from(station).where(eq(station.branchId, park)).limit(1);
  const [pkg] = await ctx.db
    .select()
    .from(ticketPackage)
    .where(eq(ticketPackage.branchId, park))
    .limit(1);
  const id = newId(),
    lineId = newId();
  const base = { operatorId, branchId: park, businessDate: businessDay };
  const saleValues = {
    ...base,
    id,
    stationId: till!.id,
    createdByAccountId: accountId,
    occurredAt: new Date(businessDay + 'T08:00:00Z'),
    businessDayStart: '05:00',
    timezone: 'Asia/Bangkok',
    pricingMode: 'weekday' as const,
    pricingModeReason: 'weekday',
    customerTier: 'tourist' as const,
    engineVersion: 'review',
    taxConfig: {},
    taxBreakdown: {},
    subtotalSatang: gross + shopGross,
    netSatang: gross + shopGross,
    grossSatang: gross + shopGross,
    status,
    ...(status === 'refunded' && { refundedAt: new Date(businessDay + 'T08:30:00Z'), refundedSatang: gross + shopGross }),
    ...(status !== 'tendering' && {
      receiptSeries: 'ZZ',
      receiptSeq: ++seq,
      receiptNumber: 'ZZ-' + seq,
      finalisedAt: new Date(businessDay + 'T08:00:01Z'),
    }),
  };
  await ctx.db.insert(sale).values(saleValues);
  await ctx.db.insert(saleLine).values({
    ...base,
    id: lineId,
    saleId: id,
    lineNo: 1,
    cartLineId: newId(),
    kind,
    productId,
    ticketPackageId: kind === 'kids' ? pkg!.id : null,
    label: 'Private transaction label',
    taxableCategory: kind === 'kids' ? 'tickets' : 'fnb',
    quantity,
    unitSatang: Math.floor(gross / quantity),
    baseSatang: gross,
    netSatang: gross,
    grossSatang: gross,
    customerTier: 'tourist',
  });
  if (shopGross)
    await ctx.db.insert(saleLine).values({
      ...base,
      id: newId(),
      saleId: id,
      lineNo: 2,
      cartLineId: newId(),
      kind: 'merch_item',
      label: 'Private variant note',
      taxableCategory: 'merch',
      quantity: 1,
      unitSatang: shopGross,
      baseSatang: shopGross,
      netSatang: shopGross,
      grossSatang: shopGross,
      customerTier: 'tourist',
    });
  const pay = async (
    method: 'cash' | 'card' | 'qr' | 'wallet' | 'transfer' | 'other',
    methodCode: string,
    amountSatang: number,
  ) => {
    const attemptId = newId();
    await ctx.db.insert(paymentAttempt).values({
      ...base,
      id: attemptId,
      saleId: id,
      stationId: till!.id,
      method,
      methodCode,
      status: 'approved',
      amountSatang,
    });
    return attemptId;
  };
  const giveBack = async (
    amountSatang: number,
    lines: typeof refund.$inferInsert.lines,
    tenderAllocation: typeof refund.$inferInsert.tenderAllocation,
  ) => {
    await ctx.db.insert(refund).values({
      id: newId(),
      operatorId,
      branchId: park,
      saleId: id,
      stationId: till!.id,
      number: 'ZZ-R-' + ++seq,
      amountSatang,
      mode: 'custom',
      reason: 'ZZ TEST reversal',
      approvedByAccountId: accountId,
      createdByAccountId: accountId,
      lines,
      tenderAllocation,
    });
  };
  return { lineId, pay, giveBack, packageName: pkg!.name };
}

async function read(parks: string[], insights = true, day = date): Promise<AnalyticsSummary> {
  const res = await ctx.app.inject({
    method: 'GET',
    url: `/analytics/summary?from=${day}&to=${day}&branches=${parks.join(',')}${insights ? '&insights=sales' : ''}`,
    headers: { cookie },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

beforeAll(async () => {
  ctx = await createTestContext();
  cookie = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [a] = await ctx.db.select().from(branch).where(eq(branch.code, CENTRAL_BRANCH_CODE));
  const [b] = await ctx.db.select().from(branch).where(eq(branch.code, CHALONG_BRANCH_CODE));
  left = a!.id;
  right = b!.id;
  operatorId = a!.operatorId;
  const [who] = await ctx.db
    .select()
    .from(account)
    .where(and(eq(account.operatorId, operatorId), eq(account.phone, ADMIN.phone)));
  accountId = who!.id;
}, 180_000);
afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('Radar receipt insights', () => {
  it('nets split and unallocated refunds, ranks catalogue products across parks, and leaves prior payments out of till collections', async () => {
    const r = await receipt(left, 'fnb_item', 10000, 4);
    await r.pay('cash', 'cash', 4000);
    const card = await r.pay('card', 'edc_card', 6000);
    await r.giveBack(
      2500,
      [
        {
          saleLineId: r.lineId,
          label: 'Private note',
          quantity: 1,
          grossSatang: 2500,
          restock: false,
        },
      ],
      [
        {
          attemptId: card,
          method: 'card',
          methodCode: null,
          provider: null,
          route: 'terminal_void',
          amountSatang: 2500,
          status: 'done',
        },
      ],
    );
    await r.giveBack(499, [], []);
    const second = await receipt(right, 'fnb_item', 2000, 1);
    await second.pay('qr', 'promptpay', 2000);
    const play = await receipt(left, 'kids', 999, 1);
    await play.pay('wallet', 'wallet_credit', 999);
    const zero = await receipt(left, 'fnb_item', 100, 1, 'refunded');
    await zero.pay('cash', 'cash', 100);
    await zero.giveBack(100, [], []);
    const held = await receipt(left, 'fnb_item', 8000, 2, 'tendering');
    await held.pay('cash', 'cash', 8000);
    const booking = await receipt(left, 'kids', 450, 1);
    await booking.pay('transfer', 'paid_online', 450);
    const deposit = await receipt(left, 'kids', 550, 1);
    await deposit.pay('other', 'deposit_paid_in_advance', 550);
    const first = (await read([left])).salesInsights!;
    expect(first.payments).toEqual([
      { method: 'card', amountSatang: 3001 },
      { method: 'cash', amountSatang: 4000 },
      { method: 'voucher', amountSatang: 999 },
    ]);
    const combined = (await read([left, right])).salesInsights!;
    expect(combined.payments).toContainEqual({ method: 'qr', amountSatang: 2000 });
    expect(combined.products).toEqual([
      { category: 'fnb', name: 'Food or drink', revenueSatang: 9001, quantity: 4 },
      {
        category: 'tickets',
        name: play.packageName + ' — Child',
        revenueSatang: 1999,
        quantity: 3,
      },
    ]);
    expect(JSON.stringify(combined)).not.toContain('Private');
    expect((await read([left], false)).salesInsights).toBeUndefined();
    expect((await read([left], true, '2024-04-08')).salesInsights).toEqual({
      payments: [],
      products: [],
    });
  });
  it('allocates a custom one-satang refund across product values exactly without returning units', async () => {
    const day = '2024-04-07';
    const r = await receipt(left, 'fnb_item', 1000, 1, 'finalised', day, 2000);
    await r.pay('cash', 'cash', 3000);
    await r.giveBack(1, [], []);
    const insights = (await read([left], true, day)).salesInsights!;
    expect(insights.payments).toEqual([{ method: 'cash', amountSatang: 2999 }]);
    expect(insights.products).toEqual([
      { category: 'merch', name: 'Shop item', revenueSatang: 1999, quantity: 1 },
      { category: 'fnb', name: 'Food or drink', revenueSatang: 1000, quantity: 1 },
    ]);
  });

  it('nets a card handback against the originating card and uses the catalogue name', async () => {
    const day = '2024-04-06';
    const [item] = await ctx.db
      .select()
      .from(product)
      .where(eq(product.operatorId, operatorId))
      .limit(1);
    const r = await receipt(left, 'fnb_item', 2000, 2, 'finalised', day, 0, item!.id);
    const card = await r.pay('card', 'card_terminal', 1000);
    await r.pay('cash', 'cash', 1000);
    await r.giveBack(
      300,
      [],
      [
        {
          attemptId: card,
          method: 'card',
          methodCode: 'card_terminal',
          provider: null,
          amountSatang: 300,
          route: 'terminal_void',
          status: 'failed',
          fallback: 'cash',
        },
      ],
    );
    const insights = (await read([left], true, day)).salesInsights!;
    expect(insights.payments).toEqual([
      { method: 'card', amountSatang: 700 },
      { method: 'cash', amountSatang: 1000 },
    ]);
    expect(insights.products).toEqual([
      { category: 'fnb', name: item!.name, quantity: 2, revenueSatang: 1700 },
    ]);
  });
});
