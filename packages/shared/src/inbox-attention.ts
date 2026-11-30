/**
 * SCRUM-1089 — ONE COUNT FOR THE TILL'S MESSAGES BADGE, THE LAUNCHER'S INBOX
 * TILE AND THE INBOX TAB'S TITLE: the conversations the person can see,
 * still active, able to take a reply, with a guest line after their own read
 * marker (`GET /inbox/attention`; the Team tab with Unread and "Hide till
 * notices" on). Counted up to the cap; each surface shows "99+" from there
 * and nothing at nought. The cadence below is shared, so the three apps
 * cannot drift apart (plan `inbox-access/NOTIFY_PLAN.md` §3.2-§3.3).
 */
export const INBOX_ATTENTION_CAP = 100;
/** A count read at most this often by a timer (the till, the launcher, a hidden Inbox tab). */
export const INBOX_ATTENTION_POLL_MS = 60_000;
/** The Inbox list's own refresh, which carries the count while its tab is in view. */
export const INBOX_ATTENTION_MIN_MS = 30_000;
/** A re-read after the person's own click waits this long after the last click. */
export const INBOX_ATTENTION_SETTLE_MS = 3_000;
/** ...and is dropped when the last read was this recent. */
export const INBOX_ATTENTION_GAP_MS = 5_000;
/** Coming back to the front reads at once, at most this often. */
export const INBOX_ATTENTION_FRONT_MS = 15_000;
/** A read that fails doubles the wait, up to this. */
export const INBOX_ATTENTION_BACKOFF_MAX_MS = 5 * 60_000;

/** The wait before the next timed read after `failures` failed reads in a row (0: the plain cadence). */
export function inboxAttentionDelay(failures: number): number {
  const steps = Math.max(0, Math.min(failures, 16));
  return Math.min(INBOX_ATTENTION_POLL_MS * 2 ** steps, INBOX_ATTENTION_BACKOFF_MAX_MS);
}

/** The badge's words: nothing at nought, the number, or "99+" from the cap. */
export function inboxBadgeLabel(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return n >= INBOX_ATTENTION_CAP ? '99+' : String(Math.floor(n));
}

/** A page title carrying the count: `(3) OTO Inbox`, `(99+) OTO Inbox`, or the plain name at nought. */
export function inboxTitle(base: string, n: number): string {
  const label = inboxBadgeLabel(n);
  return label === null ? base : `(${label}) ${base}`;
}

// --- The poll -------------------------------------------------------------------------

/**
 * SCRUM-1089 — HOW THE TILL, THE LAUNCHER AND THE INBOX TAB KEEP THEIR UNREAD
 * COUNT CURRENT, without flooding the api: one small poll of
 * `GET /inbox/attention`, the same in all three, so the cadence cannot drift
 * apart (plan `inbox-access/NOTIFY_PLAN.md` §3.3). Framework-free: each app
 * wraps it in its own hook and feeds it the page's visibility.
 *
 *   - A timed read at most once a minute: while the page is in front (the
 *     till, the launcher — `timed: 'in-front'`), or only while it is hidden
 *     (an Inbox tab, whose list answer carries the count while it is in view
 *     — `timed: 'hidden'`, and `fromList`).
 *   - Coming back to the front reads at once, at most once every 15 s
 *     (`in-front` only).
 *   - After the person's own click (`settle`): one read about 3 s after the
 *     last click, dropped when the last read was under 5 s ago.
 *   - Never two reads in flight.
 *   - A read that fails keeps the last count and doubles the wait, up to 5
 *     minutes; the first answer brings the minute back.
 *   - A refusal (`refused`: the session is gone, locked, or has no Inbox
 *     reading) shows nought and stops for good; a new session starts a new
 *     poll.
 */
export interface InboxAttentionPollOptions {
  /** One read of the count (`GET /inbox/attention`). */
  read: () => Promise<number>;
  /** Whether a failed read is a refusal that stops the poll (401, 403, 423). */
  refused: (err: unknown) => boolean;
  /** Whether the page is in front now. */
  visible: () => boolean;
  /** The count to show; nought after a refusal. */
  onCount: (n: number) => void;
  /** When the timer reads: while the page is in front, or only while it is hidden. */
  timed: 'in-front' | 'hidden';
  /** The clock (tests pin it). */
  now?: () => number;
}

type Timer = ReturnType<typeof setTimeout>;

/** A timer that does not hold a test's Node process open; a browser's is a number. */
function unref(timer: Timer): Timer {
  (timer as unknown as { unref?: () => void }).unref?.();
  return timer;
}

export class InboxAttentionPoll {
  private timer: Timer | null = null;
  private settleTimer: Timer | null = null;
  private inFlight = false;
  private failures = 0;
  private lastRead = Number.NEGATIVE_INFINITY;
  private stopped = false;
  private started = false;

  constructor(private readonly o: InboxAttentionPollOptions) {}

  private now(): number {
    return this.o.now ? this.o.now() : Date.now();
  }

  /** True once a refusal (or `stop`) ended it. */
  get done(): boolean {
    return this.stopped;
  }

  /**
   * Begin: in front, a read at once (the till, the launcher); otherwise the
   * timer. A `hidden` poll never reads at once: the Inbox list's first answer
   * carries the count.
   */
  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    if (this.o.timed === 'in-front' && this.o.visible()) this.readNow();
    else this.schedule();
  }

  /** End: no further read, no further count. */
  stop(): void {
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
    if (this.settleTimer !== null) clearTimeout(this.settleTimer);
    this.timer = null;
    this.settleTimer = null;
  }

  /** The page came to the front or went to the back. */
  visibility(): void {
    if (this.stopped || !this.started) return;
    if (this.o.timed === 'in-front' && this.o.visible() && this.now() - this.lastRead >= INBOX_ATTENTION_FRONT_MS) this.readNow();
  }

  /** A count that came another way (the Inbox list's own answer): shown, and counted as a read. */
  fromList(n: number | null | undefined): void {
    if (this.stopped || typeof n !== 'number' || !Number.isFinite(n)) return;
    this.lastRead = this.now();
    this.failures = 0;
    this.o.onCount(n);
  }

  /** The person read or changed something: one read about three seconds after the last such click. */
  settle(): void {
    if (this.stopped || !this.started) return;
    if (this.settleTimer !== null) clearTimeout(this.settleTimer);
    this.settleTimer = unref(
      setTimeout(() => {
        this.settleTimer = null;
        if (this.now() - this.lastRead < INBOX_ATTENTION_GAP_MS) return;
        this.readNow();
      }, INBOX_ATTENTION_SETTLE_MS),
    );
  }

  private timedReadDue(): boolean {
    return this.o.timed === 'in-front' ? this.o.visible() : !this.o.visible();
  }

  private schedule(): void {
    if (this.stopped) return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = unref(
      setTimeout(() => {
        this.timer = null;
        if (this.timedReadDue()) this.readNow();
        else this.schedule();
      }, inboxAttentionDelay(this.failures)),
    );
  }

  private readNow(): void {
    if (this.stopped || this.inFlight) return;
    this.inFlight = true;
    this.lastRead = this.now();
    void this.o
      .read()
      .then(
        (n) => {
          if (this.stopped) return;
          this.failures = 0;
          this.o.onCount(n);
        },
        (err: unknown) => {
          if (this.stopped) return;
          if (this.o.refused(err)) {
            this.stop();
            this.o.onCount(0);
            return;
          }
          this.failures += 1;
        },
      )
      .finally(() => {
        this.inFlight = false;
        this.schedule();
      });
  }
}
