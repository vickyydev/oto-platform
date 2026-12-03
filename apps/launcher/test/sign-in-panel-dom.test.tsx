// @vitest-environment jsdom
//
// SCRUM-1061 — the launcher's "Set up your account" and "Reset your password"
// steps, in a DOM (owner's ruling of 21 November 2026): when the api refuses
// to send a code the page stays on the phone step and shows the api's own
// words for that case, in its error style, instead of the general list of
// reasons; the six-digit box never shows. When the api answers that a code
// was sent, the page keeps the 28 November behaviour
// (`s1061-code-request-dom.test.tsx`): it stays on the phone step with the
// general list for a code that may still be late, and opens the code box only
// when the person says a code arrived.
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
const OFF = 'This account is switched off. Ask your manager.';
const ALREADY = 'This number already has an account. Go back and sign in with your password.';
const NOT_SENT = "We couldn't send the text message. Try again in a minute.";

/**
 * Every refusal the two routes give, as `apps/api/src/services/auth.ts`
 * words it and as the per-phone limit does. The page does not know these
 * words: it shows whatever the api said, which is what each row proves.
 */
const SETUP_REFUSALS = [
  [404, 'AUTH_NO_ACCOUNT', NO_ACCOUNT],
  [403, 'AUTH_ACCOUNT_OFF', OFF],
  [409, 'AUTH_ALREADY_SET_UP', ALREADY],
  [502, 'SMS_DELIVERY_FAILED', NOT_SENT],
  [429, 'TOO_MANY_REQUESTS', 'Too many requests. Try again in 840s.'],
] as const;
const RESET_REFUSALS = [
  [404, 'AUTH_NO_ACCOUNT', NO_ACCOUNT],
  [403, 'AUTH_ACCOUNT_OFF', OFF],
  [409, 'AUTH_NOT_SET_UP', "This account isn't set up yet. Use “Set up your account” first."],
  [
    409,
    'AUTH_PHONE_NOT_CONFIRMED',
    "We can't text a code to this number yet because it hasn't been confirmed. Ask your manager to reset your password.",
  ],
  [409, 'AUTH_RESET_UNAVAILABLE', "We can't text a reset code to this number. Ask your manager to reset your password."],
  [502, 'SMS_DELIVERY_FAILED', NOT_SENT],
  [429, 'TOO_MANY_REQUESTS', 'Too many requests. Try again in 840s.'],
] as const;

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
  [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
const text = () => host.textContent ?? '';
/** The refusal, in the page's own error style (`text-destructive`). */
const errorLine = () => host.querySelector('p.text-destructive')?.textContent ?? null;
const codeBox = () => host.querySelector('input[inputmode="numeric"]');
const phoneField = () => host.querySelector('input[type="tel"]') as HTMLInputElement;
/** The general list of reasons a code may be missing (28 November). */
const generalList = () => host.querySelector('details');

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
  act(() => button(name)!.click());
  await flush();
  type(phoneField(), '0600000001');
  await flush();
}

async function send() {
  act(() => button('Send code')!.click());
  await flush();
}

/** The phone step, with the api's words and nothing that implies a code. */
function expectRefusedOnPhoneStep(words: string) {
  expect(errorLine()).toBe(words);
  expect(phoneField()).not.toBeNull();
  expect(button('Send code')).toBeDefined();
  expect(generalList()).toBeNull();
  expect(host.querySelector('[role=status]')).toBeNull();
  expect(button('I received my code')).toBeUndefined();
  expect(codeBox()).toBeNull();
  expect(text()).not.toContain('6-digit code');
}

describe('"Set up your account" (SCRUM-1061)', () => {
  it('a refusal keeps the phone step and shows the words instead of the list', async () => {
    setupStart.mockRejectedValueOnce(new ApiError(404, 'AUTH_NO_ACCOUNT', NO_ACCOUNT));
    await openStep('First shift? Set up account');
    expect(text()).toContain('Set up your account');
    expect(codeBox()).toBeNull();

    await send();

    expect(setupStart).toHaveBeenCalledWith('0600000001');
    expectRefusedOnPhoneStep(NO_ACCOUNT);
  });

  it.each(SETUP_REFUSALS)('%i %s reads the same way', async (status, code, words) => {
    setupStart.mockRejectedValueOnce(new ApiError(status, code, words));
    await openStep('First shift? Set up account');
    await send();
    expectRefusedOnPhoneStep(words);
  });

  it('"already has an account" then "could not send": each replaces the last', async () => {
    setupStart.mockRejectedValueOnce(new ApiError(409, 'AUTH_ALREADY_SET_UP', ALREADY));
    await openStep('First shift? Set up account');
    await send();
    expectRefusedOnPhoneStep(ALREADY);

    setupStart.mockRejectedValueOnce(new ApiError(502, 'SMS_DELIVERY_FAILED', NOT_SENT));
    await send();
    expectRefusedOnPhoneStep(NOT_SENT);
  });

  it('a sent answer shows the list for a late code, and the code box only once the person says it arrived', async () => {
    setupStart.mockResolvedValueOnce({ ok: true });
    await openStep('First shift? Set up account');
    await send();

    expect(errorLine()).toBeNull();
    expect(generalList()).not.toBeNull();
    expect(codeBox()).toBeNull();
    expect(button('Send code')).toBeUndefined();

    act(() => button('I received my code')!.click());
    await flush();
    expect(codeBox()).not.toBeNull();
    expect(text()).toContain('6-digit code');
    expect(text()).toContain('Choose a password');
  });
});

describe('"Reset your password" (SCRUM-1061)', () => {
  it('a refusal keeps the phone step and shows the words instead of the list', async () => {
    resetRequest.mockRejectedValueOnce(new ApiError(404, 'AUTH_NO_ACCOUNT', NO_ACCOUNT));
    await openStep('Forgot password?');
    expect(text()).toContain('Reset your password');

    await send();

    expect(resetRequest).toHaveBeenCalledWith('0600000001');
    expectRefusedOnPhoneStep(NO_ACCOUNT);
  });

  it.each(RESET_REFUSALS)('%i %s reads the same way', async (status, code, words) => {
    resetRequest.mockRejectedValueOnce(new ApiError(status, code, words));
    await openStep('Forgot password?');
    await send();
    expectRefusedOnPhoneStep(words);
  });

  it('a sent answer shows the list, and the code box once the person says a code arrived', async () => {
    resetRequest.mockResolvedValueOnce({ ok: true });
    await openStep('Forgot password?');
    await send();
    expect(generalList()).not.toBeNull();
    expect(codeBox()).toBeNull();

    act(() => button('I received my code')!.click());
    await flush();
    expect(codeBox()).not.toBeNull();
    expect(text()).toContain('New password');
  });
});
