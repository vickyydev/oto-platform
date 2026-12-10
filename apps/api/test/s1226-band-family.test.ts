import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { band, branch, child, member, station, ticketPackage } from '@oto/db';
import { bandShortCode, newId } from '@oto/shared';
import { RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1226 — THE FAMILY BEHIND A PLAIN WRISTBAND (owner's answer of
 * 11 December 2026). A ticket wristband with no wallet and no stay opens its own
 * F&B order; `GET /wallets/band-family` tells that order the band's member and,
 * on a kid band issued to a saved child, the child's allergy notes.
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
  return { saleId, band: kid!, shortCode: bandShortCode(kid!.code)! };
}

async function familyOf(key: string) {
  const res = await ctx.app.inject({
    method: 'GET',
    url: `/wallets/band-family?${new URLSearchParams({ key, branchId })}`,
    headers: { cookie: reception },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { found: boolean; memberId: string | null; child: { name: string; allergiesMedical: string | null; foodRestrictions: string | null } | null };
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

    expect(await familyOf(kid.shortCode)).toEqual({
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
    expect(await familyOf(ofMember.shortCode)).toEqual({ found: true, memberId, child: null });
    const walkIn = await kidBandOfSale(null);
    expect(await familyOf(walkIn.shortCode)).toEqual({ found: true, memberId: null, child: null });
  });

  it('a key no band of this park carries finds nothing', async () => {
    expect(await familyOf('T1-ZZZZZZ')).toEqual({ found: false, memberId: null, child: null });
  });
});
