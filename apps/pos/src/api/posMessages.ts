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
  /**
   * Registered members by name or number, for a new text: the member
   * register's search and its permission (`pos:member:list`); a name and the
   * member's own number only.
   */
  members: (q: string) =>
    api.get<ApiResponse<'/pos-messages/members', 'get'>>(`${POS_MESSAGES_PATH}/members?q=${encodeURIComponent(q.trim())}`),
  /** The families inside the park now at this branch: the guardian, how many children, and whether the till can write to them. */
  inside: () => api.get<ApiResponse<'/pos-messages/inside', 'get'>>(`${POS_MESSAGES_PATH}/inside`),
  /** The newest pickup notice of each stay at this branch, for the Check-in board's cards (ids and states only). */
  pickupNotices: () => api.get<ApiResponse<'/pos-messages/pickup-notices', 'get'>>(`${POS_MESSAGES_PATH}/pickup-notices`),
  /** What "Send pickup notice" offers for one stay: the guardian, the number and which it is, the exact words. */
  pickupNotice: (checkinId: string) =>
    api.get<ApiResponse<'/pos-messages/pickup-notices/{checkinId}', 'get'>>(
      `${POS_MESSAGES_PATH}/pickup-notices/${encodeURIComponent(checkinId)}`,
    ),
  /**
   * Only ever called from the check-and-send window's Send button, with the
   * number and the words the window showed: the platform refuses (409,
   * nothing sent) when either is no longer what the stay gives.
   */
  sendPickupNotice: (
    input: { checkinId: string; notice: PickupNoticeKind; expectedPhone: string; expectedBody: string },
    key: string = idemKey(),
  ) =>
    api.post<ApiResponse<'/pos-messages/pickup-notices', 'post'>>(
      `${POS_MESSAGES_PATH}/pickup-notices`,
      { checkinId: input.checkinId, notice: input.notice, expectedPhone: input.expectedPhone, expectedBody: input.expectedBody },
      { idempotencyKey: key },
    ),
};

export type PickupNoticePreview = ApiResponse<'/pos-messages/pickup-notices/{checkinId}', 'get'>;
export type PickupNoticeOption = PickupNoticePreview['options'][number];
export type PickupNoticeKind = PickupNoticeOption['notice'];
export type PickupNoticeStatus = ApiResponse<'/pos-messages/pickup-notices', 'get'>['notices'][number];

export const PICKUP_NOTICE_LABEL: Record<PickupNoticeKind, string> = {
  please_collect: 'Please collect',
  time_almost_up: 'Time almost up',
};

/** Which number a pickup notice goes to, in the words the window shows under it. */
export const PICKUP_PHONE_SOURCE_LABEL: Record<NonNullable<PickupNoticePreview['recipient']>['source'], string> = {
  confirmed_on_form: 'The number confirmed on the Drop-Off form',
  registered_member: "No number confirmed on the form: the guardian's registered number",
};

/**
 * What a child's card says after a notice: "Pickup notice sent 14:05 · Please
 * collect", or "not sent" with the reason. Never "sent" for a refusal.
 */
export function pickupNoticeLine(n: PickupNoticeStatus, clock: (iso: string) => string): string {
  const what = PICKUP_NOTICE_LABEL[n.notice];
  const at = clock(n.createdAt);
  switch (n.state) {
    case 'delivered':
      return `Pickup notice delivered ${at} · ${what}`;
    case 'sent':
      return `Pickup notice sent ${at} · ${what}`;
    case 'not_sent':
      return `Pickup notice not sent ${at} · ${what}${n.reason ? `: ${n.reason}` : ''}`;
    default:
      return `Pickup notice sent ${at} · ${what} · no delivery report`;
  }
}

/** The kind of a message as the list names it: a pickup notice by its text and the child's first name. */
export function messageKindLabel(m: Pick<PosMessage, 'kind' | 'pickupNotice'>): string {
  if (m.pickupNotice) {
    const name = m.pickupNotice.childName ? ` · ${m.pickupNotice.childName}` : '';
    return `Pickup notice: ${PICKUP_NOTICE_LABEL[m.pickupNotice.notice]}${name}`;
  }
  return KIND_LABEL[m.kind];
}

export type PosRecipientRow = ApiResponse<'/pos-messages/members', 'get'>['members'][number];
export type InsideFamily = ApiResponse<'/pos-messages/inside', 'get'>['families'][number];

/** A search for a name needs at least this many characters (the api's limit). */
export const NAME_SEARCH_MIN = 2;

/** A term that reads as a phone number: the till looks it up exactly, as the counter does. */
export function looksLikePhone(term: string): boolean {
  const t = term.trim();
  return /^[+\d][\d\s().-]*$/.test(t) && t.replace(/\D/g, '').length >= 9;
}

export const INSIDE_KIND_LABEL: Record<InsideFamily['kinds'][number], string> = {
  visit: 'Visit',
  dropoff: 'Drop-Off',
  nanny: 'Nanny',
};

/** One plain line for a family inside: how many children and what they are here for. Never a child's name. */
export function insideLine(f: Pick<InsideFamily, 'children' | 'kinds'>): string {
  const kids = f.children === 1 ? '1 child' : `${f.children} children`;
  const why = f.kinds.map((k) => INSIDE_KIND_LABEL[k]).join(' and ');
  return why ? `${kids} · ${why}` : kids;
}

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
