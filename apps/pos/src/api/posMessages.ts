import type { ApiResponse } from '@oto/api-types';
import { ApiError, api, idemKey } from './client';

/**
 * SCRUM-733 — THE TILL'S MESSAGES TAB: what the till sent families of this
 * branch (Drop-Off checks, booking confirmations, texts written here), read
 * from the Inbox's storage, and a new text to a registered member by SMS.
 */
export const POS_MESSAGES_PATH = '/pos-messages';

export type PosMessage = ApiResponse<'/pos-messages/', 'get'>['messages'][number];
export type PosMessagePage = ApiResponse<'/pos-messages/', 'get'>;

/** At most this many characters in one text from the till (the api's limit). */
export const POS_MESSAGE_MAX = 600;

export const posMessagesApi = {
  list: (query: { q?: string; contactId?: string; cursor?: string; limit?: number } = {}) => {
    const params = new URLSearchParams();
    if (query.q?.trim()) params.set('q', query.q.trim());
    if (query.contactId) params.set('contactId', query.contactId);
    if (query.cursor) params.set('cursor', query.cursor);
    if (query.limit) params.set('limit', String(query.limit));
    const qs = params.toString();
    return api.get<ApiResponse<'/pos-messages/', 'get'>>(`${POS_MESSAGES_PATH}${qs ? `?${qs}` : ''}`);
  },
  /**
   * Only ever called from the check-and-send window's Send button.
   * `expectedPhone` is the number the window showed: the platform refuses
   * (409 RECIPIENT_CHANGED, nothing sent) when the member's number is not it.
   */
  send: (memberId: string, body: string, expectedPhone: string, key: string = idemKey()) =>
    api.post<ApiResponse<'/pos-messages/', 'post'>>(POS_MESSAGES_PATH, { memberId, body, expectedPhone }, { idempotencyKey: key }),
};

export const KIND_LABEL: Record<PosMessage['kind'], string> = {
  dropoff: 'Drop-Off',
  booking: 'Booking confirmation',
  till: 'Message',
};

/** The honest state, in the words the tab shows. Never "Sent" for a refusal. */
export function stateLabel(m: Pick<PosMessage, 'state'>): string {
  switch (m.state) {
    case 'delivered':
      return 'Delivered';
    case 'sent':
      return 'Sent';
    case 'not_sent':
      return 'Not sent';
    default:
      return 'No delivery report';
  }
}

export interface PosGuest {
  key: string;
  contactId: string | null;
  memberId: string | null;
  name: string | null;
  phone: string | null;
  last: PosMessage;
  count: number;
}

/** One row per guest, newest message first (the list arrives newest first). */
export function guestsOf(messages: readonly PosMessage[]): PosGuest[] {
  const byKey = new Map<string, PosGuest>();
  for (const m of messages) {
    const key = m.contactId ?? `message:${m.id}`;
    const seen = byKey.get(key);
    if (seen) {
      seen.count += 1;
      seen.memberId ??= m.memberId;
      continue;
    }
    byKey.set(key, { key, contactId: m.contactId, memberId: m.memberId, name: m.guestName, phone: m.phone, last: m, count: 1 });
  }
  return [...byKey.values()];
}

/** The send was refused because the member's number is no longer the one the window showed. */
export function recipientChanged(failure: unknown): boolean {
  return failure instanceof ApiError && failure.code === 'RECIPIENT_CHANGED';
}

/** Plain words for a send that did not complete. */
export function sendFailure(failure: unknown): string {
  if (failure && typeof failure === 'object' && 'status' in failure) {
    const status = (failure as { status: number }).status;
    if (status === 404) return 'Only a registered member can be sent a message from the till.';
    if (status === 403) return 'You do not have access to send messages from this till.';
  }
  return failure instanceof Error ? failure.message : 'The message could not be sent. Try again in a moment.';
}

/**
 * The newest text written on this tab, when the provider refused it: the
 * reason shown above the composer (for example while the sender name is not
 * registered for Thailand). Null when the newest one went out, or there is none.
 */
export function lastTillRefusal(messages: readonly PosMessage[]): PosMessage | null {
  const newest = messages.find((m) => m.kind === 'till');
  return newest?.state === 'not_sent' ? newest : null;
}

/**
 * The open guest's own newest text from this tab, when it was refused: what
 * the composer says above itself. `thread` is that guest's messages oldest
 * first; another guest's refusal is never told as this guest's.
 */
export function guestLastRefusal(thread: readonly PosMessage[]): PosMessage | null {
  return lastTillRefusal([...thread].reverse());
}
