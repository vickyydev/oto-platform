// SCRUM-1089 — the workspace's side of the tab title, run with the till's
// hooks harness (no DOM), as workspace-filters-1016.test.ts runs it: in view,
// the title follows the count the list's own answer carries and makes no read
// of its own; reading a chat (its unread marker moved) asks for ONE count-only
// re-read once the clicking settles. `lib/attention-title.ts` holds the
// timing itself (title-1089.test.ts); this pins the wiring that feeds it.
//
// FICTIONAL TEST DATA: the viewer is "ZZ TEST".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationList as ListPage, ConversationRow, InboxMe } from '@/api/inbox';
import { Workspace } from '@/components/Workspace';
import { renderHook } from '../../pos/test/support/hooks';

const calls = vi.hoisted(() => ({
  dashboard: vi.fn(), conversations: vi.fn(), conversation: vi.fn(), messages: vi.fn(), markRead: vi.fn(), attention: vi.fn(),
  reload: vi.fn(async () => undefined),
}));
vi.mock('react', async original => ({ ...await original<typeof import('react')>(), ...await import('../../pos/test/support/hooks') }));
vi.mock('@/api/inbox', async original => ({ ...await original<typeof import('@/api/inbox')>(), inboxApi: {
  dashboard: calls.dashboard, conversations: calls.conversations, conversation: calls.conversation, messages: calls.messages,
  markRead: calls.markRead, attention: calls.attention,
} }));
vi.mock('@/auth/SessionContext', () => ({ useSession: () => ({ signOut: vi.fn(), reload: calls.reload }) }));
vi.mock('@/lib/theme', async original => ({ ...await original<typeof import('@/lib/theme')>(), useTheme: () => ({ theme: 'light', setTheme: vi.fn() }) }));

const me: InboxMe = { accountId: '018f0000-0000-7000-8000-000000000001', name: 'ZZ TEST viewer', roles: ['owner'], tabs: ['team', 'handled'],
  teams: [], people: [], defaultReceptionBranchId: null, simulator: null, access: { categories: null, channelAccountIds: null, version: 0 },
  capabilities: { writes: true, dashboard: true, assign: false, move: false, reopen: false, templates: false, kb: false, ai: false } };
const CHAT = '0192f0a0-1234-7abc-8def-000000000301';
const NEWEST = '0192f0a0-1234-7abc-8def-000000000501';
const row: ConversationRow = { id: CHAT, channel: 'whatsapp',
  channelAccountId: '0192f0a0-1234-7abc-8def-0000000000a1', channelAccountName: 'ZZ TEST line', canReply: true,
  contact: { id: '0192f0a0-1234-7abc-8def-000000000401', channel: 'whatsapp', handle: 'ZZ TEST', displayName: 'ZZ TEST 1', phone: null, language: 'en', erased: false },
  category: 'general', intent: null, language: 'en', branchId: null, teamId: null, status: 'active', handledAt: null, handledByKind: null,
  lastMessageAt: '2026-11-30T05:00:00.000Z', lastMessagePreview: 'ZZ TEST', unanswered: true, unread: 2, mine: false, assignments: [],
  createdAt: '2026-11-30T04:00:00.000Z' };
const listPage: ListPage = { conversations: [row], nextCursor: null, tabCounts: { team: 1, handled: 0 }, access: me.access, attention: { unread: 4 } };

function deferred<T>() {
  let resolve!: (answer: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

let page: { visibilityState: string; title: string };
let cleanup: (() => void) | undefined;
beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  page = { visibilityState: 'visible', title: 'OTO Inbox' };
  vi.stubGlobal('document', page);
  // A link to the chat: it opens on screen, so its unread marker is moved.
  vi.stubGlobal('window', { location: new URL(`https://inbox.example.invalid/?c=${CHAT}`),
    history: { state: null, pushState: vi.fn(), replaceState: vi.fn() },
    matchMedia: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), setInterval, clearInterval, setTimeout, clearTimeout });
  calls.conversations.mockResolvedValue(listPage);
  calls.dashboard.mockResolvedValue(null);
  calls.conversation.mockResolvedValue({ ...row, assignments: [] });
  calls.messages.mockResolvedValue({ messages: [{ id: NEWEST }], olderCursor: null });
  calls.attention.mockResolvedValue({ unread: 3 });
});
afterEach(() => { cleanup?.(); cleanup = undefined; vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('SCRUM-1089: the Inbox tab’s title in the workspace', () => {
  it('in view, takes the list’s own count and asks nothing of its own', async () => {
    calls.markRead.mockReturnValue(new Promise(() => undefined));
    const hook = renderHook(Workspace, { me }); cleanup = hook.unmount; await flush();
    expect(page.title).toBe('(4) OTO Inbox');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls.attention).not.toHaveBeenCalled();
  });

  it('reading the open chat asks for one count re-read once the clicking settles, and the title follows it', async () => {
    const read = deferred<unknown>();
    calls.markRead.mockReturnValue(read.promise);
    const hook = renderHook(Workspace, { me }); cleanup = hook.unmount; await flush();
    expect(calls.markRead).toHaveBeenCalledTimes(1);
    expect(calls.markRead).toHaveBeenCalledWith(CHAT, { messageId: NEWEST });
    expect(page.title).toBe('(4) OTO Inbox');
    // The list's answer counts as a read: a re-read within five seconds of it would be dropped,
    // so the marker answers a few seconds after the list did, as a real click comes.
    await vi.advanceTimersByTimeAsync(3_000);
    read.resolve({ conversationId: CHAT, lastReadMessageId: NEWEST, lastReadAt: '2026-11-30T05:01:00.000Z', audited: true });
    await flush();
    await vi.advanceTimersByTimeAsync(2_999);
    expect(calls.attention).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(calls.attention).toHaveBeenCalledTimes(1);
    expect(page.title).toBe('(3) OTO Inbox');
    // One re-read per settle: nothing more while the tab stays in view (until the list's own 30 s refresh).
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls.attention).toHaveBeenCalledTimes(1);
    expect(calls.markRead).toHaveBeenCalledTimes(1);
  });

  it('closing the workspace leaves the plain title', async () => {
    calls.markRead.mockReturnValue(new Promise(() => undefined));
    const hook = renderHook(Workspace, { me }); await flush();
    expect(page.title).toBe('(4) OTO Inbox');
    hook.unmount();
    expect(page.title).toBe('OTO Inbox');
  });
});
