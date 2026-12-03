import { account, operator } from '@oto/db';
import { newId } from '@oto/shared';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createTestContext, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1061 — `{ ok: true }` means the provider took the code. Both public
 * "Send code" routes wait for the provider's acceptance before answering, and
 * a provider that declines is answered as the page's one delivery refusal.
 */

let ctx: TestContext;
let operatorId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  operatorId = newId();
  await ctx.db.insert(operator).values({ id: operatorId, name: 'ZZ TEST code delivery' });
});

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

it.each([
  { url: '/auth/setup/start', status: 'invited', example: 100 },
  { url: '/auth/password-reset/request', status: 'active', example: 101 },
] as const)('$url waits for the verification provider to accept and surfaces delivery failure', async ({ url, status, example }) => {
  // Reserved fictional NANP range. This suite registers only an in-process provider.
  const phone = ['+1', '202', '555', String(example).padStart(4, '0')].join('');
  await ctx.db.insert(account).values({ id: newId(), operatorId, phone, status, phoneVerifiedAt: status === 'active' ? new Date() : null });

  let accept!: () => void;
  const pending = new Promise<void>((resolve) => { accept = resolve; });
  const start = vi.fn(() => pending);
  const send = vi.fn(async () => { throw new Error('Unexpected message transport'); });
  const checkCode = vi.fn(async () => { throw new Error('Requesting a code must not check one'); });
  ctx.app.sms = { send, checksCodes: { start, checkCode } };
  const request = () => ctx.app.inject({ method: 'POST', url, payload: { phone } });

  let answered = false;
  const response = request().then(result => { answered = true; return result; });
  try {
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(answered).toBe(false);
  } finally {
    accept();
  }
  const accepted = await response;
  expect(accepted.statusCode).toBe(200);
  expect(accepted.json()).toEqual({ ok: true });

  // A provider that declines is the one refusal, in the page's words, and
  // never the provider's own text (SCRUM-1061).
  start.mockRejectedValueOnce(new Error('The test provider declined'));
  const rejected = await request();
  expect(rejected.statusCode).toBe(502);
  expect(rejected.json()).toEqual({
    error: { code: 'SMS_DELIVERY_FAILED', message: "We couldn't send the text message. Try again in a minute." },
  });
  expect(rejected.body).not.toContain('declined');
  expect(start).toHaveBeenCalledTimes(2);
  expect(send).not.toHaveBeenCalled();
  expect(checkCode).not.toHaveBeenCalled();
});
