import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, branch, product, saleLine, station, voucher } from '@oto/db';
import { syncGoldenTicket } from '@oto/db/seed';
import { newId, normalizePhone, type TicketCampaign } from '@oto/shared';
import { CENTRAL_BRANCH_CODE, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';
import { OfflineSalePayloadSchema, replayOfflineSale, type ReplayScope } from '../src/services/payments/offline';

/**
 * SCRUM-1203 — A CAMPAIGN SALE TAKEN OFFLINE IS FILED AS THE TILL RANG IT.
 *
 * The box keeps the till's cart and the platform files it when the box is back
 * online. The offline cart's line dropped the campaign marks the till's own
 * commit carries, so:
 *   - a Golden Ticket sold and entered at once (`goldenSoldNow`) was filed as a
 *     plain entry, and the Golden Ticket code its gift item minted stayed live
 *     and printable after the family had gone in — a second free entry;
 *   - a voucher ticket whose voucher reception collected (`voucherCollected`)
 *     was filed as not collected.
 * Both marks now travel with the offline cart. Invented test data only.
 */

let ctx: TestContext;
let till: string;
let operatorId: string;
let branchId: string;
let stationId: string;
let boxId: string;
let accountId: string;
let giftId: string;
let socksId: string;
type Offered = { id: string; name: string; campaign: TicketCampaign | null };
let offered: Offered[] = [];
const execFileAsync = promisify(execFile);
const GIFT_SATANG = 150_000;

const pkg = (name: string): Offered => {
  const found = offered.find((p) => p.name === name);
  if (!found) throw new Error(`the till's catalogue does not offer ${name}`);
  return found;
};

function replay(lines: Record<string, unknown>[], totalSatang: number) {
  const saleId = newId();
  const scope: ReplayScope = {
    operatorId,
    branchId,
    boxId,
    stationId,
    actorAccountId: accountId,
    occurredAt: new Date(),
    boxSeq: 1,
    eventId: newId(),
    actionId: newId(),
  };
  const payload = OfflineSalePayloadSchema.parse({
    saleId,
    cart: {
      tier: 'tourist',
      lines,
      socks: { addOnId: socksId, unitSatang: 5000, label: 'Regular Socks' },
      expectedTotalSatang: totalSatang,
    },
    tenders: [{ actionId: newId(), methodCode: 'cash', amountSatang: totalSatang }],
  });
  return { saleId, run: ctx.db.transaction((tx) => replayOfflineSale(tx, scope, payload)) };
}

beforeAll(async () => {
  ctx = await createTestContext();
  till = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, CENTRAL_BRANCH_CODE)).limit(1);
  branchId = hkt!.id;
  operatorId = hkt!.operatorId;
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T1'))).limit(1);
  stationId = t1!.id;
  boxId = t1!.boxId!;
  const [reception] = await ctx.db
    .select()
    .from(account)
    .where(and(eq(account.operatorId, operatorId), eq(account.phone, normalizePhone(RECEPTION.phone)!)));
  accountId = reception!.id;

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
  const { stdout } = await execFileAsync(process.execPath, [script, '--branch', CENTRAL_BRANCH_CODE, '--thai-voucher', '200', '--apply'], {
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

describe('SCRUM-1203 — a campaign sale filed from an offline counter', () => {
  it('sell and enter now: the Golden Ticket code the sale minted is used up, not left live', async () => {
    const entry = pkg('Golden Ticket Child + Adult');
    const line = {
      id: newId(), packageId: entry.id, kids: 1, adults: 1, socks: 1, goldenSoldNow: true,
      addOns: [{ id: giftId, name: 'ZZ TEST Golden Gift', unitSatang: GIFT_SATANG, quantity: 1 }],
      lineTotalSatang: GIFT_SATANG,
    };
    const { saleId, run } = replay([line], GIFT_SATANG);
    await expect(run).resolves.toMatchObject({ saleId, finalised: true });
    const rows = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
    expect(rows.find((l) => l.kind === 'kids')!.payload).toMatchObject({ campaign: { goldenSoldNow: true } });
    const minted = await ctx.db.select().from(voucher).where(eq(voucher.issuedSaleId, saleId));
    expect(minted).toHaveLength(1);
    expect(minted[0]).toMatchObject({ status: 'redeemed', saleId });
  });

  it('a voucher ticket whose voucher was collected is filed as collected', async () => {
    const thai = pkg('Thai Kid Voucher 2 Hours');
    const line = { id: newId(), packageId: thai.id, kids: 1, adults: 0, voucherCollected: true };
    const quoted = await ctx.app.inject({
      method: 'POST', url: '/sales/quote', headers: { cookie: till },
      payload: { tier: 'tourist', lines: [line] },
    });
    expect(quoted.statusCode, quoted.body).toBe(200);
    const total = Number(quoted.json().totals.grossSatang);
    const { saleId, run } = replay([{ ...line, lineTotalSatang: total }], total);
    await expect(run).resolves.toMatchObject({ saleId, finalised: true });
    const rows = await ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId));
    expect(rows.find((l) => l.kind === 'kids')!.payload).toMatchObject({ campaign: { voucherRequired: true, voucherCollected: true } });
  });
});
