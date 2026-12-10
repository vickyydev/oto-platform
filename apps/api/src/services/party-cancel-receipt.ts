import { and, asc, eq, isNull } from 'drizzle-orm';
import { printJob, station } from '@oto/db';
import { PARTY_CANCEL_DRAWER_SUBJECT, PARTY_CANCEL_RECEIPT_SUBJECT } from './party-cancel-receipt-document';
import { writeJob, type SalePrintJobView } from './sale-printing';
import type { Tx } from './tx';

/**
 * SCRUM-1200 — THE PAPER FOR MONEY HANDED BACK WHEN A PARTY IS CANCELLED.
 *
 * Queued once, inside the cancellation's own transaction, on the receipt
 * printer of the till that cancelled it, as a sale's refund receipt is
 * (`queueRefundReceipt`): a `receipt` job naming the cancellation
 * (`subject_type = 'party_cancel'`), and, when cash goes back, its DRAWER COPY
 * with the lines to sign right behind it (`party_cancel_drawer`). The box
 * fetches the paper by the job's id (`partyCancelReceiptDocumentOf`,
 * `party-cancel-receipt-document.ts`) and draws
 * it on the receipt template it already has, so no box needs a new release.
 * Never throwing: the money is the fact; paper that cannot be queued is a note.
 */

export { PARTY_CANCEL_DRAWER_SUBJECT, PARTY_CANCEL_RECEIPT_SUBJECT };
export const PARTY_CANCEL_RECEIPT_NO_PRINTER = 'Refund receipt not printed — no receipt printer at this station';

export interface PartyCancelReceiptOutcome {
  job: SalePrintJobView | null;
  drawerJob: SalePrintJobView | null;
  /** What the till says when no receipt is on its way; null when one is. */
  note: string | null;
}

export async function queuePartyCancelReceipt(
  tx: Tx,
  q: {
    cancellationId: string;
    operatorId: string;
    branchId: string;
    stationId: string;
    actorAccountId: string;
    requestId?: string;
    now: Date;
    drawerCopy: boolean;
  },
): Promise<PartyCancelReceiptOutcome> {
  try {
    return await tx.transaction(async (sp): Promise<PartyCancelReceiptOutcome> => {
      const [first] = await sp
        .select({ id: printJob.id, status: printJob.status })
        .from(printJob)
        .where(
          and(
            eq(printJob.subjectType, PARTY_CANCEL_RECEIPT_SUBJECT),
            eq(printJob.subjectId, q.cancellationId),
            isNull(printJob.reprintOf),
          ),
        )
        .orderBy(asc(printJob.queuedAt))
        .limit(1);
      if (first) return { job: null, drawerJob: null, note: first.status === 'skipped' ? PARTY_CANCEL_RECEIPT_NO_PRINTER : null };
      const [stationRow] = await sp
        .select()
        .from(station)
        .where(and(eq(station.id, q.stationId), eq(station.operatorId, q.operatorId)))
        .limit(1);
      if (!stationRow || stationRow.branchId !== q.branchId) {
        return { job: null, drawerJob: null, note: 'Refund receipt not printed — this till is not at the party’s park' };
      }
      if (!stationRow.boxId) {
        return { job: null, drawerJob: null, note: `Refund receipt not printed — ${stationRow.name} is not attached to a box` };
      }
      const scope = {
        operatorId: q.operatorId,
        branchId: q.branchId,
        saleId: null,
        stationRow,
        actorAccountId: q.actorAccountId,
        actionId: `party-cancel:${q.cancellationId}:receipt`,
        ...(q.requestId ? { requestId: q.requestId } : {}),
        now: q.now,
      };
      const job = await writeJob(sp, scope, { kind: 'receipt', subjectType: PARTY_CANCEL_RECEIPT_SUBJECT, subjectId: q.cancellationId }, 0);
      const drawerJob = q.drawerCopy
        ? await writeJob(
            sp,
            { ...scope, actionId: `party-cancel:${q.cancellationId}:drawer` },
            { kind: 'receipt', subjectType: PARTY_CANCEL_DRAWER_SUBJECT, subjectId: q.cancellationId },
            1,
          )
        : null;
      return { job, drawerJob, note: job.status === 'skipped' ? PARTY_CANCEL_RECEIPT_NO_PRINTER : null };
    });
  } catch {
    return { job: null, drawerJob: null, note: 'The cancellation is recorded, but its refund receipt could not be queued' };
  }
}
