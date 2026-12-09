import { and, asc, eq, isNull } from 'drizzle-orm';
import { printJob, station } from '@oto/db';
import { writeJob, type SalePrintJobView } from './sale-printing';
import type { Tx } from './tx';

/**
 * SCRUM-1209 — A REFUND QUEUES ITS RECEIPT, ONCE, WHERE IT WAS MADE.
 *
 * Called by `refundSale` inside the refund's own transaction, after the
 * refund row is written: one `receipt` job naming the refund
 * (`subject_type = 'refund'`), on the receipt printer of the station the
 * refund was made at — the till that pressed Refund, which need not be the
 * till that sold. Written as every sale's paper is (`writeJob`): the box gets
 * a `test_print` command with `document: 'platform'` and fetches the paper by
 * the job's id (`refundReceiptDocumentOf`), so it prints on the receipt
 * template it already has.
 *
 * ONCE: the refund's first job is looked for before one is written, and its
 * action id is derived from the refund's id. A replayed press answers before
 * this is reached (`refundSale`'s action id), and the gateway's later answer
 * settles a slice without coming here, so neither makes a second receipt.
 * A copy is "Print refund receipt again" in History, through the existing
 * reprint route.
 *
 * The job carries no sale id: a box refuses a late FIRST print of a sale it
 * printed offline (`PRINTED_ON_BOX`), and a refund receipt is not that sale's
 * first print.
 *
 * A session at no till prints nothing and says nothing; the refund's card in
 * History then shows no refund receipt line.
 *
 * A station with no box, or no receipt printer: the refund stands, the job is
 * `skipped` where there is a box, and the note says no refund receipt was
 * printed, as a sale's printing notes do. Under a savepoint and never
 * throwing: the money is the fact; paper that cannot be queued is a note.
 */

export const REFUND_RECEIPT_SUBJECT = 'refund';

export const REFUND_RECEIPT_NO_PRINTER = 'Refund receipt not printed — no receipt printer at this station';

export interface RefundReceiptOutcome {
  job: SalePrintJobView | null;
  /** What the till says when no refund receipt is on its way; null when one is. */
  note: string | null;
}

export async function queueRefundReceipt(
  tx: Tx,
  q: {
    refundId: string;
    operatorId: string;
    branchId: string;
    /** The station the refund was made at. */
    stationId: string | null;
    actorAccountId: string;
    requestId?: string;
    now: Date;
  },
): Promise<RefundReceiptOutcome> {
  // A session at no till (a manager away from the counter) has no printer of
  // its own, and paper at some other till nobody is standing at helps nobody.
  if (!q.stationId) return { job: null, note: null };
  try {
    return await tx.transaction(async (sp): Promise<RefundReceiptOutcome> => {
      const [first] = await sp
        .select({ id: printJob.id, status: printJob.status })
        .from(printJob)
        .where(
          and(
            eq(printJob.subjectType, REFUND_RECEIPT_SUBJECT),
            eq(printJob.subjectId, q.refundId),
            isNull(printJob.reprintOf),
          ),
        )
        .orderBy(asc(printJob.queuedAt))
        .limit(1);
      if (first) return { job: null, note: first.status === 'skipped' ? REFUND_RECEIPT_NO_PRINTER : null };
      const [stationRow] = await sp
        .select()
        .from(station)
        .where(and(eq(station.id, q.stationId!), eq(station.operatorId, q.operatorId)))
        .limit(1);
      if (!stationRow || stationRow.branchId !== q.branchId) {
        return { job: null, note: 'Refund receipt not printed — this till is not at the sale’s park' };
      }
      if (!stationRow.boxId) {
        return { job: null, note: `Refund receipt not printed — ${stationRow.name} is not attached to a box` };
      }
      const job = await writeJob(
        sp,
        {
          operatorId: q.operatorId,
          branchId: q.branchId,
          saleId: null,
          stationRow,
          actorAccountId: q.actorAccountId,
          actionId: `refund:${q.refundId}:receipt`,
          ...(q.requestId ? { requestId: q.requestId } : {}),
          now: q.now,
        },
        { kind: 'receipt', subjectType: REFUND_RECEIPT_SUBJECT, subjectId: q.refundId },
        0,
      );
      return { job, note: job.status === 'skipped' ? REFUND_RECEIPT_NO_PRINTER : null };
    });
  } catch {
    return { job: null, note: 'The refund is recorded, but its receipt could not be queued' };
  }
}

/** What a replayed refund says about its receipt: the first answer's note, nothing written. */
export async function refundReceiptNotes(tx: Tx, refundId: string): Promise<string[]> {
  const [first] = await tx
    .select({ status: printJob.status })
    .from(printJob)
    .where(and(eq(printJob.subjectType, REFUND_RECEIPT_SUBJECT), eq(printJob.subjectId, refundId), isNull(printJob.reprintOf)))
    .orderBy(asc(printJob.queuedAt))
    .limit(1);
  return first?.status === 'skipped' ? [REFUND_RECEIPT_NO_PRINTER] : [];
}
