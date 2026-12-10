import type { PrintKind } from '@oto/shared';
import { jobStateOf, REPRINT_LOOKBACK_MS, type JobStateView, type PrintJobLike } from './printingState';
import { PRINT_KIND_LABEL } from './salePrinting';

/**
 * SCRUM-1209 — A REFUND'S RECEIPT, IN THE TILL'S PRINT WORDS.
 *
 * Every refund queues one receipt at the till it was made at: a `receipt`
 * job naming the refund (`subjectType: 'refund'`), listed with the sale's own
 * paper on the sale read. These are the rules History's refund card reads it
 * by, with no React in them so a test can read every case: the newest job's
 * state in the four words the Printing panel uses (`jobStateOf`), and the
 * ORIGINAL job a "Print refund receipt again" copies.
 */

export const REFUND_RECEIPT_LABEL = 'Refund receipt';
export const PRINT_REFUND_RECEIPT_AGAIN = 'Print refund receipt again';

/**
 * SCRUM-1209 — a cash refund prints a second paper for the drawer, signed by
 * the guest and the member of staff (`subjectType: 'refund_drawer'`). History
 * names it on its own line, with its own Print again.
 */
export const REFUND_DRAWER_COPY_LABEL = 'Drawer copy';
export const PRINT_DRAWER_COPY_AGAIN = 'Print drawer copy again';

/** Which of a refund's two papers: the customer's receipt, or the drawer's signed copy. */
export type RefundPaper = 'refund' | 'refund_drawer';

/** What a print job is called on screen: a refund's receipt by its own name, anything else by its kind. */
export function printJobLabel(job: { kind: PrintKind; subjectType?: string | null }): string {
  if (job.kind === 'receipt' && job.subjectType === 'refund_drawer') return `${REFUND_RECEIPT_LABEL} — ${REFUND_DRAWER_COPY_LABEL.toLowerCase()}`;
  return job.kind === 'receipt' && job.subjectType === 'refund' ? REFUND_RECEIPT_LABEL : PRINT_KIND_LABEL[job.kind];
}

export interface RefundJobLike extends PrintJobLike {
  subjectType: string | null;
  subjectId: string | null;
  reprintOf: string | null;
}

/** One refund's receipt jobs (or, with `paper`, its drawer copy's), oldest first. */
export function refundReceiptJobs<T extends RefundJobLike>(jobs: readonly T[], refundId: string, paper: RefundPaper = 'refund'): T[] {
  return jobs
    .filter((j) => j.subjectType === paper && j.subjectId === refundId && j.kind === 'receipt')
    .sort((a, b) => Date.parse(a.queuedAt) - Date.parse(b.queuedAt));
}

export interface RefundReceiptStatus {
  /** The newest job's state: "Waiting — not printed yet", "Printed", … */
  view: JobStateView;
  /** The original job, for "Print again" (a copy always names the original). */
  rootJobId: string;
  /** How many times it has gone to a printer, the original included. */
  copies: number;
}

/** Where one refund's receipt (or its drawer copy) stands; null when none was queued for it. */
export function refundReceiptStatus(
  jobs: readonly RefundJobLike[],
  refundId: string,
  paper: RefundPaper = 'refund',
): RefundReceiptStatus | null {
  const mine = refundReceiptJobs(jobs, refundId, paper);
  const newest = mine[mine.length - 1];
  if (!newest) return null;
  const root = mine.find((j) => j.reprintOf === null)?.id ?? newest.reprintOf ?? newest.id;
  return { view: jobStateOf(newest), rootJobId: root, copies: mine.length };
}

/**
 * History reads the sale again by itself while a refund receipt is Waiting,
 * or was Sent, not confirmed in the last ten minutes, as it does for a copy
 * (`reprintsAwaitingPrinter`), so "Waiting" turns into what the box reported.
 */
export function refundReceiptsAwaitingPrinter(jobs: readonly RefundJobLike[], now: number): boolean {
  return jobs.some((job) => {
    if ((job.subjectType !== 'refund' && job.subjectType !== 'refund_drawer') || job.kind !== 'receipt') return false;
    const state = jobStateOf(job).state;
    if (state === 'waiting') return now - Date.parse(job.queuedAt) <= REPRINT_LOOKBACK_MS;
    return state === 'sent_unconfirmed' && now - Date.parse(job.queuedAt) <= REPRINT_LOOKBACK_MS;
  });
}

/** What a till that has no receipt printer is told when its refund receipt copy cannot print. */
export const REFUND_RECEIPT_NOT_PRINTED_HERE = 'Refund receipt not printed — no receipt printer at this station';

/**
 * SCRUM-1208 — the flash after "Print refund receipt again", from the copy the
 * platform answered with: it prints at the till that pressed it, which may
 * have no receipt printer, and "sent" must not be said of paper that is not.
 */
export function refundReprintFlash(job: { status: string }, paper: RefundPaper = 'refund'): { tone: 'ok' | 'bad'; text: string } {
  const what = paper === 'refund_drawer' ? 'Drawer copy' : 'Refund receipt';
  return job.status === 'skipped'
    ? { tone: 'bad', text: paper === 'refund_drawer' ? `${what} not printed — no receipt printer at this station` : REFUND_RECEIPT_NOT_PRINTED_HERE }
    : { tone: 'ok', text: `${what} sent to the printer again` };
}
