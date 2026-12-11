import { receiptCompanyLines, type ReceiptCompanyDetails } from './receipt-company';
import { wallClockMinutesInTz } from './business-date';
import { isoDateInTz } from './dates';
import { formatTHB } from './money';

/**
 * SCRUM-1200 — A PARTY DEPOSIT'S SLIP, on the counter's receipt printer.
 *
 * A deposit taken at the POS is not a sale: no receipt number is spent and no
 * VAT is written for it. The party's tax invoice is the receipt issued when the
 * party is settled, which carries this deposit as "Deposit paid in advance"
 * (`party-settlement.ts`). So the slip is the family's proof of the money and
 * says that it is not a tax invoice, in the receipt's own words for one.
 *
 * Printed on the receipt template as the End of Day receipt is
 * (`endOfDayReceiptDocument`): the branch's receipt heading, then label/value
 * rows, so every box agent already in the field prints it with no new release.
 */

/** The receipt's own term for a tax receipt is "tax invoice" (`saleReceiptDocument`). */
export const PARTY_DEPOSIT_SLIP_NOT_TAX_INVOICE =
  'This is not a tax invoice. The tax invoice is the receipt issued when the party is settled, with this deposit on it as Deposit paid in advance.';

export const PARTY_DEPOSIT_SLIP_TITLE = 'Party deposit';

export interface PartyDepositSlipInput extends ReceiptCompanyDetails {
  operatorName: string | null;
  branchName: string | null;
  /** The party's name as the party page heads it. */
  partyTitle: string;
  bookingNumber: string | null;
  /** The party's own day and start, "YYYY-MM-DD" and "HH:MM". */
  partyDate: string;
  partyStartTime: string | null;
  /** What was taken now, and how: the tender's readable name ("Cash", "Bank transfer", "Card"). */
  amountSatang: number;
  methodLabel: string;
  /** Cash only: what was handed over and the change given. */
  tenderedSatang: number | null;
  changeSatang: number | null;
  /** A card's approval code, or a transfer's reference, as keyed in. */
  reference: string | null;
  /** The party's figures after this deposit, as the party page shows them. */
  totalSatang: number;
  paidSoFarSatang: number;
  balanceSatang: number;
  staffName: string | null;
  takenAt: Date;
  timezone: string;
  /**
   * SCRUM-1200 — a Custom Party's lines as they stand when the deposit is
   * taken, priced as the party's total is (they add up to `totalSatang`). Null
   * or absent for a fixed-package party, whose slip is unchanged.
   */
  partyLines?: readonly PartyDepositSlipLine[] | null;
}

/** One of a Custom Party's lines on its deposit slip: a line total of 0 prints as "Free". */
export interface PartyDepositSlipLine {
  name: string;
  quantity: number;
  totalSatang: number;
}

/** A free line's price on the slip. */
export const PARTY_DEPOSIT_SLIP_FREE = 'Free';

/** The receipt template's input (`ReceiptData` in `@oto/print`), as far as this slip fills it. */
export interface PartyDepositSlipDocument {
  kind: 'receipt';
  data: {
    title: string;
    taxInvoiceLines?: string[];
    receiptNumber?: string;
    dateTime?: string;
    staffName?: string;
    lines: { qty: number; name: string; price?: string; note?: string }[];
    total: string;
    tenders: { label: string; amount: string }[];
    orderNote?: string;
  };
}

function stampIn(instant: Date, timezone: string): string {
  const minutes = wallClockMinutesInTz(instant, timezone);
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return `${isoDateInTz(instant, timezone)} ${hh}:${mm}`;
}

/**
 * SCRUM-1200 — A CUSTOM PARTY'S SLIP LISTS THE PARTY'S LINES: each line's
 * quantity, name and total ("Free" for a line at ฿0; an agreed price is the
 * price on its line), then TOTAL as the party's total, what this deposit paid
 * and how, what is paid so far and what is still to pay. The same receipt
 * template fields as the fixed-package slip, so every box prints it; a long
 * list makes a longer slip.
 */
function customPartySlipDocument(
  input: PartyDepositSlipInput,
  partyLines: readonly PartyDepositSlipLine[],
): PartyDepositSlipDocument {
  const taken = formatTHB(input.amountSatang);
  const tenders: { label: string; amount: string }[] = [
    { label: 'Party date', amount: input.partyDate },
    ...(input.partyStartTime ? [{ label: 'Party time', amount: input.partyStartTime }] : []),
    { label: `Paid with this deposit (${input.methodLabel})`, amount: taken },
  ];
  if (input.tenderedSatang !== null && input.changeSatang !== null && input.changeSatang > 0) {
    tenders.push({ label: 'Cash tendered', amount: formatTHB(input.tenderedSatang) });
    tenders.push({ label: 'Change', amount: formatTHB(input.changeSatang) });
  }
  if (input.reference) tenders.push({ label: 'Reference', amount: input.reference });
  tenders.push({ label: 'Paid so far', amount: formatTHB(input.paidSoFarSatang) });
  tenders.push({ label: 'Still to pay', amount: formatTHB(input.balanceSatang) });
  const named = input.operatorName && input.branchName;
  return {
    kind: 'receipt',
    data: {
      title: PARTY_DEPOSIT_SLIP_TITLE,
      taxInvoiceLines: [
        ...receiptCompanyLines(input),
        ...(named ? [`${input.operatorName} · ${input.branchName}`] : []),
        ...(input.bookingNumber ? [input.partyTitle] : []),
      ],
      receiptNumber: input.bookingNumber ? `Booking ${input.bookingNumber}` : input.partyTitle,
      dateTime: stampIn(input.takenAt, input.timezone),
      ...(input.staffName ? { staffName: input.staffName } : {}),
      lines: partyLines.map((l) => ({
        qty: l.quantity,
        name: l.name,
        price: l.totalSatang > 0 ? formatTHB(l.totalSatang) : PARTY_DEPOSIT_SLIP_FREE,
      })),
      total: formatTHB(input.totalSatang),
      tenders,
      orderNote: PARTY_DEPOSIT_SLIP_NOT_TAX_INVOICE,
    },
  };
}

/** The slip, composed once from the recorded deposit; a copy says so in its title. */
export function partyDepositSlipDocument(input: PartyDepositSlipInput): PartyDepositSlipDocument {
  if (input.partyLines && input.partyLines.length > 0) return customPartySlipDocument(input, input.partyLines);
  const taken = formatTHB(input.amountSatang);
  // The party's day and its start on rows of their own: together they overrun the value column.
  const tenders: { label: string; amount: string }[] = [
    { label: 'Party date', amount: input.partyDate },
    ...(input.partyStartTime ? [{ label: 'Party time', amount: input.partyStartTime }] : []),
    { label: input.methodLabel, amount: taken },
  ];
  if (input.tenderedSatang !== null && input.changeSatang !== null && input.changeSatang > 0) {
    tenders.push({ label: 'Cash tendered', amount: formatTHB(input.tenderedSatang) });
    tenders.push({ label: 'Change', amount: formatTHB(input.changeSatang) });
  }
  if (input.reference) tenders.push({ label: 'Reference', amount: input.reference });
  tenders.push({ label: 'Party total', amount: formatTHB(input.totalSatang) });
  tenders.push({ label: 'Paid so far', amount: formatTHB(input.paidSoFarSatang) });
  tenders.push({ label: 'Balance', amount: formatTHB(input.balanceSatang) });
  const named = input.operatorName && input.branchName;
  const header = [...receiptCompanyLines(input), ...(named ? [`${input.operatorName} · ${input.branchName}`] : [])];
  return {
    kind: 'receipt',
    data: {
      title: PARTY_DEPOSIT_SLIP_TITLE,
      ...(header.length ? { taxInvoiceLines: header } : {}),
      receiptNumber: input.bookingNumber ? `Booking ${input.bookingNumber}` : input.partyTitle,
      dateTime: stampIn(input.takenAt, input.timezone),
      ...(input.staffName ? { staffName: input.staffName } : {}),
      lines: [{ qty: 1, name: 'Deposit taken now', price: taken, note: input.partyTitle }],
      total: taken,
      tenders,
      orderNote: PARTY_DEPOSIT_SLIP_NOT_TAX_INVOICE,
    },
  };
}

/** The stored slip again, as a copy asked for from the party page. */
export function partyDepositSlipCopy(doc: PartyDepositSlipDocument): PartyDepositSlipDocument {
  return { kind: 'receipt', data: { ...doc.data, title: `${PARTY_DEPOSIT_SLIP_TITLE} (copy)` } };
}
