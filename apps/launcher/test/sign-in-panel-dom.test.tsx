// @vitest-environment jsdom
//
// SCRUM-1061 — the launcher's "Set up your account" and "Reset your password"
// steps, in a DOM (owner's ruling of 21 November 2026): when the api refuses
// to send a code the page stays on the phone step, shows the refusal in its
// own error style and never shows the six-digit box; the code step appears
// only after the api answered that a code was sent.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';

const setupStart = vi.hoisted(() => vi.fn());
const resetRequest = vi.hoisted(() => vi.fn());
vi.mock('@/api/platform', async (load) => {
  const real = await load<typeof import('@/api/platform')>();
  return {
    ...real,
    authApi: {
      ...real.authApi,
      setupStart: (...args: unknown[]) => setupStart(...args),
      resetRequest: (...args: unknown[]) => resetRequest(...args),
    },
  };
});
vi.mock('@/auth/SessionContext', () => ({
  useSession: () => ({ signIn: vi.fn() }),
}));

const { SignInPanel } = await import('@/components/SignInPanel');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NO_ACCOUNT = "We can't find an account for this number. Check the number, or ask your manager to add you.";
const ALREADY = 'This number already has an account. Go back and sign in with your password.';
const NOT_SENT = "We couldn't send the text message. Try again in a minute.";

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  setupStart.mockReset();
  resetRequest.mockReset();
  host = document.createElement('div');
  document.body.replaceChildren(host);
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as HTMLButtonElement;
const text = () => host.textContent ?? '';
/** The refusal, in the page's own error style (`text-destructive`). */
const errorLine = () => host.querySelector('p.text-destructive')?.textContent ?? null;
const codeBox = () => host.querySelector('input[inputmode="numeric"]');
const phoneField = () => host.querySelector('input[type="tel"]') as HTMLInputElement;

/** React's own value setter, so the controlled input sees the change. */
function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function openStep(name: 'First shift? Set up account' | 'Forgot password?') {
  act(() => root.render(<SignInPanel />));
  await flush();
  act(() => button(name).click());
  await flush();
  type(phoneField(), '0600000001');
  await flush();
}

describe('"Set up your account" (SCRUM-1061)', () => {
  it('a refusal keeps the phone step, shows the words, and never shows the code box', async () => {
    setupStart.mockRejectedValueOnce(new ApiError(404, 'AUTH_NO_ACCOUNT', NO_ACCOUNT));
    await openStep('First shift? Set up account');
    expect(text()).toContain('Set up your account');
    expect(codeBox()).toBeNull();

    act(() => button('Send code').click());
    await flush();

    expect(setupStart).toHaveBeenCalledWith('0600000001');
    expect(errorLine()).toBe(NO_ACCOUNT);
    // Still the phone step: the field, the Send button, and no six-digit box.
    expect(phoneField()).not.toBeNull();
    expect(button('Send code')).toBeDefined();
    expect(codeBox()).toBeNull();
    expect(text()).not.toContain('6-digit code');
    expect(text()).not.toContain('Code sent');
  });

  it('"already has an account" and "could not send" read the same way', async () => {
    setupStart.mockRejectedValueOnce(new ApiError(409, 'AUTH_ALREADY_SET_UP', ALREADY));
    await openStep('First shift? Set up account');
    act(() => button('Send code').click());
    await flush();
    expect(errorLine()).toBe(ALREADY);
    expect(codeBox()).toBeNull();

    setupStart.mockRejectedValueOnce(new ApiError(502, 'SMS_DELIVERY_FAILED', NOT_SENT));
    act(() => button('Send code').click());
    await flush();
    expect(errorLine()).toBe(NOT_SENT);
    expect(codeBox()).toBeNull();
  });

  it('a sent answer moves to the code step', async () => {
    setupStart.mockResolvedValueOnce({ ok: true });
    await openStep('First shift? Set up account');
    act(() => button('Send code').click());
    await flush();

    expect(errorLine()).toBeNull();
    expect(codeBox()).not.toBeNull();
    expect(text()).toContain('6-digit code');
    expect(text()).toContain('Code sent by SMS');
    expect(button('Send code')).toBeUndefined();
  });
});

describe('"Reset your password" (SCRUM-1061)', () => {
  it('a refusal keeps the phone step and shows the words', async () => {
    resetRequest.mockRejectedValueOnce(new ApiError(404, 'AUTH_NO_ACCOUNT', NO_ACCOUNT));
    await openStep('Forgot password?');
    expect(text()).toContain('Reset your password');

    act(() => button('Send code').click());
    await flush();

    expect(resetRequest).toHaveBeenCalledWith('0600000001');
    expect(errorLine()).toBe(NO_ACCOUNT);
    expect(codeBox()).toBeNull();
    expect(button('Send code')).toBeDefined();
  });

  it('a sent answer moves to the code step', async () => {
    resetRequest.mockResolvedValueOnce({ ok: true });
    await openStep('Forgot password?');
    act(() => button('Send code').click());
    await flush();
    expect(codeBox()).not.toBeNull();
    expect(text()).toContain('New password');
  });
});
