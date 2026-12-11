import type { ReceiptCompanyDetails } from './receipt-company';
import { z } from 'zod';
import { formatTHB } from './money';
import { REFUND_ROUTES, REFUND_SLICE_STATUSES } from './refund';
import { refundReceiptDocument } from './refund-receipt';

/**
 * SCRUM-1200 — CANCELLING A PARTY BOOKING AT THE TILL, and what happens to its
 * deposit (the park's rule of 9 December: a manager decides each time).
 *
 *   - a party with no deposit taken at the POS is cancelled after a reason, by
 *     staff who may book (`pos:party:book`);
 *   - a party WITH deposits taken at the POS is cancelled only on a manager's
 *     decision (`PARTY_CANCEL_DECIDE_PERMISSION`, the permission a refund
 *     takes): one amount for the deposits together is handed back, from ฿0 to
 *     all of them, newest deposit first, each through its own tender; the rest
 *     is kept by the park and stays recorded as the payments it already is
 *     (never a credit or a voucher);
 *   - never a party that is settled, completed or under way, or one whose
 *     guests already have wristbands.
 */

/** Who decides on a deposit when a party is cancelled: the permission a refund takes. */
export const PARTY_CANCEL_DECIDE_PERMISSION = 'pos:refund:approve' as const;

export const PartyCancelBodySchema = z.object({
  branchId: z.string().uuid(),
  /** The till cancelling it: cash handed back leaves its drawer. */
  stationId: z.string().uuid(),
  /** The till's key for this cancellation: the same key again answers what it did. */
  cancellationId: z.string().uuid(),
  reason: z.string().trim().min(1).max(500),
  /** What is handed back of the deposits taken at the POS, together. Required when the party has any. */
  handBackSatang: z.number().int().min(0).optional(),
  /** The deposits taken at the POS, together, as the window showed them: a change since is refused. */
  expectedDepositSatang: z.number().int().min(0).optional(),
  actionId: z.string().max(200).optional(),
  /**
   * A manager's approval asked from this till (`party_cancel_deposit`) for an
   * account without the permission: approved in the OTO App for this party and
   * these amounts, it stands in for the manager at the till.
   */
  approvalRequestId: z.string().uuid().optional(),
});
export type PartyCancelBody = z.infer<typeof PartyCancelBodySchema>;

/** One slice of the money handed back, in the words History and the party page use. */
export const PartyCancellationSliceSchema = z.object({
  attemptId: z.string().nullable(),
  method: z.string(),
  methodCode: z.string().nullable(),
  route: z.enum(REFUND_ROUTES),
  amountSatang: z.number().int(),
  status: z.enum(REFUND_SLICE_STATUSES),
  fallback: z.enum(['cash']).nullable().optional(),
  detail: z.string().nullable().optional(),
});
export type PartyCancellationSlice = z.infer<typeof PartyCancellationSliceSchema>;

/** A party cancelled at the till: what went back, what was kept, who decided and when. */
export const PartyCancellationViewSchema = z.object({
  id: z.string(),
  reason: z.string(),
  businessDate: z.string(),
  cancelledAt: z.string(),
  cancelledBy: z.string().nullable(),
  /** The manager who decided on the deposit; null when there was none to decide on. */
  decidedBy: z.string().nullable(),
  depositSatang: z.number().int(),
  handedBackSatang: z.number().int(),
  keptSatang: z.number().int(),
  slices: z.array(PartyCancellationSliceSchema),
});
export type PartyCancellationView = z.infer<typeof PartyCancellationViewSchema>;

/** The refusals, in the till's words. Nothing is cancelled and nothing handed back on any of them. */
export const PARTY_CANCEL_REFUSALS = {
  ID_IN_USE: { code: 'PARTY_CANCEL_ID_IN_USE', message: 'That cancellation key was used for another party. Nothing was cancelled.' },
  ALREADY: { code: 'PARTY_CANCEL_ALREADY', message: 'This party is already cancelled.' },
  SETTLED: {
    code: 'PARTY_CANCEL_SETTLED',
    message: 'This party is settled at the POS, so it is not cancelled here: refund its bill instead. Nothing was cancelled.',
  },
  UNDER_WAY: {
    code: 'PARTY_CANCEL_UNDER_WAY',
    message: 'This party is under way or completed, so it is not cancelled. Nothing was cancelled.',
  },
  ARRIVED: {
    code: 'PARTY_CANCEL_GUESTS_ARRIVED',
    message: 'Guests of this party already have wristbands, so the party is not cancelled. Nothing was cancelled.',
  },
  TAB_MONEY: {
    code: 'PARTY_CANCEL_TAB_MONEY',
    message: 'Money was already taken on this party’s bill, so it is not cancelled here. Nothing was cancelled.',
  },
  QR_NEEDS_A_PERSON: {
    code: 'PARTY_CANCEL_QR_NEEDS_A_PERSON',
    message: 'A deposit QR on this party has a payment a person has to look at first. Nothing was cancelled.',
  },
  NEEDS_MANAGER: {
    code: 'PARTY_CANCEL_NEEDS_MANAGER',
    message:
      'This party has a deposit, so a manager decides what happens to it. Ask a manager from the till, or ask a manager to sign in at this till. Nothing was cancelled.',
  },
  APPROVAL_WAITING: {
    code: 'PARTY_CANCEL_APPROVAL_WAITING',
    message: 'No manager has decided on this request yet. Nothing was cancelled.',
  },
  APPROVAL_REFUSED: {
    code: 'PARTY_CANCEL_APPROVAL_REFUSED',
    message: 'A manager refused this cancellation. Nothing was cancelled.',
  },
  APPROVAL_OTHER: {
    code: 'PARTY_CANCEL_APPROVAL_MISMATCH',
    message: 'The manager approved something else (another party or other amounts). Ask again. Nothing was cancelled.',
  },
  HAND_BACK_REQUIRED: {
    code: 'PARTY_CANCEL_HAND_BACK_REQUIRED',
    message: 'Say how much of the deposit is handed back (฿0 keeps all of it). Nothing was cancelled.',
  },
  HAND_BACK_TOO_MUCH: {
    code: 'PARTY_CANCEL_HAND_BACK_TOO_MUCH',
    message: 'That is more than the deposit taken at the till. Nothing was cancelled.',
  },
  HAND_BACK_BAHT: { code: 'PARTY_CANCEL_HAND_BACK_BAHT', message: 'Money handed back is whole baht. Nothing was cancelled.' },
  CHANGED: {
    code: 'PARTY_CANCEL_DEPOSIT_CHANGED',
    message: 'The deposit on this party changed since the window opened. Look again. Nothing was cancelled.',
  },
  UNAVAILABLE: {
    code: 'PARTY_CANCEL_UNAVAILABLE',
    message: 'The OTO App could not be reached, so the booking is not cancelled and nothing was handed back. Try again.',
  },
  REFUSED: { code: 'PARTY_CANCEL_REFUSED', message: 'The OTO App did not cancel the booking, so nothing was handed back.' },
} as const;

/** The approval kind a till sends for a cancellation's deposit, and what its payload carries. */
export const PARTY_CANCEL_APPROVAL_TYPE = 'party_cancel_deposit' as const;
export interface PartyCancelApprovalPayload {
  eventId: string;
  handBackSatang: number;
  depositSatang: number;
}

/** What the window says will happen, in plain words: how much goes back and how, how much the park keeps. */
export function partyCancelSummaryOf(input: {
  depositSatang: number;
  handBackSatang: number;
  /** The deposits taken at the POS, newest first, with their tender in words. */
  deposits: readonly { amountSatang: number; tender: string }[];
  baht: (satang: number) => string;
}): { back: string[]; kept: string | null; nothing: boolean } {
  const back: string[] = [];
  let left = Math.max(0, Math.min(input.handBackSatang, input.depositSatang));
  for (const d of input.deposits) {
    if (left <= 0) break;
    const slice = Math.min(left, d.amountSatang);
    back.push(`${input.baht(slice)} goes back by ${d.tender}`);
    left -= slice;
  }
  const keptSatang = Math.max(0, input.depositSatang - Math.min(input.handBackSatang, input.depositSatang));
  return {
    back,
    kept: keptSatang > 0 ? `${input.baht(keptSatang)} is kept by the park` : null,
    nothing: input.depositSatang === 0,
  };
}

/**
 * SCRUM-1200 — the paper for the money handed back when a party is cancelled:
 * the refund receipt (`refundReceiptDocument`) on the receipt template every
 * box already draws, with the DRAWER COPY and its lines to sign when cash goes
 * back. It names the booking instead of a sale, and its foot says what the
 * deposit was and what the park kept.
 */
export function partyCancelReceiptDocument(input: ReceiptCompanyDetails & {
  operatorName: string | null;
  branchName: string | null;
  timezone: string;
  bookingNumber: string | null;
  partyTitle: string | null;
  at: Date;
  staffName: string | null;
  depositSatang: number;
  handedBackSatang: number;
  keptSatang: number;
  slices: Parameters<typeof refundReceiptDocument>[0]['slices'];
  reason: string;
  copy: boolean;
  drawerCopy: boolean;
}): ReturnType<typeof refundReceiptDocument> {
  const doc = refundReceiptDocument({
    legalName: input.legalName,
    taxBranchNumber: input.taxBranchNumber,
    taxId: input.taxId,
    operatorName: input.operatorName,
    branchName: input.branchName,
    timezone: input.timezone,
    refundNumber: null,
    originalReceiptNumber: null,
    at: input.at,
    staffName: input.staffName,
    lines: [{ label: 'Deposit handed back', quantity: 1, grossSatang: input.handedBackSatang }],
    amountSatang: input.handedBackSatang,
    saleGrossSatang: 0,
    saleTaxBreakdown: null,
    slices: input.slices,
    reason: `Booking cancelled: ${input.reason.trim()}`,
    note: null,
    paidSatang: 0,
    refundedSoFarSatang: 0,
    copy: input.copy,
    drawerCopy: input.drawerCopy,
  });
  const sliceRows = (doc.data.tenders ?? []).slice(0, input.slices.filter((s) => s.amountSatang > 0).length);
  return {
    kind: 'receipt',
    data: {
      ...doc.data,
      taxInvoiceLines: [
        ...(doc.data.taxInvoiceLines ?? []),
        ...(input.bookingNumber ? [`Booking ${input.bookingNumber}`] : []),
        ...(input.partyTitle ? [input.partyTitle] : []),
      ],
      tenders: [
        ...sliceRows,
        { label: 'Deposit paid', amount: formatTHB(input.depositSatang) },
        { label: 'Kept by the park', amount: formatTHB(input.keptSatang) },
      ],
    },
  };
}
