import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { box, branch, partyEdit, station } from '@oto/db';
import {
  PARTY_EDITABLE_FIELDS,
  PartyPatchBodySchema,
  addDaysToIsoDate,
  businessDate,
  newId,
  parseDayStart,
  type PartyDetailWithSlipsAnswer,
  type PartyWriteAnswer,
} from '@oto/shared';
import type {
  DirectoryEventEditAnswer,
  DirectoryEventEditBody,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { partyProgrammeOfRow, readPartyPlan } from '../src/services/party-plan';
import { CENTRAL_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1100 (story H, part 2: H3; BUILD_PLAN.md 3.5, R7; decision D36 A) —
 * ACTIVITIES LEAVE THE POS'S EDIT PARTY; THE PARTY PAGE READS THE PROGRAMME.
 *
 *   - `PATCH /parties/:id` holds no `activities` any more: a till of before
 *     that still sends it has it named back in `edit.ignored` and nothing of it
 *     saved here or written to the HR app; naming nothing else it is refused
 *     as an empty edit. The party's other fields are edited as before.
 *   - `GET /parties/:id` carries the programme rows the HR app's own view
 *     publishes (its migration 0065, `programme`, built here by its own
 *     migrations): time, name, outside company; a hidden activity is left
 *     out; `[]` with none; absent from a view of before.
 */

let ctx: TestContext;
let central: string;
let till: string;
let reception: string;
let T: string;
let appPool: pg.Pool;

const appTenant = newId();
const appCentral = newId();

// --- The HR app's own write of a till's edit, run against its own tables ---------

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
const editCalls: Array<{ eventId: string; body: DirectoryEventEditBody }> = [];

const unused = async () =>
  ({ ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const });

const directory: OtoAppDirectory = {
  configured: true,
  checkinAttendee: unused,
  addAttendee: unused,
  async editEvent(eventId, body): Promise<DirectoryOutcome<DirectoryEventEditAnswer>> {
    editCalls.push({ eventId, body });
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    const outcome = await appWrites.editPartyEvent(appPool, event, body);
    if (outcome.ok) return { ok: true, status: outcome.status, body: outcome.body };
    return { ok: false, status: outcome.status, code: `OTOAPP_${outcome.error.toUpperCase()}`, message: outcome.message, retryable: outcome.status >= 500 };
  },
};

// --- Helpers ---------------------------------------------------------------------

type Refusal = { error?: { code: string; message: string; details?: Record<string, unknown> } };

async function patch(id: string, body: Record<string, unknown>, editId = newId()) {
  const res = await ctx.app.inject({
    method: 'PATCH',
    url: `/parties/${id}`,
    payload: { branchId: central, editId, stationId: till, ...body },
    headers: { cookie: reception },
  });
  return { status: res.statusCode, body: res.json() as PartyWriteAnswer & Refusal };
}

async function detail(id: string): Promise<PartyDetailWithSlipsAnswer> {
  const res = await ctx.app.inject({ method: 'GET', url: `/parties/${id}?branchId=${central}`, headers: { cookie: reception } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as PartyDetailWithSlipsAnswer;
}

/** A birthday in the HR app with the Floresta package, an older Activities text, and its activities. */
async function appParty(o: {
  title: string;
  activities?: string | null;
  items?: Array<{ name: string | null; time: string | null; outside?: boolean; order?: number; hidden?: boolean }>;
}): Promise<string> {
  const id = newId();
  const date = addDaysToIsoDate(T, 9);
  const ids = (o.items ?? []).map(() => newId());
  const hidden = (o.items ?? []).flatMap((item, i) => (item.hidden ? [`entertainment::${ids[i]}`] : []));
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, activities, decoration,
      num_children, num_adults, location_text, status, created_at, updated_at, beo_steps_done_at, suppressed_timeline_sources)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', ${o.title}, ${date}, '13:00', '16:00', ${o.activities ?? null}, null,
      10, 4, 'Party room 1', 'upcoming', (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour',
      now(), ${sql.raw(`ARRAY[${hidden.map((h) => `'${h}'`).join(',')}]::text[]`)})`);
  await ctx.db.execute(sql`
    insert into otoapp.beo_package_snapshots (
      id, event_id, package_name, base_price, kids_included, adults_included, socks_included, hours,
      price_weekday, price_weekend, extra_child_weekday, extra_child_weekend, extra_adult_weekday, extra_adult_weekend, slips_time)
    values (
      ${newId()}, ${id}, 'ZZ TEST Floresta Birthday', 1690000, 10, 4, 0, 3,
      1690000, 1690000, 130000, 130000, 35000, 35000, '11:00'::time)`);
  for (const [i, item] of (o.items ?? []).entries()) {
    await ctx.db.execute(sql`
      insert into otoapp.beo_entertainment_items (id, event_id, tenant_id, custom_name, start_time, outside_company, sort_order)
      values (${ids[i]!}, ${id}, ${appTenant}, ${item.name}, ${item.time}, ${item.outside === true}, ${item.order ?? i})`);
  }
  return id;
}

async function appRow(id: string) {
  const res = await ctx.db.execute<{ title: string; activities: string | null; decoration: string | null }>(
    sql`select title, activities, decoration from otoapp.core_events where id = ${id}`,
  );
  return res.rows[0]!;
}

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1100-h3')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central})`);
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;
}, 300_000);

afterAll(async () => {
  await appPool?.end();
  await ctx?.close();
  await teardownAll();
});

beforeEach(() => {
  editCalls.length = 0;
});

// =============================================================================
// Edit party holds no activities
// =============================================================================

describe("H3 — Edit party's request holds no activities (D36 A)", () => {
  it('activities is no field a till may edit any more', () => {
    expect(PARTY_EDITABLE_FIELDS).not.toContain('activities');
    // The body still passes (a till of before is answered, not failed): the key is named back.
    expect(PartyPatchBodySchema.safeParse({ branchId: central, editId: newId(), activities: 'Bubbles' }).success).toBe(true);
  });

  it('an older till sending only activities: refused as empty, nothing stored, nothing sent, the HR app keeps its text', async () => {
    const id = await appParty({ title: 'ZZ TEST H3 only activities', activities: 'ZZ TEST older activities text' });
    const before = await appRow(id);
    const res = await patch(id, { activities: 'ZZ TEST Bubbles' });
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(res.body.error).toMatchObject({ code: 'PARTY_EDIT_EMPTY', details: { ignored: ['activities'] } });
    expect(await ctx.db.select().from(partyEdit).where(eq(partyEdit.otoappEventId, id))).toHaveLength(0);
    expect(editCalls).toHaveLength(0);
    expect(await appRow(id)).toEqual(before);
  });

  it("an older till sending activities beside another field: the other is saved and written back; activities is named back, unsaved", async () => {
    const id = await appParty({ title: 'ZZ TEST H3 beside', activities: 'ZZ TEST older activities text' });
    const editId = newId();
    const res = await patch(id, { decoration: 'ZZ TEST Dinosaurs', activities: 'ZZ TEST Slime' }, editId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.edit).toMatchObject({ id: editId, syncState: 'synced', ignored: ['activities'] });
    expect(editCalls).toHaveLength(1);
    expect(editCalls[0]!.body.fields).toEqual({ decoration: 'ZZ TEST Dinosaurs' });
    const [stored] = await ctx.db.select().from(partyEdit).where(eq(partyEdit.id, editId));
    expect(stored!.fields).toEqual({ decoration: 'ZZ TEST Dinosaurs' });
    expect(await appRow(id)).toMatchObject({ decoration: 'ZZ TEST Dinosaurs', activities: 'ZZ TEST older activities text' });
    expect(res.body.party.party!.activities).toBe('ZZ TEST older activities text');

    // The same press again (an answer lost): a replay, still nothing of activities.
    const again = await patch(id, { decoration: 'ZZ TEST Dinosaurs', activities: 'ZZ TEST Slime' }, editId);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect((await appRow(id)).activities).toBe('ZZ TEST older activities text');
  });
});

// =============================================================================
// The programme rows, through the HR app's own view
// =============================================================================

describe('H3 — the party page reads the programme rows the view publishes (R7, M7)', () => {
  it('timed rows by minute, then the rest; an outside company marked; a hidden one left out; a blank name is "Entertainment"', async () => {
    const id = await appParty({
      title: 'ZZ TEST H3 programme',
      items: [
        { name: 'ZZ TEST Magician', time: '15:00', outside: true, order: 0 },
        { name: 'ZZ TEST Bubble show', time: '14:30', order: 1 },
        { name: null, time: null, order: 2 },
        { name: 'ZZ TEST Hidden act', time: '16:00', order: 3, hidden: true },
        { name: 'ZZ TEST Piñata', time: '16:15:00', order: 4 },
      ],
    });
    const answer = await detail(id);
    expect(answer.programme!.map((r) => [r.time, r.name, r.outsideCompany])).toEqual([
      ['14:30', 'ZZ TEST Bubble show', false],
      ['15:00', 'ZZ TEST Magician', true],
      ['16:15', 'ZZ TEST Piñata', false],
      [null, 'Entertainment', false],
    ]);
    expect(answer.programme!.every((r) => typeof r.id === 'string' && r.id.length > 0)).toBe(true);
    const read = await readPartyPlan(ctx.db, { branchId: central, eventId: id });
    expect(read.programme).toEqual(answer.programme);
  });

  it('a party with nothing planned answers an empty programme', async () => {
    const id = await appParty({ title: 'ZZ TEST H3 nothing planned' });
    expect((await detail(id)).programme).toEqual([]);
  });

  it('a view of before (no programme column) reads as today: no programme at all', () => {
    expect(partyProgrammeOfRow({})).toBeUndefined();
    expect(partyProgrammeOfRow({ programme: null })).toBeUndefined();
  });

  it('a row that is not one is left out, and a time that is no clock time is none', () => {
    expect(
      partyProgrammeOfRow({
        programme: [
          'not a row',
          { id: 'a', time: '25:00', name: 'ZZ TEST Late', outside_company: false },
          { id: 'b', time: '9:30', name: '  ', outside_company: 'yes' },
          { id: 'c', time: '10:45', name: 'ZZ TEST Clown', outside_company: true },
        ],
      }),
    ).toEqual([
      { id: 'a', time: null, name: 'ZZ TEST Late', outsideCompany: false },
      { id: 'b', time: null, name: 'Entertainment', outsideCompany: false },
      { id: 'c', time: '10:45', name: 'ZZ TEST Clown', outsideCompany: true },
    ]);
  });
});
