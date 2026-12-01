import { eq } from 'drizzle-orm';
import { account } from '@oto/db';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ADMIN, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

let ctx: TestContext;
beforeAll(async () => { ctx = await createTestContext(); }, 180_000);
afterAll(async () => { await ctx?.close(); await teardownAll(); });

it('a replacement invalidates the first password and forces the named person to choose their own', async () => {
  const cookie = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  const [target] = await ctx.db.select({ id: account.id }).from(account).where(eq(account.phone, RECEPTION.phone));
  const issue = () => ctx.app.inject({ method: 'POST', url: `/accounts/${target!.id}/temp-password`, headers: { cookie } });
  const signIn = (password: string) => ctx.app.inject({
    method: 'POST', url: '/auth/sign-in', payload: { phone: RECEPTION.phone, password },
  });
  const first = await issue();
  expect(first.statusCode).toBe(200);
  const second = await issue();
  expect(second.statusCode).toBe(200);
  expect((await signIn(first.json().temporaryPassword)).statusCode).toBe(401);
  const current = await signIn(second.json().temporaryPassword);
  expect(current.statusCode).toBe(200);
  expect(current.json()).toMatchObject({ accountId: target!.id, mustChangePassword: true });
});
