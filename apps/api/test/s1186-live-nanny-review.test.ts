import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { branch } from '@oto/db';
import { CENTRAL_BRANCH_CODE, RECEPTION, SECOND_OPERATOR_BRANCH_CODE,
  createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

describe('SCRUM-1186 live roster access', () => {
  let ctx: TestContext;
  let cookie: string;
  let origin: string;
  let central: string;
  let other: string;
  beforeAll(async () => {
    ctx = await createTestContext({ otoapp: true });
    cookie = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
    const branchId = async (code: string) => (await ctx.db.select({ id: branch.id }).from(branch).where(eq(branch.code, code)))[0]!.id;
    central = await branchId(CENTRAL_BRANCH_CODE);
    other = await branchId(SECOND_OPERATOR_BRANCH_CODE);
    origin = await ctx.app.listen({ host: '127.0.0.1', port: 0 });
  }, 300_000);
  afterAll(async () => { await ctx.close(); await teardownAll(); });

  it('refuses an anonymous listener and a signed-in request across operators', async () => {
    const anonymous = await ctx.app.inject({ url: '/checkin/nannies/events?branchId=' + central });
    expect(anonymous.statusCode).toBe(401);
    const foreign = await ctx.app.inject({ url: '/checkin/nannies/events?branchId=' + other, headers: { cookie } });
    expect([403, 404]).toContain(foreign.statusCode);
  });

  it('sends only an invalidation on the authorized stream', async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(origin + '/checkin/nannies/events?branchId=' + central, { headers: { cookie }, signal: controller.signal });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toMatch(/text\/event-stream/);
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let data = '';
      while (!data.includes('data: changed\n\n')) {
        const result = await reader.read();
        if (result.done) throw new Error('Roster stream ended before its initial refresh');
        data += decoder.decode(result.value, { stream: true });
      }
      expect(data.trim()).toBe(': connected\n\ndata: changed');
    } finally { clearTimeout(timeout); controller.abort(); }
  }, 15_000);
});
