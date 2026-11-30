import { useEffect, useState } from 'react';
import { InboxAttentionPoll } from '@oto/shared/inbox-attention';
import { ApiError } from '@/api/client';
import { inboxApi } from '@/api/platform';
import { useSession } from '@/auth/SessionContext';

/** The answers that mean "not for this session": show nothing until the session changes. */
const NOT_FOR_THIS_SESSION = new Set([401, 403, 423]);

/**
 * SCRUM-1089 — THE INBOX TILE'S COUNT: how many Inbox conversations wait for
 * the person signed in here, the one count the till's Messages badge and the
 * Inbox tab's title show (`GET /inbox/attention`, kept current by the shared
 * poll). Read at once, then every minute, only while the launcher is signed
 * in, unlocked, in front, and the person reads the Inbox
 * (`inbox:conversation:read`) and holds its door (`app:inbox:access`, the
 * tile's own grant); coming back to the front reads at once, at
 * most once every fifteen seconds. A refusal (401, 403, 423) shows nothing
 * and stops until the session changes; a read that fails keeps the last
 * count and waits longer before the next. Nought when there is nothing to
 * show.
 */
export function useInboxAttention(): number {
  const { state, locked, has, me } = useSession();
  const allowed = state === 'signed-in' && !locked && has('inbox:conversation:read') && has('app:inbox:access');
  const who = me?.account.id ?? null;
  const [count, setCount] = useState(0);

  useEffect(() => {
    setCount(0);
    if (!allowed) return;
    let live = true;
    const visible = () => document.visibilityState === 'visible';
    const poll = new InboxAttentionPoll({
      read: async () => (await inboxApi.attention()).unread,
      refused: (failure) => failure instanceof ApiError && NOT_FOR_THIS_SESSION.has(failure.status),
      visible,
      onCount: (n) => {
        if (live) setCount(n);
      },
      timed: 'in-front',
    });
    poll.start();
    const onVisible = () => poll.visibility();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      poll.stop();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [allowed, who]);

  return allowed ? count : 0;
}
