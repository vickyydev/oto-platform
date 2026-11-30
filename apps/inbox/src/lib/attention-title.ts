import { InboxAttentionPoll, inboxTitle } from '@oto/shared/inbox-attention';

/** The page's own name (`index.html`), kept in front of the count: `(3) OTO Inbox` (decision D10). */
export const INBOX_PAGE_TITLE = 'OTO Inbox';

/** The answers that mean "not for this session": the plain title, and no more reads until the session changes. */
const NOT_FOR_THIS_SESSION = new Set([401, 403, 423]);

export interface AttentionTitleDeps {
  /** One count-only read (`GET /inbox/attention`). */
  read: () => Promise<number>;
  /** Whether the tab is in view. */
  visible: () => boolean;
  /** Where the title goes (`document.title`). */
  setTitle: (title: string) => void;
}

export interface AttentionTitle {
  /** The list's own answer arrived, with its `attention`: the title follows it, and it counts as a read. */
  fromList: (unread: number | null | undefined) => void;
  /** A read or a write the person made: one re-read about three seconds after the last. */
  settle: () => void;
  /** The tab came into view or left it. */
  visibility: () => void;
  /** The workspace closed: no more reads, and the plain title. */
  stop: () => void;
}

/**
 * SCRUM-1089 — THE INBOX TAB'S TITLE CARRIES THE COUNT: `(3) OTO Inbox`,
 * `(99+) OTO Inbox`, or `OTO Inbox` at nought — the one count the till's
 * Messages badge and the launcher's Inbox tile show (plan
 * `inbox-access/NOTIFY_PLAN.md` §3.3). In view, it follows the list's own
 * answer on the list's existing refresh, with no call of its own. Hidden, it
 * reads only the count, once a minute, so the title moves while the person
 * works in another tab. After a read or a write, one re-read about three
 * seconds after the last click, never two at once, none within five seconds
 * of the last. A refusal leaves the plain title and stops. The shared poll
 * (`@oto/shared/inbox-attention`) keeps that cadence.
 */
export function createAttentionTitle(deps: AttentionTitleDeps): AttentionTitle {
  let shown: string | null = null;
  const show = (n: number) => {
    const title = inboxTitle(INBOX_PAGE_TITLE, n);
    if (title === shown) return;
    shown = title;
    deps.setTitle(title);
  };
  const poll = new InboxAttentionPoll({
    read: deps.read,
    refused: (err) => {
      const status = (err as { status?: unknown } | null)?.status;
      return typeof status === 'number' && NOT_FOR_THIS_SESSION.has(status);
    },
    visible: deps.visible,
    onCount: show,
    timed: 'hidden',
  });
  poll.start();
  return {
    fromList: (unread) => poll.fromList(unread),
    settle: () => poll.settle(),
    visibility: () => poll.visibility(),
    stop: () => {
      poll.stop();
      show(0);
    },
  };
}
