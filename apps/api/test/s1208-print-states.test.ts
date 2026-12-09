import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { box, boxCommand, branch, device, printJob, station, stationDevice } from '@oto/db';
import { missedPrepJobs, newId } from '@oto/shared';
import { boxAuthFromRow, expireStaleCommands, pollCommands } from '../src/services/box';
import { ADMIN, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1208 — print jobs end in a state that says what happened to them.
 *
 * The printer and its jobs are written straight to the tables, as the box's
 * reports would leave them: no box runs in this file.
 */

let ctx: TestContext;
let admin: string;
let boxId: string;
let tillId: string;
let branchId: string;
let operatorId: string;
let kitchenId: string;

const get = (url: string) => ctx.app.inject({ method: 'GET', url, headers: { cookie: admin } });
const post = (url: string, payload: Record<string, unknown> = {}) =>
  ctx.app.inject({ method: 'POST', url, headers: { cookie: admin, 'idempotency-key': newId() }, payload });

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  branchId = hkt!.id;
  operatorId = hkt!.operatorId;
  const [till] = await ctx.db
    .select()
    .from(station)
    .where(and(eq(station.branchId, branchId), eq(station.codePrefix, 'T1')));
  tillId = till!.id;
  boxId = till!.boxId!;

  kitchenId = newId();
  await ctx.db.insert(device).values({
    id: kitchenId,
    operatorId,
    branchId,
    boxId,
    kind: 'receipt_printer',
    label: 'ZZ TEST SCRUM-1208 prep printer',
    transport: 'simulated',
    protocol: 'escpos',
    address: '127.0.0.1:9110',
    reachability: 'reachable',
    paperStatus: 'ok',
    lastSeenAt: new Date(),
  });
  // The bar role is free on the seeded T1 (as SCRUM-952's test uses it).
  await ctx.db.insert(stationDevice).values({ id: newId(), stationId: tillId, role: 'bar', deviceId: kitchenId });
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

async function job(extra: Partial<typeof printJob.$inferInsert> = {}) {
  const id = newId();
  await ctx.db.insert(printJob).values({
    id,
    operatorId,
    branchId,
    boxId,
    stationId: tillId,
    deviceId: kitchenId,
    role: 'bar',
    kind: 'bar_ticket',
    status: 'queued',
    subjectType: 'sale',
    subjectId: newId(),
    ...extra,
  });
  return id;
}

async function command(
  jobId: string,
  state: 'queued' | 'running' | 'expired',
  opts: { claimed?: boolean; expired?: boolean; onBox?: string } = {},
) {
  const id = newId();
  await ctx.db.insert(boxCommand).values({
    id,
    boxId: opts.onBox ?? boxId,
    kind: 'test_print',
    state,
    payload: { printJobId: jobId, kind: 'bar_ticket', role: 'bar', stationId: tillId, deviceId: kitchenId },
    expiresAt: new Date(Date.now() + (opts.expired ? -60_000 : 3_600_000)),
    ...(opts.claimed ? { claimedAt: new Date(), attempts: 1 } : {}),
  });
  return id;
}

const jobRow = async (id: string) => (await ctx.db.select().from(printJob).where(eq(printJob.id, id)))[0]!;

describe('SCRUM-1208 — a print job whose command expired before any box collected it', () => {
  it('is closed failed with COMMAND_EXPIRED by the hourly sweep, and then counts as a missed prep ticket', async () => {
    const lost = await job();
    await command(lost, 'queued', { expired: true });
    const taken = await job({ startedAt: new Date() });
    await command(taken, 'running', { claimed: true, expired: true });
    const fresh = await job();
    await command(fresh, 'queued');

    await expireStaleCommands(ctx.db);

    const closed = await jobRow(lost);
    expect(closed).toMatchObject({ status: 'failed', errorCode: 'COMMAND_EXPIRED', errorMessage: 'the box never collected it' });
    expect(closed.finishedAt).not.toBeNull();
    // A job the box took keeps waiting on the box's own answer; one still in time keeps waiting.
    expect((await jobRow(taken)).status).toBe('queued');
    expect((await jobRow(fresh)).status).toBe('queued');
    expect(missedPrepJobs([{ ...closed, reprintOf: closed.reprintOf }]).map((j) => j.id)).toEqual([lost]);
  });

  it('is closed by the box’s own poll when it comes back after the command ran out', async () => {
    const lost = await job();
    await command(lost, 'queued', { expired: true });
    const [boxRow] = await ctx.db.select().from(box).where(eq(box.id, boxId));
    await pollCommands(ctx.db, boxAuthFromRow(boxRow!), 0);
    expect(await jobRow(lost)).toMatchObject({ status: 'failed', errorCode: 'COMMAND_EXPIRED' });
  });

  it('closes a job left queued behind a command that had already expired before this sweep existed', async () => {
    const stale = await job();
    await command(stale, 'expired', {});
    await expireStaleCommands(ctx.db);
    expect(await jobRow(stale)).toMatchObject({ status: 'failed', errorCode: 'COMMAND_EXPIRED' });
  });

  it('never touches a job with no command (a band the kiosk prints itself)', async () => {
    const kiosk = await job();
    await expireStaleCommands(ctx.db);
    expect((await jobRow(kiosk)).status).toBe('queued');
    await ctx.db.update(printJob).set({ status: 'failed', finishedAt: new Date() }).where(eq(printJob.id, kiosk));
  });

  it('stays on the Printing panel for the hour after it closed, though it was queued before the panel’s window', async () => {
    const old = await job({ queuedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) });
    await command(old, 'queued', { expired: true });
    await expireStaleCommands(ctx.db);
    const read = await get(`/stations/${tillId}/printing`);
    expect(read.statusCode, read.body).toBe(200);
    const listed = (read.json() as { jobs: Array<{ id: string; status: string; errorCode: string | null }> }).jobs.find(
      (j) => j.id === old,
    );
    expect(listed).toMatchObject({ status: 'failed', errorCode: 'COMMAND_EXPIRED' });
  });
});

describe('SCRUM-1208 — a job written on a box the station has since left', () => {
  it('reads as not taken on the panel and is cleared at the till', async () => {
    const oldBox = newId();
    await ctx.db.insert(box).values({ id: oldBox, operatorId, branchId, name: 'ZZ TEST old box', slot: `zz-${oldBox}` });
    const left = await job({ boxId: oldBox });
    const commandId = await command(left, 'queued', { onBox: oldBox });

    const read = await get(`/stations/${tillId}/printing`);
    expect(read.statusCode, read.body).toBe(200);
    const panelJob = (read.json() as { jobs: Array<{ id: string; dispatch: string }> }).jobs.find((j) => j.id === left);
    expect(panelJob?.dispatch).toBe('not_taken');

    const res = await post(`/stations/${tillId}/printers/${kitchenId}/clear-waiting`);
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as { cleared: string[] }).cleared).toContain(left);
    expect(await jobRow(left)).toMatchObject({ status: 'skipped', errorCode: 'CLEARED_AT_TILL' });
    const [cmd] = await ctx.db.select().from(boxCommand).where(eq(boxCommand.id, commandId));
    expect(cmd!.state).toBe('cancelled');
  });
});
