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
  wallet,
  walletEntry,
} from '@oto/db';
import { newId, type AnalyticsSummary } from '@oto/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADMIN,
  BRANCH_MANAGER,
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
  extraLines: Array<Pick<typeof saleLine.$inferSelect, 'id' | 'kind' | 'cartLineId' | 'customerTier' | 'quantity' | 'grossSatang'>
    & Partial<Pick<typeof saleLine.$inferInsert, 'payload' | 'kidCount' | 'adultCount'>>> = [],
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
  const total = gross + shopGross + extraLines.reduce((sum, l) => sum + l.grossSatang, 0);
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
    subtotalSatang: total,
    netSatang: total,
    grossSatang: total,
    status,
    ...(status === 'refunded' && { refundedAt: new Date(businessDay + 'T08:30:00Z'), refundedSatang: total }),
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
  for (const [index, line] of extraLines.entries()) {
    await ctx.db.insert(saleLine).values({
      ...base, ...line, saleId: id, lineNo: index + 3, label: 'ZZ TEST mixed admission',
      ticketPackageId: pkg!.id, taxableCategory: 'tickets', netSatang: line.grossSatang,
      unitSatang: Math.floor(line.grossSatang / line.quantity), baseSatang: line.grossSatang,
    });
  }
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
  return { saleId: id, lineId, pay, giveBack, packageName: pkg!.name };
}

async function read(parks: string[], insights = true, day = date, session = cookie): Promise<AnalyticsSummary> {
  const res = await ctx.app.inject({
    method: 'GET',
    url: `/analytics/summary?from=${day}&to=${day}&branches=${parks.join(',')}${insights ? '&insights=sales' : ''}`,
    headers: { cookie: session },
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
      customerTypes: [],
    });
  });
  it('counts each retained admission once by frozen tier or its own pass, with separate paid and free adults', async () => {
    const day = '2024-04-05';
    const thaiCart = newId(), passCart = newId(), oldPass = newId(), supervised = newId(), missing = newId();
    const ticket = (cartLineId: string, customerTier: string, kind: 'kids' | 'adults_paid' | 'adults_free' | 'socks',
      quantity: number, grossSatang: number) => ({
      id: newId(), cartLineId, customerTier, kind, quantity, grossSatang,
      // The till repeats the cart's counts on each ticket and even its socks.
      kidCount: 3, adultCount: 2,
    });
    const thaiKids = ticket(thaiCart, 'thai', 'kids', 3, 900);
    const r = await receipt(left, 'fnb_item', 0, 1, 'finalised', day, 0, undefined, [
      thaiKids, ticket(thaiCart, 'thai', 'adults_paid', 1, 200), ticket(thaiCart, 'thai', 'adults_free', 1, 0),
      ticket(thaiCart, 'thai', 'socks', 2, 100), ticket(thaiCart, 'thai', 'kids', 1, 0),
      ticket(passCart, 'thai', 'kids', 2, 800), ticket(passCart, 'thai', 'adults_paid', 1, 120),
      ticket(oldPass, 'expat', 'kids', 1, 400), ticket(supervised, 'tourist', 'kids', 1, 400),
      ticket(missing, ' ', 'adults_paid', 1, 150),
    ]);
    const [purse] = await ctx.db.insert(wallet).values({ id: newId(), operatorId, branchId: left }).returning();
    async function grant(source: 'ticket_sale' | 'prepaid_food', payload: Record<string, unknown>) {
      await ctx.db.insert(walletEntry).values({
        id: newId(), walletId: purse!.id, operatorId, branchId: left, businessDate: day, saleId: r.saleId,
        actionId: newId(), amountSatang: 100, balanceAfter: 100, kind: 'grant', source, payload,
      });
    }
    await grant('ticket_sale', { cartLineId: passCart, shared: true, role: 'adult' });
    await grant('ticket_sale', { cartLineId: passCart, shared: true, role: 'kid' });
    await grant('ticket_sale', { cartLineId: oldPass, role: 'kid' });
    await grant('ticket_sale', { checkinId: supervised, included: true });
    await grant('ticket_sale', { cartLineId: thaiCart, role: 'adult' });
    await grant('prepaid_food', { cartLineId: thaiCart, role: 'kid' });
    await r.giveBack(300, [{ saleLineId: thaiKids.id, label: 'ZZ TEST return', quantity: 1, grossSatang: 300, restock: false }], []);
    await receipt(right, 'kids', 300, 1, 'finalised', day);
    await receipt(left, 'kids', 30000, 3, 'refunded', day);
    await receipt(left, 'kids', 30000, 3, 'tendering', day);
    const report = await read([left, right], true, day, await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password));
    expect(report.omitted).toContain(right);
    const types = report.salesInsights!.customerTypes;
    expect(types).toEqual([
      { type: 'eat_and_play', kids: 4, adults: 1, paidKids: 4, freeKids: 0, paidAdults: 1, freeAdults: 0,
        paidGuests: 5, freeGuests: 0, kidRevenueSatang: 1600, adultRevenueSatang: 120, revenueSatang: 1720 },
      { type: 'thai', kids: 3, adults: 2, paidKids: 2, freeKids: 1, paidAdults: 1, freeAdults: 1,
        paidGuests: 3, freeGuests: 2, kidRevenueSatang: 600, adultRevenueSatang: 200, revenueSatang: 800 },
      { type: 'unknown', kids: 0, adults: 1, paidKids: 0, freeKids: 0, paidAdults: 1, freeAdults: 0,
        paidGuests: 1, freeGuests: 0, kidRevenueSatang: 0, adultRevenueSatang: 150, revenueSatang: 150 },
    ]);
    expect((await read([left, right], true, day)).salesInsights!.customerTypes).toContainEqual(
      expect.objectContaining({ type: 'tourist', kids: 1, revenueSatang: 300 }),
    );
    // A cash-only custom return changes money without removing a person. The final
    // satang is allocated across all remaining merchandise and admission receipt lines.
    await r.giveBack(1, [], []);
    const after = (await read([left], true, day)).salesInsights!.customerTypes!;
    expect(after.reduce((total, row) => total + row.revenueSatang, 0)).toEqual(2669);
    expect(after.reduce((total, row) => total + row.kids + row.adults, 0)).toEqual(11);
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
