import { useEffect, useState } from 'react';
import { ApiError } from '@/api/client';
import { inboxApi } from '@/api/inbox';
import { useOperator } from '@/auth/OperatorContext';

/** How often the till asks the Inbox for its count. */
export const INBOX_ATTENTION_MS = 60_000;
/** The answers that mean "not for this session": show nothing, ask again only after the next unlock. */
const NOT_FOR_THIS_SESSION = new Set([401, 403, 423]);

/**
 * SCRUM-1087 — THE MESSAGES BADGE, FROM THE REAL INBOX.
 *
 * How many Inbox conversations wait for the person signed in at this till
 * (`api/inbox.ts`): read at once, then every minute, only while somebody is
 * signed in, the till is unlocked, the account can read the Inbox, and the
 * page is in front. A page coming back to the front reads at once. A refusal
 * (401, 403, 423) shows nothing and stops the reading until the till is
 * unlocked again or another person signs in; a read that simply fails keeps
 * the last count and tries again next minute. No sound, and nothing about a
 * conversation but the count reaches the till.
 */
export function useInboxAttention(): number {
  const { operator, locked, can } = useOperator();
  const allowed = operator !== null && !locked && can('inbox:conversation:read');
  const operatorId = operator?.id ?? null;
  const [count, setCount] = useState(0);

  useEffect(() => {
    setCount(0);
    if (!allowed) return;
    let live = true;
    let stopped = false;
    let busy = false;
    const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';
    const read = () => {
      if (!live || stopped || busy || !visible()) return;
      busy = true;
      void inboxApi.attention().then((n) => {
        if (live && !stopped) setCount(n);
      }).catch((failure: unknown) => {
        if (failure instanceof ApiError && NOT_FOR_THIS_SESSION.has(failure.status)) {
          stopped = true;
          if (live) setCount(0);
        }
      }).finally(() => { busy = false; });
    };
    read();
    const timer = setInterval(read, INBOX_ATTENTION_MS);
    // A Node timer would hold a test's process open; a browser's is a number.
    (timer as unknown as { unref?: () => void }).unref?.();
    const onVisible = () => { if (visible()) read(); };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      clearInterval(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, [allowed, operatorId]);

  return allowed ? count : 0;
}
