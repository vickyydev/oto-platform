import { and, asc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { band, branch, member, saleLine, station, ticketPackage, wallet, walletEntry, walletKey } from '@oto/db';
import { newId, normaliseBandCode } from '@oto/shared';
import { debitWallet, sharedCreditRefundPolicy } from '../src/services/wallet';
import { ADMIN, createTestContext, signInAs, takeStation, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1205 — THE SHARED EAT & PLAY CREDIT. The food credit the Eat & Play
 * passes of ONE sale earn is ONE wallet, on every band of those passes; the
 * wallet's lock keeps two bands from overdrawing it. A refunded pass takes
 * its share of that credit back from what is unspent, never below ฿0, and the
 * refund is never refused for credit already eaten: `sharedCreditRefundPolicy`
 * is switched on (the owner's decision, 10 Dec 2026). Switched off, the credit
 * stays as a refunded ticket's credit always did (OD-W4). Every other
 * ticket's person keeps a wallet of their own. Driven through the real routes.
 */

let ctx: TestContext;
let cookie: string;
let operatorId: string;
let branchId: string;
let stationId: string;
let twoHoursId: string;
let eatPlayId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  cookie = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  branchId = hkt!.id;
  operatorId = hkt!.operatorId;
  const tills = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.kind, 'till')));
  stationId = (tills.find((s) => s.codePrefix === 'T1') ?? tills[0]!).id;
  const packages = await ctx.db.select().from(ticketPackage).where(eq(ticketPackage.branchId, branchId));
  twoHoursId = packages.find((p) => p.name === '2 Hours Play')!.id;
  eatPlayId = packages.find((p) => p.name === 'Eat & Play Kids Pass')!.id;
  await takeStation(ctx.app, cookie, stationId);
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

type Grant = { walletId: string; creditSatang: number; holderName: string | null };

async function paidSale(lines: Record<string, unknown>[], memberId: string | null) {
  const saleId = newId();
  const made = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie },
    payload: { id: saleId, stationId, ...(memberId ? { memberId } : {}), lines } });
  expect(made.statusCode, made.body).toBe(200);
  const done = await ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie }, payload: { actionId: newId() } });
  expect(done.statusCode, done.body).toBe(200);
  return { saleId, grants: done.json().grants as Grant[] };
}

async function walletOfBand(code: string) {
  const [key] = await ctx.db.select().from(walletKey)
    .where(and(eq(walletKey.operatorId, operatorId), eq(walletKey.kind, 'band'), eq(walletKey.value, normaliseBandCode(code))));
  return key?.walletId ?? null;
}

async function balanceOf(walletId: string) {
  const [row] = await ctx.db.select().from(wallet).where(eq(wallet.id, walletId));
  return row!.balanceSatang;
}

async function bandsByLine(saleId: string) {
  const lines = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
  const cartOf = new Map(lines.map((l) => [l.id, l.cartLineId]));
  const bands = await ctx.db.select().from(band).where(eq(band.saleId, saleId)).orderBy(asc(band.createdAt));
  return bands.map((b) => ({ code: b.code, kind: b.kind, cartLineId: b.saleLineId ? cartOf.get(b.saleLineId) : undefined }));
}

describe('one Eat & Play credit per order', () => {
  it('every Eat & Play band of the sale spends one wallet holding the passes’ credit; another ticket keeps its own', async () => {
    const memberId = newId();
    await ctx.db.insert(member).values({ id: memberId, operatorId, phone: '+66800000951', nickname: 'ZZ TEST Family' });
    const eatA = newId();
    const eatB = newId();
    const play = newId();
    const { saleId, grants } = await paidSale([
      { id: eatA, packageId: eatPlayId, kids: 2, adults: 1 },
      { id: eatB, packageId: eatPlayId, kids: 1, adults: 0 },
      { id: play, packageId: twoHoursId, kids: 1, adults: 1 },
    ], memberId);

    // One grant entry per Eat & Play person, every one on the same wallet.
    const entries = await ctx.db.select().from(walletEntry)
      .where(and(eq(walletEntry.saleId, saleId), eq(walletEntry.kind, 'grant'), eq(walletEntry.source, 'ticket_sale')));
    const shared = entries.filter((e) => (e.payload as { shared?: boolean }).shared === true);
    expect(shared).toHaveLength(4);
    const sharedWalletId = shared[0]!.walletId;
    expect(new Set(shared.map((e) => e.walletId))).toEqual(new Set([sharedWalletId]));
    const pot = shared.reduce((s, e) => s + e.amountSatang, 0);
    expect(await balanceOf(sharedWalletId)).toBe(pot);

    // The sale answers ONE credit for the pot, by the member's name; the
    // regular ticket's adult keeps a wallet of their own.
    const potGrant = grants.find((g) => g.walletId === sharedWalletId)!;
    expect(potGrant).toMatchObject({ creditSatang: pot, holderName: 'ZZ TEST Family' });
    const own = entries.filter((e) => (e.payload as { shared?: boolean }).shared !== true);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((e) => e.walletId !== sharedWalletId)).toBe(true);
    expect(grants.filter((g) => g.walletId === sharedWalletId)).toHaveLength(1);

    // Every band of the two Eat & Play lines is a key of the one wallet.
    const bands = await bandsByLine(saleId);
    const eatBands = bands.filter((b) => b.cartLineId === eatA || b.cartLineId === eatB);
    expect(eatBands).toHaveLength(4);
    for (const b of eatBands) expect(await walletOfBand(b.code)).toBe(sharedWalletId);
    const playAdult = bands.find((b) => b.cartLineId === play && b.kind !== 'kid');
    if (playAdult) expect(await walletOfBand(playAdult.code)).not.toBe(sharedWalletId);

    // A band of the order scanned at the food station shows the shared balance and whose it is.
    const scan = await ctx.app.inject({ method: 'GET', url: `/wallets/lookup?key=${encodeURIComponent(eatBands[3]!.code)}`, headers: { cookie } });
    expect(scan.statusCode, scan.body).toBe(200);
    expect(scan.json().wallet).toMatchObject({ id: sharedWalletId, balanceSatang: pot, holderName: 'ZZ TEST Family' });
  });

  it('two bands spending at the same moment never overdraw the pot', async () => {
    const { saleId } = await paidSale([{ id: newId(), packageId: eatPlayId, kids: 2, adults: 1 }], null);
    const [entry] = await ctx.db.select().from(walletEntry).where(and(eq(walletEntry.saleId, saleId), eq(walletEntry.kind, 'grant')));
    const walletId = entry!.walletId;
    const pot = await balanceOf(walletId);
    const take = Math.floor(pot * 0.6);
    const spend = () => ctx.db.transaction((tx) => debitWallet(tx, { accountId: null, operatorId }, {
      walletId, actionId: `s1205:${newId()}`, amountSatang: take, source: 'fnb_order', branchId,
    }));
    const results = await Promise.allSettled([spend(), spend()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await balanceOf(walletId)).toBe(pot - take);
  });
});

describe('a refunded Eat & Play pass', () => {
  async function refundLine(saleId: string, cartLineId: string) {
    const rows = await ctx.db.select().from(saleLine).where(and(eq(saleLine.saleId, saleId), eq(saleLine.cartLineId, cartLineId)));
    const res = await ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/refunds`, headers: { cookie },
      payload: { mode: 'items', lineIds: rows.map((r) => r.id), reason: 'ZZ TEST refund', actionId: newId() } });
    expect(res.statusCode, res.body).toBe(200);
  }

  async function sharedOf(saleId: string, cartLineId: string) {
    const entries = await ctx.db.select().from(walletEntry)
      .where(and(eq(walletEntry.saleId, saleId), eq(walletEntry.kind, 'grant'), eq(walletEntry.source, 'ticket_sale')));
    const mine = entries.filter((e) => (e.payload as { cartLineId?: string }).cartLineId === cartLineId);
    return { walletId: entries[0]!.walletId, share: mine.reduce((s, e) => s + e.amountSatang, 0) };
  }

  it('is switched on: a refunded Eat & Play pass takes its share back', () => {
    expect(sharedCreditRefundPolicy.takeBack).toBe(true);
  });

  it('switched off, leaves the order’s credit as a refunded ticket’s credit always was (OD-W4)', async () => {
    sharedCreditRefundPolicy.takeBack = false;
    try {
      const keep = newId();
      const back = newId();
      const { saleId } = await paidSale([
        { id: keep, packageId: eatPlayId, kids: 1, adults: 1 },
        { id: back, packageId: eatPlayId, kids: 1, adults: 0 },
      ], null);
      const { walletId } = await sharedOf(saleId, back);
      const before = await balanceOf(walletId);
      await refundLine(saleId, back);
      expect(await balanceOf(walletId)).toBe(before);
      const taken = await ctx.db.select().from(walletEntry).where(and(eq(walletEntry.walletId, walletId), eq(walletEntry.source, 'refund')));
      expect(taken).toEqual([]);
    } finally {
      sharedCreditRefundPolicy.takeBack = true;
    }
  });

  it('a regular ticket’s refund leaves its own credit as it always did', async () => {
    const play = newId();
    const { saleId } = await paidSale([{ id: play, packageId: twoHoursId, kids: 1, adults: 1 }], null);
    const entries = await ctx.db.select().from(walletEntry).where(and(eq(walletEntry.saleId, saleId), eq(walletEntry.kind, 'grant')));
    const ids = [...new Set(entries.map((e) => e.walletId))];
    const before = await ctx.db.select().from(wallet).where(inArray(wallet.id, ids));
    await refundLine(saleId, play);
    const after = await ctx.db.select().from(wallet).where(inArray(wallet.id, ids));
    expect(after.map((w) => w.balanceSatang)).toEqual(before.map((w) => w.balanceSatang));
  });

  describe('with the take-back switched on, as it is', () => {

  it('takes its share back from what is unspent', async () => {
    const keep = newId();
    const back = newId();
    const { saleId } = await paidSale([
      { id: keep, packageId: eatPlayId, kids: 1, adults: 1 },
      { id: back, packageId: eatPlayId, kids: 1, adults: 0 },
    ], null);
    const { walletId, share } = await sharedOf(saleId, back);
    const before = await balanceOf(walletId);
    await refundLine(saleId, back);
    expect(await balanceOf(walletId)).toBe(before - share);
    const taken = await ctx.db.select().from(walletEntry).where(and(eq(walletEntry.walletId, walletId), eq(walletEntry.source, 'refund')));
    expect(taken.map((e) => e.amountSatang)).toEqual([-share]);
  });

  it('when the family has already eaten part of it, takes what is left and leaves the pot at ฿0, never below', async () => {
    const keep = newId();
    const back = newId();
    const { saleId } = await paidSale([
      { id: keep, packageId: eatPlayId, kids: 1, adults: 1 },
      { id: back, packageId: eatPlayId, kids: 1, adults: 0 },
    ], null);
    const { walletId, share } = await sharedOf(saleId, back);
    const pot = await balanceOf(walletId);
    // The family eats all but ฿100 of the pot.
    await ctx.db.transaction((tx) => debitWallet(tx, { accountId: null, operatorId }, {
      walletId, actionId: `s1205:${newId()}`, amountSatang: pot - 10_000, source: 'fnb_order', branchId,
    }));
    expect(share).toBeGreaterThan(10_000);
    await refundLine(saleId, back);
    expect(await balanceOf(walletId)).toBe(0);
    const taken = await ctx.db.select().from(walletEntry).where(and(eq(walletEntry.walletId, walletId), eq(walletEntry.source, 'refund')));
    expect(taken.map((e) => e.amountSatang)).toEqual([-10_000]);
  });

  it('refunding just the paid adult takes only adult credit, leaving the children’s credit in the pot', async () => {
    const pass = newId();
    const { saleId } = await paidSale([{ id: pass, packageId: eatPlayId, kids: 2, adults: 1 }], null);
    const entries = await ctx.db.select().from(walletEntry)
      .where(and(eq(walletEntry.saleId, saleId), eq(walletEntry.kind, 'grant'), eq(walletEntry.source, 'ticket_sale')));
    const adultShare = entries.filter((entry) => (entry.payload as { role?: string }).role === 'adult')
      .reduce((sum, entry) => sum + entry.amountSatang, 0);
    const walletId = entries[0]!.walletId;
    const before = await balanceOf(walletId);
    expect(adultShare).toBeGreaterThan(0);
    expect(before).toBeGreaterThan(adultShare);
    const parts = await ctx.db.select().from(saleLine)
      .where(and(eq(saleLine.saleId, saleId), eq(saleLine.cartLineId, pass)));
    const adult = parts.find((part) => part.kind === 'adults_paid' && part.grossSatang > 0)!;
    const child = parts.find((part) => part.kind === 'kids')!;
    const returnPart = (id: string) => ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/refunds`, headers: { cookie },
      payload: { mode: 'items', lineIds: [id], reason: 'ZZ TEST refund', actionId: newId() } });
    const first = await returnPart(adult.id);
    expect(first.statusCode, first.body).toBe(200);
    expect(await balanceOf(walletId)).toBe(before - adultShare);
    const rest = await returnPart(child.id);
    expect(rest.statusCode, rest.body).toBe(200);
    expect(await balanceOf(walletId)).toBe(0);
  });

  it('selecting the child ticket also refunds its paid adult and preserves the other ticket’s credit', async () => {
    const returned = newId();
    const kept = newId();
    const { saleId } = await paidSale([
      { id: returned, packageId: eatPlayId, kids: 2, adults: 1 },
      { id: kept, packageId: eatPlayId, kids: 1, adults: 0 },
    ], null);
    const { walletId, share } = await sharedOf(saleId, kept);
    const parts = await ctx.db.select().from(saleLine)
      .where(and(eq(saleLine.saleId, saleId), eq(saleLine.cartLineId, returned)));
    const child = parts.find((part) => part.kind === 'kids')!;
    const adult = parts.find((part) => part.kind === 'adults_paid' && part.grossSatang > 0)!;
    const res = await ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/refunds`, headers: { cookie },
      payload: { mode: 'items', lineIds: [child.id], reason: 'ZZ TEST refund', actionId: newId() } });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().refund.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ saleLineId: child.id }), expect.objectContaining({ saleLineId: adult.id }),
    ]));
    expect(share).toBeGreaterThan(0);
    expect(await balanceOf(walletId)).toBe(share);
  });

  it('a regular ticket’s refund still leaves its own credit as it always did', async () => {
    const play = newId();
    const { saleId } = await paidSale([{ id: play, packageId: twoHoursId, kids: 1, adults: 1 }], null);
    const entries = await ctx.db.select().from(walletEntry).where(and(eq(walletEntry.saleId, saleId), eq(walletEntry.kind, 'grant')));
    const ids = [...new Set(entries.map((e) => e.walletId))];
    const before = await ctx.db.select().from(wallet).where(inArray(wallet.id, ids));
    await refundLine(saleId, play);
    const after = await ctx.db.select().from(wallet).where(inArray(wallet.id, ids));
    expect(after.map((w) => w.balanceSatang)).toEqual(before.map((w) => w.balanceSatang));
  });
  });
});
