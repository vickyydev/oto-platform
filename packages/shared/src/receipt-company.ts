export interface ReceiptCompanyDetails {
  legalName?: string | null;
  taxBranchNumber?: string | null;
  taxId?: string | null;
}

/** Optional so a box holding an older catalogue can still print its receipt. */
export function receiptCompanyLines(details: ReceiptCompanyDetails): string[] {
  const lines: string[] = [];
  if (details.legalName) lines.push(details.legalName);
  if (details.taxBranchNumber) lines.push(`Branch no. ${details.taxBranchNumber}`);
  if (details.taxId) lines.push(`Tax ID ${details.taxId}`);
  return lines;
}
