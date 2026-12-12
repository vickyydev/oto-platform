import { receiptCompanyLines, type ReceiptCompanyDetails } from './receipt-company';
import { wallClockMinutesInTz } from './business-date';
import { isoDateInTz } from './dates';
import { formatTHB } from './money';
import type { RefundAllocationEntry, RefundLineEntry, RefundRoute, RefundSliceStatus } from './refund';
import { receiptTenderLabel, type SaleReceiptDocument } from './sale-print';
import { summarizeTax, type TaxBreakdown } from './tax';

/**
 * SCRUM-1209 — A REFUND PRINTS ITS OWN RECEIPT.
 *
 * The paper is the sale receipt's: the same `receipt` print kind, drawn by the
 * receipt template every counter box already has (`buildReceipt` in
 * `@oto/print`), so no box needs a new program to print it. Only fields that
 * template has always drawn are filled: the title under the park's header,
 * the small header lines, the number row with the time, "Served by", the
 * lines, VAT and TOTAL, the label/amount rows and the note.
 *
 * What it says: REFUND as the title; the operator and branch line the sale
 * receipt prints; the refund's own number (the station's existing refund
 * series, as History shows it); the ORIGINAL receipt's number beside the
 * refund's own date and time in the branch's zone; who made it; the lines it
 * paid back with their quantity and amount (a custom amount, which carries no
 * line, prints as one line of its amount); the VAT part of the amount when the
 * sale's receipt shows VAT; the total given back; how each slice of the money
 * goes back, in the till's own words for a card void or a gateway refund that
 * completes later; what the sale stands at after it (paid, refunded so far,
 * left); and the reason staff gave.
 *
 * Composed when the box asks for it, from the refund's saved row, so the
 * original and every copy carry the refund as it was recorded, and a gateway
 * slice reads as it stands when the paper is drawn.
 */

export interface RefundReceiptInput extends ReceiptCompanyDetails {
  operatorName: string | null;
  branchName: string | null;
  timezone: string;
  /** The refund's own number from the station's refund series. */
  refundNumber: string | null;
  /** The sale's receipt number: what the refund is named by. */
  originalReceiptNumber: string | null;
  /** When the refund was recorded. */
  at: Date;
  staffName: string | null;
  lines: readonly Pick<RefundLineEntry, 'label' | 'quantity' | 'grossSatang' | 'taxSatang' | 'restockOnly'>[];
  amountSatang: number;
  /** The sale's gross and its tax breakdown, for the VAT part of the refund. */
  saleGrossSatang: number;
  saleTaxBreakdown: TaxBreakdown | null;
  slices: readonly Pick<RefundAllocationEntry, 'method' | 'methodCode' | 'route' | 'status' | 'detail' | 'amountSatang'>[];
  reason: string;
  note: string | null;
  /** What the sale took, what its refunds gave back up to and including this one. */
  paidSatang: number;
  refundedSoFarSatang: number;
  /**
   * SCRUM-1208 — a party's deposit that stays with the party when its
   * settlement is refunded: not money this sale took at the till, so not in
   * `paidSatang`, and said on its own row.
   */
  keptByPartySatang?: number;
  copy: boolean;
  /**
   * SCRUM-1209 — the drawer's copy of a cash refund: the same paper, with
   * DRAWER COPY at its head and the lines to sign at its foot.
   */
  drawerCopy?: boolean;
}

/** SCRUM-1209 — the head of a cash refund's second paper, kept in the drawer. */
export const REFUND_DRAWER_COPY_TITLE = 'REFUND — DRAWER COPY';

/** The rule a signature is written on: short enough for a 58 mm head in the small size. */
const SIGN_HERE = '______________________';

/**
 * SCRUM-1209 — the drawer copy's foot, under the reason: the guest signs, the
 * member of staff writes their name and signs, and the refund's date and time.
 * One text block with line breaks, which every box's receipt template already
 * draws (`orderNote`, wrapped on its hard breaks), so no box needs a release.
 */
export function refundDrawerSignatureLines(dateTime: string): string[] {
  return [
    '',
    'Guest signature:',
    '',
    SIGN_HERE,
    '',
    'Staff name:',
    '',
    SIGN_HERE,
    '',
    'Staff signature:',
    '',
    SIGN_HERE,
    '',
    `Date and time: ${dateTime}`,
  ];
}

/** The till's words for a slice with no sentence of its own (`refundSliceWords` in the POS). */
export const REFUND_SLICE_WORDS: Record<RefundRoute, Record<RefundSliceStatus, string>> = {
  cash: { done: 'hand it back in cash', pending: 'hand it back in cash', failed: 'hand it back in cash' },
  terminal_void: {
    done: 'voided on the terminal',
    pending: 'void sent to the terminal',
    failed: 'the terminal refused the void — hand it back in cash',
  },
  gateway_refund: {
    done: 'refunded through the payment gateway',
    pending: 'refund sent to the payment gateway',
    failed: 'the gateway refused the refund — hand it back in cash',
  },
  wallet: {
    done: 'back on the wallet',
    pending: 'going back on the wallet',
    failed: 'the wallet refused it — hand it back in cash',
  },
  manual: {
    done: 'reverse it on the terminal it was taken on',
    pending: 'reverse it on the terminal it was taken on',
    failed: 'reverse it on the terminal it was taken on',
  },
};

/**
 * How one slice reads on paper: the tender as the sale receipt named it, and
 * — for anything but plain cash — how it goes back, the slice's own sentence
 * first, as History words it.
 */
export function refundSliceLabel(
  slice: Pick<RefundAllocationEntry, 'method' | 'methodCode' | 'route' | 'status' | 'detail'>,
): string {
  const tender = receiptTenderLabel({ method: slice.methodCode ?? slice.method, last4: null });
  if (slice.detail) return `${tender} — ${slice.detail}`;
  if (slice.route === 'cash') return tender;
  return `${tender} — ${REFUND_SLICE_WORDS[slice.route][slice.status]}`;
}

function stampIn(instant: Date, timezone: string): string {
  const minutes = wallClockMinutesInTz(instant, timezone);
  const hhmm = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  return `${isoDateInTz(instant, timezone)} ${hhmm}`;
}

/** The VAT included in the amount given back: the sale's included VAT, pro rata. */
export function refundVatSatang(amountSatang: number, saleGrossSatang: number, breakdown: TaxBreakdown | null): number {
  if (!breakdown || saleGrossSatang <= 0 || amountSatang <= 0) return 0;
  const included = summarizeTax(breakdown)
    .filter((row) => row.kind === 'tax_included')
    .reduce((sum, row) => sum + row.amount, 0);
  if (included <= 0) return 0;
  return Math.round((included * Math.min(amountSatang, saleGrossSatang)) / saleGrossSatang);
}

export function refundReceiptDocument(input: RefundReceiptInput): { kind: 'receipt'; data: SaleReceiptDocument } {
  const named = input.operatorName && input.branchName;
  const moneyLines = input.lines.filter((l) => !l.restockOnly && l.quantity > 0);
  // SCRUM-1208 — the lines print with their amounts only when they add up to
  // the TOTAL; a whole refund after a custom amount, or a party settlement
  // whose deposit stays with the party, prints the one amount it gave back.
  const selectedGross = moneyLines.reduce((sum, line) => sum + line.grossSatang, 0);
  const linesAgree = selectedGross === input.amountSatang;
  const lines = moneyLines.length > 0 && linesAgree
    ? moneyLines.map((l) => ({ qty: l.quantity, name: l.label, price: formatTHB(l.grossSatang) }))
    : [{ qty: 1, name: 'Amount refunded', price: formatTHB(input.amountSatang) }];
  const vat = selectedGross > 0 && moneyLines.every(line => line.taxSatang !== undefined)
    ? Math.round(moneyLines.reduce((sum, line) => sum + (line.taxSatang ?? 0), 0) *
        Math.min(input.amountSatang, selectedGross) / selectedGross)
    : refundVatSatang(input.amountSatang, input.saleGrossSatang, input.saleTaxBreakdown);
  const tenders = input.slices
    .filter((s) => s.amountSatang > 0)
    .map((s) => ({ label: refundSliceLabel(s), amount: formatTHB(s.amountSatang) }));
  const kept = input.keptByPartySatang ?? 0;
  if (kept > 0) tenders.push({ label: 'Deposit kept by the party', amount: formatTHB(kept) });
  tenders.push(
    { label: 'Sale paid', amount: formatTHB(input.paidSatang) },
    { label: 'Refunded so far', amount: formatTHB(input.refundedSoFarSatang) },
    { label: 'Left on this sale', amount: formatTHB(Math.max(0, input.paidSatang - input.refundedSoFarSatang)) },
  );
  const reason = input.reason.trim();
  const note = input.note?.trim();
  const dateTime = stampIn(input.at, input.timezone);
  const reasonLine = `Reason: ${reason}${note ? ` — ${note}` : ''}`;
  const head = input.drawerCopy ? REFUND_DRAWER_COPY_TITLE : 'REFUND';
  return {
    kind: 'receipt',
    data: {
      title: input.copy ? `${head} (copy)` : head,
      taxInvoiceLines: [
        ...receiptCompanyLines(input),
        ...(named ? [`${input.operatorName} · ${input.branchName}`] : []),
        ...(input.refundNumber ? [`Refund no. ${input.refundNumber}`] : []),
        ...(vat > 0 ? ['VAT included'] : []),
      ],
      ...(input.originalReceiptNumber ? { receiptNumber: `Receipt ${input.originalReceiptNumber}` } : {}),
      dateTime,
      ...(input.staffName ? { staffName: input.staffName } : {}),
      lines,
      ...(vat > 0 ? { vat: formatTHB(vat) } : {}),
      total: formatTHB(input.amountSatang),
      tenders,
      orderNote: input.drawerCopy ? [reasonLine, ...refundDrawerSignatureLines(dateTime)].join('\n') : reasonLine,
      copy: input.copy,
    },
  };
}
