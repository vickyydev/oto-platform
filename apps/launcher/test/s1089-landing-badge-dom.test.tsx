// @vitest-environment jsdom
//
// SCRUM-1089 — the launcher's page hands the one unread count to the Inbox
// tile, and to no other tile: with the Inbox, the till and the console open,
// only the Inbox tile carries the bubble. A fake session, registry and count,
// React's own act.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { session, registry, attention } = vi.hoisted(() => ({
  session: {
    state: 'signed-in' as const,
    locked: false,
    me: { account: { id: '0192f000-0000-7000-8000-0000000000c1', mustChangePassword: false }, branch: null },
    has: (_: string): boolean => true,
  },
  registry: vi.fn(),
  attention: vi.fn<() => Promise<{ unread: number }>>(),
}));
vi.mock('@/auth/SessionContext', () => ({ useSession: () => session, displayName: () => 'ZZ TEST' }));
vi.mock('@/api/platform', () => ({ suiteApi: { apps: registry }, inboxApi: { attention } }));
vi.mock('@/suite/handoff', () => ({ openApp: vi.fn(), openAppUnauthenticated: vi.fn(), clearOpened: vi.fn() }));
vi.mock('@/components/SuiteHeader', () => ({ SuiteHeader: () => null }));
vi.mock('@/components/SignOutNote', () => ({ SignOutNote: () => null }));

// The tiles' addresses, as a deployment sets them: an app with no address is "coming soon" and shows no count.
vi.stubEnv('VITE_INBOX_URL', 'https://inbox.zz-test.invalid');
vi.stubEnv('VITE_POS_URL', 'https://pos.zz-test.invalid');
vi.stubEnv('VITE_CONSOLE_URL', 'https://console.zz-test.invalid');
const { Landing } = await import('@/pages/Landing');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.querySelector('#root')!);
  history.replaceState(null, '', '/');
  session.has = () => true;
  registry.mockResolvedValue({
    apps: [
      { key: 'inbox', state: 'open', sortOrder: 1 },
      { key: 'pos', state: 'open', sortOrder: 2 },
      { key: 'console', state: 'open', sortOrder: 3 },
    ],
  });
  attention.mockReset();
  attention.mockResolvedValue({ unread: 3 });
});
afterEach(() => {
  act(() => root.unmount());
  vi.clearAllMocks();
});

const mount = () => act(async () => { root.render(<Landing />); });
const flush = () => act(async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); });
const tileLabels = () => [...document.querySelectorAll('button[aria-label^="Open "]')].map((b) => b.getAttribute('aria-label'));
const bubbles = () => [...document.querySelectorAll('[data-testid="app-tile-badge"]')];

describe('SCRUM-1089: the launcher page and the Inbox tile', () => {
  it('the Inbox tile shows the count; the till and the console tiles show none', async () => {
    await mount();
    await flush();
    expect(attention).toHaveBeenCalledTimes(1);
    const labels = tileLabels();
    // Three live tiles at least (the Inbox, the till, the console), and the count on the Inbox's alone.
    expect(labels.length).toBeGreaterThanOrEqual(3);
    expect(labels.filter((l) => l?.includes('unread'))).toEqual(['Open Inbox, 3 unread']);
    expect(bubbles().map((b) => b.textContent)).toEqual(['3']);
    const inboxTile = document.querySelector('button[aria-label="Open Inbox, 3 unread"]')!;
    expect(inboxTile.contains(bubbles()[0]!)).toBe(true);
  });

  it('without the Inbox app door: no read, no bubble anywhere', async () => {
    session.has = (p: string) => p !== 'app:inbox:access';
    await mount();
    await flush();
    expect(attention).not.toHaveBeenCalled();
    expect(bubbles()).toEqual([]);
  });
});
