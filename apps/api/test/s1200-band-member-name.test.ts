import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { branch, member, printJob, station, ticketPackage, wallet } from '@oto/db';
import { mintVoucherQr, newId } from '@oto/shared';
import { buildPrintDocument } from '../src/services/sale-printing';
import { createWalletWithGrant } from '../src/services/wallet';
import { RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1200 — THE NAME ON A WRISTBAND'S TAB: every band of a ticket sale that
 * has a member shows that member's name where the tab's holder is shown (the
 * food station's and the shop's tab, the sale's credit on the till and the
 * receipt, a credit voucher), for bands issued before this rule as well as
 * after it. A sale with no member stays "Walk-in guest"; a booking's band
 * keeps its own words. The name is decided where it is read: the stored row
 * still says "Walk-in guest".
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

type Grant = { walletId: string; qrCode: string; holderName: string | null };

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

async function newMember(nickname: string, phone: string): Promise<string> {
  const id = newId();
  await ctx.db.insert(member).values({ id, operatorId, phone, nickname });
  return id;
}

async function ticketSale(memberId: string | null) {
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
  return { saleId, done: done.json() as { grants: Grant[]; printing: { jobs: { id: string; kind: string }[] } } };
}

async function tabOf(key: string) {
  const res = await ctx.app.inject({ method: 'GET', url: `/wallets/lookup?key=${encodeURIComponent(key)}`, headers: { cookie: reception } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().wallet as { id: string; holderName: string | null; memberId: string | null };
}

describe("a member's ticket sale names its bands by the member", () => {
  it('the tab, the sale’s credit and the receipt show the member’s name; the stored row is unchanged', async () => {
    const memberId = await newMember('ZZ TEST Mum', '+66800000901');
    const { done } = await ticketSale(memberId);
    expect(done.grants).toHaveLength(1);
    const grant = done.grants[0]!;
    expect(grant.holderName).toBe('ZZ TEST Mum');

    // The food station's and the shop's tab read the wallet by its key.
    expect(await tabOf(grant.qrCode)).toMatchObject({ id: grant.walletId, holderName: 'ZZ TEST Mum', memberId });

    // The receipt's credit section.
    const receiptJob = done.printing.jobs.find((j) => j.kind === 'receipt')!;
    const [jobRow] = await ctx.db.select().from(printJob).where(eq(printJob.id, receiptJob.id));
    const doc = await buildPrintDocument(ctx.db, { boxId: jobRow!.boxId, operatorId }, receiptJob.id);
    expect((doc.job.data as { creditVouchers?: { holderName?: string }[] }).creditVouchers?.[0]?.holderName).toBe('ZZ TEST Mum');

    // A credit voucher printed for the wallet on its own.
    const voucherJobId = newId();
    await ctx.db.insert(printJob).values({ ...jobRow!, id: voucherJobId, kind: 'credit_voucher', subjectType: 'wallet', subjectId: grant.walletId });
    const voucher = await buildPrintDocument(ctx.db, { boxId: jobRow!.boxId, operatorId }, voucherJobId);
    expect((voucher.job.data as { holderName?: string }).holderName).toBe('ZZ TEST Mum');

    // Decided where it is read: nothing stored was rewritten.
    const [row] = await ctx.db.select().from(wallet).where(eq(wallet.id, grant.walletId));
    expect(row!.holderName).toBe('Walk-in guest');
  });

  it('a band issued before the rule (stored "Walk-in guest" with the sale’s member) reads the member’s name', async () => {
    const memberId = await newMember('ZZ TEST Dad', '+66800000902');
    const qr = mintVoucherQr();
    const made = await ctx.db.transaction((tx) =>
      createWalletWithGrant(tx, { accountId: null, operatorId }, {
        actionId: `s1200:${newId()}`,
        branchId,
        memberId,
        holderName: 'Walk-in guest',
        amountSatang: 5_000,
        source: 'ticket_sale',
        keys: [{ kind: 'voucher_qr', value: qr }],
      }),
    );
    expect(await tabOf(qr)).toMatchObject({ id: made.wallet.id, holderName: 'ZZ TEST Dad' });
  });

  it('a sale with no member stays "Walk-in guest"', async () => {
    const { done } = await ticketSale(null);
    const grant = done.grants[0]!;
    expect(grant.holderName).toBe('Walk-in guest');
    expect((await tabOf(grant.qrCode)).holderName).toBe('Walk-in guest');
  });

  it('a member whose nickname is only a phone number names nobody: "Walk-in guest"', async () => {
    const memberId = await newMember('0800000903', '+66800000903');
    const { done } = await ticketSale(memberId);
    expect(done.grants[0]!.holderName).toBe('Walk-in guest');
    expect((await tabOf(done.grants[0]!.qrCode)).holderName).toBe('Walk-in guest');
  });

  it('a booking’s band and a child’s own name are unchanged, even with a member on the wallet', async () => {
    const memberId = await newMember('ZZ TEST Aunt', '+66800000904');
    for (const holderName of ['Booking child', 'ZZ TEST Child']) {
      const qr = mintVoucherQr();
      await ctx.db.transaction((tx) =>
        createWalletWithGrant(tx, { accountId: null, operatorId }, {
          actionId: `s1200:${newId()}`,
          branchId,
          memberId,
          holderName,
          amountSatang: 5_000,
          source: 'ticket_sale',
          keys: [{ kind: 'voucher_qr', value: qr }],
        }),
      );
      expect((await tabOf(qr)).holderName).toBe(holderName);
    }
  });
});
