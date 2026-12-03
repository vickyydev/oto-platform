// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SignInPanel } from '@/components/SignInPanel';

const calls = vi.hoisted(() => ({
  setupStart: vi.fn(), resetRequest: vi.fn(),
  setupComplete: vi.fn(), resetComplete: vi.fn(), signIn: vi.fn(),
}));
vi.mock('@/api/platform', () => ({ authApi: calls }));
vi.mock('@/auth/SessionContext', () => ({ useSession: () => ({ signIn: calls.signIn }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.resetAllMocks();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<SignInPanel />));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function button(label: string) {
  const found = [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === label);
  if (!found) throw new Error(`Expected button: ${label}`);
  return found;
}
const click = (label: string) => act(async () => { button(label).click(); });
function typeIn(selector: string, value: string) {
  const field = container.querySelector<HTMLInputElement>(selector);
  if (!field) throw new Error(`Expected input: ${selector}`);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

it.each([
  ['First shift? Set up account', 'setupStart', 'setupComplete', 'Complete setup & sign in', 'already set up'],
  ['Forgot password?', 'resetRequest', 'resetComplete', 'Reset password & sign in', 'needs confirmation'],
] as const)('keeps %s on the phone step until the user reports receiving a code', async (entry, start, finish, submit, help) => {
  calls[start].mockResolvedValue({ ok: true });
  await click(entry);
  typeIn('input[type=tel]', 'test-handset');
  await click('Send code');
  expect(calls[start]).toHaveBeenCalledExactlyOnceWith('test-handset');
  expect(container.querySelector('[autocomplete=one-time-code]')).toBeNull();
  expect(container.querySelector('[autocomplete=new-password]')).toBeNull();
  expect(container.querySelector('details')?.textContent).toContain(help);
  // A code was sent: the first reason in the list is that it is late.
  expect(container.querySelector('details li')?.textContent).toContain('can take a minute or two');
  expect(container.querySelector('details')?.textContent).toContain('missing from your staff account');
  expect(container.querySelector('details')?.textContent).toContain('switched off');
  expect(container.querySelector('[role=status]')?.textContent).toContain('if you have a code');
  await act(async () => { container.querySelector('form')!.requestSubmit(); });
  expect(calls[start]).toHaveBeenCalledTimes(1);
  expect(calls[finish]).not.toHaveBeenCalled();
  expect(container.querySelector('[autocomplete=one-time-code]')).toBeNull();

  await click('I received my code');
  const code = '1'.repeat(6);
  const password = 'fixture'.repeat(2);
  typeIn('[autocomplete=one-time-code]', code);
  typeIn('[autocomplete=new-password]', password);
  await click(submit);
  expect(calls[finish]).toHaveBeenCalledExactlyOnceWith('test-handset', code, password);
  expect(calls.signIn).toHaveBeenCalledExactlyOnceWith('test-handset', password);
});

it('returns to the phone step for an edited number and clears entries when switching flows', async () => {
  // Only a real `{ ok: true }` is a sent code (SCRUM-1061), so the fixture says so.
  calls.resetRequest.mockResolvedValue({ ok: true });
  await click('Forgot password?');
  typeIn('input[type=tel]', 'first-test-handset');
  await click('Send code');
  await click('I received my code');
  typeIn('[autocomplete=new-password]', 'fixture'.repeat(2));
  typeIn('input[type=tel]', 'second-test-handset');
  expect(container.querySelector('[autocomplete=one-time-code]')).toBeNull();
  expect(container.querySelector('[role=status]')).toBeNull();
  await click('Send code');
  await click('I received my code');
  expect(container.querySelector<HTMLInputElement>('[autocomplete=new-password]')?.value).toBe('');
  await click('Back to sign in');
  await click('First shift? Set up account');
  expect(button('Send code').disabled).toBe(false);
  expect(container.querySelector('[autocomplete=one-time-code]')).toBeNull();
});

it.each([
  ['First shift? Set up account', 'setupStart'],
  ['Forgot password?', 'resetRequest'],
] as const)('keeps a failed %s request on the phone step and allows a deliberate retry', async (entry, start) => {
  calls[start].mockRejectedValueOnce(new Error('Try again later')).mockResolvedValue({ ok: true });
  await click(entry);
  typeIn('input[type=tel]', 'test-handset');
  await click('Send code');
  expect(container.querySelector('[role=alert]')?.textContent).toBe('Try again later');
  expect(container.querySelector('[role=status]')).toBeNull();
  expect(container.querySelector('[autocomplete=one-time-code]')).toBeNull();
  await click('Send code');
  expect(calls[start]).toHaveBeenCalledTimes(2);
  expect(container.querySelector('[role=alert]')).toBeNull();
  expect(button('I received my code').disabled).toBe(false);
});

/**
 * A refused "Request another code" says why in the api's words, in place of
 * the general list, and keeps "I received my code": the code already sent
 * still works (the api checks the account's recent codes, and a request
 * refused at the limit mints none), so the person who has it in hand can
 * still enter it rather than wait out the limit on the phone step.
 */
it.each([
  ['First shift? Set up account', 'setupStart', "We couldn't send the text message. Try again in a minute."],
  ['Forgot password?', 'resetRequest', "We couldn't send the text message. Try again in a minute."],
  ['First shift? Set up account', 'setupStart', 'Too many requests. Try again in 840s.'],
  ['Forgot password?', 'resetRequest', 'Too many requests. Try again in 840s.'],
] as const)('a refused %s "Request another code" shows the words, not the list, and keeps the code already sent (%s)', async (entry, start, words) => {
  calls[start].mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error(words));
  await click(entry);
  typeIn('input[type=tel]', 'test-handset');
  await click('Send code');
  expect(container.querySelector('details li')).not.toBeNull();
  await click('Request another code');
  expect(calls[start]).toHaveBeenCalledTimes(2);
  expect(container.querySelector('[role=alert]')?.textContent).toBe(words);
  // The words, not the general list of reasons.
  expect(container.querySelector('details li')).toBeNull();
  expect(container.querySelector('[autocomplete=one-time-code]')).toBeNull();
  // The code sent by the first request can still be entered.
  await click('I received my code');
  expect(container.querySelector('[role=alert]')).toBeNull();
  expect(container.querySelector('[autocomplete=one-time-code]')).not.toBeNull();
});

it('a sent "Request another code" after a refused one brings the general list back', async () => {
  const words = "We couldn't send the text message. Try again in a minute.";
  calls.resetRequest.mockResolvedValueOnce({ ok: true }).mockRejectedValueOnce(new Error(words)).mockResolvedValueOnce({ ok: true });
  await click('Forgot password?');
  typeIn('input[type=tel]', 'test-handset');
  await click('Send code');
  await click('Request another code');
  expect(container.querySelector('details li')).toBeNull();
  await click('Request another code');
  expect(calls.resetRequest).toHaveBeenCalledTimes(3);
  expect(container.querySelector('[role=alert]')).toBeNull();
  expect(container.querySelector('details li')?.textContent).toContain('can take a minute or two');
});

it.each([
  ['an empty answer', null],
  ['an answer without ok', {}],
])('%s is not a sent code', async (_label, answer) => {
  calls.setupStart.mockResolvedValueOnce(answer);
  await click('First shift? Set up account');
  typeIn('input[type=tel]', 'test-handset');
  await click('Send code');
  expect(container.querySelector('[role=alert]')?.textContent).toBe('Could not send the code');
  expect(container.querySelector('[role=status]')).toBeNull();
  expect(container.querySelector('details')).toBeNull();
  expect(button('Send code').disabled).toBe(false);
});
