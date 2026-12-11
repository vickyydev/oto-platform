import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  band,
  branch,
  checkin,
  printJob,
  product,
  redemptionThrottle,
  refund,
  sale,
  saleDiscount,
  saleLine,
  station,
  ticketPackage,
  voucher,
  voucherDefinition,
  voucherMiss,
  voucherRedemption,
  voucherSaleItem,
  walletEntry,
} from '@oto/db';
import { syncGoldenTicket } from '@oto/db/seed';
import {
  GIFT_TICKET_MESSAGES,
  GOLDEN_TICKET_DEFINITION_CODE,
  giftTicketChoices,
  giftTicketEntitlement,
  newId,
  saleReceiptDocument,
  summariseAnalyticsDayV1,
} from '@oto/shared';
import {
  ADMIN,
  BRANCH_MANAGER,
  RECEPTION,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';
import { salePrintSnapshotOf } from '../src/services/sale-printing';
import { saleFactsOf } from '../src/services/analytics-rollup';

/**
 * SCRUM-798 — THE GOLDEN TICKET, end to end through the real routes.
 *
 * The owner's definition (9 November 2026): "Gift voucher for full-day entry
 * for one child, with free socks if needed. For kids 5 and up, the parent can
 * choose free drop-off or stay with the child. If the parent stays, print an
 * adult wristband for free entry with no food voucher. For kids under 5, the
 * parent stays and gets the same free entry and adult wristband. Please link
 * the Drop-Off Form only when drop-off is selected for a child aged 5 or
 * older."
 *
 * THE FIXTURES are the seeded park: Reception Till 1 (T1) at Central
 * Floresta. The Golden Ticket items are the park's shop items, created here
 * under their real codes as an administrator created them on staging, and the
 * platform-sync step links them. The Full Day Pass is the seeded package:
 * ฿1,090 a kid at the tourist rate, the adult at ฿350 on a weekday and ฿500
 * at the weekend, and every adult on it earns their ticket back as food
 * credit — which a Golden Ticket's parent must not.
 */

let ctx: TestContext;
let till: string;
let manager: string;
let operatorId: string;
let hktId: string;
let t1: typeof station.$inferSelect;
let fullDayHkt: string;
let twoHoursHkt: string;
let goldenHkt: string;
let plushHkt: string;

const b = (baht: number): number => Math.round(baht * 100);
const SOCKS = { addOnId: 'a-socks', unitSatang: b(60), label: 'Regular Socks' };
const ALL_CONFIRMATIONS = ['confirm-15min', 'confirm-no-refund', 'confirm-evac'];

async function pick(cookie: string, stationId: string): Promise<void> {
  const res = await ctx.app.inject({
    method: 'PUT',
    url: '/me/session/station',
    headers: { cookie },
    payload: { stationId },
  });
  if (res.statusCode !== 200) throw new Error(`station pick failed (${res.statusCode}): ${res.body}`);
}

const lookup = (code: string) =>
  ctx.app.inject({ method: 'GET', url: `/vouchers/lookup?code=${encodeURIComponent(code)}`, headers: { cookie: till } });
const hold = (saleId: string, code: string) =>
  ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/vouchers`, headers: { cookie: till }, payload: { code } });
const quote = (payload: Record<string, unknown>) =>
  ctx.app.inject({ method: 'POST', url: '/sales/quote', headers: { cookie: till }, payload });
const commit = (payload: Record<string, unknown>) =>
  ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie: till }, payload });
const finalise = (saleId: string) =>
  ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: till } });
const detail = (saleId: string) =>
  ctx.app.inject({ method: 'GET', url: `/sales/${saleId}`, headers: { cookie: till } });

/** Sell `quantity` Golden Tickets at the till in cash, and answer the close. */
async function sellGolden(quantity = 1) {
  const saleId = newId();
  const rung = await commit({
    id: saleId,
    stationId: t1.id,
    items: [{ id: newId(), productId: goldenHkt, quantity }],
  });
  expect(rung.statusCode, rung.body).toBe(200);
  const closed = await finalise(saleId);
  expect(closed.statusCode, closed.body).toBe(200);
  return { saleId, answer: closed.json() as { issuedVouchers: { id: string; code: string; nameEn: string }[] } };
}

/** A drop-off stay registered for one child of this age, as the Drop-Off form registers it. */
async function registerStay(ageYears: number, service: 'drop_off' | 'nanny' | 'none'): Promise<string> {
  const checkinId = newId();
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/checkin/registrations',
    headers: { cookie: till },
    payload: {
      id: newId(),
      branchId: hktId,
      stationId: t1.id,
      guardianName: 'ZZ TEST Parent',
      guardianPhone: '0812345678',
      contactChannel: 'whatsapp',
      consentAcknowledged: true,
      acknowledgedConfirmationIds: ALL_CONFIRMATIONS,
      children: [
        {
          checkinId,
          name: 'ZZ TEST Child',
          ageYears,
          service,
          allergies: null,
          foodRestrictions: null,
          foodProvision: { mode: 'none', paidSatang: 0 },
        },
      ],
    },
  });
  if (res.statusCode !== 200) throw new Error(`stay registration failed (${res.statusCode}): ${res.body}`);
  return checkinId;
}

/** The Golden Ticket's line, the parent staying: one child, one adult, socks on request. */
const parentStays = (socks: number) => ({
  id: newId(),
  packageId: fullDayHkt,
  kids: 1,
  adults: 1,
  socks,
  voucherGift: true,
});

beforeAll(async () => {
  ctx = await createTestContext();
  const branches = await ctx.db.select().from(branch);
  const hkt = branches.find((row) => row.code === 'hkt-central')!;
  hktId = hkt.id;
  operatorId = hkt.operatorId;
  const stations = await ctx.db.select().from(station).where(eq(station.operatorId, operatorId));
  t1 = stations.find((s) => s.branchId === hktId && s.codePrefix === 'T1')!;
  const packages = await ctx.db.select().from(ticketPackage).where(eq(ticketPackage.operatorId, operatorId));
  fullDayHkt = packages.find((p) => p.branchId === hktId && p.name === 'Full Day Pass')!.id;
  twoHoursHkt = packages.find((p) => p.branchId === hktId && p.name === '2 Hours Play')!.id;

  // The park's shop item, as an administrator made it on staging.
  const [plush] = await ctx.db
    .select()
    .from(product)
    .where(and(eq(product.operatorId, operatorId), eq(product.code, 'MR-PLUSH'), eq(product.branchId, hktId)));
  plushHkt = plush!.id;
  goldenHkt = newId();
  await ctx.db.insert(product).values({
    id: goldenHkt,
    operatorId,
    branchId: hktId,
    categoryId: plush!.categoryId,
    kind: 'merch',
    code: 'CF-TK-GOLDEN',
    name: 'Golden Ticket',
    priceSatang: b(1500),
  });

  till = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  await pick(till, t1.id);
  manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  const secondTill = stations.find(s => s.branchId === hktId && s.kind === 'till' && s.id !== t1.id)!;
  await pick(manager, secondTill.id);
}, 180_000);

afterEach(async () => {
  await ctx.db.delete(redemptionThrottle);
  await ctx.db.delete(voucherMiss);
});

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

describe('the owner’s rule, as one answer', () => {
  it('offers drop-off from 5, and only the parent staying below it', () => {
    expect(giftTicketChoices(4)).toEqual(['parent_stays']);
    expect(giftTicketChoices(5)).toEqual(['parent_stays', 'drop_off']);
    expect(giftTicketChoices(11)).toEqual(['parent_stays', 'drop_off']);
  });

  it('the parent staying: one free adult band, no drop-off, no food credit — at any age', () => {
    for (const age of [2, 4, 5, 9]) {
      expect(giftTicketEntitlement(age, 'parent_stays')).toEqual({
        ok: true,
        choice: 'parent_stays',
        freeKids: 1,
        freeAdultBand: true,
        dropOff: false,
        freeSocks: 1,
        foodCredit: false,
      });
    }
  });

  it('drop-off for a child of 5 or over: the registration, no adult band; refused under 5', () => {
    expect(giftTicketEntitlement(5, 'drop_off')).toMatchObject({ ok: true, freeAdultBand: false, dropOff: true });
    expect(giftTicketEntitlement(4, 'drop_off')).toEqual({
      ok: false,
      reason: 'Drop-off on the Golden Ticket is for a child aged 5 or over — under 5 the parent stays',
    });
    expect(giftTicketEntitlement(null, 'parent_stays')).toEqual({ ok: false, reason: GIFT_TICKET_MESSAGES.noAge });
  });
});

describe('platform-sync lays the voucher type and links the shop items', () => {
  it('a gift-day free ticket on the Full Day Pass, offline refused, linked to the item; a second run writes nothing', async () => {
    // The seed sells no Golden Ticket, so its own sync laid no type: the
    // type comes with the park's item, created above.
    const seeded = await ctx.db
      .select({ id: voucherDefinition.id })
      .from(voucherDefinition)
      .where(and(eq(voucherDefinition.operatorId, operatorId), eq(voucherDefinition.code, GOLDEN_TICKET_DEFINITION_CODE)));
    expect(seeded).toEqual([]);
    const first = await syncGoldenTicket(ctx.db);
    expect(first).toEqual({ definitionsCreated: 1, itemsLinked: 1 });
    const [def] = await ctx.db
      .select()
      .from(voucherDefinition)
      .where(and(eq(voucherDefinition.operatorId, operatorId), eq(voucherDefinition.code, GOLDEN_TICKET_DEFINITION_CODE)));
    expect(def).toMatchObject({
      nameEn: 'Golden Ticket',
      kind: 'free_ticket',
      ticketOffer: 'gift_day',
      offlinePolicy: 'refuse',
      singleUse: true,
      expiryDays: null,
    });
    const [pkg] = await ctx.db.select().from(ticketPackage).where(eq(ticketPackage.id, def!.ticketPackageId!));
    expect(pkg!.name).toBe('Full Day Pass');
    const links = await ctx.db.select().from(voucherSaleItem).where(eq(voucherSaleItem.productId, goldenHkt));
    expect(links).toEqual([expect.objectContaining({ voucherDefinitionId: def!.id, operatorId })]);
    expect(await syncGoldenTicket(ctx.db)).toEqual({ definitionsCreated: 0, itemsLinked: 0 });
  });

  it('a Golden Ticket type with no item linked is still never issued free: off the picker, refused at Issue and as a campaign', async () => {
    const definitionId = newId();
    await ctx.db.insert(voucherDefinition).values({
      id: definitionId,
      operatorId,
      ticketPackageId: fullDayHkt,
      code: `zz-test-gift-unlinked-${definitionId}`,
      nameEn: 'ZZ TEST Unlinked gift',
      kind: 'free_ticket',
      valueType: 'item',
      ticketOffer: 'gift_day',
    });
    expect(await ctx.db.select().from(voucherSaleItem).where(eq(voucherSaleItem.voucherDefinitionId, definitionId))).toEqual([]);

    const picker = await ctx.app.inject({ method: 'GET', url: '/vouchers/issuable', headers: { cookie: till } });
    expect(picker.statusCode, picker.body).toBe(200);
    expect((picker.json() as { definitions: { id: string }[] }).definitions.map((d) => d.id)).not.toContain(definitionId);

    const issued = await ctx.app.inject({
      method: 'POST',
      url: '/vouchers/issue',
      headers: { cookie: till, 'idempotency-key': newId() },
      payload: { definitionId },
    });
    expect(issued.statusCode, issued.body).toBe(409);
    expect(issued.json().error.code).toBe('VOUCHER_SOLD_AS_ITEM');

    const admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
    const campaign = await ctx.app.inject({
      method: 'POST',
      url: '/voucher-campaigns',
      headers: { cookie: admin, 'idempotency-key': newId() },
      payload: { definitionId, branchId: hktId, name: 'ZZ TEST Free gift days', quantity: 2 },
    });
    expect(campaign.statusCode, campaign.body).toBe(409);
    expect(campaign.json().error.code).toBe('VOUCHER_SOLD_AS_ITEM');
    expect(await ctx.db.select().from(voucher).where(eq(voucher.voucherDefinitionId, definitionId))).toEqual([]);
  });
});

describe('selling the item issues one single-use voucher per unit, tied to the sale', () => {
  it('the close answers the code, the row names the sale, the receipt prints it, the audit has its last four', async () => {
    const { saleId, answer } = await sellGolden(1);
    expect(answer.issuedVouchers).toHaveLength(1);
    const issued = answer.issuedVouchers[0]!;
    expect(issued).toMatchObject({ nameEn: 'Golden Ticket', definitionCode: GOLDEN_TICKET_DEFINITION_CODE, status: 'issued' });
    expect(issued.code).toMatch(/^T1[0-9A-Z]{9}$/);
    const [row] = await ctx.db.select().from(voucher).where(eq(voucher.id, issued.id));
    expect(row).toMatchObject({ issuedSaleId: saleId, source: 'manual', status: 'issued', branchId: hktId, saleId: null });

    // History's read shows the same code.
    const read = await detail(saleId);
    expect(read.json().issuedVouchers).toEqual([expect.objectContaining({ id: issued.id, code: issued.code })]);

    // The receipt prints it under the item's line.
    const [saleRow] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    const receipt = saleReceiptDocument(await salePrintSnapshotOf(ctx.db, saleRow!));
    const line = receipt.lines.find((l) => l.name === 'Golden Ticket');
    expect(line?.note).toBe(`Voucher code: ${issued.code}`);

    const trail = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, issued.id), eq(auditLog.action, 'voucher.issue')));
    expect(trail).toHaveLength(1);
    expect(trail[0]!.after).toMatchObject({ issuedSaleId: saleId, codeLast4: issued.code.slice(-4) });
    expect(JSON.stringify(trail[0]!.after)).not.toContain(issued.code);
  });

  it('two units, two codes; a replayed close mints nothing more', async () => {
    const { saleId, answer } = await sellGolden(2);
    expect(answer.issuedVouchers).toHaveLength(2);
    expect(new Set(answer.issuedVouchers.map((v) => v.code)).size).toBe(2);
    const again = await finalise(saleId);
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json().issuedVouchers.map((v: { id: string }) => v.id)).toEqual(answer.issuedVouchers.map((v) => v.id));
    expect(await ctx.db.select().from(voucher).where(eq(voucher.issuedSaleId, saleId))).toHaveLength(2);
  });

  it('is issued by its sale only: not on the Issue picker, refused there and as a campaign', async () => {
    const [def] = await ctx.db
      .select({ id: voucherDefinition.id })
      .from(voucherDefinition)
      .where(and(eq(voucherDefinition.operatorId, operatorId), eq(voucherDefinition.code, GOLDEN_TICKET_DEFINITION_CODE)));
    const picker = await ctx.app.inject({ method: 'GET', url: '/vouchers/issuable', headers: { cookie: till } });
    expect(picker.statusCode, picker.body).toBe(200);
    const listed = (picker.json() as { definitions: { id: string; code: string }[] }).definitions;
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.map((d) => d.code)).not.toContain(GOLDEN_TICKET_DEFINITION_CODE);
    const issued = await ctx.app.inject({
      method: 'POST',
      url: '/vouchers/issue',
      headers: { cookie: till, 'idempotency-key': newId() },
      payload: { definitionId: def!.id },
    });
    expect(issued.statusCode).toBe(409);
    expect(issued.json().error).toMatchObject({
      code: 'VOUCHER_SOLD_AS_ITEM',
      message: 'Golden Ticket is sold as a shop item — selling it issues the voucher',
    });
  });

  it('a sale with no Golden Ticket on it issues nothing', async () => {
    const saleId = newId();
    expect((await commit({ id: saleId, stationId: t1.id, lines: [parentStays(0)] })).statusCode).toBe(200);
    const closed = await finalise(saleId);
    expect(closed.json().issuedVouchers).toEqual([]);
  });
});

describe('redeeming it at the till', () => {
  it('a scan says what it is and consumes nothing', async () => {
    const { answer } = await sellGolden(1);
    const code = answer.issuedVouchers[0]!.code;
    const looked = await lookup(code);
    expect(looked.statusCode, looked.body).toBe(200);
    expect(looked.json().voucher).toMatchObject({
      kind: 'free_ticket',
      prize: { nameEn: 'Golden Ticket' },
      effect: { type: 'gift_ticket', package: { id: fullDayHkt, name: 'Full Day Pass' }, dropOffMinAge: 5 },
      summary: 'Full Day Pass for one child — parent free, or drop-off from age 5; free socks on request; no food credit',
      redeemableOffline: false,
    });
  });

  it('the parent stays: the child, one adult and one pair of socks at ฿0, no food credit, the voucher used with the sale', async () => {
    const { answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const saleId = newId();
    expect((await hold(saleId, v.code)).statusCode).toBe(200);
    const cart = { stationId: t1.id, socks: SOCKS, lines: [parentStays(1)], promoCodes: [v.code] };
    const priced = await quote(cart);
    expect(priced.statusCode, priced.body).toBe(200);
    expect(priced.json().voucher).toMatchObject({ applicable: true, reason: null });
    expect(priced.json().totals.grossSatang).toBe(0);
    expect(priced.json().voucher.amountSatang).toBe(priced.json().totals.subtotalSatang);

    expect((await commit({ id: saleId, ...cart })).statusCode).toBe(200);
    const closed = await finalise(saleId);
    expect(closed.statusCode, closed.body).toBe(200);
    expect(closed.json()).toMatchObject({ finalised: true, redeemedVoucherIds: [v.id], grants: [] });
    const [row] = await ctx.db.select().from(voucher).where(eq(voucher.id, v.id));
    expect(row).toMatchObject({ status: 'redeemed', saleId, redeemedStationId: t1.id });
    // "Free entry with no food voucher": no wallet was granted on this sale.
    expect(await ctx.db.select().from(walletEntry).where(eq(walletEntry.saleId, saleId))).toEqual([]);
    const [discount] = await ctx.db.select().from(saleDiscount).where(eq(saleDiscount.saleId, saleId));
    expect(discount).toMatchObject({ scope: 'line', targetLineId: cart.lines[0]!.id });
  });

  it('the same line without the voucher pays in full and the adult earns credit — the contrast', async () => {
    const saleId = newId();
    expect((await commit({ id: saleId, stationId: t1.id, lines: [parentStays(0)] })).statusCode).toBe(200);
    const closed = await finalise(saleId);
    expect(closed.json().grants).toHaveLength(1);
  });

  it('a second pair of socks and a second adult are the family’s to pay', async () => {
    const { answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const saleId = newId();
    expect((await hold(saleId, v.code)).statusCode).toBe(200);
    const line = { ...parentStays(2), adults: 2 };
    const priced = await quote({ stationId: t1.id, socks: SOCKS, lines: [line], promoCodes: [v.code] });
    expect(priced.statusCode, priced.body).toBe(200);
    const { totals } = priced.json();
    const plain = await quote({ stationId: t1.id, socks: SOCKS, lines: [{ ...parentStays(1), adults: 1 }] });
    // What is left is one adult and one pair of socks.
    expect(totals.grossSatang).toBe(totals.subtotalSatang - plain.json().totals.subtotalSatang);
    expect(totals.grossSatang).toBeGreaterThan(0);
  });

  it('a second adult who pays on the gift’s line earns their food credit; the gift’s child and parent earn none', async () => {
    // What one paying adult on a Full Day line earns, without any voucher.
    const plainId = newId();
    expect((await commit({ id: plainId, stationId: t1.id, lines: [parentStays(0)] })).statusCode).toBe(200);
    const plainGrants = (await finalise(plainId)).json().grants as { role: string; creditSatang: number }[];
    expect(plainGrants).toHaveLength(1);
    const oneAdult = plainGrants[0]!.creditSatang;
    expect(oneAdult).toBeGreaterThan(0);

    const { answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const saleId = newId();
    expect((await hold(saleId, v.code)).statusCode).toBe(200);
    const line = { ...parentStays(0), adults: 2 };
    expect((await commit({ id: saleId, stationId: t1.id, lines: [line], promoCodes: [v.code] })).statusCode).toBe(200);
    const closed = await finalise(saleId);
    expect(closed.statusCode, closed.body).toBe(200);
    expect(closed.json()).toMatchObject({ finalised: true, redeemedVoucherIds: [v.id] });
    // One wallet: the second adult's, who paid; the parent the gift let in
    // (the first adult) and the child earn nothing.
    const grants = closed.json().grants as { role: string; creditSatang: number }[];
    expect(grants.map((g) => [g.role, g.creditSatang])).toEqual([['adult', oneAdult]]);
    const entries = await ctx.db.select().from(walletEntry).where(eq(walletEntry.saleId, saleId));
    expect(entries.map((e) => (e.payload as { cartLineId?: string; role?: string; ordinal?: number }))).toEqual([
      expect.objectContaining({ cartLineId: line.id, role: 'adult', ordinal: 1 }),
    ]);
  });

  it('drop-off for a child of 6: the child and the drop-off fee at ฿0', async () => {
    const { answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const stayId = await registerStay(6, 'drop_off');
    const saleId = newId();
    expect((await hold(saleId, v.code)).statusCode).toBe(200);
    const cart = {
      stationId: t1.id,
      lines: [
        {
          id: stayId,
          packageId: fullDayHkt,
          kids: 1,
          adults: 0,
          serviceFee: { label: 'Drop-off service', amountSatang: b(300) },
          voucherGift: true,
        },
      ],
      promoCodes: [v.code],
    };
    const priced = await quote(cart);
    expect(priced.statusCode, priced.body).toBe(200);
    expect(priced.json().voucher).toMatchObject({ applicable: true });
    expect(priced.json().totals).toMatchObject({ subtotalSatang: b(1090) + b(300), grossSatang: 0 });
    expect((await commit({ id: saleId, ...cart })).statusCode).toBe(200);
    const closed = await finalise(saleId);
    expect(closed.json()).toMatchObject({ finalised: true, redeemedVoucherIds: [v.id] });
  });

  it('a stay for a child under 5 is not the gift’s to pay for: the parent stays', async () => {
    const { answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const stayId = await registerStay(4, 'nanny');
    const saleId = newId();
    expect((await hold(saleId, v.code)).statusCode).toBe(200);
    const cart = {
      stationId: t1.id,
      lines: [
        {
          id: stayId,
          packageId: fullDayHkt,
          kids: 1,
          adults: 0,
          serviceFee: { label: 'Nanny (8h)', amountSatang: b(1600) },
          voucherGift: true,
        },
      ],
      promoCodes: [v.code],
    };
    const priced = await quote(cart);
    expect(priced.json().voucher).toMatchObject({
      applicable: false,
      reason: 'Drop-off on the Golden Ticket is for a child aged 5 or over — under 5 the parent stays',
    });
    const rung = await commit({ id: saleId, ...cart });
    expect(rung.statusCode).toBe(409);
    expect(rung.json().error.code).toBe('VOUCHER_NOT_APPLICABLE');
  });

  it('a sale with no Full Day Pass child on it is refused by name', async () => {
    const { answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const saleId = newId();
    expect((await hold(saleId, v.code)).statusCode).toBe(200);
    const cart = {
      stationId: t1.id,
      lines: [{ id: newId(), packageId: twoHoursHkt, kids: 1, adults: 1 }],
      promoCodes: [v.code],
    };
    const priced = await quote(cart);
    expect(priced.json().voucher).toMatchObject({
      applicable: false,
      reason: 'The Golden Ticket needs one child on a Full Day Pass ticket on this sale',
    });
    expect((await commit({ id: saleId, ...cart })).json().error.code).toBe('VOUCHER_NOT_APPLICABLE');
  });

  it('used once: a second redemption is refused with who, when and where', async () => {
    const { answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const saleId = newId();
    expect((await hold(saleId, v.code)).statusCode).toBe(200);
    expect((await commit({ id: saleId, stationId: t1.id, lines: [parentStays(0)], promoCodes: [v.code] })).statusCode).toBe(200);
    expect((await finalise(saleId)).statusCode).toBe(200);

    const again = await lookup(v.code);
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('ALREADY_REDEEMED');
    expect(again.json().error.message).toMatch(/^Already redeemed on .+ at .+ by .+$/);
    const reheld = await hold(newId(), v.code);
    expect(reheld.statusCode).toBe(409);
    expect(reheld.json().error.code).toBe('ALREADY_REDEEMED');
  });

  it('an unknown code is refused in the counter’s words', async () => {
    const res = await lookup('ZZ99');
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toMatchObject({ code: 'INVALID_CODE', message: 'Invalid code' });
  });
});

describe('refunding the sale that sold it takes the code back', () => {
  const refundOf = (saleId: string, payload: Record<string, unknown>) =>
    ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/refunds`,
      headers: { cookie: manager, 'idempotency-key': newId() },
      payload: { actionId: newId(), reason: 'ZZ TEST Changed their mind', ...payload },
    });
  const voucherRow = async (id: string) => (await ctx.db.select().from(voucher).where(eq(voucher.id, id)))[0]!;

  it('a whole refund voids the code: the till refuses it, and the void is audited with its last four', async () => {
    const { saleId, answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const res = await refundOf(saleId, { mode: 'whole' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().refundStatus).toBe('refunded');
    expect(await voucherRow(v.id)).toMatchObject({ status: 'void', issuedSaleId: saleId, heldSaleId: null });

    const looked = await lookup(v.code);
    expect(looked.statusCode).toBe(409);
    expect(looked.json().error.code).toBe('VOUCHER_VOID');
    const held = await hold(newId(), v.code);
    expect(held.statusCode).toBe(409);
    expect(held.json().error.code).toBe('VOUCHER_VOID');

    const trail = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, v.id), eq(auditLog.action, 'voucher.void')));
    expect(trail).toHaveLength(1);
    expect(trail[0]!.after).toMatchObject({ status: 'void', issuedSaleId: saleId, codeLast4: v.code.slice(-4) });
    expect(JSON.stringify(trail[0])).not.toContain(v.code);
    const [refundAudit] = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, saleId), eq(auditLog.action, 'sale.refund')));
    expect(refundAudit!.after).toMatchObject({ soldVouchersVoided: [{ id: v.id, codeLast4: v.code.slice(-4) }] });
  });

  it('an items refund voids the code only when it names the Golden Ticket’s line', async () => {
    const saleId = newId();
    const rung = await commit({
      id: saleId,
      stationId: t1.id,
      items: [
        { id: newId(), productId: goldenHkt, quantity: 1 },
        { id: newId(), productId: plushHkt, quantity: 1 },
      ],
    });
    expect(rung.statusCode, rung.body).toBe(200);
    const closed = await finalise(saleId);
    expect(closed.statusCode, closed.body).toBe(200);
    const v = (closed.json() as { issuedVouchers: { id: string; code: string }[] }).issuedVouchers[0]!;
    const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
    const goldenLine = lines.find((l) => l.productId === goldenHkt)!;
    const plushLine = lines.find((l) => l.productId === plushHkt)!;

    const plushBack = await refundOf(saleId, { mode: 'items', lineIds: [plushLine.id] });
    expect(plushBack.statusCode, plushBack.body).toBe(200);
    expect(await voucherRow(v.id)).toMatchObject({ status: 'issued' });
    expect((await lookup(v.code)).statusCode).toBe(200);

    const goldenBack = await refundOf(saleId, { mode: 'items', lineIds: [goldenLine.id] });
    expect(goldenBack.statusCode, goldenBack.body).toBe(200);
    expect(await voucherRow(v.id)).toMatchObject({ status: 'void' });
    expect((await lookup(v.code)).json().error.code).toBe('VOUCHER_VOID');
  });

  it('once the code has been used, the refund is refused by name and writes nothing', async () => {
    const { saleId, answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const usedOn = newId();
    expect((await hold(usedOn, v.code)).statusCode).toBe(200);
    expect((await commit({ id: usedOn, stationId: t1.id, lines: [parentStays(0)], promoCodes: [v.code] })).statusCode).toBe(200);
    expect((await finalise(usedOn)).statusCode).toBe(200);

    const res = await refundOf(saleId, { mode: 'whole' });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe('SOLD_VOUCHER_USED');
    expect(res.json().error.message).toMatch(
      new RegExp(`^The Golden Ticket sold on this sale \\(code ending ${v.code.slice(-4)}\\) has already been used .*so it cannot be refunded\\.$`),
    );
    expect(await ctx.db.select().from(refund).where(eq(refund.saleId, saleId))).toEqual([]);
    expect((await ctx.db.select().from(sale).where(eq(sale.id, saleId)))[0]).toMatchObject({ status: 'finalised', refundedSatang: 0 });
    expect(await voucherRow(v.id)).toMatchObject({ status: 'redeemed', saleId: usedOn });

    // Walk 2, X4 — by its item too: the used gift line is never paid back as if unused.
    const giftLine = (await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId)))[0]!;
    const byItem = await refundOf(saleId, { mode: 'items', lineIds: [giftLine.id] });
    expect(byItem.statusCode, byItem.body).toBe(409);
    expect(byItem.json().error.code).toBe('SOLD_VOUCHER_USED');
    expect(await ctx.db.select().from(refund).where(eq(refund.saleId, saleId))).toEqual([]);
    // The sale's detail says it was used, and when, for the refund window to say so.
    const read = (await detail(saleId)).json() as { issuedVouchers: { id: string; status: string; usedOnIssuingSale: boolean; redeemedAt: string | null }[] };
    const sold = read.issuedVouchers.find((x) => x.id === v.id)!;
    expect(sold).toMatchObject({ status: 'redeemed', usedOnIssuingSale: false });
    expect(sold.redeemedAt).toBe((await voucherRow(v.id)).redeemedAt!.toISOString());
    // A custom amount short of the whole stays possible for a manager, as before.
    const amount = await refundOf(saleId, { mode: 'custom', amountSatang: 10_000 });
    expect(amount.statusCode, amount.body).toBe(200);
    expect(await voucherRow(v.id)).toMatchObject({ status: 'redeemed', saleId: usedOn });
  });

  it('while the code is on a sale at a till, the refund is refused and the hold stands', async () => {
    const { saleId, answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const cart = newId();
    expect((await hold(cart, v.code)).statusCode).toBe(200);

    const res = await refundOf(saleId, { mode: 'whole' });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe('SOLD_VOUCHER_HELD');
    expect(await ctx.db.select().from(refund).where(eq(refund.saleId, saleId))).toEqual([]);
    expect(await voucherRow(v.id)).toMatchObject({ status: 'issued', heldSaleId: cart });
  });
});

describe('SCRUM-1203 — undo a ฿0 entry from History', () => {
  const undo = (saleId: string, body: Record<string, unknown>, cookie = manager) =>
    ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/undo-entry`, headers: { cookie }, payload: body });

  /** A Golden Ticket redeemed by its code at the till: the child, one adult and socks at ฿0. */
  async function zeroEntry() {
    const { answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const saleId = newId();
    expect((await hold(saleId, v.code)).statusCode).toBe(200);
    const cart = { stationId: t1.id, socks: SOCKS, lines: [parentStays(1)], promoCodes: [v.code] };
    expect((await commit({ id: saleId, ...cart })).statusCode).toBe(200);
    const closed = await finalise(saleId);
    expect(closed.statusCode, closed.body).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row).toMatchObject({ status: 'finalised', grossSatang: 0 });
    return { saleId, v };
  }

  it('undoes it in one go: the sale reads refunded, the Golden Ticket is unused again and can be redeemed again, one audit record, nothing printed', async () => {
    const { saleId, v } = await zeroEntry();
    const actionId = newId();
    const res = await undo(saleId, { reason: 'Rang up by mistake', actionId });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().refundStatus).toBe('refunded');
    expect(res.json().refund).toMatchObject({ amountSatang: 0, reason: 'Rang up by mistake', tenderAllocation: [] });
    const [after] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(after!.status).toBe('refunded');

    const [code] = await ctx.db.select().from(voucher).where(eq(voucher.id, v.id));
    expect(code).toMatchObject({ status: 'issued', saleId: null, redeemedAt: null });
    const ledger = await ctx.db.select().from(voucherRedemption).where(eq(voucherRedemption.voucherId, v.id));
    expect(ledger.map((r) => [r.kind, r.reason])).toEqual(expect.arrayContaining([['consumed', null], ['released', 'entry_undone']]));

    const audits = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, saleId), eq(auditLog.action, 'sale.entry_undo')));
    expect(audits).toHaveLength(1);
    expect(audits[0]!.before).toMatchObject({ status: 'finalised', refundedSatang: 0 });
    expect(audits[0]!.after).toMatchObject({ status: 'refunded', undoZeroEntry: true, amountSatang: 0, goldenTicketsReturned: [expect.objectContaining({ voucherId: v.id })] });
    // No refund receipt and no drawer copy: no money went back.
    const refundId = res.json().refund.id as string;
    expect(await ctx.db.select().from(printJob).where(eq(printJob.subjectId, refundId))).toEqual([]);
    // The free socks it gave go back on the shelf.
    const socksLines = await ctx.db.select().from(saleLine).where(and(eq(saleLine.saleId, saleId), eq(saleLine.kind, 'socks')));
    expect(socksLines.length).toBeGreaterThan(0);
    const [undoRow] = await ctx.db.select().from(refund).where(eq(refund.saleId, saleId));
    for (const socks of socksLines) {
      expect(undoRow!.lines).toContainEqual(expect.objectContaining({ saleLineId: socks.id, restock: true }));
    }
    // Its wristbands stop.
    const bands = await ctx.db.select().from(band).where(eq(band.saleId, saleId));
    expect(bands.every((row) => row.status !== 'active')).toBe(true);

    // Today's guests no longer count it: its facts read as an undone entry, which counts no guest.
    const facts = (await saleFactsOf(ctx.db, hktId, after!.businessDate)).find((f) => f.saleId === saleId)!;
    expect(facts.entryUndone).toBe(true);
    expect(facts.kids).toBeGreaterThan(0);
    expect(summariseAnalyticsDayV1([facts])).toMatchObject({ guestsKids: 0, guestsAdults: 0 });
    expect(summariseAnalyticsDayV1([{ ...facts, entryUndone: undefined }]).guestsKids).toBe(facts.kids);

    // The same press again answers the undo it recorded and writes nothing more.
    const again = await undo(saleId, { reason: 'Rang up by mistake', actionId });
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json().replay).toBe(true);
    expect(await ctx.db.select().from(refund).where(eq(refund.saleId, saleId))).toHaveLength(1);

    // The family's Golden Ticket can be redeemed again.
    expect((await hold(newId(), v.code)).statusCode).toBe(200);
  });

  it('a sale that took money is refused in plain words: it is a refund', async () => {
    const saleId = newId();
    expect((await commit({ id: saleId, stationId: t1.id, lines: [parentStays(0)] })).statusCode).toBe(200);
    expect((await finalise(saleId)).statusCode).toBe(200);
    const res = await undo(saleId, { reason: 'Rang up by mistake' });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe('ENTRY_UNDO_NOT_ZERO');
    expect(await ctx.db.select().from(refund).where(eq(refund.saleId, saleId))).toEqual([]);
  });

  it('a reason is required, and reception without the right to approve is refused', async () => {
    const { saleId } = await zeroEntry();
    expect((await undo(saleId, { reason: '  ' })).statusCode).toBe(400);
    const res = await undo(saleId, { reason: 'Rang up by mistake' }, till);
    expect(res.statusCode, res.body).toBe(403);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row!.status).toBe('finalised');
  });

  it('a child of the entry in the park on Drop-Off is refused until released; then the undo closes the stay as a refund does', async () => {
    const { answer } = await sellGolden(1);
    const v = answer.issuedVouchers[0]!;
    const stayId = await registerStay(6, 'drop_off');
    const saleId = newId();
    expect((await hold(saleId, v.code)).statusCode).toBe(200);
    const cart = {
      stationId: t1.id,
      lines: [{ id: stayId, packageId: fullDayHkt, kids: 1, adults: 0, serviceFee: { label: 'Drop-off service', amountSatang: b(300) }, voucherGift: true }],
      promoCodes: [v.code],
    };
    expect((await commit({ id: saleId, ...cart })).statusCode).toBe(200);
    expect((await finalise(saleId)).statusCode).toBe(200);
    // The stay as the till files it on the entry that paid for it, then the child checked in.
    await ctx.db.update(checkin).set({ saleId, status: 'in_park', checkedInAt: new Date() }).where(eq(checkin.id, stayId));
    const refused = await undo(saleId, { reason: 'Rang up by mistake' });
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.json().error.code).toBe('ENTRY_UNDO_CHILD_CHECKED_IN');
    expect(refused.json().error.message).toContain('Release the child first');

    await ctx.db.update(checkin).set({ status: 'registered', checkedInAt: null }).where(eq(checkin.id, stayId));
    const res = await undo(saleId, { reason: 'Rang up by mistake' });
    expect(res.statusCode, res.body).toBe(200);
    const [released] = await ctx.db.select().from(checkin).where(eq(checkin.id, stayId));
    expect(released!.saleId).toBeNull();
  });
});
