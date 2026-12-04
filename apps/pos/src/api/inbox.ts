import type { ApiBody, ApiResponse } from '@oto/api-types';
import { INBOX_ATTENTION_CAP } from '@oto/shared';
import { withHandoffTarget } from '@oto/shared/handoff-target';
import { z } from 'zod';
import { api, idemKey } from './client';

/**
 * SCRUM-1087 — THE INBOX, AS THE TILL SEES IT: a count for the Messages
 * button, and a door into the Inbox app.
 *
 * SCRUM-1089: the count is the Inbox's one unread count, the same the
 * launcher's tile and the Inbox tab's title show (`GET /inbox/attention`):
 * every conversation this person may see, still active, that can take a
 * reply, with a customer message they have not read — the Team tab with
 * Unread and "Hide till notices" on, as before, now in one query instead of a
 * page of the list. Counted up to a hundred, so the badge reads "99+" from
 * there; the till never sees what a conversation says. The api answers 403 to
 * anyone without Inbox access, which is how the till knows to show nothing.
 */
export const INBOX_ATTENTION_PATH = '/inbox/attention';

export type PosInboxContext = ApiBody<'/inbox/pos-context', 'post'>;

export interface InboxPhoto {
  id: string;
  url: string;
}

const conversation = z.object({ conversationId: z.string().uuid() });
const file = z.object({ url: z.string().url(), contentType: z.string().nullable() });

export const inboxApi = {
  resolve: async (context: PosInboxContext): Promise<string> => {
    const result = await api.post<ApiResponse<'/inbox/pos-context', 'post'>>('/inbox/pos-context', context, { idempotencyKey: idemKey() });
    return conversation.parse(result).conversationId;
  },
  photos: async (id: string, before?: string) => {
    const page = await api.get<ApiResponse<'/inbox/conversations/{id}/messages', 'get'>>(
      `/inbox/conversations/${encodeURIComponent(id)}/messages${before ? '?before=' + encodeURIComponent(before) : ''}`,
    );
    const ids = new Set(page.messages.slice().reverse()
      .filter(m => m.direction === 'inbound' && m.authorKind === 'customer' && !m.redacted)
      .flatMap(m => m.mediaFileIds));
    const photos = await Promise.all([...ids].map(async (fileId): Promise<InboxPhoto | null> => {
      const result = file.parse(await api.get<ApiResponse<'/files/{id}/url', 'get'>>(`/files/${encodeURIComponent(fileId)}/url`));
      if (!/^image\/(jpeg|png|webp)$/i.test(result.contentType ?? '') || !/^https?:\/\//i.test(result.url)) return null;
      return { id: fileId, url: result.url };
    }));
    return { photos: photos.filter((photo): photo is InboxPhoto => photo !== null), olderCursor: page.olderCursor };
  },
  /** How many conversations wait for this person, up to the cap. */
  attention: async (signal?: AbortSignal): Promise<number> => {
    const answer = await api.get<ApiResponse<'/inbox/attention', 'get'> | null>(INBOX_ATTENTION_PATH, { signal });
    const unread = Number(answer?.unread ?? 0);
    return Number.isFinite(unread) ? Math.min(INBOX_ATTENTION_CAP, Math.max(0, unread)) : 0;
  },
  /**
   * A one-minute, single-use sign-on into the Inbox for THIS till session
   * (S2-02's hand-off, as the Console entry mints one): the Inbox opens as
   * the person signed in here, and locking or signing out here reaches it.
   */
  handoff: () => api.post<ApiResponse<'/auth/handoff', 'post'>>('/auth/handoff', { app: 'inbox' }, { idempotencyKey: idemKey() }),
};

/**
 * The Inbox address a hand-off answer names, or an error. Only an http(s)
 * address with no credentials in it and a hand-off fragment is taken: the
 * till opens what this returns in a new tab.
 */
export function inboxLaunchUrl(issued: unknown, conversationId?: string): string {
  const launchUrl = typeof issued === 'object' && issued !== null && 'launchUrl' in issued
    ? (issued as { launchUrl: unknown }).launchUrl : null;
  try {
    if (typeof launchUrl !== 'string') throw new Error();
    const authority = /^https?:\/\/([^/?#]*)/i.exec(launchUrl)?.[1];
    const parsed = new URL(launchUrl);
    const fragment = new URLSearchParams(parsed.hash.slice(1));
    if (!authority || authority.includes('@') || !['http:', 'https:'].includes(parsed.protocol)
      || parsed.username || parsed.password || !fragment.get('handoff')?.trim()) throw new Error();
    if (!conversationId) return launchUrl;
    return withHandoffTarget(launchUrl, '/?c=' + z.string().uuid().parse(conversationId));
  } catch {
    throw new Error('The Inbox has no address on this deployment yet.');
  }
}
