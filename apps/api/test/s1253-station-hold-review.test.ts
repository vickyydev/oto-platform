import { newId } from '@oto/shared';
import { readFileSync } from 'node:fs';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, branch, session, station, stationSeat } from '@oto/db';
import { BRANCH_MANAGER, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

let ctx: TestContext;
let till: typeof station.$inferSelect;
const cookies: string[] = [];

beforeAll(async () => {
  ctx = await createTestContext();
  const [row] = await ctx.db.select({ till: station }).from(station)
    .innerJoin(branch, eq(station.branchId, branch.id))
    .where(and(eq(branch.code, 'hkt-central'), eq(station.codePrefix, 'T1')));
  till = row!.till;
}, 180_000);

afterEach(async () => {
  for (const cookie of cookies.splice(0)) {
    await ctx.app.inject({ method: 'POST', url: '/auth/sign-out', headers: { cookie } });
  }
});
afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

async function screen(who = RECEPTION) {
  const cookie = await signInAs(ctx.app, who.phone, who.password);
  cookies.push(cookie);
  return cookie;
}

function pick(cookie: string, options: { takeover?: boolean; expectedSince?: string } = {}) {
  return ctx.app.inject({ method: 'PUT', url: '/me/session/station', headers: { cookie },
    payload: { stationId: till.id, ...options } });
}

async function occupant(cookie: string) {
  const res = await ctx.app.inject({ method: 'GET', url: '/me/stations', headers: { cookie } });
  expect(res.statusCode).toBe(200);
  const rows = res.json<{ stations: Array<{ id: string; inUse: {
    mine: boolean; name: string; since: string; lastSeenAt: string
  } | null }> }>().stations;
  const row = rows.find((s) => s.id === till.id);
  expect(row).toBeDefined();
  return row!.inUse;
}

async function heldSession() {
  const [row] = await ctx.db.select({ sessionId: stationSeat.sessionId }).from(stationSeat)
    .where(eq(stationSeat.stationId, till.id));
  return row!.sessionId;
}

describe('SCRUM-1253 • a till belongs to its signed-in screen', () => {
  it('keeps a repeat pick and its original time, and refuses a second screen using the same account', async () => {
    const first = await screen();
    const second = await screen();
    expect(await occupant(first)).toBeNull();
    expect((await pick(first)).statusCode).toBe(200);
    const held = await occupant(first);
    expect(held?.mine).toBe(true);
    expect(held?.name.length).toBeGreaterThan(0);
    expect(Number.isFinite(Date.parse(held!.since))).toBe(true);
    expect((await pick(first)).statusCode).toBe(200);
    expect((await occupant(first))?.since).toBe(held!.since);
    expect((await occupant(second))?.mine).toBe(false);
    const refusal = await pick(second);
    expect(refusal.statusCode).toBe(409);
    const error = refusal.json().error;
    expect(error.code).toBe('STATION_IN_USE');
    expect(error.message.includes(till.name) && error.message.includes(held!.name)).toBe(true);
    expect(error.message).toMatch(/A manager can take it over\.$/);
    expect(error.details.heldBy.name === held!.name).toBe(true);
    expect(error.details.since).toBe(held!.since);
    expect(Number.isFinite(Date.parse(error.details.lastSeenAt))).toBe(true);
    const [row] = await ctx.db.select({ version: station.configVersion }).from(station).where(eq(station.id, till.id));
    expect(row!.version).toBe(till.configVersion);
  });

  it('requires a manager, records both people and tells the displaced screen on both existing polls', async () => {
    const holder = await screen();
    const other = await screen();
    const manager = await screen(BRANCH_MANAGER);
    expect((await pick(holder)).statusCode).toBe(200);
    const previous = await occupant(holder);
    const previousSession = await heldSession();
    const denied = await pick(other, { takeover: true });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.message).toBe('Only a manager or admin can take over a till that is in use.');
    expect((await pick(manager)).statusCode).toBe(409);
    expect((await pick(manager, { takeover: true, expectedSince: previous!.since })).statusCode).toBe(200);
    const current = await occupant(manager);
    const currentSession = await heldSession();
    const [old] = await ctx.db.select().from(session).where(eq(session.id, previousSession));
    expect(old!.stationId).toBeNull();
    expect(old!.revokedAt).toBeNull();
    const rows = await ctx.db.select().from(auditLog)
      .where(and(eq(auditLog.entityId, till.id), eq(auditLog.action, 'station.takeover')));
    const record = rows.find((r) => (r.after as { sessionId?: string })?.sessionId === currentSession);
    expect(record).toBeDefined();
    const before = record!.before as { accountId: string; name: string };
    const after = record!.after as { accountId: string; name: string };
    expect(before.accountId === old!.accountId && before.name === previous!.name).toBe(true);
    expect(after.accountId === record!.actorAccountId && after.name === current!.name).toBe(true);
    expect(after.accountId).not.toBe(before.accountId);
    const responses = [
      await ctx.app.inject({ method: 'GET', url: '/me/station/link', headers: { cookie: holder } }),
      await ctx.app.inject({ method: 'POST', url: '/me/station/heartbeat', headers: { cookie: holder }, payload: {} }),
    ];
    for (const res of responses) {
      expect(res.statusCode).toBe(200);
      const displaced = res.json().displaced;
      expect(displaced.stationId).toBe(till.id);
      expect(displaced.name === current!.name).toBe(true);
      expect(Number.isFinite(Date.parse(displaced.since))).toBe(true);
    }
    const attempted = await ctx.app.inject({ method: 'POST', url: '/sales', headers: { cookie: holder },
      payload: { id: newId(), stationId: till.id, channel: 'fnb', items: [{ id: newId(), productId: newId(), quantity: 1 }] } });
    expect(attempted.statusCode).toBe(409);
    expect(attempted.json().error.code).toBe('STATION_IN_USE');
    expect((await pick(holder)).statusCode).toBe(409);
  });

  it.each(['leave', 'sign out', 'revoke', 'expire'] as const)('frees the till on %s', async (end) => {
    const first = await screen();
    const next = await screen();
    expect((await pick(first)).statusCode).toBe(200);
    if (end === 'leave') {
      const leave = () => ctx.app.inject({ method: 'DELETE', url: '/me/session/station', headers: { cookie: first } });
      expect((await leave()).statusCode).toBe(200);
      expect((await leave()).statusCode).toBe(200);
    } else if (end === 'sign out') {
      expect((await ctx.app.inject({ method: 'POST', url: '/auth/sign-out', headers: { cookie: first } })).statusCode).toBe(200);
    } else {
      await ctx.db.update(session).set(end === 'expire' ? { expiresAt: new Date(Date.now() - 1000) }
        : { revokedAt: new Date(), revokedReason: 'password_reset' }).where(eq(session.id, await heldSession()));
    }
    expect(await occupant(next)).toBeNull();
    expect((await pick(next)).statusCode).toBe(200);
  });

  it('keeps the seat through a lock and passes it to another staff sign-in on that screen', async () => {
    const holder = await screen(BRANCH_MANAGER);
    const separate = await screen();
    expect((await pick(holder)).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: 'POST', url: '/auth/lock', headers: { cookie: holder } })).statusCode).toBe(200);
    expect((await pick(separate)).statusCode).toBe(409);
    const signed = await ctx.app.inject({ method: 'POST', url: '/auth/sign-in', headers: { cookie: holder },
      payload: { phone: RECEPTION.phone, password: RECEPTION.password } });
    expect(signed.statusCode).toBe(200);
    const cookie = signed.cookies[0]!;
    const successor = cookie.name + '=' + cookie.value;
    cookies.push(successor);
    expect((await pick(successor)).statusCode).toBe(200);
    expect((await occupant(successor))?.mine).toBe(true);
    expect((await pick(separate)).statusCode).toBe(409);
  });

  it('a delayed leave for the previous station cannot release the newly selected station', async () => {
    const first = await screen(BRANCH_MANAGER);
    const observer = await screen(BRANCH_MANAGER);
    expect((await pick(first)).statusCode).toBe(200);
    const [next] = await ctx.db.select({ id: station.id }).from(station)
      .where(and(eq(station.branchId, till.branchId), eq(station.codePrefix, 'T2')));
    const moved = await ctx.app.inject({ method: 'PUT', url: '/me/session/station', headers: { cookie: first },
      payload: { stationId: next!.id } });
    expect(moved.statusCode).toBe(200);
    expect(await occupant(observer)).toBeNull();
    const lateLeave = await ctx.app.inject({ method: 'DELETE', url: '/me/session/station?stationId=' + till.id,
      headers: { cookie: first } });
    expect(lateLeave.statusCode).toBe(200);
    const attempt = await ctx.app.inject({ method: 'PUT', url: '/me/session/station', headers: { cookie: observer },
      payload: { stationId: next!.id } });
    expect(attempt.statusCode).toBe(409);
  });

  it('gives one screen the seat when two screens pick a free till at the same time', async () => {
    const a = await screen();
    const b = await screen();
    const results = await Promise.all([pick(a), pick(b)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await occupant(a))?.mine).toBe(results[0]!.statusCode === 200);
    expect((await occupant(b))?.mine).toBe(results[1]!.statusCode === 200);
  });

  it('on upgrade keeps the most recently seen of two signed-in screens and tells the other who kept the till', async () => {
    const earlier = await screen();
    const later = await screen(BRANCH_MANAGER);
    expect((await pick(earlier)).statusCode).toBe(200);
    const earlierId = await heldSession();
    const leave = await ctx.app.inject({ method: 'DELETE', url: '/me/session/station', headers: { cookie: earlier } });
    expect(leave.statusCode).toBe(200);
    expect((await pick(later)).statusCode).toBe(200);
    const laterId = await heldSession();
    // Recreate the pre-upgrade state: both sessions were allowed to take the same station.
    // Run the data steps of the committed migration, after its tables have been created.
    const migration = readFileSync(new URL('../../../packages/db/migrations/0160_station_seat.sql', import.meta.url), 'utf8');
    const backfill = migration.split('--> statement-breakpoint').filter((statement) =>
      /^(INSERT INTO core\.station_seat|UPDATE core\.session)/m.test(statement));
    expect(backfill).toHaveLength(2);
    await ctx.db.transaction(async (tx) => {
      await tx.delete(stationSeat);
      await tx.update(session).set({ stationId: till.id, lastSeenAt: new Date(Date.now() - 300_000) }).where(eq(session.id, earlierId));
      await tx.update(session).set({ lastSeenAt: new Date() }).where(eq(session.id, laterId));
      for (const statement of backfill) await tx.execute(sql.raw(statement));
    });
    expect(await heldSession()).toBe(laterId);
    const [displaced] = await ctx.db.select().from(session).where(eq(session.id, earlierId));
    expect(displaced!.stationId).toBeNull();
    expect(displaced!.revokedAt).toBeNull();
    const holder = await occupant(later);
    expect(holder?.mine).toBe(true);
    expect(displaced!.stationDisplacement?.name === holder?.name).toBe(true);
    expect((await pick(earlier)).statusCode).toBe(409);
  });
});
