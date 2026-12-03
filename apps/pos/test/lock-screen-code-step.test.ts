// @vitest-environment jsdom
//
// SCRUM-1061 — the till lock screen's "First shift? Set up account" and
// "Forgot password?" steps, in a DOM (owner's ruling of 21 November 2026):
// when the api refuses to send a code the screen stays on the phone step,
// shows the refusal in its own error style and never shows the six-digit box;
// the code step appears only after the api answered that a code was sent.
import * as React from 'react';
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
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({
    signIn: vi.fn(), locked: false, operator: null, unlock: vi.fn(), logout: vi.fn(),
    handoffError: null, offlineUnlock: null, sessionEnded: null, keptOffer: null,
  }),
}));
vi.mock('wouter', () => ({
  useLocation: () => ['/', vi.fn()],
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => React.createElement('a', { href }, children),
}));
vi.mock('@/lib/lockedFamilyForm', () => ({ useLockedFamilyForm: () => null, lockedFamilyFormLine: () => null }));
vi.mock('@/auth/sessionEnd', () => ({ sessionEndedLine: () => '' }));
vi.mock('@/components/auth/KeptSaleOffer', () => ({ KeptSaleOfferScreen: () => null }));
// The real field carries a country picker and the language context; the step
// under test only needs a phone to reach the api.
vi.mock('@/components/shared/PhoneInput', () => ({
  PhoneInput: ({ value, onChange }: { value: string; onChange: (next: string) => void }) =>
    React.createElement('input', {
      type: 'tel', value, onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    }),
}));

const { LockScreen } = await import('@/components/auth/LockScreen');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NO_ACCOUNT = "We can't find an account for this number. Check the number, or ask your manager to add you.";
const OFF = 'This account is switched off. Ask your manager.';
const NOT_SENT = "We couldn't send the text message. Try again in a minute.";

/**
 * Every refusal the two routes give, as `apps/api/src/services/auth.ts`
 * words it (`CODE_REQUEST_REFUSALS`, `codeNotSent`) and as the per-phone
 * limit does. The screen does not know these words: it shows whatever the
 * api said, which is what this table proves for each of them.
 */
const SETUP_REFUSALS = [
  [404, 'AUTH_NO_ACCOUNT', NO_ACCOUNT],
  [403, 'AUTH_ACCOUNT_OFF', OFF],
  [409, 'AUTH_ALREADY_SET_UP', 'This number already has an account. Go back and sign in with your password.'],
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
  vi.stubGlobal('React', React);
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
/** The refusal, in the screen's own error style (`text-destructive`). */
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
  act(() => root.render(React.createElement(LockScreen)));
  await flush();
  act(() => button(name).click());
  await flush();
  type(phoneField(), '+66600000001');
  await flush();
}

describe('the lock screen\'s "Set up account" step (SCRUM-1061)', () => {
  it('a refusal keeps the phone step, shows the words, and never shows the code box', async () => {
    setupStart.mockRejectedValueOnce(new ApiError(404, 'AUTH_NO_ACCOUNT', NO_ACCOUNT));
    await openStep('First shift? Set up account');
    expect(text()).toContain('First shift? Set up your account.');
    expect(codeBox()).toBeNull();

    act(() => button('Send code').click());
    await flush();

    expect(setupStart).toHaveBeenCalledWith('+66600000001');
    expect(errorLine()).toBe(NO_ACCOUNT);
    expect(phoneField()).not.toBeNull();
    expect(button('Send code')).toBeDefined();
    expect(codeBox()).toBeNull();
    expect(text()).not.toContain('6-digit code');
    expect(text()).not.toContain('Code sent');
  });

  it('"switched off" and "could not send" read the same way', async () => {
    setupStart.mockRejectedValueOnce(new ApiError(403, 'AUTH_ACCOUNT_OFF', OFF));
    await openStep('First shift? Set up account');
    act(() => button('Send code').click());
    await flush();
    expect(errorLine()).toBe(OFF);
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

describe('the lock screen\'s "Forgot password?" step (SCRUM-1061)', () => {
  it('a refusal keeps the phone step and shows the words', async () => {
    resetRequest.mockRejectedValueOnce(new ApiError(404, 'AUTH_NO_ACCOUNT', NO_ACCOUNT));
    await openStep('Forgot password?');
    expect(text()).toContain('Reset your password.');

    act(() => button('Send code').click());
    await flush();

    expect(resetRequest).toHaveBeenCalledWith('+66600000001');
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

describe('every refusal reads on the error line, and the code step never opens (SCRUM-1061)', () => {
  /** The phone step, unchanged: the field, Send code, no box, no "sent" line. */
  const expectPhoneStep = () => {
    expect(phoneField()).not.toBeNull();
    expect(button('Send code')).toBeDefined();
    expect(codeBox()).toBeNull();
    expect(text()).not.toContain('6-digit code');
    expect(text()).not.toContain('Code sent');
  };

  it.each(SETUP_REFUSALS)('set-up, %i %s', async (status, code, words) => {
    setupStart.mockRejectedValueOnce(new ApiError(status, code, words));
    await openStep('First shift? Set up account');
    act(() => button('Send code').click());
    await flush();
    expect(errorLine()).toBe(words);
    expectPhoneStep();
  });

  it.each(RESET_REFUSALS)('reset, %i %s', async (status, code, words) => {
    resetRequest.mockRejectedValueOnce(new ApiError(status, code, words));
    await openStep('Forgot password?');
    act(() => button('Send code').click());
    await flush();
    expect(errorLine()).toBe(words);
    expectPhoneStep();
  });

  it('a refusal, then a sent answer: the words go and the code step opens', async () => {
    resetRequest
      .mockRejectedValueOnce(new ApiError(502, 'SMS_DELIVERY_FAILED', NOT_SENT))
      .mockResolvedValueOnce({ ok: true });
    await openStep('Forgot password?');
    act(() => button('Send code').click());
    await flush();
    expect(errorLine()).toBe(NOT_SENT);
    act(() => button('Send code').click());
    await flush();
    expect(errorLine()).toBeNull();
    expect(codeBox()).not.toBeNull();
    expect(text()).toContain('Code sent by SMS');
  });

  it.each([
    ['an empty answer', null],
    ['an answer without ok', {}],
  ])('%s is not a sent code: it reads as one that could not be sent', async (_label, answer) => {
    setupStart.mockResolvedValueOnce(answer);
    await openStep('First shift? Set up account');
    act(() => button('Send code').click());
    await flush();
    expect(errorLine()).toBe('Could not send the code');
    expectPhoneStep();
  });
});
