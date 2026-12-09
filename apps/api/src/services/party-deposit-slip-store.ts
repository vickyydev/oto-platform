import { and, asc, eq } from 'drizzle-orm';
import { auditLog } from '@oto/db';
import type { PartyDepositSlipDocument } from '@oto/shared';
import type { Exec } from './tx';

/**
 * SCRUM-1200 — WHERE A PARTY DEPOSIT'S SLIP IS KEPT.
 *
 * The slip is composed once, when the deposit is recorded, and kept on its
 * audit row (`party.deposit_slip`, naming the deposit's `party_payment`): an
 * append-only row that is never swept, as the record of a party confirmation
 * is read back from its own (`party-booking-confirmation.ts`). The print job
 * names the deposit (`subject_type = 'booking'`, the word for a party booking's
 * paper, so no CHECK moves), and the box fetches the slip by the job's id
 * (`buildPrintDocument`), so the original and every copy carry the figures as
 * they stood when the money was taken.
 */

export const PARTY_DEPOSIT_SLIP_ACTION = 'party.deposit_slip';
export const PARTY_DEPOSIT_SLIP_REPRINT_ACTION = 'party.deposit_slip_reprint';
/** A print job naming a deposit's slip: what it is about, and the deposit's id beside it. */
export const PARTY_DEPOSIT_SLIP_SUBJECT = 'booking';

export interface StoredDepositSlip {
  auditId: string;
  document: PartyDepositSlipDocument;
  /** The first print's job; null when the station had no box. */
  printJobId: string | null;
  status: 'printed' | 'no_printer';
  stationId: string | null;
}

/** The deposit's slip as it was composed, or null when none was. */
export async function storedDepositSlipOf(db: Exec, operatorId: string, depositId: string): Promise<StoredDepositSlip | null> {
  const [row] = await db
    .select({ id: auditLog.id, after: auditLog.after })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.operatorId, operatorId),
        eq(auditLog.action, PARTY_DEPOSIT_SLIP_ACTION),
        eq(auditLog.entityType, 'party_payment'),
        eq(auditLog.entityId, depositId),
      ),
    )
    .orderBy(asc(auditLog.createdAt), asc(auditLog.id))
    .limit(1);
  const after = (row?.after ?? null) as {
    document?: PartyDepositSlipDocument;
    printJobId?: string | null;
    status?: 'printed' | 'no_printer';
    stationId?: string | null;
  } | null;
  if (!row || !after?.document || after.document.kind !== 'receipt') return null;
  return {
    auditId: row.id,
    document: after.document,
    printJobId: after.printJobId ?? null,
    status: after.status ?? 'no_printer',
    stationId: after.stationId ?? null,
  };
}
