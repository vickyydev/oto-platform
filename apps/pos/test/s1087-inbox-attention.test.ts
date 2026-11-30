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
  door: true,
}));
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({
    operator: session.operator,
    locked: session.locked,
    can: (p: string) => (p === 'inbox:conversation:read' && session.inbox) || (p === 'app:inbox:access' && session.door),
  }),
}));

const page = { visibilityState: 'visible', listeners: new Set<() => void>() };
const flush = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };
let attention: MockInstance<typeof inboxApi.attention>;

beforeEach(() => {
  vi.useFakeTimers();
  session.operator = { id: '0192f000-0000-7000-8000-0000000000a1', name: 'ZZ TEST', role: 'staff' };
  session.locked = false;
  session.inbox = true;
  session.door = true;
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

  it('SCRUM-1089: asks nothing with Inbox reading but without the Inbox app door, which the button’s hand-off needs', async () => {
    session.door = false;
    const badge = renderHook(useInboxAttention);
    await vi.advanceTimersByTimeAsync(INBOX_ATTENTION_MS * 2);
    expect(attention).not.toHaveBeenCalled();
    expect(badge.result.current).toBe(0);
    badge.unmount();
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

  it('SCRUM-1089: coming back to the front reads at most once every fifteen seconds', async () => {
    const badge = renderHook(useInboxAttention);
    await flush();
    const front = async () => {
      page.visibilityState = 'hidden';
      for (const listener of page.listeners) listener();
      page.visibilityState = 'visible';
      for (const listener of page.listeners) listener();
      await flush();
    };
    await vi.advanceTimersByTimeAsync(5_000);
    await front();
    expect(attention).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(11_000);
    await front();
    expect(attention).toHaveBeenCalledTimes(2);
    await front();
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

  it('a read that fails for another reason keeps the count and tries again, later', async () => {
    const badge = renderHook(useInboxAttention);
    await flush();
    attention.mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'later'));
    await vi.advanceTimersByTimeAsync(INBOX_ATTENTION_MS);
    expect(badge.result.current).toBe(3);
    attention.mockResolvedValue(5);
    // SCRUM-1089: the wait after a failure is doubled.
    await vi.advanceTimersByTimeAsync(INBOX_ATTENTION_MS);
    expect(attention).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(INBOX_ATTENTION_MS);
    expect(attention).toHaveBeenCalledTimes(3);
    expect(badge.result.current).toBe(5);
    badge.unmount();
  });

  it('SCRUM-1089: failures double the wait up to five minutes, and one answer brings back the minute', async () => {
    attention.mockRejectedValue(new ApiError(503, 'UNAVAILABLE', 'later'));
    const badge = renderHook(useInboxAttention);
    await flush();
    const callsAt = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); return attention.mock.calls.length; };
    expect(attention).toHaveBeenCalledTimes(1);
    expect(await callsAt(120_000 - 1)).toBe(1);
    expect(await callsAt(1)).toBe(2);
    expect(await callsAt(240_000)).toBe(3);
    expect(await callsAt(300_000)).toBe(4);
    attention.mockResolvedValue(7);
    expect(await callsAt(300_000)).toBe(5);
    expect(badge.result.current).toBe(7);
    expect(await callsAt(60_000)).toBe(6);
    badge.unmount();
  });
});

describe('SCRUM-1087 — the count and the door', () => {
  it('SCRUM-1089: reads the one unread count, a hundred at most', async () => {
    attention.mockRestore();
    const get = vi.spyOn(api, 'get').mockResolvedValue({ unread: 100 });
    expect(await inboxApi.attention()).toBe(100);
    expect(get).toHaveBeenCalledWith(INBOX_ATTENTION_PATH, { signal: undefined });
    expect(INBOX_ATTENTION_PATH).toBe('/inbox/attention');
    get.mockResolvedValue({ unread: 3 });
    expect(await inboxApi.attention()).toBe(3);
    get.mockResolvedValue({ unread: 250 });
    expect(await inboxApi.attention()).toBe(100);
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
