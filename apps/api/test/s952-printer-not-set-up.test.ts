import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, boxCommand, branch, device, printJob, station, stationDevice } from '@oto/db';
import { newId } from '@oto/shared';
import { printerReading } from '../src/services/printer-reading';
import { ADMIN, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-952 point 6 — A PRINTER WITH NO ADDRESS IS NOT READ AS HEALTHY.
 *
 * Seen in the SCRUM-930 staging proof (pictures 11a, 11b): the seeded
 * Receipt Printer 1 at Robinson Chalong had no address, and the platform's
 * reading of it still said "reachable" and "paper ok" — what the seed wrote
 * and no box ever corrected. Only the Console's box drawer, which looks at
 * the address itself, showed it as not set up.
 *
 * The platform now reads such a printer the way its box does on every
 * heartbeat (`probeAll` in `packages/box-agent/src/printing/queue.ts`):
 * nothing known of its reachability or paper, and `DEVICE_NO_ADDRESS` as its
 * last error — on the box's device list, the station's printers (the till's
 * light) and the Health page's boxes. A printer WITH an address reads exactly
 * what its row says, as before.
 *
 * The printer is written straight to the table, as the seed wrote Chalong's:
 * the api refuses to save a printer without an address (SCRUM-899, SCRUM-932).
 */

let ctx: TestContext;
let admin: string;
let boxId: string;
let tillId: string;
let branchId: string;
let operatorId: string;
let bareId: string;

const get = (url: string) => ctx.app.inject({ method: 'GET', url, headers: { cookie: admin } });

const NOT_SET_UP = { reachability: 'unknown', paperStatus: 'unknown', lastError: 'DEVICE_NO_ADDRESS' };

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

  bareId = newId();
  // As the seed left Chalong's: no address, and a reading nobody ever corrected.
  await ctx.db.insert(device).values({
    id: bareId,
    operatorId,
    branchId,
    boxId,
    kind: 'receipt_printer',
    label: 'ZZ TEST SCRUM-952 printer without an address',
    transport: 'simulated',
    protocol: 'escpos',
    reachability: 'reachable',
    paperStatus: 'ok',
    lastSeenAt: new Date(),
  });
  // On the till, where its light reads it: the bar role is free on the seeded T1.
  await ctx.db.insert(stationDevice).values({ id: newId(), stationId: tillId, role: 'bar', deviceId: bareId });
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

/** Every seeded printer on the box with an address, as its row has it. */
async function addressedRows() {
  const rows = await ctx.db.select().from(device).where(eq(device.boxId, boxId));
  return rows.filter((r) => r.kind.endsWith('printer') && r.address);
}

describe('SCRUM-952 — the platform reads a printer with no address as not set up', () => {
  it('counts jobs the printer can still receive, including box-local jobs', async () => {
    const queued = async () => ((await get(`/stations/${tillId}/printers`)).json().printers as
      { deviceId: string; queued: number }[]).find(row => row.deviceId === bareId)!.queued;
    const baseline = await queued();
    const jobs = [newId(), newId(), newId()];
    await ctx.db.insert(printJob).values(jobs.map(id => ({ id, operatorId, branchId, boxId,
      stationId: tillId, deviceId: bareId, role: 'receipt', kind: 'receipt' as const, status: 'queued' as const })));
    await ctx.db.insert(boxCommand).values([
      { id: newId(), boxId, kind: 'test_print', state: 'expired', payload: { printJobId: jobs[0] } },
      { id: newId(), boxId, kind: 'test_print', state: 'queued', payload: { printJobId: jobs[1] } },
    ]);
    expect(await queued()).toBe(baseline + 2);
  });

  it('the box’s device list: not set up, never "reachable" and "paper ok"', async () => {
    const res = await get(`/boxes/${boxId}/devices`);
    expect(res.statusCode, res.body).toBe(200);
    const devices = res.json().devices as Array<Record<string, unknown>>;
    expect(devices.find((d) => d.id === bareId)).toMatchObject({ address: null, ...NOT_SET_UP });

    const addressed = await addressedRows();
    expect(addressed.length).toBeGreaterThan(0);
    for (const row of addressed) {
      expect(devices.find((d) => d.id === row.id), row.label).toMatchObject({
        reachability: row.reachability,
        paperStatus: row.paperStatus,
        lastError: row.lastError,
      });
    }
  });

  it('the station’s printers, which the till’s light reads: "no address set", the others as before', async () => {
    const res = await get(`/stations/${tillId}/printers`);
    expect(res.statusCode, res.body).toBe(200);
    const printers = res.json().printers as Array<Record<string, unknown>>;
    expect(printers.find((p) => p.deviceId === bareId)).toMatchObject({ role: 'bar', ...NOT_SET_UP });
    const receipt = printers.find((p) => p.role === 'receipt')!;
    const [row] = await ctx.db.select().from(device).where(eq(device.id, receipt.deviceId as string));
    expect(row!.address).toBeTruthy();
    expect(receipt).toMatchObject({ reachability: row!.reachability, paperStatus: row!.paperStatus, lastError: row!.lastError });
  });

  it('the Health page’s boxes: not set up, the addressed printers as before', async () => {
    const res = await get('/ops/health');
    expect(res.statusCode, res.body).toBe(200);
    const boxes = res.json().boxes as Array<{ id: string; devices: Array<Record<string, unknown>> }>;
    const mine = boxes.find((b) => b.id === boxId)!;
    expect(mine.devices.find((d) => d.id === bareId)).toMatchObject(NOT_SET_UP);
    for (const row of await addressedRows()) {
      expect(mine.devices.find((d) => d.id === row.id), row.label).toMatchObject({
        reachability: row.reachability,
        paperStatus: row.paperStatus,
        lastError: row.lastError,
      });
    }
  });

  it('an edit answers with the same reading; the audit keeps the row as it is', async () => {
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/devices/${bareId}`,
      headers: { cookie: admin, 'idempotency-key': newId() },
      payload: { label: 'ZZ TEST SCRUM-952 printer without an address, renamed' },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().device).toMatchObject({ address: null, ...NOT_SET_UP });
    const [audited] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'device.update'), eq(auditLog.entityId, bareId)));
    expect(audited!.after).toMatchObject({ reachability: 'reachable', paperStatus: 'ok' });
  });

  it('the reading itself: only a printer with no address is read anew', () => {
    const row = { reachability: 'reachable', paperStatus: 'ok', lastError: null };
    expect(printerReading({ ...row, kind: 'receipt_printer', address: null })).toEqual(NOT_SET_UP);
    expect(printerReading({ ...row, kind: 'band_printer', address: '   ' })).toEqual(NOT_SET_UP);
    expect(printerReading({ ...row, kind: 'kitchen_printer', address: '192.0.2.206:9100' })).toEqual(row);
    expect(printerReading({ ...row, kind: 'scanner', address: null })).toEqual(row);
    expect(printerReading({ reachability: 'unreachable', paperStatus: 'out', lastError: 'PRINTER_PAPER_OUT', kind: 'receipt_printer', address: '192.0.2.202:9100' }))
      .toEqual({ reachability: 'unreachable', paperStatus: 'out', lastError: 'PRINTER_PAPER_OUT' });
  });
});

/**
 * SCRUM-971 point 1 — A PRINTER GIVEN AN ADDRESS IS NO LONGER "NOT SET UP".
 *
 * Seen in the SCRUM-952 staging proof: a printer's box reported
 * `DEVICE_NO_ADDRESS` while it had none, somebody then gave it an address,
 * and it went on reading "not set up" — until its box reported on it again,
 * and for ever on a box that is switched off — because the row keeps the
 * box's last error and the Console and the till read "not set up" from that
 * code. A printer whose address the box can open is now read as not yet
 * checked since the address was set: reachability and paper unknown, no
 * error. The box's next report is read as it comes; the audit keeps the row.
 */
describe('SCRUM-971 — a printer given an address is never read as not set up', () => {
  const ADDRESS = '192.0.2.71:9100';
  const NOT_YET_CHECKED = { reachability: 'unknown', paperStatus: 'unknown', lastError: null };
  let staleId: string;

  it('before the address: its box’s own report, read as not set up', async () => {
    staleId = newId();
    // As its box left it on its last heartbeat (`probeAll`): unknown, unknown, DEVICE_NO_ADDRESS.
    await ctx.db.insert(device).values({
      id: staleId,
      operatorId,
      branchId,
      boxId,
      kind: 'band_printer',
      label: 'ZZ TEST SCRUM-971 printer given an address',
      transport: 'simulated',
      protocol: 'tspl2',
      reachability: 'unknown',
      paperStatus: 'unknown',
      lastError: 'DEVICE_NO_ADDRESS',
      lastSeenAt: new Date(),
    });
    // On the till, where its light reads it: the drop-off band role is free on the seeded T1.
    await ctx.db.insert(stationDevice).values({ id: newId(), stationId: tillId, role: 'dropoff_band', deviceId: staleId });
    const res = await get(`/boxes/${boxId}/devices`);
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json().devices as Array<Record<string, unknown>>).find((d) => d.id === staleId)).toMatchObject({ address: null, ...NOT_SET_UP });
  });

  it('the edit that gives it an address answers "not yet checked", never DEVICE_NO_ADDRESS', async () => {
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/devices/${staleId}`,
      headers: { cookie: admin, 'idempotency-key': newId() },
      payload: { address: ADDRESS },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().device).toMatchObject({ address: ADDRESS, ...NOT_YET_CHECKED });
    // The row and the audit keep what the box last said, untouched.
    const [row] = await ctx.db.select().from(device).where(eq(device.id, staleId));
    expect(row).toMatchObject({ address: ADDRESS, lastError: 'DEVICE_NO_ADDRESS' });
    const [audited] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'device.update'), eq(auditLog.entityId, staleId)));
    expect(audited!.after).toMatchObject({ address: ADDRESS, lastError: 'DEVICE_NO_ADDRESS' });
  });

  it('with no box report since: the device list, the till’s light and Health all read it as not yet checked', async () => {
    const list = await get(`/boxes/${boxId}/devices`);
    expect(list.statusCode, list.body).toBe(200);
    expect((list.json().devices as Array<Record<string, unknown>>).find((d) => d.id === staleId))
      .toMatchObject({ address: ADDRESS, ...NOT_YET_CHECKED });

    const printers = await get(`/stations/${tillId}/printers`);
    expect(printers.statusCode, printers.body).toBe(200);
    expect((printers.json().printers as Array<Record<string, unknown>>).find((p) => p.deviceId === staleId))
      .toMatchObject({ role: 'dropoff_band', ...NOT_YET_CHECKED });

    const health = await get('/ops/health');
    expect(health.statusCode, health.body).toBe(200);
    const mine = (health.json().boxes as Array<{ id: string; devices: Array<Record<string, unknown>> }>).find((b) => b.id === boxId)!;
    expect(mine.devices.find((d) => d.id === staleId)).toMatchObject(NOT_YET_CHECKED);
  });

  it('the box’s next report on it is read as it comes', async () => {
    await ctx.db
      .update(device)
      .set({ reachability: 'unreachable', paperStatus: 'unknown', lastError: 'PRINTER_UNREACHABLE' })
      .where(eq(device.id, staleId));
    const res = await get(`/boxes/${boxId}/devices`);
    expect((res.json().devices as Array<Record<string, unknown>>).find((d) => d.id === staleId))
      .toMatchObject({ reachability: 'unreachable', paperStatus: 'unknown', lastError: 'PRINTER_UNREACHABLE' });
  });

  it('the reading itself: DEVICE_NO_ADDRESS is dropped only once the box can open the address', () => {
    const reported = { reachability: 'unknown', paperStatus: 'unknown', lastError: 'DEVICE_NO_ADDRESS' };
    expect(printerReading({ ...reported, kind: 'receipt_printer', address: ADDRESS })).toEqual(NOT_YET_CHECKED);
    expect(printerReading({ ...reported, reachability: 'reachable', paperStatus: 'ok', kind: 'kitchen_printer', address: '127.0.0.1:9100' }))
      .toEqual(NOT_YET_CHECKED);
    // Still none: still not set up.
    expect(printerReading({ ...reported, kind: 'receipt_printer', address: '' })).toEqual(NOT_SET_UP);
    // An address the box cannot open is skipped by the box as none, so its report stands.
    expect(printerReading({ ...reported, kind: 'receipt_printer', address: 'printer one' })).toEqual(reported);
    // Not a printer: its row, as before.
    expect(printerReading({ ...reported, kind: 'scanner', address: ADDRESS })).toEqual(reported);
  });
});
