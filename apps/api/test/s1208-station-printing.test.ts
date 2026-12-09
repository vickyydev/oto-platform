import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, boxCommand, branch, device, printJob, station, stationDevice } from '@oto/db';
import { newId } from '@oto/shared';
import { printerConfirms, printerFamilyOf } from '../src/services/station-printing';
import { ADMIN, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1208 — the till's Printing panel and "Clear waiting jobs".
 *
 * A band printer that had lost its black mark printed nothing while the box
 * reported every band printed, and the till said "Sent 1 item to the
 * printer". The read below is what lets the till say which jobs the box has
 * not taken, which it holds, and which it sent to a printer that cannot
 * confirm; the clear withdraws only what the box has not taken.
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
let bandId: string;

const get = (url: string) => ctx.app.inject({ method: 'GET', url, headers: { cookie: admin } });
const post = (url: string) =>
  ctx.app.inject({ method: 'POST', url, headers: { cookie: admin, 'idempotency-key': newId() }, payload: {} });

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

  bandId = newId();
  // As the box reports a band printer with no bands loaded.
  await ctx.db.insert(device).values({
    id: bandId,
    operatorId,
    branchId,
    boxId,
    kind: 'band_printer',
    label: 'ZZ TEST SCRUM-1208 band printer',
    transport: 'simulated',
    protocol: 'tspl2',
    address: '127.0.0.1:9109',
    reachability: 'reachable',
    paperStatus: 'out',
    lastError: 'PRINTER_PAPER_OUT',
    lastSeenAt: new Date(),
  });
  // The bar role is free on the seeded T1 (as SCRUM-952's test uses it).
  await ctx.db.insert(stationDevice).values({ id: newId(), stationId: tillId, role: 'bar', deviceId: bandId });
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

async function job(status: 'queued' | 'printed' | 'failed' | 'skipped', extra: Partial<typeof printJob.$inferInsert> = {}) {
  const id = newId();
  await ctx.db.insert(printJob).values({
    id,
    operatorId,
    branchId,
    boxId,
    stationId: tillId,
    deviceId: bandId,
    role: 'bar',
    kind: 'kids_wristband',
    status,
    ...(status === 'queued' ? {} : { finishedAt: new Date() }),
    ...extra,
  });
  return id;
}

async function command(jobId: string, state: 'queued' | 'running' | 'succeeded' | 'expired', claimed: boolean) {
  const id = newId();
  await ctx.db.insert(boxCommand).values({
    id,
    boxId,
    kind: 'test_print',
    state,
    payload: { printJobId: jobId, kind: 'kids_wristband', role: 'bar', stationId: tillId, deviceId: bandId },
    ...(claimed ? { claimedAt: new Date(), attempts: 1 } : {}),
  });
  return id;
}

describe('SCRUM-1208 — a printer’s family and whether it confirms', () => {
  it('reads a band printer by its kind or its protocol, as the box does', () => {
    expect(printerFamilyOf({ kind: 'band_printer', protocol: null })).toBe('band');
    expect(printerFamilyOf({ kind: 'receipt_printer', protocol: 'tspl2' })).toBe('band');
    expect(printerFamilyOf({ kind: 'receipt_printer', protocol: 'escpos' })).toBe('receipt');
  });

  it('a band printer never confirms; a slip printer does unless it answered no status query', () => {
    const answered = { reachability: 'reachable', paperStatus: 'ok', lastError: null };
    const silent = { reachability: 'reachable', paperStatus: 'unknown', lastError: null };
    expect(printerConfirms('band', answered)).toBe(false);
    expect(printerConfirms('receipt', answered)).toBe(true);
    expect(printerConfirms('receipt', silent)).toBe(false);
    expect(printerConfirms('receipt', { ...silent, reachability: 'unreachable' })).toBe(true);
  });
});

describe('SCRUM-1208 — GET /stations/:id/printing', () => {
  it('names the printer, its fault and its family, and says whether the box took each job', async () => {
    const notTaken = await job('queued');
    await command(notTaken, 'queued', false);
    const held = await job('queued', { errorCode: 'PRINTER_PAPER_OUT', errorMessage: 'has no bands loaded', startedAt: new Date() });
    await command(held, 'succeeded', true);
    const printed = await job('printed');
    await command(printed, 'succeeded', true);
    const lost = await job('queued');
    await command(lost, 'expired', false);

    const res = await get(`/stations/${tillId}/printing`);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as {
      printers: Array<Record<string, unknown>>;
      jobs: Array<{ id: string; dispatch: string; status: string; errorCode: string | null }>;
    };
    expect(body.printers.find((p) => p.deviceId === bandId)).toMatchObject({
      role: 'bar',
      family: 'band',
      confirms: false,
      paperStatus: 'out',
      lastError: 'PRINTER_PAPER_OUT',
    });
    const byId = new Map(body.jobs.map((j) => [j.id, j]));
    expect(byId.get(notTaken)).toMatchObject({ status: 'queued', dispatch: 'not_taken' });
    expect(byId.get(held)).toMatchObject({ status: 'queued', dispatch: 'taken', errorCode: 'PRINTER_PAPER_OUT' });
    expect(byId.get(printed)).toMatchObject({ status: 'printed', dispatch: 'taken' });
    expect(byId.get(lost)).toMatchObject({ status: 'queued', dispatch: 'never_collected' });
  });

  it('is refused without a session', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: `/stations/${tillId}/printing` });
    expect(res.statusCode).toBe(401);
  });
});

describe('SCRUM-1208 — POST /stations/:id/printers/:deviceId/clear-waiting', () => {
  it('clears only what the box has not taken, counts what it holds, and writes its audit row', async () => {
    // Start from a printer with nothing left waiting from the test above.
    await post(`/stations/${tillId}/printers/${bandId}/clear-waiting`);
    await ctx.db
      .update(printJob)
      .set({ status: 'failed', finishedAt: new Date() })
      .where(and(eq(printJob.deviceId, bandId), eq(printJob.status, 'queued')));

    const notTaken = await job('queued');
    const notTakenCommand = await command(notTaken, 'queued', false);
    const held = await job('queued', { errorCode: 'PRINTER_PAPER_OUT', startedAt: new Date() });
    const heldCommand = await command(held, 'running', true);
    const lost = await job('queued');
    await command(lost, 'expired', false);
    const printed = await job('printed');

    const res = await post(`/stations/${tillId}/printers/${bandId}/clear-waiting`);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as { cleared: string[]; heldByBox: number };
    expect(new Set(body.cleared)).toEqual(new Set([notTaken, lost]));
    expect(body.heldByBox).toBe(1);

    const rows = new Map(
      (await ctx.db.select().from(printJob).where(eq(printJob.deviceId, bandId))).map((r) => [r.id, r]),
    );
    expect(rows.get(notTaken)).toMatchObject({ status: 'skipped', errorCode: 'CLEARED_AT_TILL' });
    expect(rows.get(notTaken)!.finishedAt).not.toBeNull();
    expect(rows.get(lost)).toMatchObject({ status: 'skipped', errorCode: 'CLEARED_AT_TILL' });
    expect(rows.get(held)).toMatchObject({ status: 'queued', errorCode: 'PRINTER_PAPER_OUT' });
    expect(rows.get(printed)).toMatchObject({ status: 'printed' });

    const [cancelled] = await ctx.db.select().from(boxCommand).where(eq(boxCommand.id, notTakenCommand));
    expect(cancelled).toMatchObject({ state: 'cancelled', errorCode: 'CLEARED_AT_TILL' });
    const [stillRunning] = await ctx.db.select().from(boxCommand).where(eq(boxCommand.id, heldCommand));
    expect(stillRunning!.state).toBe('running');

    const audits = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'print_job.clear_waiting'), eq(auditLog.entityId, bandId)));
    const last = audits.find((a) => (a.after as { cleared: string[] }).cleared.includes(notTaken));
    expect(last).toBeTruthy();
    expect(last!.after).toMatchObject({ heldByBox: 1 });
    expect(last!.before).toMatchObject({ stationId: tillId, waiting: 3 });
  });

  it('clears nothing on a printer with nothing waiting, and writes no audit row for it', async () => {
    await ctx.db
      .update(printJob)
      .set({ status: 'failed', finishedAt: new Date() })
      .where(and(eq(printJob.deviceId, bandId), eq(printJob.status, 'queued')));
    const before = await ctx.db.select().from(auditLog).where(eq(auditLog.action, 'print_job.clear_waiting'));
    const res = await post(`/stations/${tillId}/printers/${bandId}/clear-waiting`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ cleared: [], heldByBox: 0 });
    const after = await ctx.db.select().from(auditLog).where(eq(auditLog.action, 'print_job.clear_waiting'));
    expect(after.length).toBe(before.length);
  });

  it('never touches another station’s jobs on the same printer', async () => {
    const [other] = await ctx.db
      .select()
      .from(station)
      .where(and(eq(station.branchId, branchId), eq(station.boxId, boxId)));
    const otherStationId = other && other.id !== tillId ? other.id : null;
    const elsewhere = await job('queued', otherStationId ? { stationId: otherStationId } : { stationId: null });
    await command(elsewhere, 'queued', false);
    const res = await post(`/stations/${tillId}/printers/${bandId}/clear-waiting`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().cleared).not.toContain(elsewhere);
    const [row] = await ctx.db.select().from(printJob).where(eq(printJob.id, elsewhere));
    expect(row!.status).toBe('queued');
  });
});
