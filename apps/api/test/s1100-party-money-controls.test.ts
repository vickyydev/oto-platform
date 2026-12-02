import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog, box, branch, partyEdit, station } from '@oto/db';
import {
  PARTY_BILLING_BATCH_MAX,
  PARTY_DEPOSIT_EDIT_REFUSED,
  PartyBillingAnswerSchema,
  PartyBillingBatchAnswerSchema,
  ROLE_BUNDLES,
  addDaysToIsoDate,
  businessDate,
  newId,
  parseDayStart,
  type EventDetailAnswer,
  type PartyBillingAnswer,
  type PartyBillingBatchAnswer,
  type PartyLineSource,
  type PartySettleAnswer,
  type PartyStoredEditFields,
  type PartyWriteAnswer,
} from '@oto/shared';
import { otoAppProvisionKeyDigest } from '../src/lib/otoapp-provision-keys';
import type {
  DirectoryEventEditAnswer,
  DirectoryEventEditBody,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { batchItemOf } from '../src/services/party-billing';
import {
  ADMIN,
  BRANCH_MANAGER,
  CENTRAL_BRANCH_CODE,
  RECEPTION,
  SECOND_OPERATOR_NAME,
  branchIdByCode,
  createTestContext,
  operatorIdByName,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1100 (story H, part 1) — THE POS'S MONEY CONTROLS, H2 and H4.
 *
 * BUILD_PLAN.md §3.3 (D34 A, "Edit party closes the back door") and §3.4 (D7,
 * D26, D31, "the billing answer names its lines; one batch read"):
 *
 *   H2 — the base price, the deposit and its date are a manager's. Reception,
 *        who hold `pos:party:update` and take a deposit at the counter, cannot
 *        change any of the three by any door: `PATCH /parties/:id` refuses the
 *        whole edit in words, saves and sends nothing, and audits the refusal;
 *        the OTO App's own write of a till's edit (its `eventWrites.ts`, run
 *        here against its own tables) refuses them without the platform's
 *        manager mark, and takes a deposit FACT (money the platform took)
 *        without one. A manager's edit is written back marked, and stays marked
 *        when a later edit carries it.
 *   H4 — every quote and sale line of `GET /otoapp/parties/:eventId/billing`
 *        names its source (the package, an add-on, a show, the BEO's kitchen or
 *        bar lines with who they are for), and `GET /otoapp/parties/billing`
 *        answers each party's deposit and still to pay as the single read does,
 *        a deposit taken at the POS whose write-back waits included: one
 *        figure everywhere. At most one month of parties per read.
 */

const KEY = 'zz-test-private-party-money-key-1100';
const OTHER_KEY = 'zz-test-other-operator-party-money-key-1100';

let ctx: TestContext;
let central: string;
let operatorId: string;
let till: string;
let reception: string;
let manager: string;
let admin: string;
let T: string;
let appPool: pg.Pool;

const appTenant = newId();
const appCentral = newId();

const FLORESTA = {
  template_id: '391b269d-159a-4039-89a2-51ac132da747',
  name: 'ZZ TEST Floresta Birthday',
  hours: 3,
  kids_included: 10,
  adults_included: 4,
  socks_included: -1,
  price_weekday_satang: 1_690_000,
  price_weekend_satang: 2_090_000,
  extra_child_weekday_satang: 130_000,
  extra_child_weekend_satang: 150_000,
  extra_adult_weekday_satang: 35_000,
  extra_adult_weekend_satang: 50_000,
  included_lines: [{ label: "Kids' table reserved for 3 hours" }],
};

/** An add-on, a billed show, and the BEO's kitchen plan: a set-menu dish, a kids' extra, the adults' preorder, a bar extra. */
const ADD_ONS = [{ template_id: 'zz-addon-face', name: 'ZZ TEST Face painting', qty: 1, unit_price_satang: 50_000, fnb_credit_satang: 0, prints_voucher: false }];
const SHOWS = [
  {
    template_id: 'zz-show-magic',
    name: 'ZZ TEST Magic show',
    category: 'show',
    duration_minutes: 30,
    age_range: null,
    max_kids: 20,
    price_satang: 300_000,
    extra_children: 0,
    extra_child_price_satang: null,
  },
];
const KITCHEN_PLAN = {
  version: 1,
  lines: [
    { line_id: 'zz-set-pizza', product_code: null, name: 'ZZ TEST Pizza', qty: 2, source: 'set_menu', audience: 'kids' },
    { line_id: 'zz-kids-fruit', product_code: null, name: 'ZZ TEST Fruit plate', qty: 2, source: 'extra', audience: 'kids', unit_price_satang: 10_000 },
    { line_id: 'zz-adults-padthai', product_code: null, name: 'ZZ TEST Pad Thai', qty: 4, source: 'extra', audience: 'adults', unit_price_satang: 25_000 },
  ],
  bar_lines: [{ line_id: 'zz-bar-lemonade', product_code: null, name: 'ZZ TEST Lemonade jug', qty: 2, source: 'extra', unit_price_satang: 15_000 }],
  cake: null,
};

// --- The OTO App's directory, from its own source ------------------------------

interface AppEvent {
  id: string;
  tenantId: string;
  isCamp: boolean;
  branchTimezone: string;
  isParty?: boolean;
}
type AppOutcome<T> = { ok: true; status: number; body: T } | { ok: false; status: number; error: string; message: string };
interface AppWrites {
  findTenantEvent(db: pg.Pool, tenantId: string, eventId: string): Promise<AppEvent | null>;
  editPartyEvent(pool: pg.Pool, event: AppEvent, input: DirectoryEventEditBody): Promise<AppOutcome<DirectoryEventEditAnswer>>;
}
let appWrites: AppWrites;

type Plan = 'app' | 'unreachable';
const editPlan: Plan[] = [];
const editCalls: Array<{ eventId: string; body: DirectoryEventEditBody }> = [];

const unused = async () =>
  ({ ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const });

const directory: OtoAppDirectory = {
  configured: true,
  checkinAttendee: unused,
  addAttendee: unused,
  async editEvent(eventId, body): Promise<DirectoryOutcome<DirectoryEventEditAnswer>> {
    editCalls.push({ eventId, body });
    if ((editPlan.shift() ?? 'app') === 'unreachable') {
      return { ok: false, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'The OTO App did not answer', retryable: true };
    }
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    const outcome = await appWrites.editPartyEvent(appPool, event, body);
    if (outcome.ok) return { ok: true, status: outcome.status, body: outcome.body };
    return { ok: false, status: outcome.status, code: `OTOAPP_${outcome.error.toUpperCase()}`, message: outcome.message, retryable: outcome.status >= 500 };
  },
};

// --- Helpers ---------------------------------------------------------------------

type Refusal = { error?: { code: string; message: string; details?: Record<string, unknown> } };

async function call<T>(
  method: 'GET' | 'POST' | 'PATCH',
  cookie: string,
  url: string,
  payload?: unknown,
): Promise<{ status: number; body: T & Refusal }> {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie },
  });
  return { status: res.statusCode, body: res.json() as T & Refusal };
}

const patch = (id: string, body: Record<string, unknown>, cookie: string, editId = newId()) =>
  call<PartyWriteAnswer>('PATCH', cookie, `/parties/${id}`, { branchId: central, editId, stationId: till, ...body });

async function appParty(o: { id: string; title: string; date: string; totalThb: number; depositThb: number }) {
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, prepayment_date, child_name, parent_name, whatsapp_phone_e164,
      kid_turning_age, num_children, num_adults, location_text, status, created_at, updated_at)
    values (
      ${o.id}, ${appTenant}, ${appCentral}, 'birthday', ${o.title}, ${o.date}, '13:00', '16:00',
      ${o.totalThb}, ${o.depositThb || null}, ${o.depositThb ? T : null}, 'ZZ TEST Mila', 'ZZ TEST Family', '+66800000000',
      6, 10, 4, 'Party room 1', 'upcoming',
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
}

async function appPlan(eventId: string, date: string) {
  await ctx.db.execute(sql`
    insert into zz_party_contract.event_packages values (
      ${eventId}, ${central}::uuid, ${date}::date, '13:00'::time, '16:00'::time,
      ${JSON.stringify(FLORESTA)}::jsonb,
      ${JSON.stringify({ kids_expected: 10, adults_expected: 4 })}::jsonb,
      ${JSON.stringify(ADD_ONS)}::jsonb, ${JSON.stringify(SHOWS)}::jsonb,
      '[]'::jsonb, '[]'::jsonb,
      ${JSON.stringify({ kids_food_time: '14:00', adults_food_time: '14:30', ready_offset_minutes: 20, slips_time: '11:00' })}::jsonb,
      ${JSON.stringify(KITCHEN_PLAN)}::jsonb)`);
}

async function newParty(o: { title: string; depositThb?: number; days?: number; plan?: boolean }) {
  const id = newId();
  const date = addDaysToIsoDate(T, o.days ?? 10);
  await appParty({ id, title: o.title, date, totalThb: 16_900, depositThb: o.depositThb ?? 0 });
  if (o.plan !== false) await appPlan(id, date);
  return id;
}

async function appRow(id: string) {
  const res = await ctx.db.execute<{ title: string; total_value: number | null; prepayment_amount: number | null; prepayment_date: string | null }>(
    sql`select title, total_value, prepayment_amount, prepayment_date from otoapp.core_events where id = ${id}`,
  );
  return res.rows[0]!;
}

const billing = (eventId: string, key: string | null = KEY) =>
  ctx.app.inject({ method: 'GET', url: `/otoapp/parties/${eventId}/billing`, headers: key === null ? {} : { authorization: `Bearer ${key}` } });

async function readBilling(eventId: string): Promise<PartyBillingAnswer> {
  const res = await billing(eventId);
  expect(res.statusCode, res.body).toBe(200);
  return PartyBillingAnswerSchema.parse(res.json());
}

const batch = (eventIds: readonly string[], key: string | null = KEY) =>
  ctx.app.inject({
    method: 'GET',
    url: `/otoapp/parties/billing?eventIds=${eventIds.join(',')}`,
    headers: key === null ? {} : { authorization: `Bearer ${key}` },
  });

const settleBody = () => ({
  branchId: central,
  stationId: till,
  settlementId: newId(),
  saleId: newId(),
  kids: 10,
  adults: 4,
  socksGiven: 10,
  addOnIds: ['zz-addon-face'],
  entertainmentIds: ['zz-show-magic'],
});

beforeAll(async () => {
  const env: Record<string, string> = {};
  ctx = await createTestContext({ otoapp: true, env });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  operatorId = hkt!.operatorId;
  const otherOperatorId = await operatorIdByName(ctx.db, SECOND_OPERATOR_NAME);
  env.OTOAPP_PROVISION_KEYS = `${operatorId}:${otoAppProvisionKeyDigest(KEY)},${otherOperatorId}:${otoAppProvisionKeyDigest(OTHER_KEY)}`;
  await ctx.restart();
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1100-money')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central})`);
  // The plan's columns over a table, the whole kitchen plan among them; its deposit is the app's own one figure, read live.
  await ctx.db.execute(
    sql.raw(`
    create schema zz_party_contract;
    create table zz_party_contract.event_packages (
      event_id varchar not null, core_branch_id uuid, party_date date, start_time time, end_time time,
      package jsonb, counts jsonb, add_ons jsonb, entertainment jsonb, set_menu jsonb, bar_items jsonb,
      kitchen jsonb, kitchen_plan jsonb);
    drop view if exists otoapp_v.event_packages;
    create view otoapp_v.event_packages as
      select p.*, jsonb_build_object('deposit_satang', coalesce(ev.deposit_satang, 0), 'pos_sale_id', null) as settlement
        from zz_party_contract.event_packages p
        left join otoapp_v.events ev on ev.id::varchar = p.event_id;`),
  );
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;
}, 300_000);

afterAll(async () => {
  await appPool?.end();
  await ctx?.close();
  await teardownAll();
});

beforeEach(() => {
  editPlan.length = 0;
  editCalls.length = 0;
});

// =============================================================================
// H2 — the base price, the deposit and its date are a manager's
// =============================================================================

describe('H2 — the permission, through the role sync', () => {
  it('branch managers and the administrators hold pos:party:deposit_update; reception, staff and support do not', () => {
    for (const role of ['platform_admin', 'operator_admin', 'branch_manager'] as const) {
      expect(ROLE_BUNDLES[role], role).toContain('pos:party:deposit_update');
    }
    for (const role of ['reception', 'staff', 'support'] as const) {
      expect(ROLE_BUNDLES[role], role).not.toContain('pos:party:deposit_update');
    }
    // Reception still take party money at the counter, and still edit the party.
    expect(ROLE_BUNDLES.reception).toEqual(expect.arrayContaining(['pos:party:payment', 'pos:party:update']));
  });

  it('the seeded roles carry it as the sync laid them: GET /me/permissions says so for each account', async () => {
    const held = async (cookie: string) =>
      (await call<{ permissions: Array<{ permission: string }> }>('GET', cookie, '/me/permissions')).body.permissions.some(
        (p) => p.permission === 'pos:party:deposit_update',
      );
    expect(await held(manager)).toBe(true);
    expect(await held(admin)).toBe(true);
    expect(await held(reception)).toBe(false);
  });
});

describe('H2 — reception cannot change the base price, the deposit or its date by any door', () => {
  let id: string;

  beforeAll(async () => {
    id = await newParty({ title: 'ZZ TEST H2 Mila turns 6', depositThb: 2_000 });
  });

  it.each([
    ['the deposit', { depositSatang: 500_000 }, ['depositSatang']],
    ['its date', { depositDate: '2026-12-01' }, ['depositDate']],
    ['the base price', { basePriceSatang: 1_000_000 }, ['basePriceSatang']],
    ['the deposit beside a title', { title: 'ZZ TEST sneaked title', depositSatang: 0 }, ['depositSatang']],
  ] as const)('%s: refused 403 in words, nothing saved or sent, the refusal audited', async (_what, fields, refused) => {
    const before = await appRow(id);
    const edits = (await ctx.db.select().from(partyEdit).where(eq(partyEdit.otoappEventId, id))).length;
    const editId = newId();
    const res = await patch(id, fields, reception, editId);
    expect(res.status, JSON.stringify(res.body)).toBe(403);
    expect(res.body.error).toMatchObject({ code: PARTY_DEPOSIT_EDIT_REFUSED.code, message: PARTY_DEPOSIT_EDIT_REFUSED.message });
    expect(res.body.error!.message).toMatch(/Only a manager .* Nothing was changed/);
    expect((await ctx.db.select().from(partyEdit).where(eq(partyEdit.otoappEventId, id))).length).toBe(edits);
    expect(editCalls).toHaveLength(0);
    expect(await appRow(id)).toEqual(before);
    const rows = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, editId), eq(auditLog.action, 'party.deposit_edit_refused')));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.after).toMatchObject({ eventId: id, code: PARTY_DEPOSIT_EDIT_REFUSED.code, refusedFields: refused });
    expect(rows[0]!.branchId).toBe(central);
  });

  it('the same refused edit sent again (an offline retry) is refused again, and still nothing is saved', async () => {
    const editId = newId();
    expect((await patch(id, { depositSatang: 900_000 }, reception, editId)).status).toBe(403);
    expect((await patch(id, { depositSatang: 900_000 }, reception, editId)).status).toBe(403);
    expect(await ctx.db.select().from(partyEdit).where(eq(partyEdit.id, editId))).toHaveLength(0);
  });

  it("reception still edit the party's other fields", async () => {
    const res = await patch(id, { title: 'ZZ TEST H2 Mila (room 2)' }, reception);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.edit).toMatchObject({ syncState: 'synced' });
    expect(editCalls.at(-1)!.body).not.toHaveProperty('depositUpdate');
    expect((await appRow(id)).title).toBe('ZZ TEST H2 Mila (room 2)');
  });

  it("the OTO App's own write refuses a till's edit of the three without the manager's mark, and takes the rest", async () => {
    const event = (await appWrites.findTenantEvent(appPool, appTenant, id))!;
    const before = await appRow(id);
    for (const fields of [{ totalValueThb: 1 }, { prepaymentAmountThb: 1 }, { prepaymentDate: '2026-12-01' }, { title: 'x', prepaymentAmountThb: 1 }]) {
      const out = await appWrites.editPartyEvent(appPool, event, { id: newId(), editedAt: new Date().toISOString(), fields });
      expect(out.ok, JSON.stringify(fields)).toBe(false);
      expect(out.ok === false && [out.status, out.error]).toEqual([409, 'deposit_update_not_allowed']);
    }
    expect(await appRow(id)).toEqual(before);
    const titled = await appWrites.editPartyEvent(appPool, event, { id: newId(), editedAt: new Date().toISOString(), fields: { title: 'ZZ TEST H2 app title' } });
    expect(titled.ok).toBe(true);
  });

  it("a deposit FACT (money the platform took) needs no mark: the app takes it, as before", async () => {
    const event = (await appWrites.findTenantEvent(appPool, appTenant, id))!;
    const out = await appWrites.editPartyEvent(appPool, event, {
      id: newId(),
      editedAt: new Date().toISOString(),
      fact: 'pos_deposit',
      fields: { prepaymentAmountThb: 2_500, prepaymentDate: T },
    });
    expect(out.ok).toBe(true);
    expect((await appRow(id)).prepayment_amount).toBe(2_500);
  });
});

describe('H2 — a manager or an administrator changes them, and the edit travels marked', () => {
  let id: string;

  beforeAll(async () => {
    id = await newParty({ title: 'ZZ TEST H2 manager party', depositThb: 1_000 });
  });

  it('a branch manager changes the base price, the deposit and its date: saved, written back marked, the app takes it', async () => {
    const editId = newId();
    const res = await patch(id, { basePriceSatang: 1_800_000, depositSatang: 400_000, depositDate: T }, manager, editId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.edit).toMatchObject({ id: editId, syncState: 'synced' });
    expect(editCalls.at(-1)!.body).toMatchObject({
      id: editId,
      depositUpdate: true,
      fields: { totalValueThb: 18_000, prepaymentAmountThb: 4_000, prepaymentDate: T },
    });
    expect(await appRow(id)).toMatchObject({ total_value: 18_000, prepayment_amount: 4_000, prepayment_date: T });
    const [row] = await ctx.db.select().from(partyEdit).where(eq(partyEdit.id, editId));
    expect((row!.fields as PartyStoredEditFields).depositUpdate).toBe(true);
    const [entry] = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, editId), eq(auditLog.action, 'party.update')));
    expect(entry!.after).toMatchObject({ depositSatang: 400_000, basePriceSatang: 1_800_000, depositUpdate: true });
    // The party page reads the one deposit the app now holds.
    const party = await call<EventDetailAnswer>('GET', reception, `/parties/${id}?branchId=${central}`);
    expect(party.body.event.party!.bill).toMatchObject({ baseSatang: 1_800_000, depositSatang: 400_000 });
  });

  it('the same edit id again is the same edit: answered, nothing more written or sent', async () => {
    const editId = newId();
    expect((await patch(id, { depositSatang: 450_000 }, admin, editId)).status).toBe(200);
    const sent = editCalls.length;
    const again = await patch(id, { depositSatang: 450_000 }, admin, editId);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(editCalls.length).toBe(sent);
    expect(await ctx.db.select().from(partyEdit).where(eq(partyEdit.id, editId))).toHaveLength(1);
  });

  it("a manager's edit the app did not take is carried by reception's next edit still marked, and both land", async () => {
    editPlan.push('unreachable');
    const waiting = await patch(id, { depositSatang: 500_000 }, manager);
    expect(waiting.body.edit).toMatchObject({ syncState: 'pending' });
    const next = await patch(id, { title: 'ZZ TEST H2 manager party (moved)' }, reception);
    expect(next.status, JSON.stringify(next.body)).toBe(200);
    expect(next.body.edit).toMatchObject({ syncState: 'synced' });
    expect(editCalls.at(-1)!.body).toMatchObject({
      depositUpdate: true,
      fields: { prepaymentAmountThb: 5_000, title: 'ZZ TEST H2 manager party (moved)' },
    });
    expect(await appRow(id)).toMatchObject({ prepayment_amount: 5_000, title: 'ZZ TEST H2 manager party (moved)' });
  });

  it('an older edit of the deposit with no manager mark (made before the rule) is not carried: the next edit still lands', async () => {
    // Reception's change of the deposit, made before SCRUM-1100 and still waiting for the app.
    const legacyId = await newParty({ title: 'ZZ TEST H2 legacy edit', depositThb: 1_000 });
    const legacy = newId();
    const at = new Date(Date.now() - 30_000);
    await ctx.db.insert(partyEdit).values({
      id: legacy,
      operatorId,
      branchId: central,
      otoappEventId: legacyId,
      fields: { depositSatang: 150_000 },
      syncState: 'pending',
      createdAt: at,
      updatedAt: at,
    });
    const next = await patch(legacyId, { title: 'ZZ TEST H2 legacy edit (room 2)' }, reception);
    expect(next.status, JSON.stringify(next.body)).toBe(200);
    expect(next.body.edit).toMatchObject({ syncState: 'synced' });
    expect(editCalls.at(-1)!.body).not.toHaveProperty('depositUpdate');
    expect(editCalls.at(-1)!.body.fields).not.toHaveProperty('prepaymentAmountThb');
    expect(await appRow(legacyId)).toMatchObject({ title: 'ZZ TEST H2 legacy edit (room 2)', prepayment_amount: 1_000 });
    // It waits for its own retry, where the app refuses it alone, in words.
    const [still] = await ctx.db.select().from(partyEdit).where(eq(partyEdit.id, legacy));
    expect(still!.syncState).toBe('pending');
  });
});

// =============================================================================
// H4 — the billing answer names its lines; one batch read
// =============================================================================

const sourceOf = (lines: ReadonlyArray<{ label: string; source?: PartyLineSource | undefined }>, label: string) =>
  lines.find((l) => l.label === label)?.source;

describe('H4 — each line of the billing answer names its source', () => {
  let id: string;

  beforeAll(async () => {
    id = await newParty({ title: 'ZZ TEST H4 sources', depositThb: 3_000 });
  });

  it('before settlement: the package, its included line, an add-on, a show, and the BEO lines with who they are for', async () => {
    const answer = await readBilling(id);
    expect(answer.state).toBe('quote');
    const lines = answer.quote!.lines;
    expect(lines.every((l) => l.source !== undefined)).toBe(true);
    expect(sourceOf(lines, 'ZZ TEST Floresta Birthday')).toEqual({ kind: 'package', planId: null });
    expect(sourceOf(lines, "Kids' table reserved for 3 hours")).toEqual({ kind: 'included', planId: null });
    expect(sourceOf(lines, 'ZZ TEST Face painting')).toEqual({ kind: 'add_on', planId: 'zz-addon-face' });
    expect(sourceOf(lines, 'ZZ TEST Magic show')).toEqual({ kind: 'show', planId: 'zz-show-magic' });
    expect(sourceOf(lines, 'ZZ TEST Pad Thai')).toEqual({
      kind: 'beo_line',
      planId: null,
      beoLines: [{ lineId: 'zz-adults-padthai', area: 'food', audience: 'adults', qty: 4 }],
    });
    expect(sourceOf(lines, 'ZZ TEST Fruit plate')).toEqual({
      kind: 'beo_line',
      planId: null,
      beoLines: [{ lineId: 'zz-kids-fruit', area: 'food', audience: 'kids', qty: 2 }],
    });
    expect(sourceOf(lines, 'ZZ TEST Lemonade jug')).toEqual({
      kind: 'beo_line',
      planId: null,
      beoLines: [{ lineId: 'zz-bar-lemonade', area: 'bar', audience: null, qty: 2 }],
    });
    // The admission lines name themselves by their role; the set-menu dish is not a line of the bill.
    expect(lines.filter((l) => l.role === 'guests').every((l) => l.source?.kind === 'guests')).toBe(true);
    expect(lines.some((l) => l.label === 'ZZ TEST Pizza')).toBe(false);
    // What the BEO shows for the adults' preorder is the POS's own line: its count, its price, its total.
    const adults = lines.filter((l) => l.source?.beoLines?.some((b) => b.audience === 'adults'));
    expect(adults.map((l) => [l.label, l.quantity, l.unitSatang])).toEqual([['ZZ TEST Pad Thai', 4, 25_000]]);
    expect(adults[0]!.totalSatang).toBeGreaterThanOrEqual(100_000);
  });

  it("the till's preview names the same sources, line for line", async () => {
    const preview = await call<{ quote: PartyBillingAnswer['quote'] }>('POST', reception, `/parties/${id}/settle/preview`, {
      branchId: central,
      stationId: till,
      kids: 10,
      adults: 4,
      socksGiven: 10,
      addOnIds: ['zz-addon-face'],
      entertainmentIds: ['zz-show-magic'],
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(200);
    expect((await readBilling(id)).quote).toEqual(preview.body.quote);
  });

  it('after settlement: the sale lines name the same sources as the settled quote', async () => {
    const quoted = (await readBilling(id)).quote!;
    const settled = await call<PartySettleAnswer>('POST', reception, `/parties/${id}/settle`, settleBody());
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    const answer = await readBilling(id);
    expect(answer.state).toBe('sale');
    const saleLines = answer.sale!.lines.filter((l) => l.role !== null);
    expect(saleLines.map((l) => [l.label, l.source])).toEqual(quoted.lines.map((l) => [l.label, l.source]));
  });
});

describe('H4 — one batch read: each party’s deposit and still to pay, as the single read says them', () => {
  let quoted: string;
  let settled: string;
  let bare: string;

  beforeAll(async () => {
    quoted = await newParty({ title: 'ZZ TEST H4 batch quote', depositThb: 2_000, days: 5 });
    settled = await newParty({ title: 'ZZ TEST H4 batch settled', depositThb: 3_000, days: 6 });
    bare = await newParty({ title: 'ZZ TEST H4 batch no package', days: 7, plan: false });
    const res = await call<PartySettleAnswer>('POST', reception, `/parties/${settled}/settle`, settleBody());
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('a deposit taken at the POS whose write-back waits is in the deposit and still to pay: one figure everywhere', async () => {
    editPlan.push('unreachable');
    const taken = await call<PartyWriteAnswer>('POST', reception, `/parties/${quoted}/deposits`, {
      branchId: central,
      stationId: till,
      paymentId: newId(),
      actionId: newId(),
      amountSatang: 100_000,
      tender: { method: 'cash', kind: 'cash', tenderedSatang: 100_000 },
    });
    expect(taken.status, JSON.stringify(taken.body)).toBe(200);
    expect(taken.body.deposit!.writeBack).toMatchObject({ syncState: 'pending' });

    const res = await batch([quoted, settled, bare]);
    expect(res.statusCode, res.body).toBe(200);
    const answer = PartyBillingBatchAnswerSchema.parse(res.json()) as PartyBillingBatchAnswer;
    expect(answer.notFound).toEqual([]);
    const byId = new Map(answer.parties.map((p) => [p.eventId, p]));

    const single = await readBilling(quoted);
    expect(single.quote!.depositSatang).toBe(300_000);
    expect(byId.get(quoted)).toEqual(batchItemOf(single));
    expect(byId.get(quoted)).toMatchObject({ state: 'quote', depositSatang: 300_000, stillToPaySatang: single.quote!.balanceSatang });
    const page = await call<EventDetailAnswer>('GET', reception, `/parties/${quoted}?branchId=${central}`);
    expect(page.body.event.party!.depositSatang).toBe(300_000);

    const sold = await readBilling(settled);
    expect(byId.get(settled)).toEqual(batchItemOf(sold));
    expect(byId.get(settled)).toMatchObject({ state: 'sale', depositSatang: 300_000, stillToPaySatang: sold.sale!.outstandingSatang });

    expect(byId.get(bare)).toMatchObject({ state: 'no_quote', depositSatang: null, stillToPaySatang: null, noQuote: { code: 'PARTY_NO_PACKAGE' } });
  });

  it("is a read of the key's operator: another operator's key finds none; an id that is no party is named back", async () => {
    const stranger = newId();
    const mine = PartyBillingBatchAnswerSchema.parse((await batch([quoted, stranger])).json());
    expect(mine.parties.map((p) => p.eventId)).toEqual([quoted]);
    expect(mine.notFound).toEqual([stranger]);
    const theirs = PartyBillingBatchAnswerSchema.parse((await batch([quoted], OTHER_KEY)).json());
    expect(theirs).toEqual({ parties: [], notFound: [quoted] });
    expect((await batch([quoted], null)).statusCode).toBe(401);
    expect((await batch(['not-a-uuid'])).statusCode).toBe(400);
  });

  it('at most one month of parties, and at most the cap: a wider ask is refused with nothing read', async () => {
    const far = await newParty({ title: 'ZZ TEST H4 batch far', days: 5 + 40 });
    const wide = await batch([quoted, far]);
    expect(wide.statusCode, wide.body).toBe(400);
    expect(wide.json().error.code).toBe('PARTY_BILLING_BATCH_TOO_WIDE');
    const many = await batch(Array.from({ length: PARTY_BILLING_BATCH_MAX + 1 }, () => newId()));
    expect(many.statusCode, many.body).toBe(400);
    expect(many.json().error.code).toBe('PARTY_BILLING_BATCH_TOO_MANY');
  });
});
