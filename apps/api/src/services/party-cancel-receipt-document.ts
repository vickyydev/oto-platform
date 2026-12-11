import { and, eq } from 'drizzle-orm';
import { account, branch, employee, operator, partyCancellation } from '@oto/db';
import { partyCancelReceiptDocument, type SaleReceiptDocument } from '@oto/shared';
import { getBranchEvent } from './otoapp-events';
import type { Exec } from './tx';

/**
 * SCRUM-1200 — what the paper for money handed back on a cancelled party says,
 * built from the cancellation's saved row when the box asks for it, as a
 * refund receipt is (`refund-receipt-document.ts`).
 */

export const PARTY_CANCEL_RECEIPT_SUBJECT = 'party_cancel';
export const PARTY_CANCEL_DRAWER_SUBJECT = 'party_cancel_drawer';

/** The paper for one cancellation, as it was recorded; null when there is none (or it is not this operator's). */
export async function partyCancelReceiptDocumentOf(
  db: Exec,
  operatorId: string,
  cancellationId: string,
  copy: boolean,
  drawerCopy: boolean,
): Promise<{ kind: 'receipt'; data: SaleReceiptDocument } | null> {
  const [row] = await db
    .select()
    .from(partyCancellation)
    .where(and(eq(partyCancellation.id, cancellationId), eq(partyCancellation.operatorId, operatorId)))
    .limit(1);
  if (!row) return null;
  const [place] = await db
    .select({ operatorName: operator.name, branchName: branch.name, legalName: branch.legalName, taxBranchNumber: branch.taxBranchNumber, taxId: branch.taxId, timezone: branch.timezone })
    .from(branch)
    .innerJoin(operator, eq(operator.id, branch.operatorId))
    .where(eq(branch.id, row.branchId))
    .limit(1);
  const [staff] = await db
    .select({ name: employee.name, nickname: employee.nickname })
    .from(account)
    .leftJoin(employee, eq(employee.id, account.employeeId))
    .where(eq(account.id, row.createdByAccountId))
    .limit(1);
  // The party's booking number and title, when the seam still has it; the paper prints without them otherwise.
  const party = await getBranchEvent(db, { branchId: row.branchId, eventId: row.otoappEventId }).catch(() => null);
  return partyCancelReceiptDocument({
    legalName: place?.legalName ?? null,
    taxBranchNumber: place?.taxBranchNumber ?? null,
    taxId: place?.taxId ?? null,
    operatorName: place?.operatorName ?? null,
    branchName: place?.branchName ?? null,
    timezone: place?.timezone ?? 'Asia/Bangkok',
    bookingNumber: party?.bookingNumber ?? null,
    partyTitle: party?.title ?? null,
    at: row.createdAt,
    staffName: staff?.nickname ?? staff?.name ?? null,
    depositSatang: row.depositSatang,
    handedBackSatang: row.handedBackSatang,
    keptSatang: row.keptSatang,
    slices: row.tenderAllocation ?? [],
    reason: row.reason,
    copy,
    drawerCopy,
  });
}
