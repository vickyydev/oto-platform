// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { TemporaryPassword } from '@/pages/TemporaryPassword';

const { get, post, actor } = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), actor: { id: 'owner', allowed: true, locked: false },
}));
vi.mock('@/api/client', () => ({ api: { get, post } }));
vi.mock('@/auth/SessionContext', () => ({ useSession: () => ({
  me: { account: { id: actor.id } }, locked: actor.locked, has: () => actor.allowed,
}) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let el: HTMLDivElement;
let root: Root;
const show = () => act(async () => root.render(<TemporaryPassword accountId="target" />));
const click = () => act(async () => { el.querySelector('button')!.click(); });
beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState({}, '', '/account/temporary-password/target?actor=owner');
  Object.assign(actor, { id: 'owner', allowed: true, locked: false });
  get.mockResolvedValue({ accounts: [{ id: 'target', status: 'active', employee: { name: 'Test Manager' } }] });
  el = document.createElement('div'); document.body.appendChild(el); root = createRoot(el);
});
afterEach(() => { act(() => root.unmount()); el.remove(); });

it('names the authoritative target, requires a press, and clears the receipt on actor change', async () => {
  post.mockResolvedValue({ temporaryPassword: 'synthetic-marker' });
  await show();
  expect(el.textContent).toContain('Test Manager');
  expect(post).not.toHaveBeenCalled();
  await click();
  expect(post).toHaveBeenCalledExactlyOnceWith('/accounts/target/temp-password');
  expect(el.querySelector('[data-testid="replacement-password"]')?.textContent).toBe('synthetic-marker');
  actor.id = 'another'; await show();
  expect(el.textContent).not.toContain('synthetic-marker');
});
it('does not read or issue from an unauthorized session', async () => {
  actor.allowed = false;
  await show();
  expect(get).not.toHaveBeenCalled(); expect(post).not.toHaveBeenCalled();
  expect(el.querySelector('button')).toBeNull();
});
it('does not issue for an inactive or inaccessible target', async () => {
  get.mockResolvedValue({ accounts: [] }); await show();
  expect(el.querySelector('button')).toBeNull(); expect(post).not.toHaveBeenCalled();
});
it('shows a platform authorization refusal without a password or automatic retry', async () => {
  post.mockRejectedValue(new Error('Outside your branch')); await show(); await click();
  expect(el.querySelector('[role="alert"]')?.textContent).toBe('Outside your branch');
  expect(post).toHaveBeenCalledTimes(1); expect(el.querySelector('[data-testid="replacement-password"]')).toBeNull();
});
