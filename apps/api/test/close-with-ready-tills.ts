import { inArray } from 'drizzle-orm';
import type { InjectOptions } from 'fastify';
import { box } from '@oto/db';
import { BoxHeartbeatRequestSchema } from '@oto/box-agent';
import { newId } from '@oto/shared';
import { boxAuthFromRow, recordHeartbeat } from '../src/services/box';
import { branchClockFor, provisionalBoxesOf } from '../src/services/end-of-day';
import { counterDayInstructions, stopOf } from '../src/services/trading-day-stop';
import type { TestContext } from './helpers';

/** Finance fixtures have no running counter process. Their online tills receive the stop,
 * finish their current work and send the ordinary heartbeat before the manager retries. */
export async function injectWithReadyTills(ctx: TestContext, request: InjectOptions & { url: string }) {
  const first = await ctx.app.inject(request);
  if (first.statusCode !== 409 || !request.url.endsWith('/end-of-day/close')) return first;
  const { error } = first.json();
  if (error?.code !== 'COUNTERS_STILL_TRADING') return first;
  const { branchId, date } = error.details as { branchId: string; date: string };
  const stop = await stopOf(ctx.db, branchId, date);
  if (!stop?.blocked || !stop.counterBoxIds.length) throw new Error('Missing stop for the waiting tills');
  const clock = await branchClockFor(ctx.db, stop.operatorId, branchId);
  const provisional = await provisionalBoxesOf(ctx.db, clock);
  const tills = await ctx.db.select().from(box).where(inArray(box.id, stop.counterBoxIds));
  for (const till of tills) {
    if (till.status !== 'online' || provisional.some(p => p.boxId === till.id)) continue;
    const instructions = await counterDayInstructions(ctx.db, till.operatorId, branchId);
    const heartbeat = BoxHeartbeatRequestSchema.parse({
      reportedAt: new Date().toISOString(), agentVersion: '1.0', uptimeS: 60, outboxDepth: 0,
      stoppedDays: instructions.filter(i => i.blocked),
    });
    await recordHeartbeat(ctx.db, boxAuthFromRow(till), heartbeat, {});
  }
  return ctx.app.inject(request);
}

export async function allowFurtherFixturePayments(ctx: TestContext, branchId: string, date: string, cookie: string) {
  const change = await ctx.app.inject({
    method: 'PUT', url: `/branches/${branchId}/end-of-day/${date}/payment-access`,
    headers: { cookie, 'idempotency-key': newId() },
    payload: { allowed: true, reason: 'ZZ TEST independent payment scenarios after the signed close' },
  });
  if (change.statusCode !== 200) throw new Error('Could not authorise later fixture payments: ' + change.statusCode);
}
