import { useEffect, useState } from 'react';
import { INBOX_ATTENTION_POLL_MS, InboxAttentionPoll } from '@oto/shared';
import { ApiError } from '@/api/client';
import { inboxApi } from '@/api/inbox';
import { useOperator } from '@/auth/OperatorContext';

/** How often the till asks the Inbox for its count (the shared cadence, SCRUM-1089). */
export const INBOX_ATTENTION_MS = INBOX_ATTENTION_POLL_MS;
/** The answers that mean "not for this session": show nothing, ask again only after the next unlock. */
const NOT_FOR_THIS_SESSION = new Set([401, 403, 423]);

/**
 * SCRUM-1087 — THE MESSAGES BADGE, FROM THE REAL INBOX.
 *
 * How many Inbox conversations wait for the person signed in at this till
 * (`api/inbox.ts`; SCRUM-1089: the one count the launcher's tile and the
 * Inbox tab's title show too, kept current by the shared poll
 * `InboxAttentionPoll`): read at once, then every minute, only while
 * somebody is signed in, the till is unlocked, the account can read the
 * Inbox and holds its app door (`app:inbox:access`, which the button's
 * hand-off asks too: without it the badge would count chats the person
 * cannot open), and the page is in front. A page coming back to the front reads at
 * once, at most once every fifteen seconds. A refusal (401, 403, 423) shows
 * nothing and stops the reading until the till is unlocked again or another
 * person signs in; a read that simply fails keeps the last count and waits
 * twice as long before the next, up to five minutes, back to a minute after
 * the first that answers. No sound, and nothing about a conversation but the
 * count reaches the till.
 */
export function useInboxAttention(): number {
  const { operator, locked, can } = useOperator();
  const allowed = operator !== null && !locked && can('inbox:conversation:read') && can('app:inbox:access');
  const operatorId = operator?.id ?? null;
  const [count, setCount] = useState(0);

  useEffect(() => {
    setCount(0);
    if (!allowed) return;
    let live = true;
    const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';
    const poll = new InboxAttentionPoll({
      read: () => inboxApi.attention(),
      refused: (failure) => failure instanceof ApiError && NOT_FOR_THIS_SESSION.has(failure.status),
      visible,
      onCount: (n) => {
        if (live) setCount(n);
      },
      timed: 'in-front',
    });
    poll.start();
    const onVisible = () => poll.visibility();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      poll.stop();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, [allowed, operatorId]);

  return allowed ? count : 0;
}
