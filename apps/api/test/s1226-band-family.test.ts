import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, branch, child, member, product, station, ticketPackage, wallet } from '@oto/db';
import { bandShortCode, mintVoucherQr, newId } from '@oto/shared';
import { createWalletWithGrant } from '../src/services/wallet';
import { RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1226 — THE FAMILY BEHIND A PLAIN WRISTBAND (owner's answer of
 * 11 December 2026). A ticket wristband with no wallet and no stay opens its own
 * F&B order; `GET /wallets/band-family` tells that order the band's member,
 * on a kid band issued to a saved child the child's allergy notes, and the
 * member's credit, which the order spends through the wallet tender as any.
 */

const STORAGE_ENV = {
  MINIO_ENDPOINT: 'localhost',
  MINIO_PORT: '9000',
  MINIO_USE_SSL: 'false',
  MINIO_ACCESS_KEY: 'oto',
  MINIO_SECRET_KEY: 'otosecret123',
  MINIO_BUCKET: 'oto-files-test',
};

let ctx: TestContext;
let reception: string;
let operatorId: string;
let branchId: string;
let stationId: string;
let twoHoursId: string;
let friesId: string;

beforeAll(async () => {
  ctx = await createTestContext({ files: true, env: STORAGE_ENV });
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  branchId = hkt!.id;
  operatorId = hkt!.operatorId;
  const [till] = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T1')));
  stationId = till!.id;
  const pkgs = await ctx.db.select().from(ticketPackage).where(eq(ticketPackage.branchId, branchId));
  twoHoursId = pkgs.find((p) => p.name === '2 Hours Play')!.id;
  const [fries] = await ctx.db.select().from(product).where(and(eq(product.operatorId, operatorId), eq(product.code, 'FB-FRIES')));
  friesId = fries!.id;
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

async function newMember(phone: string): Promise<string> {
  const id = newId();
  await ctx.db.insert(member).values({ id, operatorId, phone, nickname: 'ZZ TEST Family' });
  return id;
}

/** A finalised 1 kid + 1 adult ticket sale; the kid band, which carries no wallet. */
async function kidBandOfSale(memberId: string | null) {
  const saleId = newId();
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/sales',
    headers: { cookie: reception },
    payload: { id: saleId, stationId, ...(memberId ? { memberId } : {}), lines: [{ id: newId(), packageId: twoHoursId, kids: 1, adults: 1 }] },
  });
  expect(res.statusCode, res.body).toBe(200);
  const done = await ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: reception }, payload: {} });
  expect(done.statusCode, done.body).toBe(200);
  const [kid] = await ctx.db.select().from(band).where(and(eq(band.saleId, saleId), eq(band.kind, 'kid')));
  const grants = (done.json() as { grants: { walletId: string; qrCode: string; amountSatang?: number }[] }).grants;
  return { saleId, band: kid!, shortCode: bandShortCode(kid!.code)!, grants };
}

type Credit = { key: string; wallet: { id: string; memberId: string | null; balanceSatang: number }; ledger: unknown[] } | null;

async function familyOf(key: string) {
  const res = await ctx.app.inject({
    method: 'GET',
    url: `/wallets/band-family?${new URLSearchParams({ key, branchId })}`,
    headers: { cookie: reception },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as {
    found: boolean;
    memberId: string | null;
    child: { name: string; allergiesMedical: string | null; foodRestrictions: string | null } | null;
    credit: Credit;
  };
}

describe("a plain wristband's family", () => {
  it("a member's kid band issued to a saved child: the member and the child's allergy notes, joined as a stay's are", async () => {
    const memberId = await newMember('+66800001226');
    const kid = await kidBandOfSale(memberId);
    // The band opens no wallet and no stay: it is the plain band the order opens.
    const scan = await ctx.app.inject({ method: 'GET', url: `/wallets/scan?${new URLSearchParams({ key: kid.shortCode, branchId })}`, headers: { cookie: reception } });
    expect(scan.statusCode).toBe(404);

    const childId = newId();
    await ctx.db.insert(child).values({
      id: childId, memberId, name: 'ZZ TEST Child', allergies: 'ZZ TEST peanut', medicalNotes: 'ZZ TEST inhaler', dietary: 'ZZ TEST no nuts',
    });
    await ctx.db.update(band).set({ childId }).where(eq(band.id, kid.band.id));

    expect(await familyOf(kid.shortCode)).toMatchObject({
      found: true,
      memberId,
      child: { name: 'ZZ TEST Child', allergiesMedical: 'ZZ TEST peanut; ZZ TEST inhaler', foodRestrictions: 'ZZ TEST no nuts' },
    });
  });

  it('a saved child with no notes: the child with nothing to show', async () => {
    const memberId = await newMember('+66800001227');
    const kid = await kidBandOfSale(memberId);
    const childId = newId();
    await ctx.db.insert(child).values({ id: childId, memberId, name: 'ZZ TEST Child' });
    await ctx.db.update(band).set({ childId }).where(eq(band.id, kid.band.id));
    expect((await familyOf(kid.shortCode)).child).toEqual({ name: 'ZZ TEST Child', allergiesMedical: null, foodRestrictions: null });
  });

  it("a member's band with no saved child names the member only; a walk-in band names nobody", async () => {
    const memberId = await newMember('+66800001228');
    const ofMember = await kidBandOfSale(memberId);
    expect(await familyOf(ofMember.shortCode)).toMatchObject({ found: true, memberId, child: null });
    const walkIn = await kidBandOfSale(null);
    expect(await familyOf(walkIn.shortCode)).toEqual({ found: true, memberId: null, child: null, credit: null });
  });

  it('a key no band of this park carries finds nothing', async () => {
    expect(await familyOf('T1-ZZZZZZ')).toEqual({ found: false, memberId: null, child: null, credit: null });
  });
});

describe("a plain wristband of a member's sale offers the member's credit", () => {
  it('the wallet the sale granted the member is offered by its voucher QR, and the order spends it through the wallet tender', async () => {
    const memberId = await newMember('+66800001229');
    const kid = await kidBandOfSale(memberId);
    expect(kid.grants).toHaveLength(1);
    const grant = kid.grants[0]!;
    const [granted] = await ctx.db.select().from(wallet).where(eq(wallet.id, grant.walletId));
    expect(granted!.balanceSatang).toBeGreaterThan(0);

    const family = await familyOf(kid.shortCode);
    expect(family.credit).toMatchObject({ key: grant.qrCode, wallet: { id: grant.walletId, memberId, balanceSatang: granted!.balanceSatang } });
    expect(family.credit!.ledger.length).toBeGreaterThan(0);

    // The order taken against the kid band, paid from the member's credit by the key offered: the existing spend.
    const saleId = newId();
    const order = await ctx.app.inject({
      method: 'POST',
      url: '/sales',
      headers: { cookie: reception },
      payload: { id: saleId, stationId, channel: 'fnb', pickupCode: '12', memberId, items: [{ id: newId(), productId: friesId, quantity: 1 }] },
    });
    expect(order.statusCode, order.body).toBe(200);
    const paid = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/finalise`,
      headers: { cookie: reception },
      payload: { wallet: { key: family.credit!.key, useCredit: true }, actionId: newId() },
    });
    expect(paid.statusCode, paid.body).toBe(200);
    const spent = (paid.json() as { walletSpend?: { walletId: string; amountSatang: number } | null }).walletSpend;
    expect(spent).toMatchObject({ walletId: grant.walletId });
    expect(spent!.amountSatang).toBeGreaterThan(0);
    const [after] = await ctx.db.select().from(wallet).where(eq(wallet.id, grant.walletId));
    expect(after!.balanceSatang).toBe(granted!.balanceSatang - spent!.amountSatang);
    // Audited as every wallet spend is.
    const audited = await ctx.db.select().from(auditLog).where(eq(auditLog.entityId, grant.walletId));
    expect(audited.map((a) => a.action)).toContain('wallet.spend');
  });

  it("this band's own sale's wallet first; a member with no spendable credit is offered none", async () => {
    const memberId = await newMember('+66800001230');
    // An older wallet of the member's with more credit than today's ticket grant.
    const older = mintVoucherQr();
    await ctx.db.transaction((tx) =>
      createWalletWithGrant(tx, { accountId: null, operatorId }, {
        actionId: `s1226:${newId()}`, branchId, memberId, holderName: 'Voucher credit', amountSatang: 900_000, source: 'promo_voucher',
        keys: [{ kind: 'voucher_qr', value: older }],
      }),
    );
    const kid = await kidBandOfSale(memberId);
    expect((await familyOf(kid.shortCode)).credit?.key).toBe(kid.grants[0]!.qrCode);

    // A Drop-Off child's own prepaid food (keyed to the child) is never offered.
    const other = await newMember('+66800001231');
    await ctx.db.transaction((tx) =>
      createWalletWithGrant(tx, { accountId: null, operatorId }, {
        actionId: `s1226:${newId()}`, branchId, memberId: other, holderName: 'ZZ TEST Child', amountSatang: 30_000, source: 'prepaid_food',
        keys: [{ kind: 'child', value: newId() }, { kind: 'voucher_qr', value: mintVoucherQr() }],
      }),
    );
    const otherKid = await kidBandOfSale(null);
    await ctx.db.update(band).set({ memberId: other }).where(eq(band.id, otherKid.band.id));
    expect(await familyOf(otherKid.shortCode)).toMatchObject({ found: true, memberId: other, credit: null });
  });
});
