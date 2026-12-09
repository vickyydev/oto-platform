import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId, partyBookingLabelOf, type EventDayAnswer } from '@oto/shared';
import {
  CENTRAL_BRANCH_CODE,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1200 — the party read carries a POS booking's number and the host's
 * answer (CONTRACT §3.5), read tolerantly from `otoapp_v.events`: before the
 * OTO App's migration 0074 the view has no such columns and the read still
 * answers (null); after it, they are read. The test database applies the
 * app's committed migrations, 0074 among them; where a database has not, the
 * test lays the two columns over the view the way 0074 appends them.
 */

let ctx: TestContext;
let central: string;
let reception: string;

const appTenant = newId();
const appCentral = newId();
const DATE = '2099-06-20';
const booked = newId();
const paid = newId();

async function dayParties() {
  const res = await ctx.app.inject({
    method: 'GET',
    url: `/events?branchId=${central}&date=${DATE}`,
    headers: { cookie: reception },
  });
  expect(res.statusCode).toBe(200);
  return (res.json() as EventDayAnswer).events.filter((e) => e.type === 'party');
}

async function appParty(id: string, title: string, prepaymentThb: number) {
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', ${title}, ${DATE}, '14:00', '16:00',
      16900, ${prepaymentThb}, 'ZZ TEST Child', 'ZZ TEST Host', 10, 4, 'upcoming',
      (now() at time zone 'UTC'), (now() at time zone 'UTC'))`);
}

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Central', 'Phuket', ${central})`);
  await appParty(booked, 'ZZ TEST booked at the till', 0);
  await appParty(paid, 'ZZ TEST with a deposit', 3000);
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('a POS booking on the party read', () => {
  it('reads every party before the OTO App has the columns, with no number and no answer', async () => {
    const parties = await dayParties();
    expect(parties.map((p) => p.id).sort()).toEqual([booked, paid].sort());
    for (const p of parties) {
      expect(p.party?.bookingNumber ?? null).toBeNull();
      expect(p.party?.guestOrdersPaidBy ?? null).toBeNull();
    }
  });

  it('reads the booking number and the host answer once the view publishes them, and the label follows the deposit', async () => {
    // What the OTO App's 0074 adds: the two columns, appended to the view. The
    // test database runs the app's committed migrations, so once 0074 is among
    // them the view already has both; laid over here only where it has not.
    const published = await ctx.db.execute<{ one: number }>(sql`
      select 1 as one from information_schema.columns
       where table_schema = 'otoapp_v' and table_name = 'events' and column_name = 'booking_number'`);
    if (published.rows.length === 0) {
      await ctx.db.execute(sql`alter table otoapp.core_events add column if not exists booking_number text`);
      await ctx.db.execute(sql`alter table otoapp.core_events add column if not exists guest_orders_paid_by text`);
      await ctx.db.execute(sql`alter view otoapp_v.events rename to events_before_1200`);
      await ctx.db.execute(sql`
        create view otoapp_v.events as
          select b.*, e.booking_number, e.guest_orders_paid_by
            from otoapp_v.events_before_1200 b
            join otoapp.core_events e on e.id = b.id`);
    }
    await ctx.db.execute(sql`update otoapp.core_events set booking_number = 'B-1001', guest_orders_paid_by = 'host_pays' where id = ${booked}`);

    const parties = await dayParties();
    const tillBooking = parties.find((p) => p.id === booked)!;
    expect(tillBooking.party).toMatchObject({ bookingNumber: 'B-1001', guestOrdersPaidBy: 'host_pays' });
    expect(partyBookingLabelOf({ appEventType: tillBooking.appEventType, appStatus: tillBooking.appStatus, depositSatang: tillBooking.party!.depositSatang })).toBe('pending_deposit');

    const withDeposit = parties.find((p) => p.id === paid)!;
    expect(withDeposit.party?.bookingNumber ?? null).toBeNull();
    expect(partyBookingLabelOf({ appEventType: withDeposit.appEventType, appStatus: withDeposit.appStatus, depositSatang: withDeposit.party!.depositSatang })).toBe('confirmed');
  });
});
