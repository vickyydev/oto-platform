import { api, idemKey } from './client';

/**
 * SCRUM-1087 — THE INBOX, AS THE TILL SEES IT: a count for the Messages
 * button, and a door into the Inbox app.
 *
 * The count is the Inbox's own list call, asked exactly as its Team tab asks
 * it: every conversation this person may see, still active, that can take a
 * reply, with a customer message they have not read. One page of at most a
 * hundred rows is counted, so the badge reads "99+" from there; the till
 * never shows what a row says. The api answers 403 to anyone without Inbox
 * access, which is how the till knows to show nothing.
 */
export const INBOX_ATTENTION_PATH = '/inbox/conversations?tab=team&unread=true&replyable=true&limit=100';

export const inboxApi = {
  /** How many conversations wait for this person, up to one page. */
  attention: async (signal?: AbortSignal): Promise<number> => {
    const answer = await api.get<{ conversations?: unknown[] } | null>(INBOX_ATTENTION_PATH, { signal });
    return Array.isArray(answer?.conversations) ? answer.conversations.length : 0;
  },
  /**
   * A one-minute, single-use sign-on into the Inbox for THIS till session
   * (S2-02's hand-off, as the Console entry mints one): the Inbox opens as
   * the person signed in here, and locking or signing out here reaches it.
   */
  handoff: () => api.post<unknown>('/auth/handoff', { app: 'inbox' }, { idempotencyKey: idemKey() }),
};

/**
 * The Inbox address a hand-off answer names, or an error. Only an http(s)
 * address with no credentials in it and a hand-off fragment is taken: the
 * till opens what this returns in a new tab.
 */
export function inboxLaunchUrl(issued: unknown): string {
  const launchUrl = typeof issued === 'object' && issued !== null && 'launchUrl' in issued
    ? (issued as { launchUrl: unknown }).launchUrl : null;
  try {
    if (typeof launchUrl !== 'string') throw new Error();
    const authority = /^https?:\/\/([^/?#]*)/i.exec(launchUrl)?.[1];
    const parsed = new URL(launchUrl);
    const fragment = new URLSearchParams(parsed.hash.slice(1));
    if (!authority || authority.includes('@') || !['http:', 'https:'].includes(parsed.protocol)
      || parsed.username || parsed.password || !fragment.get('handoff')?.trim()) throw new Error();
    return launchUrl;
  } catch {
    throw new Error('The Inbox has no address on this deployment yet.');
  }
}
