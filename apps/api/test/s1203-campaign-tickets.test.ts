import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { band, branch, product, sale, saleLine, station, ticketPackage } from '@oto/db';
import { analyticsSaleRevenueV1, businessDate, newId, parseDayStart, summariseAnalyticsDayV1, type TicketCampaign } from '@oto/shared';
import { ADMIN, CENTRAL_BRANCH_CODE, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';
import { planBands } from '../src/services/bands';
import { saleFactsOf } from '../src/services/analytics-rollup';
import { TICKET_NOT_ON_SALE, VOUCHER_NOT_COLLECTED } from '../src/services/campaigns';

/**
 * SCRUM-1203 — CAMPAIGN TICKETS at the platform: the catalogue the till reads,
 * and the sale rules a campaign adds (dates, voucher, fixed rate, group sale,
 * the two Golden Ticket options). A regular ticket is priced and sold exactly
 * as before.
 */

let ctx: TestContext;
let till: string;
let admin: string;
let operatorId: string;
let branchId: string;
let stationId: string;
let today: string;
let regularId: string;
const execFileAsync = promisify(execFile);

const flat = (satang: number) => ({ weekday: satang, weekend: satang });
const shiftDay = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const campaignOf = (over: Partial<TicketCampaign> = {}): TicketCampaign => ({
  name: 'ZZ TEST Campaign',
  mode: 'standard',
  validFrom: null,
  validUntil: null,
  voucherRequired: false,
  fixedTier: null,
  goldenOption: null,
  ...over,
});

async function mkPackage(
  name: string,
  campaign: TicketCampaign | null,
  over: Partial<typeof ticketPackage.$inferInsert> = {},
): Promise<string> {
  const id = newId();
  await ctx.db.insert(ticketPackage).values({
    id,
    operatorId,
    branchId,
    name,
    durationLabel: '2 Hours',
    hours: 2,
    prices: { tourist: flat(30000), expat: flat(30000), thai: flat(30000) },
    gateAccess: false,
    active: true,
    campaign,
    ...over,
  });
  return id;
}

const quote = (payload: Record<string, unknown>) =>
  ctx.app.inject({ method: 'POST', url: '/sales/quote', headers: { cookie: till }, payload: { stationId, ...payload } });
const commit = (payload: Record<string, unknown>) =>
  ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie: till }, payload: { stationId, ...payload } });
const finalise = (saleId: string) =>
  ctx.app.inject({ method: 'POST', url: `/sales/${saleId}/finalise`, headers: { cookie: till } });

async function linesOf(saleId: string) {
  return ctx.db.select().from(saleLine).where(eq(saleLine.saleId, saleId)).orderBy(asc(saleLine.lineNo));
}

beforeAll(async () => {
  ctx = await createTestContext();
  till = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, CENTRAL_BRANCH_CODE)).limit(1);
  branchId = hkt!.id;
  operatorId = hkt!.operatorId;
  today = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [t1] = await ctx.db
    .select()
    .from(station)
    .where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T1')))
    .limit(1);
  stationId = t1!.id;
  const [regular] = await ctx.db
    .select()
    .from(ticketPackage)
    .where(and(eq(ticketPackage.branchId, branchId), eq(ticketPackage.name, '2 Hours Play')))
    .limit(1);
  regularId = regular!.id;
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

describe('SCRUM-1203 — the catalogue the till reads', () => {
  it('offers only switched-on tickets inside their dates; Admin still lists them all', async () => {
    const inDates = await mkPackage('ZZ TEST Emirates 1 Hour', campaignOf({ name: 'ZZ TEST Emirates', validUntil: shiftDay(today, 30) }));
    const ended = await mkPackage('ZZ TEST Ended', campaignOf({ name: 'ZZ TEST Ended', validUntil: shiftDay(today, -1) }));
    const future = await mkPackage('ZZ TEST Future', campaignOf({ name: 'ZZ TEST Future', validFrom: shiftDay(today, 1) }));
    const lastDay = await mkPackage('ZZ TEST Last Day', campaignOf({ name: 'ZZ TEST Last Day', validFrom: today, validUntil: today }));
    const off = await mkPackage('ZZ TEST Switched Off', null, { active: false });

    const tillRead = await ctx.app.inject({
      method: 'GET',
      url: `/branches/${branchId}/ticket-packages?includeSupervision=1`,
      headers: { cookie: till },
    });
    expect(tillRead.statusCode, tillRead.body).toBe(200);
    const offered = tillRead.json().packages as { id: string; campaign: TicketCampaign | null }[];
    const ids = offered.map((p) => p.id);
    expect(ids).toContain(inDates);
    expect(ids).toContain(lastDay);
    expect(ids).toContain(regularId);
    expect(ids).not.toContain(ended);
    expect(ids).not.toContain(future);
    expect(ids).not.toContain(off);
    expect(offered.find((p) => p.id === inDates)!.campaign).toMatchObject({ name: 'ZZ TEST Emirates', mode: 'standard' });
    expect(offered.find((p) => p.id === regularId)!.campaign).toBeNull();

    const adminRead = await ctx.app.inject({ method: 'GET', url: `/branches/${branchId}/ticket-packages`, headers: { cookie: admin } });
    expect(adminRead.statusCode, adminRead.body).toBe(200);
    const listed = (adminRead.json().packages as { id: string }[]).map((p) => p.id);
    for (const id of [inDates, ended, future, off]) expect(listed).toContain(id);
  });

  it('Admin writes a campaign and switches a ticket off; a campaign ending before it starts is refused', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: `/branches/${branchId}/ticket-packages`,
      headers: { cookie: admin },
      payload: {
        name: 'ZZ TEST School Admission',
        durationLabel: 'Full Day',
        hours: 8,
        prices: { tourist: flat(25000) },
        campaign: campaignOf({ name: 'ZZ TEST School Admission', mode: 'group', validUntil: '2026-12-31' }),
      },
    });
    expect(created.statusCode, created.body).toBe(200);
    const id = created.json().id as string;
    const off = await ctx.app.inject({
      method: 'PATCH',
      url: `/branches/${branchId}/ticket-packages/${id}`,
      headers: { cookie: admin },
      payload: { active: false },
    });
    expect(off.statusCode, off.body).toBe(200);
    const [row] = await ctx.db.select().from(ticketPackage).where(eq(ticketPackage.id, id));
    expect(row!.active).toBe(false);
    expect(row!.campaign).toMatchObject({ mode: 'group', validUntil: '2026-12-31' });

    const backwards = await ctx.app.inject({
      method: 'PATCH',
      url: `/branches/${branchId}/ticket-packages/${id}`,
      headers: { cookie: admin },
      payload: { campaign: campaignOf({ validFrom: '2026-12-31', validUntil: '2026-12-01' }) },
    });
    expect(backwards.statusCode, backwards.body).toBe(400);
  });
});

describe('SCRUM-1203 — the sale rules a campaign adds', () => {
  it('refuses a campaign ticket outside its dates, and a switched-off ticket as before', async () => {
    const ended = await mkPackage('ZZ TEST Ended Sale', campaignOf({ name: 'ZZ TEST Ended Sale', validUntil: shiftDay(today, -1) }));
    const res = await quote({ lines: [{ id: newId(), packageId: ended, kids: 1, adults: 1 }] });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe(TICKET_NOT_ON_SALE);

    const off = await mkPackage('ZZ TEST Off Sale', null, { active: false });
    const refused = await quote({ lines: [{ id: newId(), packageId: off, kids: 1, adults: 1 }] });
    expect(refused.statusCode, refused.body).toBe(400);
    expect(refused.json().error.message).toContain('no longer available');
  });

  it('sells a group by number of children: no phone, no registration, one band per child, counted as guests', async () => {
    const group = await mkPackage(
      'ZZ TEST International Admission',
      campaignOf({ name: 'ZZ TEST International Admission', mode: 'group' }),
      { prices: { tourist: flat(20000) } },
    );
    const saleId = newId();
    const rung = await commit({ id: saleId, tier: 'tourist', lines: [{ id: newId(), packageId: group, kids: 12, adults: 0 }] });
    expect(rung.statusCode, rung.body).toBe(200);
    const lines = await linesOf(saleId);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => l.ticketPackageId === group)).toBe(true);
    expect(lines[0]!.kidCount).toBe(12);
    expect((lines[0]!.payload as { campaign?: { mode: string } }).campaign?.mode).toBe('group');
    // SCRUM-1203 — nobody passes the gates without a band: one per child.
    expect(planBands(lines).map((b) => b.kind)).toEqual(Array(12).fill('kid'));

    const closed = await finalise(saleId);
    expect(closed.statusCode, closed.body).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row!.status).toBe('finalised');
    expect(row!.grossSatang).toBe(12 * 20000);
    expect(row!.customerPhone).toBeNull();
    const facts = (await saleFactsOf(ctx.db, branchId, row!.businessDate)).find((f) => f.saleId === saleId);
    expect(facts).toMatchObject({ kids: 12, adults: 0 });
    // Admission revenue, not merchandise: a ticket sale, counted under Tickets
    // on Today and the Reports, its children counted as guests.
    expect(facts!.kind).toBe('ticket');
    expect(analyticsSaleRevenueV1(facts!)).toMatchObject({ bucket: 'tickets', amountSatang: 12 * 20000 });
    expect(summariseAnalyticsDayV1([facts!])).toMatchObject({ ticketsSatang: 12 * 20000, merchSatang: 0, guestsKids: 12 });

    // SCRUM-1203 — its adults are accompanying adults, included at ฿0.
    const withAdult = await quote({ tier: 'tourist', lines: [{ id: newId(), packageId: group, kids: 3, adults: 1 }] });
    expect(withAdult.statusCode, withAdult.body).toBe(200);
    expect(Number(withAdult.json().totals.grossSatang)).toBe(3 * 20000);
  });

  it('refuses a voucher ticket until the voucher is collected, and prices it at its fixed rate', async () => {
    const voucher = await mkPackage(
      'ZZ TEST Thai Kid Voucher',
      campaignOf({ name: 'ZZ TEST Thai Kid Voucher', voucherRequired: true, fixedTier: 'thai' }),
      {
        prices: { thai: flat(20000), tourist: flat(45000) },
        adultRules: { thai: { kind: 'free_adults', freeAdults: 1, overflow: 'same_as_kid' } },
      },
    );
    const line = { id: newId(), packageId: voucher, kids: 1, adults: 1 };
    // A quote prices it before the voucher is ticked; ringing it up is refused.
    const quoted = await quote({ lines: [line] });
    expect(quoted.statusCode, quoted.body).toBe(200);
    expect(Number(quoted.json().totals.subtotalSatang)).toBe(20000);
    const refusedId = newId();
    const refused = await commit({ id: refusedId, lines: [line] });
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.json().error.code).toBe(VOUCHER_NOT_COLLECTED);
    expect(await ctx.db.select().from(sale).where(eq(sale.id, refusedId))).toHaveLength(0);

    const saleId = newId();
    const rung = await commit({ id: saleId, lines: [{ ...line, voucherCollected: true }] });
    expect(rung.statusCode, rung.body).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    // The order's rate is the default (tourist); the line is priced at Thai.
    expect(row!.grossSatang).toBe(20000);
    const lines = await linesOf(saleId);
    const kidsRow = lines.find((l) => l.kind === 'kids')!;
    expect(kidsRow.payload).toMatchObject({ campaign: { voucherRequired: true, voucherCollected: true, fixedTier: 'thai' } });
  });

  it('Golden Ticket "Child + Adult": one child and one adult at zero, nothing else', async () => {
    const golden = await mkPackage(
      'ZZ TEST Golden Child + Adult',
      campaignOf({ name: 'ZZ TEST Golden Ticket Entry', voucherRequired: true, goldenOption: 'child_adult' }),
      {
        // The regular ticket of the same length (2 Hours Play) is what the
        // forgone value is read from; the real entry is a Full Day.
        hours: 2,
        durationLabel: '2 Hours',
        prices: { tourist: flat(0), expat: flat(0), thai: flat(0) },
        adultRules: {
          tourist: { kind: 'free_adults', freeAdults: 1, overflow: 'same_as_kid' },
          expat: { kind: 'free_adults', freeAdults: 1, overflow: 'same_as_kid' },
          thai: { kind: 'free_adults', freeAdults: 1, overflow: 'same_as_kid' },
        },
      },
    );
    const ok = await quote({ lines: [{ id: newId(), packageId: golden, kids: 1, adults: 1, voucherCollected: true }] });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(Number(ok.json().totals.grossSatang)).toBe(0);

    // Sold: nothing charged, and what it gave away is recorded on the line.
    const regular = await quote({ lines: [{ id: newId(), packageId: regularId, kids: 1, adults: 1 }] });
    expect(regular.statusCode, regular.body).toBe(200);
    const saleId = newId();
    const rung = await commit({ id: saleId, lines: [{ id: newId(), packageId: golden, kids: 1, adults: 1, voucherCollected: true }] });
    expect(rung.statusCode, rung.body).toBe(200);
    const kidsRow = (await linesOf(saleId)).find((l) => l.kind === 'kids')!;
    expect(kidsRow.payload).toMatchObject({
      campaign: {
        goldenOption: 'child_adult',
        forgoneSatang: Number(regular.json().totals.subtotalSatang),
        forgoneBasisPackageId: regularId,
      },
    });
    const twoKids = await quote({ lines: [{ id: newId(), packageId: golden, kids: 2, adults: 1, voucherCollected: true }] });
    expect(twoKids.statusCode, twoKids.body).toBe(400);
  });

  it('Golden Ticket "Child + Drop-Off": one child, the Drop-Off or the Nanny included at zero', async () => {
    const golden = await mkPackage(
      'ZZ TEST Golden Child + Drop-Off',
      campaignOf({ name: 'ZZ TEST Golden Ticket Entry', voucherRequired: true, goldenOption: 'child_dropoff' }),
      { hours: 8, durationLabel: 'Full Day', prices: { tourist: flat(0), expat: flat(0), thai: flat(0) } },
    );
    const dropOff = await quote({
      lines: [{
        id: newId(), packageId: golden, kids: 1, adults: 0, voucherCollected: true,
        doorChoice: { service: 'drop_off' }, serviceFee: { label: 'Drop-off', amountSatang: 50000 },
      }],
    });
    expect(dropOff.statusCode, dropOff.body).toBe(200);
    expect(Number(dropOff.json().totals.grossSatang)).toBe(0);
    const nanny = await quote({
      lines: [{
        id: newId(), packageId: golden, kids: 1, adults: 0, voucherCollected: true,
        doorChoice: { service: 'nanny' }, serviceFee: { label: 'Nanny (8h)', amountSatang: 120000 },
      }],
    });
    expect(nanny.statusCode, nanny.body).toBe(200);
    expect(Number(nanny.json().totals.grossSatang)).toBe(0);
    // As the till sends it: the Nanny named, no fee on the line.
    const nannyAsSent = await quote({
      lines: [{ id: newId(), packageId: golden, kids: 1, adults: 0, voucherCollected: true, doorChoice: { service: 'nanny' } }],
    });
    expect(nannyAsSent.statusCode, nannyAsSent.body).toBe(200);
    expect(Number(nannyAsSent.json().totals.grossSatang)).toBe(0);
    // Nobody is admitted on it without the Drop-Off form: a child alone with no
    // registration is refused, as on any ticket (SCRUM-478).
    const alone = await commit({ id: newId(), lines: [{ id: newId(), packageId: golden, kids: 1, adults: 0, voucherCollected: true }] });
    expect(alone.statusCode, alone.body).toBe(409);
    const withAdult = await quote({ lines: [{ id: newId(), packageId: golden, kids: 1, adults: 1, voucherCollected: true }] });
    expect(withAdult.statusCode, withAdult.body).toBe(400);
  });

  it('the set-up script creates the five campaigns once, never invents a price, and is safe to run twice', async () => {
    const url = (ctx.db as unknown as { $client: { options: { connectionString: string } } }).$client.options.connectionString;
    const script = fileURLToPath(new URL('../../../tools/data/campaign-tickets-setup.mjs', import.meta.url));
    const run = (extra: string[]) =>
      execFileAsync(process.execPath, [script, '--branch', CENTRAL_BRANCH_CODE, '--school', '250', '--thai-voucher', '200', ...extra], {
        env: { ...process.env, DATABASE_URL: url },
      });
    const names = [
      'School Admission Ticket', 'International Admission Ticket', 'Emirates 1 Hour', 'Emirates 2 Hours',
      'Emirates Full Day', 'Thai Kid Voucher 2 Hours', 'Golden Ticket Child + Adult', 'Golden Ticket Child + Drop-Off',
    ];
    const rowsOf = async () =>
      (await ctx.db.select().from(ticketPackage).where(eq(ticketPackage.branchId, branchId)))
        .filter((r) => names.includes(r.name) && r.archivedAt === null);

    const dry = await run([]);
    expect(dry.stdout).toContain('DRY RUN');
    expect(await rowsOf()).toHaveLength(0);

    await run(['--apply']);
    await run(['--apply']);
    const rows = await rowsOf();
    expect(rows).toHaveLength(names.length);
    const byName = new Map(rows.map((r) => [r.name, r]));
    expect(byName.get('School Admission Ticket')).toMatchObject({ active: true, campaign: { mode: 'group' } });
    expect((byName.get('School Admission Ticket')!.prices as Record<string, { weekday: number }>).tourist!.weekday).toBe(25000);
    // No price given: created switched off, with no price at all.
    expect(byName.get('International Admission Ticket')).toMatchObject({ active: false, prices: {} });
    expect(byName.get('Emirates 1 Hour')).toMatchObject({ active: false, campaign: { name: 'Emirates Campaign', validUntil: '2026-12-31' } });
    expect(byName.get('Thai Kid Voucher 2 Hours')).toMatchObject({
      active: true,
      campaign: { voucherRequired: true, fixedTier: 'thai' },
    });
    expect(byName.get('Golden Ticket Child + Drop-Off')).toMatchObject({ active: true, campaign: { goldenOption: 'child_dropoff' } });
    expect((byName.get('Golden Ticket Child + Adult')!.prices as Record<string, { weekday: number }>).tourist!.weekday).toBe(0);
  });

  it('a regular ticket sells exactly as before: its own rate, bands owed, no campaign on the line', async () => {
    const saleId = newId();
    const rung = await commit({ id: saleId, lines: [{ id: newId(), packageId: regularId, kids: 1, adults: 1 }] });
    expect(rung.statusCode, rung.body).toBe(200);
    const lines = await linesOf(saleId);
    expect(lines.every((l) => !(l.payload as { campaign?: unknown } | null)?.campaign)).toBe(true);
    expect(planBands(lines).map((b) => b.kind).sort()).toEqual(['adult', 'kid']);
    // Still refused for a child alone with no registration (SCRUM-478).
    const alone = await commit({ id: newId(), lines: [{ id: newId(), packageId: regularId, kids: 1, adults: 0 }] });
    expect(alone.statusCode, alone.body).toBe(409);
  });
});

/**
 * SCRUM-1203 — END TO END, AS THE TILL SELLS THEM. The set-up script makes the
 * campaign tickets; every call after it is the one the till makes: the
 * catalogue read with the supervision settings (`catalogApi.packages`), the
 * commit at Pay with the cart nested under `cart` and no phone
 * (`buildCartPayload`, `salesApi.commit`), each line at its own rate with the
 * till's own figure and the voucher tick, and the cash press
 * (`salesApi.finalise`).
 */
describe('SCRUM-1203 — the set-up script\'s campaigns, sold as the till sells them', () => {
  type Offered = { id: string; name: string; hours: number; durationLabel: string; campaign: TicketCampaign | null };
  let offered: Offered[] = [];
  const pkg = (name: string): Offered => {
    const found = offered.find((p) => p.name === name);
    if (!found) throw new Error(`the till's catalogue does not offer ${name}`);
    return found;
  };
  /** One cart line as `buildCartPayload` writes it. */
  const tillLine = (p: Offered, tier: string, kids: number, adults: number, lineTotalSatang: number, extra: Record<string, unknown> = {}) => ({
    id: newId(), packageId: p.id, packageName: p.name, tier, kids, adults, socks: 0, addOns: [],
    serviceFee: null, foodProvision: null, promoItem: null, lineTotalSatang,
    stayHours: p.hours, stayDurationLabel: p.durationLabel, ...extra,
  });
  const tillCart = (tier: string, lines: Record<string, unknown>[]) =>
    ({ branchId, stationId, channel: 'till', tier, lines, promos: [], manualDiscounts: [] });
  const tillQuote = (tier: string, lines: Record<string, unknown>[]) =>
    ctx.app.inject({ method: 'POST', url: '/sales/quote', headers: { cookie: till }, payload: tillCart(tier, lines) });
  const tillCommit = (saleId: string, tier: string, lines: Record<string, unknown>[]) => {
    const actionId = `pay-${saleId}`;
    return ctx.app.inject({
      method: 'POST',
      url: '/sales',
      headers: { cookie: till, 'idempotency-key': `sale:${saleId}`, 'x-oto-action-id': actionId },
      payload: { id: saleId, actionId, occurredAt: new Date().toISOString(), finalise: false, cart: tillCart(tier, lines) },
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
  const bandsOf = (saleId: string) => ctx.db.select().from(band).where(eq(band.saleId, saleId));

  beforeAll(async () => {
    // The set-up script, run as the job runs it: School and the Thai Kid
    // Voucher priced, Emirates priced with its last day yesterday, the two
    // Golden Ticket entries at ฿0. Safe after the run above: it updates, never duplicates.
    const url = (ctx.db as unknown as { $client: { options: { connectionString: string } } }).$client.options.connectionString;
    const script = fileURLToPath(new URL('../../../tools/data/campaign-tickets-setup.mjs', import.meta.url));
    const { stdout } = await execFileAsync(
      process.execPath,
      [script, '--branch', CENTRAL_BRANCH_CODE, '--school', '250', '--thai-voucher', '200',
        '--emirates-1h', '300', '--emirates-until', shiftDay(today, -1), '--apply'],
      { env: { ...process.env, DATABASE_URL: url } },
    );
    expect(stdout).toContain('APPLIED');
    const read = await ctx.app.inject({
      method: 'GET',
      url: `/branches/${branchId}/ticket-packages?includeSupervision=1`,
      headers: { cookie: till },
    });
    expect(read.statusCode, read.body).toBe(200);
    offered = read.json().packages as Offered[];
  }, 120_000);

  it('the till\'s catalogue read offers the campaigns on sale today, each with its campaign', () => {
    expect(pkg('School Admission Ticket').campaign).toEqual({
      name: 'School Admission Ticket', mode: 'group', validFrom: null, validUntil: null,
      voucherRequired: false, fixedTier: null, goldenOption: null,
    });
    expect(pkg('Thai Kid Voucher 2 Hours').campaign).toMatchObject({ name: 'Thai Kid Voucher', mode: 'standard', voucherRequired: true, fixedTier: 'thai' });
    expect(pkg('Golden Ticket Child + Adult').campaign).toMatchObject({ name: 'Golden Ticket Entry', voucherRequired: true, goldenOption: 'child_adult' });
    expect(pkg('Golden Ticket Child + Drop-Off').campaign).toMatchObject({ name: 'Golden Ticket Entry', voucherRequired: true, goldenOption: 'child_dropoff' });
    expect(pkg('2 Hours Play').campaign).toBeNull();
    const names = offered.map((p) => p.name);
    // Past its last day, and switched off for want of a price: not offered.
    expect(names).not.toContain('Emirates 1 Hour');
    expect(names).not.toContain('International Admission Ticket');
  });

  it('a group sale: children by number, no phone, rate tourist, paid in cash, one band per child, counted as guests', async () => {
    const school = pkg('School Admission Ticket');
    const saleId = newId();
    const rung = await tillCommit(saleId, 'tourist', [tillLine(school, 'tourist', 15, 0, 15 * 25000)]);
    expect(rung.statusCode, rung.body).toBe(200);
    const paid = await tillCash(saleId, 15 * 25000);
    expect(paid.statusCode, paid.body).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row!.status).toBe('finalised');
    expect(row!.grossSatang).toBe(15 * 25000);
    expect(row!.customerPhone).toBeNull();
    // SCRUM-1203 — one kids band per child, so the group passes the gates.
    expect((await bandsOf(saleId)).map((b) => b.kind)).toEqual(Array(15).fill('kid'));
    const facts = (await saleFactsOf(ctx.db, branchId, row!.businessDate)).find((f) => f.saleId === saleId);
    expect(facts).toMatchObject({ kids: 15, adults: 0 });
  });

  it('a voucher ticket is refused without the tick and sold with it, at its fixed rate', async () => {
    const voucher = pkg('Thai Kid Voucher 2 Hours');
    // The till's engine and the platform price a line with the same shared
    // engine; the quote's figure for the line stands in for the till's.
    const { lineTotalSatang: _unpriced, ...line } = tillLine(voucher, 'thai', 1, 1, 0);
    const quoted = await tillQuote('tourist', [line]);
    expect(quoted.statusCode, quoted.body).toBe(200);
    const figure = Number(quoted.json().lineTotals[line.id]);
    const gross = Number(quoted.json().totals.grossSatang);
    // The kid at the Thai rate (฿200) whatever the order's rate.
    expect(figure).toBeGreaterThanOrEqual(20000);

    const refusedId = newId();
    const refused = await tillCommit(refusedId, 'tourist', [{ ...line, lineTotalSatang: figure }]);
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.json().error.code).toBe(VOUCHER_NOT_COLLECTED);
    expect(refused.json().error.message).toContain('needs the guest\'s physical voucher');
    expect(await ctx.db.select().from(sale).where(eq(sale.id, refusedId))).toHaveLength(0);

    const saleId = newId();
    const rung = await tillCommit(saleId, 'tourist', [{ ...line, lineTotalSatang: figure, voucherCollected: true }]);
    expect(rung.statusCode, rung.body).toBe(200);
    const paid = await tillCash(saleId, gross);
    expect(paid.statusCode, paid.body).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row!.status).toBe('finalised');
    expect(row!.grossSatang).toBe(gross);
    expect(row!.customerPhone).toBeNull();
  });

  it('a ticket past its last day is refused, in plain words', async () => {
    const [ended] = await ctx.db
      .select()
      .from(ticketPackage)
      .where(and(eq(ticketPackage.branchId, branchId), eq(ticketPackage.name, 'Emirates 1 Hour')));
    expect(ended!.active).toBe(true);
    const p = { id: ended!.id, name: ended!.name, hours: ended!.hours, durationLabel: ended!.durationLabel, campaign: null };
    const res = await tillCommit(newId(), 'tourist', [tillLine(p, 'tourist', 1, 1, 30000)]);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe(TICKET_NOT_ON_SALE);
    expect(res.json().error.message).toBe('"Emirates 1 Hour" is not on sale today. Nothing was saved.');
  });

  it('Golden Ticket Entry: Child + Adult closes at ฿0; Child + Drop-Off is quoted at ฿0 with the till\'s ฿0 figure', async () => {
    const adult = pkg('Golden Ticket Child + Adult');
    const saleId = newId();
    const rung = await tillCommit(saleId, 'tourist', [tillLine(adult, 'tourist', 1, 1, 0, { voucherCollected: true })]);
    expect(rung.statusCode, rung.body).toBe(200);
    // A ฿0 sale is closed at the confirm press with no tender.
    const closed = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/finalise`,
      headers: { cookie: till },
      payload: { actionId: `confirm-${saleId}` },
    });
    expect(closed.statusCode, closed.body).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row!.status).toBe('finalised');
    expect(row!.grossSatang).toBe(0);

    // The drop-off line as the till holds it once the form is done: the
    // drop-off included, so no fee on the line and a ฿0 figure.
    const drop = pkg('Golden Ticket Child + Drop-Off');
    const dq = await tillQuote('tourist', [
      tillLine(drop, 'tourist', 1, 0, 0, { voucherCollected: true, doorChoice: { service: 'drop_off', arrival: 'now' } }),
    ]);
    expect(dq.statusCode, dq.body).toBe(200);
    expect(Number(dq.json().totals.grossSatang)).toBe(0);
    // A till holding the drop-off fee in its figure disagrees with the platform and is refused.
    const withFee = await tillQuote('tourist', [
      tillLine(drop, 'tourist', 1, 0, 50000, {
        voucherCollected: true,
        doorChoice: { service: 'drop_off', arrival: 'now' },
        serviceFee: { label: 'Drop-off service', amountSatang: 50000 },
      }),
    ]);
    expect(withFee.statusCode, withFee.body).toBe(409);
    expect(withFee.json().error.code).toBe('SALE_LINE_PRICE_MISMATCH');
  });

  it('Golden Ticket Entry, Child + Adult with its free socks: ฿0, the socks on the sale at ฿0, one kid and one adult band', async () => {
    const adult = pkg('Golden Ticket Child + Adult');
    // The counter's socks as the till names them: the branch's socks product,
    // the one the set-up script made free on the ticket.
    const [socks] = await ctx.db.select().from(product).where(eq(product.code, 'AO-SOCKS')).limit(1);
    expect(socks).toBeDefined();
    const cartSocks = { socks: { addOnId: socks!.id, unitSatang: 5000, label: 'Regular Socks' } };
    // The line as the till builds it: the free pair the ticket's free items give (`buildGoldenLine`).
    const line = tillLine(adult, 'tourist', 1, 1, 0, { voucherCollected: true, socks: 1 });
    const quoted = await ctx.app.inject({ method: 'POST', url: '/sales/quote', headers: { cookie: till }, payload: { ...tillCart('tourist', [line]), ...cartSocks } });
    expect(quoted.statusCode, quoted.body).toBe(200);
    expect(Number(quoted.json().totals.grossSatang)).toBe(0);
    const saleId = newId();
    const rung = await ctx.app.inject({
      method: 'POST',
      url: '/sales',
      headers: { cookie: till, 'idempotency-key': `sale:${saleId}`, 'x-oto-action-id': `pay-${saleId}` },
      payload: { id: saleId, actionId: `pay-${saleId}`, occurredAt: new Date().toISOString(), finalise: false, cart: { ...tillCart('tourist', [line]), ...cartSocks } },
    });
    expect(rung.statusCode, rung.body).toBe(200);
    const closed = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/finalise`,
      headers: { cookie: till },
      payload: { actionId: `confirm-${saleId}` },
    });
    expect(closed.statusCode, closed.body).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row!.grossSatang).toBe(0);
    const rows = await linesOf(saleId);
    const socksRow = rows.find((l) => l.kind === 'socks');
    expect(socksRow, JSON.stringify(rows.map((l) => l.kind))).toBeDefined();
    expect(Number(socksRow!.quantity)).toBe(1);
    expect(Number(socksRow!.grossSatang)).toBe(0);
    const kidsRow = rows.find((l) => l.kind === 'kids')!;
    expect(kidsRow.payload).toMatchObject({ campaign: { goldenOption: 'child_adult' } });
    expect(planBands(rows).map((b) => b.kind).sort()).toEqual(['adult', 'kid']);
    // Minted at the ฿0 close as at a paid one: one kid band and one adult band.
    expect((await bandsOf(saleId)).map((b) => b.kind).sort()).toEqual(['adult', 'kid']);
  });

  it('an ordinary ticket sale is unchanged: paid in cash, its bands minted', async () => {
    const regular = pkg('2 Hours Play');
    const { lineTotalSatang: _unpriced, ...line } = tillLine(regular, 'tourist', 1, 1, 0);
    const quoted = await tillQuote('tourist', [line]);
    expect(quoted.statusCode, quoted.body).toBe(200);
    const figure = Number(quoted.json().lineTotals[line.id]);
    const gross = Number(quoted.json().totals.grossSatang);
    const saleId = newId();
    const rung = await tillCommit(saleId, 'tourist', [{ ...line, lineTotalSatang: figure }]);
    expect(rung.statusCode, rung.body).toBe(200);
    const paid = await tillCash(saleId, gross);
    expect(paid.statusCode, paid.body).toBe(200);
    const [row] = await ctx.db.select().from(sale).where(eq(sale.id, saleId));
    expect(row!.status).toBe('finalised');
    const lines = await linesOf(saleId);
    expect(lines.every((l) => !(l.payload as { campaign?: unknown } | null)?.campaign)).toBe(true);
    expect((await bandsOf(saleId)).length).toBeGreaterThan(0);
  });
});
