import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { renderHook } from './support/hooks';
import { api, ApiError } from '@/api/client';
import { INBOX_ATTENTION_PATH, inboxApi, inboxLaunchUrl } from '@/api/inbox';
import { INBOX_ATTENTION_MS, useInboxAttention } from '@/hooks/useInboxAttention';

vi.mock('react', () => import('./support/hooks'));

/**
 * SCRUM-1087 — the till's Messages badge counts the real Inbox: read at once
 * and every minute, only while somebody is signed in, unlocked, may read the
 * Inbox and the page is in front; a refusal shows nothing and stops until
 * the next unlock.
 */

const session = vi.hoisted(() => ({
  operator: { id: '0192f000-0000-7000-8000-0000000000a1', name: 'ZZ TEST', role: 'staff' } as { id: string; name: string; role: string } | null,
  locked: false,
  inbox: true,
}));
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({ operator: session.operator, locked: session.locked, can: (p: string) => p === 'inbox:conversation:read' && session.inbox }),
}));

const page = { visibilityState: 'visible', listeners: new Set<() => void>() };
const flush = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };
let attention: MockInstance<typeof inboxApi.attention>;

beforeEach(() => {
  vi.useFakeTimers();
  session.operator = { id: '0192f000-0000-7000-8000-0000000000a1', name: 'ZZ TEST', role: 'staff' };
  session.locked = false;
  session.inbox = true;
  page.visibilityState = 'visible';
  page.listeners.clear();
  vi.stubGlobal('document', {
    get visibilityState() { return page.visibilityState; },
    addEventListener: (_: string, fn: () => void) => page.listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => page.listeners.delete(fn),
  });
  attention = vi.spyOn(inboxApi, 'attention').mockResolvedValue(3);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('SCRUM-1087 — the Messages badge reads the Inbox', () => {
  it('asks nothing without a session or without Inbox access', async () => {
    session.operator = null;
    const none = renderHook(useInboxAttention);
    session.operator = { id: '0192f000-0000-7000-8000-0000000000a2', name: 'ZZ TEST', role: 'staff' };
    session.inbox = false;
    const noAccess = renderHook(useInboxAttention);
    await vi.advanceTimersByTimeAsync(INBOX_ATTENTION_MS * 2);
    expect(attention).not.toHaveBeenCalled();
    expect(none.result.current).toBe(0);
    expect(noAccess.result.current).toBe(0);
    none.unmount(); noAccess.unmount();
  });

  it('reads at once, then every sixty seconds, and shows the count', async () => {
    expect(INBOX_ATTENTION_MS).toBe(60_000);
    const badge = renderHook(useInboxAttention);
    await flush();
    expect(attention).toHaveBeenCalledTimes(1);
    expect(badge.result.current).toBe(3);
    attention.mockResolvedValue(4);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(attention).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(attention).toHaveBeenCalledTimes(2);
    expect(badge.result.current).toBe(4);
    badge.unmount();
    await vi.advanceTimersByTimeAsync(INBOX_ATTENTION_MS * 3);
    expect(attention).toHaveBeenCalledTimes(2);
  });

  it('stops while the till is locked and reads again at the unlock', async () => {
    const badge = renderHook(useInboxAttention);
    await flush();
    session.locked = true;
    badge.rerender();
    expect(badge.result.current).toBe(0);
    await vi.advanceTimersByTimeAsync(INBOX_ATTENTION_MS * 3);
    expect(attention).toHaveBeenCalledTimes(1);
    session.locked = false;
    badge.rerender();
    await flush();
    expect(attention).toHaveBeenCalledTimes(2);
    expect(badge.result.current).toBe(3);
    badge.unmount();
  });

  it('does not read while the page is hidden, and reads as soon as it is back in front', async () => {
    const badge = renderHook(useInboxAttention);
    await flush();
    page.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(INBOX_ATTENTION_MS * 2);
    expect(attention).toHaveBeenCalledTimes(1);
    page.visibilityState = 'visible';
    for (const listener of page.listeners) listener();
    await flush();
    expect(attention).toHaveBeenCalledTimes(2);
    badge.unmount();
  });

  it('a refusal shows nothing and stops until the next unlock', async () => {
    attention.mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'not on your access'));
    const badge = renderHook(useInboxAttention);
    await flush();
    expect(badge.result.current).toBe(0);
    await vi.advanceTimersByTimeAsync(INBOX_ATTENTION_MS * 3);
    expect(attention).toHaveBeenCalledTimes(1);
    attention.mockResolvedValue(2);
    session.locked = true; badge.rerender();
    session.locked = false; badge.rerender();
    await flush();
    expect(attention).toHaveBeenCalledTimes(2);
    expect(badge.result.current).toBe(2);
    badge.unmount();
  });

  it('a read that fails for another reason keeps the count and tries again', async () => {
    const badge = renderHook(useInboxAttention);
    await flush();
    attention.mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'later'));
    await vi.advanceTimersByTimeAsync(INBOX_ATTENTION_MS);
    expect(badge.result.current).toBe(3);
    attention.mockResolvedValue(5);
    await vi.advanceTimersByTimeAsync(INBOX_ATTENTION_MS);
    expect(badge.result.current).toBe(5);
    badge.unmount();
  });
});

describe('SCRUM-1087 — the count and the door', () => {
  it('counts the rows of the Team tab’s unread, replyable list, a hundred at most', async () => {
    attention.mockRestore();
    const get = vi.spyOn(api, 'get').mockResolvedValue({ conversations: Array.from({ length: 100 }, (_, i) => ({ id: i })) });
    expect(await inboxApi.attention()).toBe(100);
    expect(get).toHaveBeenCalledWith(INBOX_ATTENTION_PATH, { signal: undefined });
    expect(INBOX_ATTENTION_PATH).toBe('/inbox/conversations?tab=team&unread=true&replyable=true&limit=100');
    get.mockResolvedValue(null);
    expect(await inboxApi.attention()).toBe(0);
  });

  it('opens only an http(s) Inbox address carrying a hand-off', () => {
    expect(inboxLaunchUrl({ launchUrl: 'https://inbox.example.invalid/#handoff=abc' })).toBe('https://inbox.example.invalid/#handoff=abc');
    for (const bad of [null, {}, { launchUrl: 'javascript:alert(1)' }, { launchUrl: 'https://a:b@inbox.example.invalid/#handoff=abc' },
      { launchUrl: 'https://inbox.example.invalid/' }]) {
      expect(() => inboxLaunchUrl(bad)).toThrow(/no address/);
    }
  });
});
