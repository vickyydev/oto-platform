import { describe, expect, it } from 'vitest';
import {
  INBOX_ATTENTION_BACKOFF_MAX_MS,
  INBOX_ATTENTION_CAP,
  INBOX_ATTENTION_GAP_MS,
  INBOX_ATTENTION_MIN_MS,
  INBOX_ATTENTION_POLL_MS,
  INBOX_ATTENTION_SETTLE_MS,
  inboxAttentionDelay,
  inboxBadgeLabel,
  inboxTitle,
} from '../src/inbox-attention';
import { InboxAttentionSchema, InboxConversationListSchema } from '../src/inbox';

/**
 * SCRUM-1089 — one count for the till's Messages badge, the launcher's Inbox
 * tile and the Inbox tab's title: the words each shows and the cadence all
 * three keep, from one place.
 */
describe('SCRUM-1089 — the unread count’s words', () => {
  it('the badge says nothing at nought, the number below the cap, and 99+ from it', () => {
    expect(inboxBadgeLabel(0)).toBeNull();
    expect(inboxBadgeLabel(-1)).toBeNull();
    expect(inboxBadgeLabel(Number.NaN)).toBeNull();
    expect(inboxBadgeLabel(1)).toBe('1');
    expect(inboxBadgeLabel(99)).toBe('99');
    expect(inboxBadgeLabel(100)).toBe('99+');
    expect(inboxBadgeLabel(250)).toBe('99+');
  });

  it('the tab title keeps the page’s name and leads with the count', () => {
    expect(inboxTitle('OTO Inbox', 0)).toBe('OTO Inbox');
    expect(inboxTitle('OTO Inbox', 3)).toBe('(3) OTO Inbox');
    expect(inboxTitle('OTO Inbox', 100)).toBe('(99+) OTO Inbox');
  });

  it('the cadence: a minute, half a minute for the list, three seconds to settle, five apart', () => {
    expect(INBOX_ATTENTION_CAP).toBe(100);
    expect(INBOX_ATTENTION_POLL_MS).toBe(60_000);
    expect(INBOX_ATTENTION_MIN_MS).toBe(30_000);
    expect(INBOX_ATTENTION_SETTLE_MS).toBe(3_000);
    expect(INBOX_ATTENTION_GAP_MS).toBe(5_000);
  });

  it('a failed read doubles the wait, up to five minutes', () => {
    expect(inboxAttentionDelay(0)).toBe(60_000);
    expect(inboxAttentionDelay(1)).toBe(120_000);
    expect(inboxAttentionDelay(2)).toBe(240_000);
    expect(inboxAttentionDelay(3)).toBe(INBOX_ATTENTION_BACKOFF_MAX_MS);
    expect(inboxAttentionDelay(40)).toBe(300_000);
  });

  it('the answer is 0 to 100; the list may carry it', () => {
    expect(InboxAttentionSchema.parse({ unread: 0 })).toEqual({ unread: 0 });
    expect(InboxAttentionSchema.parse({ unread: 100 })).toEqual({ unread: 100 });
    expect(() => InboxAttentionSchema.parse({ unread: 101 })).toThrow();
    expect(() => InboxAttentionSchema.parse({ unread: -1 })).toThrow();
    const list = { conversations: [], nextCursor: null, tabCounts: {} };
    expect(InboxConversationListSchema.parse(list).attention).toBeUndefined();
    expect(InboxConversationListSchema.parse({ ...list, attention: { unread: 2 } }).attention).toEqual({ unread: 2 });
  });
});
