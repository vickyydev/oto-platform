import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { box, boxCommand, branch, device, printJob, station } from '@oto/db';
import { createBoxAgent, memoryCredentialStore, type AgentFetch, type BoxAgent } from '@oto/box-agent';
import { createTestContext, signInAs, teardownAll, ADMIN, CENTRAL_BRANCH_CODE, type TestContext } from './helpers';
import { attachInProcessBox, provisionVirtualBox } from '../src/services/box';

/**
 * SCRUM-1208 — cloud to box to (no) paper, with a band printer out of bands.
 *
 * Driven through a real box agent in this process, as `print-api.test.ts`
 * drives its paper-out case: the box holds a band for a printer with no bands
 * and reports it still queued with the fault; the Printing panel's read says
 * the box has taken it; a band asked for after that, which the box has not
 * collected, is what "Clear waiting jobs" clears — and the box's next poll
 * then has nothing to print for it. The held band prints once the printer is
 * ready again, because the box cannot be told to drop it.
 */

let ctx: TestContext;
let cookie: string;

beforeAll(async () => {
  ctx = await createTestContext();
  cookie = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
}, 180_000);
afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

function injectTransport(): AgentFetch {
  return async (url, init) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const res = await ctx.app.inject({
      method: init.method as 'GET',
      url: path,
      headers: init.headers,
      payload: init.body,
    });
    return {
      status: res.statusCode,
      json: async () => (res.body ? JSON.parse(res.body) : null),
      text: async () => res.body,
      header: (name) => {
        const value = res.headers[name.toLowerCase()];
        return typeof value === 'string' ? value : null;
      },
    };
  };
}

async function buildAgent(): Promise<BoxAgent> {
  const agent = createBoxAgent({
    apiBaseUrl: 'http://print.test',
    credentials: memoryCredentialStore(),
    hostname: 'virtual-s1208-test',
    fetch: injectTransport(),
    claimCode: async () => (await provisionVirtualBox(ctx.db, ctx.app.log))?.claimCode ?? null,
    printing: { retryDelayMs: 0 },
  });
  await agent.ensureRegistered();
  await agent.syncConfig();
  attachInProcessBox(agent);
  return agent;
}

const get = (url: string) => ctx.app.inject({ method: 'GET', url, headers: { cookie } });
const post = (url: string, payload?: unknown) =>
  ctx.app.inject({ method: 'POST', url, headers: { cookie }, payload: payload as never });

async function seeded() {
  const [central] = await ctx.db.select({ id: branch.id }).from(branch).where(eq(branch.code, CENTRAL_BRANCH_CODE));
  const [till] = await ctx.db
    .select()
    .from(station)
    .where(and(eq(station.branchId, central!.id), eq(station.name, 'Reception Till 1')));
  const [kidsBand] = await ctx.db
    .select()
    .from(device)
    .where(and(eq(device.branchId, central!.id), eq(device.label, 'Band Printer (kids)')));
  return { till: till!, kidsBand: kidsBand! };
}

describe('SCRUM-1208 — a band printer with no bands, end to end', () => {
  it('the box holds the band, the panel says so, clearing withdraws only what the box has not taken', async () => {
    const agent = await buildAgent();
    const { till, kidsBand } = await seeded();
    const [boxRow] = await ctx.db.select().from(box).where(eq(box.id, agent.state.boxId!));

    const fault = await post(`/boxes/${boxRow!.id}/commands`, {
      kind: 'simulate',
      payload: { action: { action: 'printer.fault', deviceId: kidsBand.id, fault: 'paper_out' } },
    });
    expect(fault.statusCode, fault.body).toBe(200);
    expect(await agent.runPendingCommands()).toBe(1);

    // A band the box takes and holds: the printer has none loaded.
    const first = await post(`/stations/${till.id}/test-print`, { kind: 'test_page', role: 'kids_band' });
    expect(first.statusCode, first.body).toBe(200);
    const heldId = first.json().printJob.id as string;
    expect(await agent.runPendingCommands()).toBe(1);
    await agent.heartbeat();

    // A second one asked for before the box has polled again.
    const second = await post(`/stations/${till.id}/test-print`, { kind: 'test_page', role: 'kids_band' });
    expect(second.statusCode, second.body).toBe(200);
    const waitingId = second.json().printJob.id as string;

    const read = await get(`/stations/${till.id}/printing`);
    expect(read.statusCode, read.body).toBe(200);
    const body = read.json() as {
      printers: Array<Record<string, unknown>>;
      jobs: Array<{ id: string; status: string; dispatch: string; errorCode: string | null }>;
    };
    expect(body.printers.find((p) => p.deviceId === kidsBand.id)).toMatchObject({
      paperStatus: 'out',
      family: 'band',
      confirms: false,
    });
    const jobs = new Map(body.jobs.map((j) => [j.id, j]));
    expect(jobs.get(heldId)).toMatchObject({ status: 'queued', dispatch: 'taken', errorCode: 'PRINTER_PAPER_OUT' });
    expect(jobs.get(waitingId)).toMatchObject({ status: 'queued', dispatch: 'not_taken' });

    const cleared = await post(`/stations/${till.id}/printers/${kidsBand.id}/clear-waiting`, {});
    expect(cleared.statusCode, cleared.body).toBe(200);
    expect(cleared.json()).toEqual({ cleared: [waitingId], heldByBox: 1 });

    // The box's next poll has nothing for the cleared band.
    expect(await agent.runPendingCommands()).toBe(0);
    const [command] = await ctx.db
      .select()
      .from(boxCommand)
      .where(and(eq(boxCommand.boxId, boxRow!.id), eq(boxCommand.state, 'cancelled')));
    expect((command!.payload as { printJobId: string }).printJobId).toBe(waitingId);

    // Bands loaded again: the held one comes out, the cleared one never does.
    const clear = await post(`/boxes/${boxRow!.id}/commands`, {
      kind: 'simulate',
      payload: { action: { action: 'printer.clear', deviceId: kidsBand.id } },
    });
    expect(clear.statusCode, clear.body).toBe(200);
    expect(await agent.runPendingCommands()).toBe(1);
    await agent.heartbeat();
    const rows = new Map(
      (await ctx.db.select().from(printJob).where(eq(printJob.deviceId, kidsBand.id))).map((r) => [r.id, r]),
    );
    expect(rows.get(heldId)!.status).toBe('printed');
    expect(rows.get(waitingId)).toMatchObject({ status: 'skipped', errorCode: 'CLEARED_AT_TILL' });

    const after = (await get(`/stations/${till.id}/printers`)).json().printers as Array<Record<string, unknown>>;
    expect(after.find((p) => p.deviceId === kidsBand.id)!.paperStatus).not.toBe('out');
  });
});
