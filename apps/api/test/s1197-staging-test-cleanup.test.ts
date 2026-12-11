import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { box, branch, product, station, ticketPackage } from '@oto/db';
import { syncGoldenTicket } from '@oto/db/seed';
import { businessDate, newId, parseDayStart } from '@oto/shared';
import type { DirectoryEventEditAnswer, DirectoryEventEditBody, DirectoryOutcome, OtoAppDirectory } from '../src/services/otoapp-directory';
import { ADMIN, BRANCH_MANAGER, RECEPTION, createTestContext, leaveTestStation, signInAs, takeStation, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1197 — THE STAGING TEST-RECORD CLEAN-UP (tools/data/staging-test-cleanup.mjs), proved on a
 * scratch database with the platform's and the OTO App's migrations.
 *
 * Two counters of one park, each with the same kinds of records made through the api's own routes:
 * a member with a child, a ticket sale with bands and food credit, a food sale refunded, a shop sale,
 * a Golden Ticket sold and redeemed, a party booked with a cash deposit and then cancelled.
 *   Till 1 holds the test records ("ZZ TEST" member, "ZZ TEST Host" party);
 *   Till 2 holds the ones that must stay ("ZZ KEEP" member and party), and one "ZZ TEST" member
 *   who bought at Till 2, whom the tool must refuse.
 * The tool runs dry (nothing changes), then with --apply (Till 1's named records and everything
 * hanging off them are gone; every other row is as it was; the reads still answer), then again
 * through its command line (nothing left, exit 0).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the report is read field by field below
type Report = Record<string, any>;
// @ts-expect-error -- plain JavaScript tool, no declarations
const tool = (await import('../../../tools/data/staging-test-cleanup.mjs')) as {
  cleanUp: (client: pg.Client, opts: Record<string, unknown>) => Promise<{ refused: string | null; report: Report }>;
  planLines: (report: Record<string, unknown>) => string[];
  parseReceipts: (spec: string) => string[];
};
const TOOL = fileURLToPath(new URL('../../../tools/data/staging-test-cleanup.mjs', import.meta.url));

let ctx: TestContext;
let url: string;
let central: string;
let operatorId: string;
let T: string;
let t1: typeof station.$inferSelect;
let t2: typeof station.$inferSelect;
let fullDay: string;
let plush: string;
let hotdog: string;
let golden: string;
let till1: string;
let till2: string;
let manager1: string;
let manager2: string;
let admin: string;
let appPool: pg.Pool;
const appTenant = newId();
const appCentral = newId();

/* eslint-disable @typescript-eslint/no-explicit-any -- the OTO App's own types, imported at run time */
interface AppWrites {
  findTenantEvent(db: pg.Pool, tenantId: string, eventId: string): Promise<any>;
  editPartyEvent(pool: pg.Pool, event: any, input: DirectoryEventEditBody): Promise<any>;
}
/* eslint-enable @typescript-eslint/no-explicit-any */
let appWrites: AppWrites;
const unused = async () => ({ ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const });
const directory: OtoAppDirectory = {
  configured: true,
  checkinAttendee: unused,
  addAttendee: unused,
  async editEvent(eventId, body): Promise<DirectoryOutcome<DirectoryEventEditAnswer>> {
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    const outcome = await appWrites.editPartyEvent(appPool, event, body);
    if (outcome.ok) return { ok: true, status: outcome.status, body: outcome.body };
    return { ok: false, status: outcome.status, code: `OTOAPP_${String(outcome.error).toUpperCase()}`, message: outcome.message, retryable: outcome.status >= 500 };
  },
};

/** One array parameter (drizzle spreads a JavaScript array into a list). */
const pgArray = (xs: string[]) => `{${xs.join(',')}}`;

async function call(method: 'GET' | 'POST', cookie: string, path: string, payload?: Record<string, unknown>) {
  const res = await ctx.app.inject({ method, url: path, headers: { cookie }, ...(payload ? { payload } : {}) });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers of several routes, read field by field
  return { status: res.statusCode, body: res.json() as any, text: res.body };
}

async function ok(method: 'GET' | 'POST', cookie: string, path: string, payload?: Record<string, unknown>) {
  const res = await call(method, cookie, path, payload);
  expect(res.status, `${method} ${path}: ${res.text}`).toBe(200);
  return res.body;
}

async function newMember(cookie: string, phone: string, nickname: string, child: string) {
  const id = newId();
  await ok('POST', cookie, '/members', { id, phone, nickname });
  await ok('POST', cookie, `/members/${id}/children`, { id: newId(), name: child, ageYears: 6, allergies: 'ZZ TEST peanuts' });
  return id;
}

async function sell(cookie: string, stationId: string, payload: Record<string, unknown>) {
  const id = newId();
  await ok('POST', cookie, '/sales', { id, stationId, ...payload });
  const closed = await ok('POST', cookie, `/sales/${id}/finalise`, {});
  return { id, closed };
}

/** The same set of records at one counter. */
async function recordsAt(o: { till: string; manager: string; stationId: string; memberId: string; ticketMemberId: string; host: string; booking: string }) {
  const sales: string[] = [];
  sales.push((await sell(o.till, o.stationId, { memberId: o.ticketMemberId, lines: [{ id: newId(), packageId: fullDay, kids: 1, adults: 1 }] })).id);
  const food = await sell(o.till, o.stationId, { memberId: o.memberId, channel: 'fnb', pickupCode: '77', items: [{ id: newId(), productId: hotdog, quantity: 1 }] });
  sales.push(food.id);
  await leaveTestStation(ctx.app, o.till);
  await takeStation(ctx.app, o.manager, o.stationId);
  await ok('POST', o.manager, `/sales/${food.id}/refunds`, { mode: 'whole', reason: 'ZZ TEST refund', actionId: newId() });
  await leaveTestStation(ctx.app, o.manager);
  await takeStation(ctx.app, o.till, o.stationId);
  sales.push((await sell(o.till, o.stationId, { memberId: o.memberId, items: [{ id: newId(), productId: plush, quantity: 1 }] })).id);
  const sold = await sell(o.till, o.stationId, { items: [{ id: newId(), productId: golden, quantity: 1 }] });
  sales.push(sold.id);
  const code = (sold.closed.issuedVouchers as { code: string }[])[0]!.code;
  const redeemId = newId();
  await ok('POST', o.till, `/sales/${redeemId}/vouchers`, { code });
  await ok('POST', o.till, '/sales', {
    id: redeemId,
    stationId: o.stationId,
    lines: [{ id: newId(), packageId: fullDay, kids: 1, adults: 1, socks: 0, voucherGift: true }],
    promoCodes: [code],
  });
  await ok('POST', o.till, `/sales/${redeemId}/finalise`, {});
  sales.push(redeemId);

  // A party in the OTO App, as a till books it, with a ฿100 cash deposit at this counter, then cancelled.
  const eventId = newId();
  await ctx.db.execute(sql`
    insert into otoapp.core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      child_name, booking_name, parent_name, whatsapp_phone_e164, num_children, num_adults, status, booking_number)
    values (${eventId}, ${appTenant}, ${appCentral}, 'birthday', ${`${o.host} party`}, ${T}, '13:00', '16:00',
      'ZZ Kid', ${o.host}, ${o.host}, '+66800000000', 10, 4, 'upcoming', ${o.booking})`);
  await ctx.db.execute(sql`
    insert into zz_party_contract.event_packages values (${eventId}, ${central}::uuid, ${T}::date, '13:00'::time, '16:00'::time,
      ${JSON.stringify({ name: 'ZZ Party', hours: 3, kids_included: 10, adults_included: 4, socks_included: -1, price_weekday_satang: 1_000_000, price_weekend_satang: 1_200_000, extra_child_weekday_satang: 100_000, extra_child_weekend_satang: 100_000, extra_adult_weekday_satang: 30_000, extra_adult_weekend_satang: 30_000, included_lines: [] })}::jsonb,
      ${JSON.stringify({ kids_expected: 10, adults_expected: 4 })}::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      ${JSON.stringify({ kids_food_time: '14:00', adults_food_time: '14:30', ready_offset_minutes: 20, slips_time: '11:00' })}::jsonb)`);
  await ok('POST', o.till, `/parties/${eventId}/deposits`, {
    branchId: central, stationId: o.stationId, paymentId: newId(), actionId: newId(), amountSatang: 10_000,
    tender: { method: 'cash', kind: 'cash', tenderedSatang: 10_000 },
  });
  await ctx.db.execute(sql`update otoapp.core_events set status = 'cancelled' where id = ${eventId}`);
  return { sales, eventId };
}

/** Every row of every table, as text, by table. */
async function snapshot(): Promise<Map<string, Set<string>>> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const { rows: tables } = await c.query<{ t: string }>(`
      select quote_ident(table_schema) || '.' || quote_ident(table_name) as t from information_schema.tables
       where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema', 'drizzle')`);
    const out = new Map<string, Set<string>>();
    for (const { t } of tables) {
      const { rows } = await c.query<{ r: string }>(`select to_jsonb(x)::text as r from ${t} x`);
      out.set(t, new Set(rows.map((r) => r.r)));
    }
    return out;
  } finally {
    await c.end();
  }
}

async function runTool(opts: Record<string, unknown>, apply: boolean) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query('begin');
    const result = await tool.cleanUp(c, opts);
    await c.query(apply && !result.refused ? 'commit' : 'rollback');
    return result;
  } catch (error) {
    await c.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    await c.end();
  }
}

let mine: { sales: string[]; eventId: string };
let kept: { sales: string[]; eventId: string };
let memberTest: string;
let memberKeep: string;
let memberElsewhere: string;
let receipts: string[];
let keptReceipt: string;
let opts: Record<string, unknown>;

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  central = hkt!.id;
  operatorId = hkt!.operatorId;
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  // The station the checks used on staging has a name of its own; here Till 1 takes one.
  await ctx.db.update(station).set({ name: 'ZZ TEST SCRUM-1197 till' }).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  t1 = (await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1'))))[0]!;
  t2 = (await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T2'))))[0]!;
  for (const s of [t1, t2]) if (s!.boxId) await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, s!.boxId));
  const packages = await ctx.db.select().from(ticketPackage).where(eq(ticketPackage.operatorId, operatorId));
  fullDay = packages.find((p) => p.branchId === central && p.name === 'Full Day Pass')!.id;
  const products = await ctx.db.select().from(product).where(and(eq(product.operatorId, operatorId), eq(product.branchId, central)));
  const plushRow = products.find((p) => p.code === 'MR-PLUSH')!;
  plush = plushRow.id;
  hotdog = products.find((p) => p.code === 'FB-HOTDOG')!.id;
  golden = newId();
  await ctx.db.insert(product).values({ id: golden, operatorId, branchId: central, categoryId: plushRow.categoryId, kind: 'merch', code: 'CF-TK-GOLDEN', name: 'Golden Ticket', priceSatang: 150_000 });
  await syncGoldenTicket(ctx.db);

  till1 = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  await takeStation(ctx.app, till1, t1!.id);
  till2 = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  await takeStation(ctx.app, till2, t2!.id);
  manager1 = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  manager2 = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);

  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(/* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href)) as AppWrites;
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1197')`);
  await ctx.db.execute(sql`insert into otoapp.branches (id, tenant_id, name, address, core_branch_id) values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central})`);
  await ctx.db.execute(
    sql.raw(`
    create schema zz_party_contract;
    create table zz_party_contract.event_packages (
      event_id varchar not null, core_branch_id uuid, party_date date, start_time time, end_time time,
      package jsonb, counts jsonb, add_ons jsonb, entertainment jsonb, set_menu jsonb, bar_items jsonb, kitchen jsonb);
    drop view if exists otoapp_v.event_packages;
    create view otoapp_v.event_packages as
      select p.*, jsonb_build_object('deposit_satang', coalesce(ev.deposit_satang, 0), 'pos_sale_id', null) as settlement
        from zz_party_contract.event_packages p left join otoapp_v.events ev on ev.id::varchar = p.event_id;`),
  );
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;

  memberTest = await newMember(till1, '0800001971', 'ZZ TEST Guardian', 'ZZ TEST Child');
  memberKeep = await newMember(till2, '0800001972', 'ZZ KEEP Guardian', 'ZZ KEEP Child');
  memberElsewhere = await newMember(till2, '0800001973', 'ZZ TEST Night 901', 'ZZ TEST Night Child');
  mine = await recordsAt({ till: till1, manager: manager1, stationId: t1!.id, memberId: memberTest, ticketMemberId: memberTest, host: 'ZZ TEST Host', booking: 'B-9001' });
  kept = await recordsAt({ till: till2, manager: manager2, stationId: t2!.id, memberId: memberKeep, ticketMemberId: memberElsewhere, host: 'ZZ KEEP Host', booking: 'B-9002' });

  const { rows } = await ctx.db.execute<{ id: string; receipt_number: string }>(sql`select id::text, receipt_number from pos.sale where receipt_number is not null`);
  const receiptOf = new Map(rows.map((r) => [r.id, r.receipt_number]));
  receipts = mine.sales.map((id) => receiptOf.get(id)!);
  keptReceipt = receiptOf.get(kept.sales[0]!)!;
  opts = {
    station: t1!.name,
    branch: 'hkt-central',
    receipts: [...receipts, keptReceipt, 'ZZ-000999'],
    memberPrefix: 'ZZ TEST',
    bookings: ['B-9001', 'B-9002'],
    schemaApp: 'otoapp',
  };
}, 600_000);

afterAll(async () => {
  await appPool?.end();
  await ctx?.close();
  await teardownAll();
});

describe('SCRUM-1197 — the staging test-record clean-up', () => {
  it('reads a receipt range and a list', () => {
    expect(tool.parseReceipts('Z718-000013..Z718-000015,Z718-R-000011')).toEqual(['Z718-000013', 'Z718-000014', 'Z718-000015', 'Z718-R-000011']);
    expect(() => tool.parseReceipts('Z718-000013..Z719-000015')).toThrow();
  });

  it('the dry run removes nothing and says what it would remove and refuse', async () => {
    const before = await snapshot();
    const dry = await runTool(opts, false);
    expect(dry.refused).toBeNull();
    const lines = tool.planLines(dry.report);
    console.log(lines.join('\n'));
    expect(dry.report.sales.map((s: { receipt: string }) => s.receipt).sort()).toEqual([...receipts].sort());
    expect(dry.report.members.map((m: { name: string }) => m.name)).toEqual(['ZZ TEST Guardian']);
    expect(dry.report.bookings.map((b: { reference: string; status: string }) => [b.reference, b.status])).toEqual([['B-9001', 'cancelled']]);
    const refused = dry.report.refused.map((r: { what: string }) => r.what);
    expect(refused).toEqual(expect.arrayContaining([`receipt ${keptReceipt}`, 'receipt ZZ-000999', 'member "ZZ TEST Night 901"', 'booking B-9002']));
    expect(dry.report.refunds).toHaveLength(1);
    expect(dry.report.counts.find((c: { table: string }) => c.table === 'pos.sale').rows).toBe(receipts.length);
    expect(dry.report.audit).toBeGreaterThan(0);
    expect(dry.report.marked.length).toBeGreaterThan(0);
    const after = await snapshot();
    for (const [t, rows] of before) expect([...(after.get(t) ?? [])].sort(), t).toEqual([...rows].sort());
  });

  it('--apply removes Till 1’s named records and what hangs off them, and nothing else', async () => {
    const level = async () =>
      Number((await ctx.db.execute<{ q: number }>(sql`
        select coalesce(sum(l.quantity), 0)::int as q from pos.stock_level l
         where l.stock_item_id in (select m.stock_item_id from pos.stock_movement m where m.sale_id::text = any(${pgArray([...mine.sales, ...kept.sales])}::text[]))`)).rows[0]!.q);
    const levelBefore = await level();
    const before = await snapshot();
    const done = await runTool(opts, true);
    expect(done.refused).toBeNull();
    const after = await snapshot();

    // What must stay is byte-identical: no row naming a kept record was removed or changed.
    const keptIds = [...kept.sales, kept.eventId, memberKeep, memberElsewhere, t2!.id];
    // The two tables the tool writes on purpose: the recompute marks, and the shop item's level.
    const changedTables = new Set(['analytics.dirty_date', 'pos.stock_level']);
    expect(await level(), 'the removed shop sale’s unit is back on the shelf').toBe(levelBefore + 1);
    for (const [t, rows] of before) {
      const now = after.get(t)!;
      if (!changedTables.has(t)) for (const r of now) expect(rows.has(r), `${t} gained or changed a row: ${r.slice(0, 200)}`).toBe(true);
      for (const r of rows) {
        if (now.has(r)) continue;
        for (const id of keptIds) expect(r.includes(id), `${t}: a removed row names kept record ${id}: ${r.slice(0, 300)}`).toBe(false);
      }
    }

    // What had to go is gone.
    const count = async (q: ReturnType<typeof sql>) => Number((await ctx.db.execute<{ n: number }>(q)).rows[0]!.n);
    expect(await count(sql`select count(*)::int as n from pos.sale where id::text = any(${pgArray(mine.sales)}::text[])`)).toBe(0);
    expect(await count(sql`select count(*)::int as n from pos.sale where id::text = any(${pgArray(kept.sales)}::text[])`)).toBe(kept.sales.length);
    expect(await count(sql`select count(*)::int as n from crm.member where id = ${memberTest}`)).toBe(0);
    expect(await count(sql`select count(*)::int as n from crm.child where member_id = ${memberTest}`)).toBe(0);
    expect(await count(sql`select count(*)::int as n from crm.member where id in (${memberKeep}, ${memberElsewhere})`)).toBe(2);
    expect(await count(sql`select count(*)::int as n from otoapp.core_events where id = ${mine.eventId}`)).toBe(0);
    expect(await count(sql`select count(*)::int as n from otoapp.core_events where id = ${kept.eventId}`)).toBe(1);
    expect(await count(sql`select count(*)::int as n from pos.party_payment where otoapp_event_id = ${mine.eventId}`)).toBe(0);
    expect(await count(sql`select count(*)::int as n from pos.party_payment where otoapp_event_id = ${kept.eventId}`)).toBe(1);
    expect(await count(sql`select count(*)::int as n from promo.voucher_redemption where sale_id::text = any(${pgArray(mine.sales)}::text[])`)).toBe(0);
    expect(await count(sql`select count(*)::int as n from core.audit_log where entity_id = any(${pgArray(mine.sales)}::text[])`)).toBe(0);
    expect(await count(sql`select count(*)::int as n from edge.print_job where subject_id = any(${pgArray(mine.sales)}::text[])`)).toBe(0);
    expect(await count(sql`select count(*)::int as n from analytics.dirty_date where branch_id = ${central} and business_date = ${T}::date and kind = 'sales'`)).toBe(1);
    // The append-only ledgers are guarded again.
    expect(await count(sql`select count(*)::int as n from pg_trigger where (tgname like '%append_only%' or tgname like '%freeze%') and tgenabled = 'D'`)).toBe(0);

    // The reads of the branch still answer.
    const history = await ok('GET', till1, `/sales?branchId=${central}&businessDate=${T}&limit=200`);
    expect(JSON.stringify(history)).not.toContain(mine.sales[0]);
    await ok('GET', till1, `/checkin/today?branchId=${central}`);
    await ok('GET', till1, `/events?branchId=${central}&date=${T}`);
    await ok('GET', till1, `/branches/${central}/end-of-day?date=${T}`);
    await ok('GET', admin, `/analytics/summary?branches=${central}&from=${T}&to=${T}&group=total`);
  });

  it('a second run, from its command line, finds nothing left and exits 0', () => {
    const args = [TOOL, '--database-url', url, '--station', t1!.name, '--branch', 'hkt-central', '--receipts', receipts.join(','), '--member-prefix', 'ZZ TEST', '--bookings', 'B-9001', '--apply'];
    const run = spawnSync(process.execPath, args, { encoding: 'utf8' });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toContain('staging-test-cleanup: removed');
    expect(run.stdout).toContain('sales (0):');
    expect(run.stdout).toContain('members (0):');
    expect(run.stdout).toContain('party bookings (0):');
    const missing = spawnSync(process.execPath, [TOOL, '--station', 'x', '--member-prefix', 'ZZ TEST'], { encoding: 'utf8' });
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain('never read from the environment');
  });
});
