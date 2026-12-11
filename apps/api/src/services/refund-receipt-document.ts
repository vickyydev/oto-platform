import { and, asc, eq } from 'drizzle-orm';
import { account, branch, employee, operator, partySettlement, refund, sale } from '@oto/db';
import { refundReceiptDocument, type SaleReceiptDocument, type TaxBreakdown } from '@oto/shared';
import type { Exec } from './tx';

/**
 * SCRUM-1209 — what a refund receipt says, built from the refund's saved row
 * when the box asks for it (`buildPrintDocument`), as the End of Day receipt
 * is (`end-of-day-receipt.ts`). The paper is `refundReceiptDocument` in
 * `@oto/shared`, on the receipt template every box already draws.
 */

/** The member of staff as the sale receipt names them: nickname, else name, never a phone. */
async function staffNameOf(db: Exec, accountId: string | null): Promise<string | null> {
  if (!accountId) return null;
  const [row] = await db
    .select({ name: employee.name, nickname: employee.nickname })
    .from(account)
    .leftJoin(employee, eq(employee.id, account.employeeId))
    .where(eq(account.id, accountId))
    .limit(1);
  return row?.nickname ?? row?.name ?? null;
}

/** The receipt for one refund; null when there is no such refund (or it is not this operator's). */
export async function refundReceiptDocumentOf(
  db: Exec,
  operatorId: string,
  refundId: string,
  copy: boolean,
  /** SCRUM-1209 — the cash refund's drawer copy: DRAWER COPY at its head, lines to sign at its foot. */
  drawerCopy = false,
): Promise<{ kind: 'receipt'; data: SaleReceiptDocument } | null> {
  const [row] = await db
    .select()
    .from(refund)
    .where(and(eq(refund.id, refundId), eq(refund.operatorId, operatorId)))
    .limit(1);
  if (!row) return null;
  const [saleRow] = await db.select().from(sale).where(eq(sale.id, row.saleId)).limit(1);
  if (!saleRow) return null;
  const [place] = await db
    .select({ operatorName: operator.name, branchName: branch.name, legalName: branch.legalName, taxBranchNumber: branch.taxBranchNumber, taxId: branch.taxId, timezone: branch.timezone })
    .from(branch)
    .innerJoin(operator, eq(operator.id, branch.operatorId))
    .where(eq(branch.id, row.branchId))
    .limit(1);
  // What the sale's refunds had given back once this one was recorded: this
  // one and every one before it, so a copy printed later says the same.
  const all = await db
    .select({
      id: refund.id,
      amountSatang: refund.amountSatang,
      retainedPartyDepositSatang: refund.retainedPartyDepositSatang,
      createdAt: refund.createdAt,
    })
    .from(refund)
    .where(eq(refund.saleId, row.saleId))
    .orderBy(asc(refund.createdAt), asc(refund.id));
  let refundedSoFarSatang = 0;
  let keptByPartySatang = 0;
  for (const earlier of all) {
    refundedSoFarSatang += earlier.amountSatang;
    keptByPartySatang += earlier.retainedPartyDepositSatang;
    if (earlier.id === row.id) break;
  }
  // SCRUM-1208 — a party settlement's gross carries the deposit paid in the
  // OTO App; what this sale took at the till is the rest of it.
  const [settlement] = await db
    .select({ depositSatang: partySettlement.depositSatang })
    .from(partySettlement)
    .where(eq(partySettlement.saleId, row.saleId))
    .limit(1);
  // A part-paid sale closed by its refund (closed as void) gave back all it took.
  const paidSatang =
    saleRow.status === 'voided'
      ? refundedSoFarSatang
      : Math.max(0, saleRow.grossSatang - (settlement?.depositSatang ?? 0));
  return refundReceiptDocument({
    legalName: place?.legalName ?? null,
    taxBranchNumber: place?.taxBranchNumber ?? null,
    taxId: place?.taxId ?? null,
    operatorName: place?.operatorName ?? null,
    branchName: place?.branchName ?? null,
    timezone: place?.timezone ?? saleRow.timezone,
    refundNumber: row.number,
    originalReceiptNumber: saleRow.receiptNumber,
    at: row.createdAt,
    staffName: await staffNameOf(db, row.createdByAccountId),
    lines: row.lines ?? [],
    amountSatang: row.amountSatang,
    saleGrossSatang: saleRow.grossSatang,
    saleTaxBreakdown: (saleRow.taxBreakdown ?? null) as TaxBreakdown | null,
    slices: row.tenderAllocation ?? [],
    reason: row.reason,
    note: row.note,
    paidSatang,
    refundedSoFarSatang,
    keptByPartySatang,
    copy,
    drawerCopy,
  });
}
