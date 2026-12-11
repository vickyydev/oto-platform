import { expect, type BrowserContext } from '@playwright/test';

/** Give the disposable station back before the next cashier signs in. */
export async function releaseLocalTill({ context, baseURL }: { context: BrowserContext; baseURL?: string }) {
  if (!process.env.POS_E2E_DATABASE_URL || !baseURL || !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(baseURL).hostname)) return;
  const session = await context.request.get('/api/me');
  if (session.status() === 401) return;
  expect(session.status()).toBe(200);
  expect((await context.request.post('/api/auth/sign-out')).status()).toBe(200);
}
