import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { partySlipPrint } from '@oto/db';
import { PARTY_SLIPS_DEFAULT_TIME, addDaysToIsoDate, isoDateInTz, newId, partySlipsTime } from '@oto/shared';
import { readPartyPlan } from '../src/services/party-plan';
import { CENTRAL_BRANCH_CODE, branchIdByCode, createTestContext, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1200 — A PARTY'S KITCHEN AND BAR SLIPS PRINT AT 10:00 ON ITS DAY when
 * its plan names no other time (the owner's answer of 10 December 2026; it was
 * 11:00). The platform's default, the OTO App's package default and its view
 * say 10:00; a plan that names a time keeps it. App migration 0078 moves a
 * party already planned at exactly 11:00 only when its day is today or later
 * and its slips have not printed, and a package at exactly 11:00.
 *
 * The OTO App's tables and view are built by its own migrations; the moves are
 * proved by running 0078's own statements again over parties written after it.
 */

let ctx: TestContext;
let central: string;
let operatorId: string;

const appTenant = newId();
const appCentral = newId();
const today = isoDateInTz(new Date(), 'Asia/Bangkok');

async function appParty(p: { date: string; slipsTime?: string | null; withPackage?: boolean }): Promise<string> {
  const id = newId();
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, whatsapp_phone_e164,
      kid_turning_age, num_children, num_adults, location_text, status, created_at, updated_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST 1200 slips', ${p.date}, '13:00', '16:00',
      16900, 3000, 'ZZ TEST Child', 'ZZ TEST Parent', '+66800000905',
      6, 10, 4, 'Party room 1', 'upcoming',
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
  if (p.withPackage !== false) {
    await ctx.db.execute(sql`
      insert into otoapp.beo_package_snapshots (id, event_id, package_name, base_price, slips_time)
      values (${newId()}, ${id}, 'ZZ TEST Birthday', 1690000, ${p.slipsTime ?? null}::time)`);
  }
  await ctx.db.execute(sql`
    insert into otoapp.beo_kitchen_plans (id, event_id, set_menu_enabled, menus, kitchen_ready_offset_minutes)
    values (${newId()}, ${id}, false, ${JSON.stringify({ kidsFoodTime: '14:00', kids: [{ id: 'k1', itemName: 'Nuggets', quantity: 8 }] })}::jsonb, 20)`);
  return id;
}

const rowsOf = <T>(res: unknown) => (res as { rows: T[] }).rows;

async function snapshotTime(eventId: string): Promise<string | null> {
  const [row] = rowsOf<{ t: string | null }>(
    await ctx.db.execute(sql`select to_char(slips_time, 'HH24:MI') as t from otoapp.beo_package_snapshots where event_id = ${eventId}`),
  );
  return row?.t ?? null;
}

async function viewTime(eventId: string): Promise<unknown> {
  const [row] = rowsOf<{ kitchen: { slips_time: unknown } }>(
    await ctx.db.execute(sql`select kitchen from otoapp_v.event_packages where event_id = ${eventId}`),
  );
  return row?.kitchen.slips_time;
}

/** 0078's own statements, as the app's migrator splits them. */
const MIGRATION = readFileSync(fileURLToPath(new URL('../../oto-app/migrations/0078_party_slips_ten.sql', import.meta.url)), 'utf8')
  .split('--> statement-breakpoint')
  .map((s) => s.trim());

async function runMoves(opts: { recordReadable?: boolean } = {}): Promise<void> {
  const moves = MIGRATION.filter((s) => /^UPDATE "birthday_package_templates"/.test(s) || /^DO \$\$/.test(s));
  expect(moves).toHaveLength(2);
  await ctx.db.transaction(async (tx) => {
    await tx.execute(sql.raw('set local search_path to otoapp'));
    for (const statement of moves) {
      // A database whose role cannot see the platform's record: as if its schema were not there.
      const run = opts.recordReadable === false ? statement.replace("nspname = 'pos'", "nspname = 'zz_no_such_schema'") : statement;
      if (opts.recordReadable === false && /^DO/.test(statement)) expect(run).not.toBe(statement);
      await tx.execute(sql.raw(run));
    }
  });
}

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  const [row] = rowsOf<{ operator_id: string }>(await ctx.db.execute(sql`select operator_id from core.branch where id = ${central}`));
  operatorId = row!.operator_id;
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-slips')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central})`);
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('the slips print at 10:00 when the plan names no time', () => {
  it('the platform’s default is 10:00, and a plan’s own time is kept', () => {
    expect(PARTY_SLIPS_DEFAULT_TIME).toBe('10:00');
    expect(partySlipsTime({ kitchen: null })).toBe('10:00');
    expect(partySlipsTime({ kitchen: { kidsFoodTime: null, adultsFoodTime: null, readyOffsetMinutes: 20, slipsTime: '11:00' } })).toBe('11:00');
    expect(partySlipsTime({ kitchen: { kidsFoodTime: null, adultsFoodTime: null, readyOffsetMinutes: 20, slipsTime: '12:30' } })).toBe('12:30');
  });

  it('a party with no package reads 10:00 through the view and on the till; a named time reads as it is', async () => {
    const bare = await appParty({ date: today, withPackage: false });
    expect(await viewTime(bare)).toBe('10:00');
    expect((await readPartyPlan(ctx.db, { branchId: central, eventId: bare })).kitchen?.kitchen?.slipsTime).toBe('10:00');

    const named = await appParty({ date: today, slipsTime: '12:15' });
    expect(await viewTime(named)).toBe('12:15');
    expect((await readPartyPlan(ctx.db, { branchId: central, eventId: named })).kitchen?.kitchen?.slipsTime).toBe('12:15');
  });

  it('a new package’s slip time defaults to 10:00', async () => {
    const id = newId();
    await ctx.db.execute(sql`insert into otoapp.birthday_package_templates (id, tenant_id, name) values (${id}, ${appTenant}, 'ZZ TEST new package')`);
    const [row] = rowsOf<{ t: string }>(
      await ctx.db.execute(sql`select to_char(slips_time, 'HH24:MI') as t from otoapp.birthday_package_templates where id = ${id}`),
    );
    expect(row!.t).toBe('10:00');
  });
});

describe('app migration 0078 moves only what held the old default', () => {
  it('11:00 today or later and not printed moves to 10:00; past, printed or named times stay', async () => {
    const tomorrow = addDaysToIsoDate(today, 1);
    const yesterday = addDaysToIsoDate(today, -1);
    const todayOpen = await appParty({ date: today, slipsTime: '11:00' });
    const later = await appParty({ date: tomorrow, slipsTime: '11:00' });
    const past = await appParty({ date: yesterday, slipsTime: '11:00' });
    const printed = await appParty({ date: today, slipsTime: '11:00' });
    const pressedAhead = await appParty({ date: tomorrow, slipsTime: '11:00' });
    const ownTime = await appParty({ date: tomorrow, slipsTime: '11:30' });
    const none = await appParty({ date: tomorrow, slipsTime: null });
    // The platform's record of the slips: a scheduled run today, a press for tomorrow's party.
    await ctx.db.insert(partySlipPrint).values([
      { id: newId(), operatorId, branchId: central, eventId: printed, partyDate: today, station: 'kitchen', run: 1, trigger: 'schedule', status: 'no_printer', document: {} },
      { id: newId(), operatorId, branchId: central, eventId: pressedAhead, partyDate: tomorrow, station: 'kitchen', run: 1, trigger: 'reprint', status: 'no_printer', document: {} },
    ]);
    const pkgDefault = newId();
    const pkgOwn = newId();
    await ctx.db.execute(sql`
      insert into otoapp.birthday_package_templates (id, tenant_id, name, slips_time)
      values (${pkgDefault}, ${appTenant}, 'ZZ TEST at eleven', '11:00'), (${pkgOwn}, ${appTenant}, 'ZZ TEST at quarter to eleven', '10:45')`);

    await runMoves();

    expect(await snapshotTime(todayOpen)).toBe('10:00');
    expect(await snapshotTime(later)).toBe('10:00');
    expect(await snapshotTime(past)).toBe('11:00');
    expect(await snapshotTime(printed)).toBe('11:00');
    expect(await snapshotTime(pressedAhead)).toBe('11:00');
    expect(await snapshotTime(ownTime)).toBe('11:30');
    expect(await snapshotTime(none)).toBeNull();
    expect(await viewTime(none)).toBe('10:00');
    const templates = rowsOf<{ id: string; t: string }>(
      await ctx.db.execute(sql`
        select id::text as id, to_char(slips_time, 'HH24:MI') as t
        from otoapp.birthday_package_templates where id in (${pkgDefault}, ${pkgOwn})`),
    );
    expect(Object.fromEntries(templates.map((r) => [r.id, r.t]))).toEqual({ [pkgDefault]: '10:00', [pkgOwn]: '10:45' });
  });

  it('where the platform’s record cannot be read, only the days to come move: today keeps 11:00', async () => {
    const todayParty = await appParty({ date: today, slipsTime: '11:00' });
    const later = await appParty({ date: addDaysToIsoDate(today, 2), slipsTime: '11:00' });
    await runMoves({ recordReadable: false });
    expect(await snapshotTime(todayParty)).toBe('11:00');
    expect(await snapshotTime(later)).toBe('10:00');
  });
});
