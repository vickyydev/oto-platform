import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestDatabase, stopTestServer } from '@oto/db/testing';

let db: pg.Client;
let dispose: () => Promise<void>;
const event = randomUUID();
const group = randomUUID();

beforeAll(async () => {
  const scratch = await createTestDatabase({ otoapp: true });
  dispose = scratch.drop;
  db = new pg.Client({ connectionString: scratch.url });
  await db.connect();
  const tenant = randomUUID();
  const branch = randomUUID();
  await db.query("insert into otoapp.tenants(id,name,slug) values($1,'ZZ TEST park',$2)", [tenant, tenant]);
  await db.query("insert into otoapp.branches(id,tenant_id,name,address,core_branch_id) values($1,$2,'ZZ TEST branch','park',$3)", [branch, tenant, randomUUID()]);
  await db.query(`insert into otoapp.core_events(id,tenant_id,branch_id,event_type,title,event_date,start_time)
    values($1,$2,$3,'workshop','ZZ TEST workshop','2026-12-03','09:00')`, [event, tenant, branch]);
});
afterAll(async () => {
  await db?.end();
  await dispose?.();
  await stopTestServer();
});

it('identifies each registered guest on the door roster and reflects completed group arrival in HR', async () => {
  await db.query(`insert into otoapp.studio_event_bookings(id,event_id,booking_name,adults_count,kids_count,kid_names)
    values($1,$2,'ZZ TEST booking',1,2,E'First guest\nSecond guest')`, [group, event]);
  const guests = async () => (await db.query<{id: string; child_full_name: string}>(`
    select id, child_name as child_full_name from otoapp_v.event_attendees where event_id=$1 order by child_name`, [event])).rows;
  const registered = await guests();
  expect(registered.map(row => row.child_full_name)).toEqual(['First guest', 'Second guest', 'ZZ TEST booking — Adult 1']);
  const arrived = async () => (await db.query('select arrived from otoapp.studio_event_bookings where id=$1', [group])).rows[0].arrived;
  for (const [index, person] of registered.entries()) {
    await db.query(`insert into otoapp.event_attendee_checkins(tenant_id,event_id,attendee_id,attendance_date,status)
      select tenant_id,event_id,id,'2026-12-03','checked_in' from otoapp.event_attendees where id=$1
      on conflict (attendee_id, attendance_date) do nothing`, [person.id]);
    expect(await arrived()).toBe(index === registered.length - 1);
  }
  await db.query('update otoapp.studio_event_bookings set arrived=false where id=$1', [group]);
  expect((await db.query("select count(*) from otoapp.event_attendee_checkins where status='checked_in' and event_id=$1", [event])).rows[0].count).toBe('0');
  await db.query('update otoapp.studio_event_bookings set arrived=true where id=$1', [group]);
  expect((await db.query("select count(*) from otoapp.event_attendee_checkins where status='checked_in' and event_id=$1", [event])).rows[0].count).toBe('3');
  expect(await guests()).toEqual(registered);
});

it('reuses a guest already registered by reception on the same booking, preserving the original check-in identity', async () => {
  const existing = randomUUID();
  const groupId = randomUUID();
  await db.query("insert into otoapp.studio_event_bookings(id,event_id,booking_name) values($1,$2,'ZZ TEST existing guest')", [groupId, event]);
  await db.query(`insert into otoapp.event_attendees(id,tenant_id,event_id,booking_id,source,child_full_name)
    select $1,tenant_id,id,$2,'pos','Existing guest' from otoapp.core_events where id=$3`, [existing, groupId, event]);
  await db.query("update otoapp.studio_event_bookings set kids_count=1,kid_names='Existing guest' where id=$1", [groupId]);
  const roster = await db.query('select id,source from otoapp.event_attendees where booking_id=$1', [groupId]);
  expect(roster.rows).toEqual([{id: existing, source: 'pos'}]);
});
