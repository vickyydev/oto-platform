import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { branch, device, printJob, station, stationDevice } from '@oto/db';
import { DeviceSettingsSchema, newId } from '@oto/shared';
import { ADMIN, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1208 — a network band printer that does not answer the box's
 * question: the box reports `PRINTER_NOT_ANSWERING` on the device and on the
 * band it holds or marks, and the station's printing read carries that
 * reason to the till as it carries every other one. The device's liveness
 * settings are part of its settings document.
 *
 * The printer and its jobs are written straight to the tables, as the box's
 * reports would leave them: no box runs in this file.
 */

let ctx: TestContext;
let admin: string;
let tillId: string;
let bandId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  const [till] = await ctx.db
    .select()
    .from(station)
    .where(and(eq(station.branchId, hkt!.id), eq(station.codePrefix, 'T1')));
  tillId = till!.id;

  bandId = newId();
  await ctx.db.insert(device).values({
    id: bandId,
    operatorId: hkt!.operatorId,
    branchId: hkt!.id,
    boxId: till!.boxId!,
    kind: 'band_printer',
    label: 'ZZ TEST SCRUM-1208 network band printer',
    transport: 'lan',
    protocol: 'tspl2',
    address: '192.168.0.199:9100',
    settings: { label: { liveness: true, livenessQuestion: 'model', livenessWaitMs: 1500, livenessAfterMs: 2000 } },
    reachability: 'reachable',
    paperStatus: 'unknown',
    lastError: 'PRINTER_NOT_ANSWERING',
    lastSeenAt: new Date(),
  });
  await ctx.db.insert(stationDevice).values({ id: newId(), stationId: tillId, role: 'bar', deviceId: bandId });
  for (const [status, extra] of [
    ['queued', { startedAt: new Date() }],
    ['failed', { finishedAt: new Date() }],
  ] as const) {
    await ctx.db.insert(printJob).values({
      id: newId(),
      operatorId: hkt!.operatorId,
      branchId: hkt!.id,
      boxId: till!.boxId!,
      stationId: tillId,
      deviceId: bandId,
      role: 'bar',
      kind: 'kids_wristband',
      status,
      errorCode: 'PRINTER_NOT_ANSWERING',
      errorMessage: 'ZZ TEST band printer is not answering',
      ...extra,
    });
  }
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

describe('SCRUM-1208 — the station printing read carries the not-answering reason', () => {
  it('on the printer and on its jobs', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: `/stations/${tillId}/printing`, headers: { cookie: admin } });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as {
      printers: Array<Record<string, unknown>>;
      jobs: Array<{ deviceId: string | null; status: string; errorCode: string | null }>;
    };
    expect(body.printers.find((p) => p.deviceId === bandId)).toMatchObject({
      family: 'band',
      confirms: false,
      reachability: 'reachable',
      lastError: 'PRINTER_NOT_ANSWERING',
    });
    const mine = body.jobs.filter((j) => j.deviceId === bandId);
    expect(mine.map((j) => [j.status, j.errorCode]).sort()).toEqual([
      ['failed', 'PRINTER_NOT_ANSWERING'],
      ['queued', 'PRINTER_NOT_ANSWERING'],
    ]);
  });
});

describe('SCRUM-1208 — the liveness settings', () => {
  it('are accepted in a band printer’s settings, within their bounds', () => {
    expect(DeviceSettingsSchema.safeParse({ label: { liveness: false } }).success).toBe(true);
    expect(
      DeviceSettingsSchema.safeParse({
        label: { liveness: true, livenessQuestion: 'status', livenessWaitMs: 200, livenessAfterMs: 0 },
      }).success,
    ).toBe(true);
    expect(DeviceSettingsSchema.safeParse({ label: { livenessQuestion: 'feed' } }).success).toBe(false);
    expect(DeviceSettingsSchema.safeParse({ label: { livenessWaitMs: 50 } }).success).toBe(false);
    expect(DeviceSettingsSchema.safeParse({ label: { livenessAfterMs: 20_000 } }).success).toBe(false);
  });
});
