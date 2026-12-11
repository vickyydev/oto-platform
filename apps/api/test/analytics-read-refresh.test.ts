import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { branch, dailySummary } from '@oto/db';
import { businessDate, parseDayStart, type AnalyticsSummary } from '@oto/shared';
import { refreshTodayForRead } from '../src/services/analytics-rollup';
import { ADMIN, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * Opening the figures shows the day as it stands: with
 * ANALYTICS_READ_REFRESH_S set, a read of the summary adds today up on the
 * spot instead of waiting for the next rollup run.
 */
let ctx: TestContext;
let cookie: string;
let park: typeof branch.$inferSelect;
let today: string;

const todaysRows = () =>
  ctx.db.select().from(dailySummary).where(and(eq(dailySummary.branchId, park.id), eq(dailySummary.businessDate, today)));

beforeAll(async () => {
  ctx = await createTestContext({ env: { ANALYTICS_READ_REFRESH_S: '20' } });
  const [b] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  park = b!;
  today = businessDate(new Date(), park.timezone, parseDayStart(park.businessDayStart));
  cookie = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
});

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('today is added up when its figures are read', () => {
  it('does nothing when the setting is 0', async () => {
    const before = await todaysRows();
    const confirmed = await refreshTodayForRead(ctx.db, park.operatorId, [park], { from: today, to: today }, 0, new Date());
    expect(confirmed.size).toBe(0);
    expect(await todaysRows()).toHaveLength(before.length);
  });

  it('leaves a range that does not hold today alone', async () => {
    const before = await todaysRows();
    const confirmed = await refreshTodayForRead(ctx.db, park.operatorId, [park], { from: '2026-01-01', to: '2026-01-02' }, 20_000, new Date());
    expect(confirmed.size).toBe(0);
    expect(await todaysRows()).toHaveLength(before.length);
  });

  it('a read of the summary writes today and says the figures were confirmed then', async () => {
    const asked = Date.now();
    const res = await ctx.app.inject({
      method: 'GET',
      headers: { cookie },
      url: `/analytics/summary?branches=${park.id}&from=${today}&to=${today}&group=total`,
    });
    expect(res.statusCode, res.body).toBe(200);
    const answer = res.json() as AnalyticsSummary;
    const rows = await todaysRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.provisional).toBe(true);
    const said = answer.branches[0]!.lastRolledUpAt;
    expect(said).not.toBeNull();
    expect(new Date(said!).getTime()).toBeGreaterThanOrEqual(asked - 1000);
  });

  it('a second read inside the window reuses that confirmation', async () => {
    const [before] = await todaysRows();
    const res = await ctx.app.inject({
      method: 'GET',
      headers: { cookie },
      url: `/analytics/summary?branches=${park.id}&from=${today}&to=${today}&group=total`,
    });
    expect(res.statusCode, res.body).toBe(200);
    const [after] = await todaysRows();
    expect(after!.computedAt.getTime()).toBe(before!.computedAt.getTime());
  });
});
