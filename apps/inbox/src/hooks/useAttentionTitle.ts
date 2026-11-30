import { useEffect, useMemo, useRef } from 'react';
import { inboxApi } from '@/api/inbox';
import { createAttentionTitle, type AttentionTitle } from '@/lib/attention-title';

/**
 * SCRUM-1089 — the Inbox tab's title with the person's unread count
 * (`lib/attention-title.ts`), for as long as the workspace is open for this
 * account. Answers the two things the workspace tells it: the list's own
 * answer, and a read or a write the person made.
 */
export function useAttentionTitle(accountId: string): Pick<AttentionTitle, 'fromList' | 'settle'> {
  const title = useRef<AttentionTitle | null>(null);

  useEffect(() => {
    const t = createAttentionTitle({
      read: async () => (await inboxApi.attention()).unread,
      visible: () => document.visibilityState === 'visible',
      setTitle: (next) => {
        document.title = next;
      },
    });
    title.current = t;
    const onVisible = () => t.visibility();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      t.stop();
      if (title.current === t) title.current = null;
    };
  }, [accountId]);

  return useMemo(
    () => ({
      fromList: (unread: number | null | undefined) => title.current?.fromList(unread),
      settle: () => title.current?.settle(),
    }),
    [],
  );
}
