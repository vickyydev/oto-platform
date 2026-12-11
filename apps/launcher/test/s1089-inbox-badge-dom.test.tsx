// @vitest-environment jsdom
//
// SCRUM-1089 — the launcher's Inbox tile shows the person's unread count: the
// bubble's words ("3", "99+", nothing at nought) and the tile's label, and
// the reading behind it — only with Inbox reading, never while the page is
// hidden, stopped by a refusal, and a read on coming back to the front at
// most once every fifteen seconds. A fake api, fake timers, React's own act.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MessagesSquare } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LauncherTile } from '@/suite/apps';

const { session, attention } = vi.hoisted(() => ({
  session: {
    state: 'signed-in' as 'signed-in' | 'signed-out',
    locked: false,
    inbox: true,
    door: true,
    me: { account: { id: '0192f000-0000-7000-8000-0000000000b1' } },
  },
  attention: vi.fn<() => Promise<{ unread: number }>>(),
}));
vi.mock('@/auth/SessionContext', () => ({
  useSession: () => ({
    state: session.state,
    locked: session.locked,
    me: session.me,
    has: (p: string) => (p === 'inbox:conversation:read' && session.inbox) || (p === 'app:inbox:access' && session.door),
  }),
}));
vi.mock('@/api/platform', () => ({ inboxApi: { attention } }));
vi.mock('@/suite/handoff', () => ({ openApp: vi.fn(), openAppUnauthenticated: vi.fn() }));

const { AppTile } = await import('@/components/AppTile');
const { useInboxAttention } = await import('@/suite/useInboxAttention');
const { ApiError } = await import('@/api/client');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const page = { state: 'visible' as 'visible' | 'hidden' };
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => page.state });

let root: Root;
beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.querySelector('#root')!);
  session.state = 'signed-in';
  session.locked = false;
  session.inbox = true;
  session.door = true;
  page.state = 'visible';
  attention.mockReset();
  attention.mockResolvedValue({ unread: 3 });
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

const inboxTile: LauncherTile = {
  app: {
    key: 'inbox',
    name: 'Inbox',
    purpose: 'Every message from a family in one place.',
    icon: MessagesSquare,
    permission: 'app:inbox:access',
    origin: 'https://inbox.zz-test.invalid',
    milestone: 'M12',
    arriving: '',
  },
  state: 'open',
  maintenance: null,
};

const tile = (badge: number, t: LauncherTile = inboxTile) => act(async () => { root.render(<AppTile tile={t} badge={badge} />); });
const bubble = () => document.querySelector('[data-testid="app-tile-badge"]')?.textContent ?? null;
const label = () => document.querySelector('button')?.getAttribute('aria-label');

describe('the Inbox tile’s bubble', () => {
  it('shows 3, and 99+ from a hundred, and the label names it', async () => {
    await tile(3);
    expect(bubble()).toBe('3');
    expect(label()).toBe('Open Inbox, 3 unread');
    await tile(100);
    expect(bubble()).toBe('99+');
    expect(label()).toBe('Open Inbox, 99+ unread');
  });

  it('shows nothing at nought, and nothing on a tile in maintenance', async () => {
    await tile(0);
    expect(bubble()).toBeNull();
    expect(label()).toBe('Open Inbox');
    await tile(5, { ...inboxTile, state: 'maintenance', maintenance: { message: 'Back soon', expiresAt: '' } });
    expect(bubble()).toBeNull();
  });
});

function Probe() {
  return <span data-testid="count">{useInboxAttention()}</span>;
}
const count = () => document.querySelector('[data-testid="count"]')?.textContent;
const mount = () => act(async () => { root.render(<Probe />); });
const flush = () => act(async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); });
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const front = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); });

describe('the count behind it', () => {
  it('reads at once and every minute while in front, and shows the count', async () => {
    vi.useFakeTimers();
    await mount();
    await flush();
    expect(attention).toHaveBeenCalledTimes(1);
    expect(count()).toBe('3');
    attention.mockResolvedValue({ unread: 4 });
    await advance(60_000);
    expect(attention).toHaveBeenCalledTimes(2);
    expect(count()).toBe('4');
  });

  it('asks nothing without Inbox reading', async () => {
    vi.useFakeTimers();
    session.inbox = false;
    await mount();
    await advance(5 * 60_000);
    expect(attention).not.toHaveBeenCalled();
    expect(count()).toBe('0');
  });

  it('asks nothing with Inbox reading but without the Inbox app door (the tile’s own grant)', async () => {
    vi.useFakeTimers();
    session.door = false;
    await mount();
    await advance(5 * 60_000);
    expect(attention).not.toHaveBeenCalled();
    expect(count()).toBe('0');
  });

  it('a 423 (the session locked elsewhere) shows nothing and stops the reading', async () => {
    vi.useFakeTimers();
    attention.mockRejectedValue(new ApiError(423, 'SESSION_LOCKED', 'locked'));
    await mount();
    await flush();
    expect(count()).toBe('0');
    await advance(10 * 60_000);
    page.state = 'visible';
    await front();
    expect(attention).toHaveBeenCalledTimes(1);
  });

  it('reads nothing while the page is hidden', async () => {
    vi.useFakeTimers();
    page.state = 'hidden';
    await mount();
    await advance(5 * 60_000);
    expect(attention).not.toHaveBeenCalled();
  });

  it('coming back to the front reads at once, at most once every fifteen seconds', async () => {
    vi.useFakeTimers();
    await mount();
    await flush();
    expect(attention).toHaveBeenCalledTimes(1);
    page.state = 'hidden';
    await front();
    await advance(5_000);
    page.state = 'visible';
    await front();
    expect(attention).toHaveBeenCalledTimes(1);
    page.state = 'hidden';
    await front();
    await advance(11_000);
    page.state = 'visible';
    await front();
    await flush();
    expect(attention).toHaveBeenCalledTimes(2);
  });
});

it('explains a refused Inbox handoff and removes the direct-login fallback for this account', async () => {
  const { openApp, openAppUnauthenticated } = await import('@/suite/handoff');
  vi.mocked(openApp).mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Access denied'));
  await tile(0);
  await act(async () => { document.querySelector('button')!.click(); });
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('Ask an administrator');
  expect(document.querySelector('button')).toBeNull();
  expect(openAppUnauthenticated).not.toHaveBeenCalled();
});
