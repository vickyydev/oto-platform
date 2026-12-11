import { and, asc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  boxCommand,
  branch,
  device,
  member,
  prepSlipPrint,
  printJob,
  product,
  station,
  stationDevice,
} from '@oto/db';
import { missedPrepJobs, newId, type PrepSlipDocument } from '@oto/shared';
import { buildPrintDocument } from '../src/services/sale-printing';
import {
  ADMIN,
  BRANCH_MANAGER,
  RECEPTION,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1246 — THE STAFF'S CHECK PRINTER GETS A COPY OF EVERY KITCHEN AND BAR
 * SLIP (the owner, 11 December).
 *
 * A till that carries a printer in the `order_check` role prints one more copy
 * of each kitchen and bar slip on it — a sale's tickets, a ticket sent again,
 * a refund's void slips — whichever printer the slip itself belongs to. A till
 * without one prints exactly as before, and the copy is never the till's
 * business: no read the till makes of a sale's tickets shows it, so a check
 * printer out of paper can never ask anybody to send an order to the kitchen
 * twice.
 *
 * Every order here is rung up at Reception Till 1, which the seed gives a
 * kitchen printer; the set-up gives it the bar role the park's tills carry.
 */

type StationView = {
  id: string;
  configVersion: number;
  devices: Array<{ role: string; deviceId: string }>;
};

let ctx: TestContext;
let reception: string;
let manager: string;
let admin: string;
let operatorId: string;
let t1: typeof station.$inferSelect;
let maliId: string;
let checkPrinterId: string;
const productByCode = new Map<string, string>();

beforeAll(async () => {
  ctx = await createTestContext();
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  operatorId = hkt!.operatorId;
  const [till] = await ctx.db
    .select()
    .from(station)
    .where(and(eq(station.branchId, hkt!.id), eq(station.codePrefix, 'T1')));
  t1 = till!;
  const [mali] = await ctx.db.select().from(member).where(eq(member.phone, '+66811111111'));
  maliId = mali!.id;
  for (const row of await ctx.db.select().from(product).where(eq(product.operatorId, operatorId))) {
    if (row.code) productByCode.set(row.code, row.id);
  }
  // The park gives the till a bar role too (the receipt printer wears it).
  const [receipt] = await ctx.db
    .select({ deviceId: stationDevice.deviceId })
    .from(stationDevice)
    .where(and(eq(stationDevice.stationId, t1.id), eq(stationDevice.role, 'receipt')));
  await ctx.db.insert(stationDevice).values({ id: newId(), stationId: t1.id, role: 'bar', deviceId: receipt!.deviceId });
  // The staff's check printer, registered on the till's box and given to nobody yet.
  checkPrinterId = newId();
  await ctx.db.insert(device).values({
    id: checkPrinterId,
    operatorId,
    branchId: hkt!.id,
    boxId: t1.boxId!,
    kind: 'receipt_printer',
    label: 'ZZ TEST staff check printer',
    transport: 'lan',
    address: '192.0.2.10:9100',
  });
}, 180_000);

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

// --- Helpers -----------------------------------------------------------------

type Item = { code: string; quantity: number; note?: string };
type Job = { id: string; kind: string; status: string; reprintOf: string | null; role?: string | null; errorCode?: string | null };

const FOOD_AND_DRINK: Item[] = [
  { code: 'FB-HOTDOG', quantity: 1, note: 'no onions' },
  { code: 'FB-JUICE', quantity: 2 },
];

/** An F&B order rung up and closed in cash: what the till is told was printed. */
async function fnbSale(items: Item[] = FOOD_AND_DRINK) {
  const saleId = newId();
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/sales',
    headers: { cookie: reception },
    payload: {
      id: saleId,
      stationId: t1.id,
      memberId: maliId,
      channel: 'fnb',
      pickupCode: '46',
      items: items.map((i) => ({
        id: newId(),
        productId: productByCode.get(i.code)!,
        quantity: i.quantity,
        ...(i.note ? { note: i.note } : {}),
      })),
    },
  });
  expect(res.statusCode, res.body).toBe(200);
  const done = await ctx.app.inject({
    method: 'POST',
    url: `/sales/${saleId}/finalise`,
    headers: { cookie: reception },
    payload: {},
  });
  expect(done.statusCode, done.body).toBe(200);
  return { saleId, jobs: done.json().printing.jobs as Job[], notes: (done.json().printing.notes ?? []) as string[] };
}

const readStation = async (): Promise<StationView> => {
  const res = await ctx.app.inject({ method: 'GET', url: `/stations/${t1.id}`, headers: { cookie: admin } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().station as StationView;
};

const saveDevices = (devices: Array<{ role: string; deviceId: string }>) =>
  ctx.app.inject({ method: 'PATCH', url: `/stations/${t1.id}`, headers: { cookie: admin }, payload: { devices } });

const assignmentsOf = (view: StationView) => view.devices.map((d) => ({ role: d.role, deviceId: d.deviceId }));

/** Every kitchen and bar job written for a subject, the slip's own first and then its copy. */
const prepJobsOf = async (subjectType: string, subjectIds: string[]) =>
  (
    await ctx.db
      .select()
      .from(printJob)
      .where(
        and(
          eq(printJob.subjectType, subjectType),
          inArray(printJob.subjectId, subjectIds),
          inArray(printJob.kind, ['kitchen_ticket', 'bar_ticket']),
        ),
      )
      .orderBy(asc(printJob.queuedAt), asc(printJob.id))
  ).sort((a, b) => a.kind.localeCompare(b.kind) * -1 || (a.role === 'order_check' ? 1 : 0) - (b.role === 'order_check' ? 1 : 0));

const commandsFor = async (jobIds: string[]) =>
  (await ctx.db.select().from(boxCommand).where(eq(boxCommand.boxId, t1.boxId!))).filter((c) =>
    jobIds.includes((c.payload as { printJobId?: string }).printJobId ?? ''),
  );

const documentOf = async (printJobId: string) =>
  (await buildPrintDocument(ctx.db, { boxId: t1.boxId!, operatorId }, printJobId)).job.data as PrepSlipDocument;

const detailOf = async (saleId: string) => {
  const res = await ctx.app.inject({ method: 'GET', url: `/sales/${saleId}`, headers: { cookie: reception } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { printJobs: Job[] };
};

const sendMissed = (saleId: string) =>
  ctx.app.inject({
    method: 'POST',
    url: `/sales/${saleId}/reprints`,
    headers: { cookie: reception },
    payload: { kind: 'missed_prep', actionId: newId() },
  });

// --- The tests -----------------------------------------------------------------

describe('SCRUM-1246 — a till with no check printer prints as before', () => {
  it('writes the kitchen and the bar ticket and nothing more: no copy, no command, no note', async () => {
    const { saleId, jobs, notes } = await fnbSale();
    expect(jobs.map((j) => [j.kind, j.status])).toEqual([
      ['receipt', 'queued'],
      ['kitchen_ticket', 'queued'],
      ['bar_ticket', 'queued'],
    ]);
    expect(notes).toEqual([]);
    const written = await prepJobsOf('sale', [saleId]);
    expect(written.map((j) => [j.kind, j.role])).toEqual([
      ['kitchen_ticket', 'kitchen'],
      ['bar_ticket', 'bar'],
    ]);
    expect(await commandsFor(written.map((j) => j.id))).toHaveLength(2);
  });
});

describe('SCRUM-1246 — the check printer is a job a station gives one of its slip printers', () => {
  it('is refused on a band printer and taken on a slip printer of the till’s box', async () => {
    const before = await readStation();
    const bandPrinter = before.devices.find((d) => d.role === 'kids_band')!.deviceId;
    const refused = await saveDevices([...assignmentsOf(before), { role: 'order_check', deviceId: bandPrinter }]);
    expect(refused.statusCode, refused.body).toBe(400);
    expect(refused.json().error.code).toBe('DEVICE_ROLE_MISMATCH');

    const saved = await saveDevices([...assignmentsOf(before), { role: 'order_check', deviceId: checkPrinterId }]);
    expect(saved.statusCode, saved.body).toBe(200);
    const after = await readStation();
    expect(after.devices).toContainEqual(expect.objectContaining({ role: 'order_check', deviceId: checkPrinterId }));
    // Every other job the till had is where it was.
    expect(assignmentsOf(after).filter((d) => d.role !== 'order_check').sort((a, b) => a.role.localeCompare(b.role))).toEqual(
      assignmentsOf(before).sort((a, b) => a.role.localeCompare(b.role)),
    );
  });
});

describe('SCRUM-1246 — with a check printer, every kitchen and bar slip is copied to it once', () => {
  it('a sale’s tickets: one copy each on the check printer, the same paper, and the till is told nothing new', async () => {
    const { saleId, jobs, notes } = await fnbSale();
    // What the till is answered is what it was answered before.
    expect(jobs.map((j) => [j.kind, j.status])).toEqual([
      ['receipt', 'queued'],
      ['kitchen_ticket', 'queued'],
      ['bar_ticket', 'queued'],
    ]);
    expect(notes).toEqual([]);

    const written = await prepJobsOf('sale', [saleId]);
    expect(written.map((j) => [j.kind, j.role, j.status])).toEqual([
      ['kitchen_ticket', 'kitchen', 'queued'],
      ['kitchen_ticket', 'order_check', 'queued'],
      ['bar_ticket', 'bar', 'queued'],
      ['bar_ticket', 'order_check', 'queued'],
    ]);
    const [kitchen, kitchenCopy, bar, barCopy] = written as [typeof written[0], typeof written[0], typeof written[0], typeof written[0]];
    // The till's answer named the slips themselves, never a copy.
    expect(jobs.map((j) => j.id).slice(1)).toEqual([kitchen.id, bar.id]);
    for (const copy of [kitchenCopy, barCopy]) {
      expect(copy).toMatchObject({
        deviceId: checkPrinterId,
        stationId: t1.id,
        boxId: t1.boxId,
        subjectType: 'sale',
        subjectId: saleId,
        reprintOf: null,
        copies: 1,
      });
    }
    expect(kitchen.deviceId).not.toBe(checkPrinterId);
    expect(bar.deviceId).not.toBe(checkPrinterId);

    // Each copy waits in the box's queue with its own command, naming the check printer.
    const commands = await commandsFor([kitchenCopy.id, barCopy.id]);
    expect(commands).toHaveLength(2);
    for (const c of commands) {
      expect(c).toMatchObject({ kind: 'test_print', state: 'queued' });
      expect(c.payload).toMatchObject({
        role: 'order_check',
        deviceId: checkPrinterId,
        stationId: t1.id,
        document: 'platform',
        subjectType: 'sale',
        saleId,
        copies: 1,
      });
    }

    // The box is handed the kitchen's slip for the kitchen's copy and the bar's for the bar's.
    const kitchenPaper = await documentOf(kitchen.id);
    expect(kitchenPaper).toMatchObject({ title: 'Kitchen', orderRef: '46', lines: [{ qty: 1, name: 'Hot Dog', note: 'no onions' }] });
    expect(await documentOf(kitchenCopy.id)).toEqual(kitchenPaper);
    const barPaper = await documentOf(bar.id);
    expect(barPaper).toMatchObject({ title: 'Bar', lines: [{ qty: 2, name: 'Fresh Orange Juice' }] });
    expect(await documentOf(barCopy.id)).toEqual(barPaper);

    // History's read of the sale shows the receipt and the two tickets, as before.
    const detail = await detailOf(saleId);
    expect(detail.printJobs.map((j) => j.kind).sort()).toEqual(['bar_ticket', 'kitchen_ticket', 'receipt']);
    expect(detail.printJobs.some((j) => j.id === kitchenCopy.id || j.id === barCopy.id)).toBe(false);
  });

  it('SCRUM-1258: reprinting a food receipt writes only one receipt job and one command, even with a missed prep slip', async () => {
    const { saleId } = await fnbSale();
    const prep = await prepJobsOf('sale', [saleId]);
    expect(prep).toHaveLength(4);
    await ctx.db.update(printJob).set({ status: 'failed', errorCode: 'PRINTER_OFFLINE', finishedAt: new Date() }).where(eq(printJob.id, prep[0]!.id));
    const before = await ctx.db.select().from(printJob).where(eq(printJob.subjectId, saleId));
    const commands = await ctx.db.select({ id: boxCommand.id }).from(boxCommand).where(eq(boxCommand.boxId, t1.boxId!));
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/reprints`,
      headers: { cookie: reception },
      payload: { kind: 'receipt', actionId: newId() },
    });
    expect(response.statusCode).toBe(200);
    const copies = response.json<{ jobs: Job[] }>().jobs;
    expect(copies).toEqual([expect.objectContaining({ kind: 'receipt', status: 'queued' })]);
    const after = await ctx.db.select().from(printJob).where(eq(printJob.subjectId, saleId));
    expect(after.filter((j) => !before.some((old) => old.id === j.id)).map((j) => j.id)).toEqual([copies[0]!.id]);
    const newCommands = (await ctx.db.select().from(boxCommand).where(eq(boxCommand.boxId, t1.boxId!)))
      .filter((row) => !commands.some((old) => old.id === row.id));
    expect(newCommands.map((row) => row.payload)).toEqual([expect.objectContaining({ printJobId: copies[0]!.id })]);
  });

  it('a check printer that fails is nobody’s missed ticket; a kitchen ticket that fails still is, and its re-send is copied too', async () => {
    const { saleId } = await fnbSale();
    const [kitchen, kitchenCopy, , barCopy] = await prepJobsOf('sale', [saleId]);
    await ctx.db
      .update(printJob)
      .set({ status: 'failed', errorCode: 'PRINTER_OFFLINE', finishedAt: new Date() })
      .where(inArray(printJob.id, [kitchenCopy!.id, barCopy!.id]));

    // Both copies failed and both slips are fine: nothing is missing, and nothing can be sent again.
    expect(missedPrepJobs((await detailOf(saleId)).printJobs)).toEqual([]);
    const nothing = await sendMissed(saleId);
    expect(nothing.statusCode, nothing.body).toBe(409);
    expect(nothing.json().error.code).toBe('NOTHING_TO_REPRINT');
    expect(await prepJobsOf('sale', [saleId])).toHaveLength(4);

    // The kitchen's own ticket fails: that one is missing, and only that one is sent again.
    await ctx.db
      .update(printJob)
      .set({ status: 'failed', errorCode: 'PRINTER_OFFLINE', finishedAt: new Date() })
      .where(eq(printJob.id, kitchen!.id));
    expect(missedPrepJobs((await detailOf(saleId)).printJobs).map((j) => j.id)).toEqual([kitchen!.id]);
    const sent = await sendMissed(saleId);
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.json().jobs).toHaveLength(1);
    expect(sent.json().jobs[0]).toMatchObject({ kind: 'kitchen_ticket', status: 'queued', reprintOf: kitchen!.id });

    const after = await prepJobsOf('sale', [saleId]);
    const again = after.filter((j) => j.reprintOf === kitchen!.id);
    expect(again.map((j) => [j.kind, j.role, j.status]).sort()).toEqual([
      ['kitchen_ticket', 'kitchen', 'queued'],
      ['kitchen_ticket', 'order_check', 'queued'],
    ]);
    expect(again.find((j) => j.role === 'order_check')!.deviceId).toBe(checkPrinterId);
    // Pressed again, there is nothing left to send: the re-send is waiting, and the failed copies never counted.
    const second = await sendMissed(saleId);
    expect(second.statusCode, second.body).toBe(409);
  });

  it('a refund’s void slips: one copy per slip, and the slips’ own record is unchanged', async () => {
    const { saleId } = await fnbSale();
    const res = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${saleId}/refunds`,
      headers: { cookie: manager },
      payload: { mode: 'whole', reason: 'Guest left' },
    });
    expect(res.statusCode, res.body).toBe(200);

    const slips = (await ctx.db.select().from(prepSlipPrint).where(eq(prepSlipPrint.saleId, saleId))).sort((a, b) =>
      a.station === b.station ? 0 : a.station === 'kitchen' ? -1 : 1,
    );
    expect(slips.map((s) => [s.station, s.variant, s.status])).toEqual([
      ['kitchen', 'void', 'printed'],
      ['bar', 'void', 'printed'],
    ]);
    const written = await prepJobsOf('prep_slip', slips.map((s) => s.id));
    expect(written.map((j) => [j.kind, j.role, j.status])).toEqual([
      ['kitchen_ticket', 'kitchen', 'queued'],
      ['kitchen_ticket', 'order_check', 'queued'],
      ['bar_ticket', 'bar', 'queued'],
      ['bar_ticket', 'order_check', 'queued'],
    ]);
    // Each slip's record names the slip's own job, on the kitchen's or the bar's printer.
    expect(slips.map((s) => s.printJobId)).toEqual([written[0]!.id, written[2]!.id]);
    const copies = [written[1]!, written[3]!];
    expect(copies.map((j) => [j.subjectId, j.deviceId])).toEqual([
      [slips[0]!.id, checkPrinterId],
      [slips[1]!.id, checkPrinterId],
    ]);
    expect(await commandsFor(copies.map((j) => j.id))).toHaveLength(2);
    expect(await documentOf(copies[0]!.id)).toMatchObject({ title: 'VOID — Kitchen', variant: 'void', orderRef: '46' });
    expect(await documentOf(copies[1]!.id)).toMatchObject({ title: 'VOID — Bar', variant: 'void' });
  });
});

describe('SCRUM-1246 — taking the printer off the till stops the copies', () => {
  it('the next sale prints its two tickets and no copy', async () => {
    const before = await readStation();
    const saved = await saveDevices(assignmentsOf(before).filter((d) => d.role !== 'order_check'));
    expect(saved.statusCode, saved.body).toBe(200);
    const { saleId, jobs } = await fnbSale();
    expect(jobs.map((j) => j.kind)).toEqual(['receipt', 'kitchen_ticket', 'bar_ticket']);
    expect((await prepJobsOf('sale', [saleId])).map((j) => j.role)).toEqual(['kitchen', 'bar']);
  });
});
