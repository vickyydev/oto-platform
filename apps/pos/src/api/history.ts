// The Order History page's read of the sale ledger — SCRUM-238.
//
// WHY THIS FILE EXISTS. History rendered eight sample transactions out of
// `mockApi` (#D9N4T7, #A4K2P9, dated 14–15 June) while the platform held the
// park's real sales for the same counter. Everything the page needs is in
// `GET /sales` and `GET /sales/:id`; what was missing was the translation
// between the ledger's vocabulary (satang, uuids, `finalised`, line kinds) and
// the prototype's (`TxnSummary`: baht, a receipt number, one of three badges).
// That translation lives here, in one place, so the components keep rendering
// exactly what they always rendered.
//
// It is deliberately NOT in `api/sales.ts`: that file is the till's write path
// — quote, commit, tender — and this is a read a different screen makes.
//
// BANDS, REFUNDS AND REPRINTS — S2-11 (SCRUM-208). A finalised ticket sale now
// carries its bands (by short code — the signed code is a gate credential and
// never leaves the platform in a read), its refunds and its print jobs, all on
// `GET /sales/:id`. A sale is found by a band or a member's phone through
// `GET /sales/lookup`, and History changes a sale through two more routes:
// `POST /sales/:id/refunds` and `POST /sales/:id/reprints`. The list card
// still leaves `wristbandCode` unset: the list answer carries no bands, and a
// sale can hold several. The booking reference is read off the sale's note
// (`bookingReferenceOf`, SCRUM-477): a redemption writes "Online booking
// OTO-XXXX-XXXX" on the sale it files, and no read yet answers the booking
// itself.
import {
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  bandShortCode,
  isBandCodeShape,
  normaliseBandCode,
  normalizePhone,
  parseBandShortCode,
  resolveRefundAmount,
  refundUnitAmount,
  type PaymentAttemptView,
  type PrintKind,
  type RefundAllocationEntry,
  type RefundLineEntry,
  type RefundMode,
  type SaleReprintKind,
} from '@oto/shared';
import type { ApiResponse } from '@oto/api-types';
import { api, idemKey } from './client';
import type { TxnKind, TxnStatus, TxnSummary } from '@/types';

export type { PaymentAttemptView };

/** The ledger's own words for where a sale has got to. */
export type LedgerStatus = 'tendering' | 'on_tab' | 'paid' | 'finalised' | 'voided' | 'refunded';

/**
 * What the card's badge shows. The prototype knows three states, all of which
 * assume the money was taken; the ledger has two more — an order rung up and
 * never paid for, and one that was voided — and calling either of those "Paid"
 * would be the same kind of lie as the sample data this ticket removes.
 */
export type BadgeStatus = TxnStatus | 'unpaid' | 'on_tab' | 'part_paid' | 'voided';

export interface ApiSaleTotals {
  subtotalSatang: number;
  manualDiscountSatang: number;
  promoDiscountSatang: number;
  discountSatang: number;
  netSatang: number;
  serviceChargeSatang: number;
  taxInclusiveSatang: number;
  taxExclusiveSatang: number;
  grossSatang: number;
  unappliedDiscountSatang: number;
  refundedSatang: number;
}

/**
 * THE DOCUMENT CHECK A SALE WAS PRICED ON — SCRUM-333.
 *
 * Null on almost every sale: it is set only where a visitor who was not yet a
 * member had a passport or a residence certificate checked at the counter, and
 * that check chose the rate (SCRUM-307 / SCRUM-311). There is no document
 * number and no part of one — the platform's claim row records the KIND of
 * document and its expiry and nothing that identifies it — so the drawer names
 * what was checked and when, which is what makes the rate defensible.
 */
export interface ApiSaleTierClaim {
  id: string;
  /** "Passport", "Driving licence", "Other" (or a retired kind as filed). A kind, never a number. */
  documentKind: string;
  /**
   * What staff typed for an Other document ("Work permit"), null
   * otherwise (SCRUM-697). Optional: a platform that predates it omits it.
   */
  documentNote?: string | null;
  /** The tier the document supported — the one this sale was charged at. */
  toTier: string;
  /** The document's own expiry as the check recorded it (`YYYY-MM-DD`), or null when it carries none. */
  evidenceExpiresOn: string | null;
  /** When reception checked it. */
  verifiedAt: string;
  /**
   * SCRUM-772 — set when the rate was approved by hand rather than on a
   * document. Optional: a platform that predates it omits it.
   */
  approval?: ApiSaleTierApproval | null;
}

/** SCRUM-772 — a hand approval as a sale read carries it. */
export interface ApiSaleTierApproval {
  reason: string;
  /** The reason's words, or what staff typed for Other. */
  reasonLabel: string;
  note: string | null;
  approvedByAccountId: string;
  /** Who approved it, by name. */
  approvedBy: string | null;
}

export interface ApiSale {
  salesChannel?: string;
  id: string;
  branchId: string;
  stationId: string;
  memberId: string | null;
  visitId: string | null;
  businessDate: string;
  occurredAt: string;
  status: LedgerStatus;
  pricingMode: string;
  pricingModeReason: string;
  customerTier: string;
  /** The pricing engine the sale was totalled by; read back when a rung-up sale is resumed. */
  engineVersion?: string;
  /**
   * Optional because a deployment that has not taken SCRUM-333 yet answers
   * without it, and a drawer that read `undefined.documentKind` would take the
   * whole sale down rather than simply not show the line.
   */
  tierClaim?: ApiSaleTierClaim | null;
  receiptNumber: string | null;
  receiptSeries: string | null;
  receiptSeq: number | null;
  finalisedAt: string | null;
  note: string | null;
  /**
   * THE VOID, AS THE LEDGER RECORDED IT — SCRUM-430: when, by which account,
   * and the reason the platform requires with every void. Optional on the
   * wire because a sale read that does not carry them — none did before
   * SCRUM-430; the void's own answer (`SaleVoidAnswer`) was the one place the
   * reason came back — still has to open in History, where a sale it shows as
   * voided then has no reason to show beside the badge.
   */
  voidedAt?: string | null;
  voidedByAccountId?: string | null;
  /**
   * Who voided it, by name — "Voided by Som, 25 Sept, 14:02", not an account
   * id. Optional for the same reason as the three above: a deployment that
   * answers the void's time and reason but not yet the name still opens in
   * History, and the note there says the time without a name rather than
   * "by undefined". Null beside an account id when nothing names the account.
   */
  voidedByName?: string | null;
  voidReason?: string | null;
  totals: ApiSaleTotals;
}

/** A sale as the LIST answers it — the row plus the names a card shows. */
export interface ApiSaleListItem extends ApiSale {
  familyId?: string;
  coveredByTabBill?: boolean;
  waitingPickupCode?: string;
  soldBy: { accountId: string; name: string | null } | null;
  stationName: string | null;
  member: { id: string; name: string | null; nickname: string; phone: string } | null;
  lineKinds: string[];
  revenueCategories: string[];
  /**
   * SCRUM-890 — on a sale still open with money a tender took on it (never
   * the party's deposit alone): what was paid and what is still to pay, as
   * the platform's list reads it. Absent on every other row.
   */
  partPaid?: { paidSatang: number; balanceSatang: number } | null;
  /**
   * SCRUM-804 — on a party's settlement sale, the party and the settlement it
   * settles, as the platform's list names them. Absent on every other row.
   */
  partySettlement?: { eventId: string; settlementId: string } | null;
}

export interface ApiSaleLine {
  /** Present when the API supports correcting this complimentary add-on independently. */
  removableFreeSocks?: boolean;
  id: string;
  lineNo: number;
  /** The till's cart line this unit came from — what the detail groups by. */
  cartLineId: string;
  kind: string;
  componentKey: string | null;
  ticketPackageId: string | null;
  label: string;
  revenueCategory: string | null;
  taxableCategory: string;
  quantity: number;
  unitSatang: number;
  baseSatang: number;
  discountSatang: number;
  netSatang: number;
  serviceChargeSatang: number;
  taxSatang: number;
  taxMode: string;
  taxRateBp: number;
  taxName: string | null;
  grossSatang: number;
  customerTier: string;
  kidCount: number;
  adultCount: number;
  freeAdultCount: number;
  stayHours: number | null;
  stayDurationLabel: string | null;
  productId?: string | null;
  modifiers?: { groupId: string; groupName: string; optionId: string; optionName: string; unitSatang: number }[] | null;
  note?: string | null;
  variant?: { variantId: string; variantLabel: string } | null;
  variantBreakdown?: { variantId: string; variantLabel: string; quantity: number }[] | null;
  prepaid?: { checkinId: string; menuItemId: string; unmatched?: true; settledAtPickup?: true; usedUp?: true } | null;
  holderCheckinId?: string | null;
  /** SCRUM-1048 — on an extra food credit line: the child's ticket line and place. Absent from an older platform. */
  creditFor?: { cartLineId: string; kidOrdinal: number } | null;
  supervised?: boolean;
  pickupStay?: { status: 'registered' | 'in_park' | 'out' | 'cancelled'; service: 'drop_off' | 'nanny' | 'none'; childAge: number; nannyName: string | null; photoFileId?: string | null; bookedMinutes?: number | null; checkedInAt?: string | null; checkedOutAt?: string | null };
  supervisedStay?: { id: string; registrationId: string; childName: string; childAge: number; service: 'drop_off' | 'nanny' | 'none'; nannyId: string | null };
  doorChoice?: { service: 'drop_off' | 'nanny' | 'none'; nannyId?: string; nannyHours?: number; arrival?: 'now' | 'later' };
  /**
   * SCRUM-934 — the drop-off or nanny child this line is for, by the name on
   * the stay its cart line is; null on every other line. Optional: an older
   * platform answers without it, and the rows then read as before.
   */
  childName?: string | null;
}

export interface ApiSaleDiscount {
  id: string;
  kind: string;
  discountType: string;
  percentBp: number | null;
  amountSatang: number;
  targetLabel: string | null;
  /**
   * The code the discount was given under: a park code whole, a Lucky Wheel
   * voucher's by its last four characters, "…47WP" — no sale answer carries a
   * voucher's whole code (SCRUM-433). Nothing on the till reads it back to use
   * the voucher again: the whole code is kept on the voucher the till holds.
   */
  code: string | null;
  /**
   * What the line says. A voucher's: the type's name and the code's last four,
   * "150 THB Voucher (voucher …47WP)", shown by `DiscountLabel` in
   * components/history/SaleDetail.tsx so the name is what gets cut.
   */
  label: string | null;
  reason: string | null;
  note: string | null;
  appliedByName: string | null;
  /**
   * The rest of the row as the platform answers it, read by the ticket till
   * when it rebuilds a rung-up sale's cart after a reload (`lib/resumeSale.ts`):
   * a staff discount's scope and target, its value as entered (a percentage in
   * basis points, or satang), who applied it and when. Optional on the wire
   * so an older answer still opens in History.
   */
  sequence?: number;
  valueSatang?: number | null;
  scope?: 'order' | 'line' | string;
  targetLineId?: string | null;
  targetComponent?: unknown;
  exhaustedReason?: string | null;
  appliedByAccountId?: string | null;
  appliedAt?: string | null;
}

/**
 * WHETHER A DISCOUNT ROW IS A VOUCHER'S — SCRUM-430.
 *
 * The ledger files a voucher under the same `promo` kind as a park's promo
 * code, and no field on the row says which it was. What does is the label the
 * platform writes on a voucher's row and on nothing else: the voucher type's
 * name and the last four characters of the code, "150 THB Voucher (voucher
 * …47WP)" (`voucherLineLabel`, apps/api/src/services/vouchers.ts; before
 * SCRUM-433 the whole code, "(voucher 7K2…)"). Both forms open the same way,
 * and that opening is what is read. A `voucherId` on the row would make this a
 * field read instead of a label read; until the ledger carries one, this is
 * the one signal on the wire.
 */
export function isVoucherDiscount(d: Pick<ApiSaleDiscount, 'kind' | 'label'>): boolean {
  return d.kind === 'promo' && /\(voucher\b/i.test(d.label ?? '');
}

export interface ApiSaleDetail {
  /** A separate paid extension of an existing admission, never a new admission cart. */
  timeExtension?: { id: string; sourceSaleId: string; status: 'pending' | 'applied' | 'voided'; minutesAdded: number; braceletCount: number } | null;
  /** SCRUM-1204 — an unpaid Add Drop-Off charge's addition, to pay it on the same charge. */
  supervisionAddition?: FoundDropOffCharge | null;
  /** Exact recorded food-order holder, by the non-secret code printed under its QR. */
  correctionBandShortCode?: string | null;
  sale: ApiSale;
  taxBreakdown: { categories?: { category: string; tax: number; serviceCharge: number; taxName?: string | null }[] } | null;
  lines: ApiSaleLine[];
  discounts: ApiSaleDiscount[];
  /**
   * HOW THE MONEY WAS TAKEN — S2-10a, and the thing this page could not show
   * before.
   *
   * Every attempt against the sale, in the order they were taken, including
   * the ones that failed: a declined card followed by cash is the evening as
   * it happened, and a detail showing only the cash is what makes a guest's
   * complaint unanswerable. The shape is the platform's own
   * (`PaymentAttemptView` in `@oto/shared`) rather than a copy of it here, so
   * a field added to the ledger cannot quietly stop reaching this screen.
   *
   * Optional on the wire: a deployment older than S2-10a answers without it,
   * and History has to keep opening sales on that deployment.
   */
  attempts?: PaymentAttemptView[];
  /**
   * S2-11 — WHAT THE REFUNDS LEFT, the prototype's `statusForRefunds`
   * (`mockApi.ts`), derived by the platform from the running total: the
   * ledger status stays `finalised` until the whole sale is refunded.
   *
   * Everything from here down is optional on the wire for the same reason
   * `attempts` is: a deployment older than S2-11 answers without it, and
   * History has to keep opening sales there.
   */
  refundStatus?: RefundStatus;
  /** What may still be refunded, in satang. 0 on a sale that is not finalised. */
  additionalBillReceipt?: boolean;
  refundableSatang?: number;
  partyDepositReviewRequired?: boolean;
  partyDepositRetainableSatang?: number;
  canCloseWithRetainedDeposit?: boolean;
  /** Every refund, oldest first — the prototype's "Refund history". */
  refunds?: ApiRefund[];
  /** Every print job, newest first; a reprint names its original in `reprintOf`. */
  printJobs?: ApiSalePrintJob[];
  /** The bands the sale issued, by short code. */
  bands?: ApiSaleBand[];
  /** S2-09b — the code the guest holds for an F&B order. */
  pickupCode?: string | null;
  takeaway?: boolean;
  noServe?: boolean;
  /**
   * SCRUM-798 — the gift vouchers this sale sold (a Golden Ticket per unit),
   * each with its whole code, as its receipt prints it. Absent on a deployment
   * older than SCRUM-798.
   */
  issuedVouchers?: ApiIssuedVoucher[];
}

/** A gift voucher a sale sold (`IssuedSaleVoucher` in the api). */
export interface ApiIssuedVoucher {
  id: string;
  code: string;
  definitionCode: string;
  nameEn: string;
  productId: string | null;
  status: string;
  issuedAt: string;
  expiresAt: string | null;
  /**
   * SCRUM-1203 — used up by the very sale that sold it (sell and enter now).
   * Absent on a deployment older than that.
   */
  usedOnIssuingSale?: boolean;
  /** When the code was used; null while unused. Absent on an older deployment. */
  redeemedAt?: string | null;
}

/** Where a sale's refunds leave it (`refundStatusOf` in `@oto/shared`). */
export type RefundStatus = 'none' | 'partially_refunded' | 'refunded';

/**
 * ONE REFUND, as the platform recorded it (`RefundView`,
 * apps/api/src/services/refund-slices.ts): its own number from the station's
 * refund series, who pressed it and who approved it, the lines it covered and
 * how the money went back — slice by slice, wallet → same tender → cash.
 */
export interface ApiRefund {
  id: string;
  saleId: string;
  stationId: string;
  /** `T1-R-000003`. */
  number: string;
  amountSatang: number;
  retainedPartyDepositSatang?: number;
  mode: RefundMode | string;
  reason: string;
  note: string | null;
  lines: RefundLineEntry[];
  tenderAllocation: RefundAllocationEntry[];
  approvedBy: { accountId: string; name: string | null };
  createdBy: { accountId: string; name: string | null };
  /** True while a slice still waits on a terminal, the gateway or a wallet. */
  pending: boolean;
  createdAt: string;
}

/** One print job as the sale detail, the finalise answer and a reprint show it. */
export interface ApiSalePrintJob {
  id: string;
  kind: PrintKind;
  role: string | null;
  /** `queued`, `printed`, `failed` or `skipped` (no printer for the role). */
  status: string;
  stationId: string | null;
  deviceId: string | null;
  deviceLabel: string | null;
  subjectType: string | null;
  subjectId: string | null;
  /** The ORIGINAL job this is a copy of. Null on a first print. */
  reprintOf: string | null;
  reprintReason: string | null;
  /**
   * SCRUM-208 — who asked for this printout, filled for reprints (the account
   * that pressed Reprint), null otherwise. Read back with the sale, so a
   * reprint's attribution survives a reload rather than living only in the
   * screen state of the till that made it.
   */
  requestedByName: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  queuedAt: string;
  finishedAt: string | null;
}

/**
 * One band as a read shows it — its short code (`T1-7KMQ4X`, printed under the
 * QR and on the receipt), never the signed code, which is a gate credential.
 */
export interface ApiSaleBand {
  id: string;
  kind: 'kid' | 'adult';
  status: string;
  shortCode: string | null;
  saleLineId: string | null;
  childId: string | null;
  childName: string | null;
  printedJobId: string | null;
  createdAt: string;
}

/**
 * A ledger sale in the shape every History component already renders, with the
 * platform row kept alongside so the detail view reads the real thing.
 */
export interface HistoryTxn extends TxnSummary {
  ledger: ApiSaleListItem;
  badge: BadgeStatus;
  /**
   * SCRUM-902 — a part-paid sale's balance due, in baht, as the platform's list
   * reads it; the card shows it over the sale's total. Absent otherwise.
   */
  balanceDue?: number;
}

/** Satang → baht. The whole ported UI thinks in baht (`api/mappers.ts`). */
export const baht = (satang: number): number => satang / 100;

/**
 * Which of the prototype's three kinds this sale is, read off its LINES.
 *
 * A sale row has no kind of its own, and it should not: one cart can carry
 * admission, an ice cream and a drop-off fee. The lines say what was sold, so
 * the ticket lines win where there are any — that is what the guest came for,
 * and it is how the card's icon and the page's Tickets / F&B tabs read.
 */
export function kindOf(sale: ApiSaleListItem): TxnKind {
  const kinds = new Set(sale.lineKinds);
  const areas = new Set(sale.revenueCategories);
  if (kinds.has('kids') || kinds.has('adults_paid') || kinds.has('adults_free') || areas.has('tickets')) {
    return 'ticket';
  }
  if (areas.has('fnb') || areas.has('bar') || kinds.has('fnb_item')) return 'fnb';
  if (areas.has('merch') || kinds.has('merch_item')) return 'merch';
  // Socks, a locker, a drop-off fee on their own: an admission-desk sale.
  return 'ticket';
}

/** A drop-off / nanny charge — the baby icon and tint on the card. */
export function isDropOff(sale: ApiSaleListItem): boolean {
  return sale.lineKinds.includes('service_fee') || sale.revenueCategories.includes('drop_off');
}

/** What the badge says, refunds included. */
export function badgeOf(sale: ApiSaleListItem): BadgeStatus {
  if (sale.status === 'voided') return 'voided';
  if (sale.status === 'on_tab') return 'on_tab';
  if (sale.status === 'refunded') return 'refunded';
  // SCRUM-890 — open with money taken on it: partly paid, not unpaid.
  if (sale.status === 'tendering') return sale.partPaid ? 'part_paid' : 'unpaid';
  const refunded = sale.totals.refundedSatang;
  if (refunded > 0 && refunded >= sale.totals.grossSatang) return 'refunded';
  if (refunded > 0) return 'partially_refunded';
  return 'paid';
}

/**
 * SCRUM-890 — WHERE AN OPEN SALE STANDS, read off its tenders in the detail.
 *
 * A sale still `tendering` that has taken money is part-paid, not unpaid: the
 * badge says so and the figure under it is what is still to pay. Money is the
 * sale's own when a tender took it; a party's deposit on its settlement
 * (`partyDeposit`) is the party's (SCRUM-876), so a settlement holding only
 * its deposit still reads as unpaid.
 */
export function openSaleBadgeOf(attempts: readonly PaymentAttemptView[]): 'unpaid' | 'part_paid' {
  return attempts.some((a) => PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status) && !a.partyDeposit)
    ? 'part_paid'
    : 'unpaid';
}

/**
 * SCRUM-890 — what a part-paid sale still asks for: its gross less every
 * tender that took money on it, the party's deposit included (the deposit is
 * on the sale as paid in advance, so the balance is after it). Never negative.
 */
export function balanceDueSatang(grossSatang: number, attempts: readonly PaymentAttemptView[]): number {
  const taken = attempts
    .filter((a) => PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status))
    .reduce((sum, a) => sum + a.amountSatang, 0);
  return Math.max(0, grossSatang - taken);
}

/** The words over the sale's figure in the detail, for its badge. */
export function amountLabelOf(badge: BadgeStatus): string {
  if (badge === 'unpaid') return 'Amount due';
  if (badge === 'on_tab') return 'Order on tab';
  if (badge === 'part_paid') return 'Balance due';
  if (badge === 'voided') return 'Total (voided)';
  return 'Total paid';
}

/**
 * The receipt number is the sale's visible id — never the uuid, which is a
 * database key and means nothing to anybody holding a paper receipt. A sale
 * rung up and not yet paid for has no number, because the number is allocated
 * when the money is taken, so it says that rather than showing something that
 * looks like one.
 */
export function referenceOf(sale: ApiSale): string {
  return sale.receiptNumber ?? 'No receipt number';
}

/**
 * THE BOOKING A SALE REDEEMED — SCRUM-477.
 *
 * A redemption sale carries its booking on the ledger row (`sale.booking_id`),
 * but neither the list nor the detail read answers it. What both carry is the
 * note the redemption writes on the sale, "Online booking OTO-XXXX-XXXX" —
 * the counter's online path (`services/booking-redemption.ts`) and the box
 * lane's (`sync.ts`) write the same words — and that is read here the way a
 * voucher's label is read above. Until a read carries the booking, this is
 * the one signal on the wire. Null on every other sale.
 */
export function bookingReferenceOf(sale: Pick<ApiSale, 'note'>): string | null {
  const found = /^Online booking (\S+)$/.exec(sale.note ?? '');
  return found ? found[1]! : null;
}

/** The customer line on a redemption sale with no member behind it. */
export const BOOKED_ONLINE_LABEL = 'Booked online';

/**
 * THE PARTY A SETTLEMENT SALE SETTLES — SCRUM-917.
 *
 * A party's settlement sale (`POST /parties/:id/settle`) carries the party on
 * the list's row (`partySettlement`) and its title on the sale's note, which
 * the settlement writes as "Party: <title>" and nothing else writes
 * (`services/party-settlement.ts`). Read the way a booking's reference is
 * read above. Null on every other sale.
 */
export function partyTitleOf(sale: Pick<ApiSale, 'note'>): string | null {
  const found = /^Party: (.+)$/.exec(sale.note ?? '');
  return found ? found[1]!.trim() || null : null;
}

/** Whether a sale is a party's settlement: the list names its party, or its note does. */
export function isPartySettlementSale(sale: Pick<ApiSaleListItem, 'note'> & { partySettlement?: unknown }): boolean {
  return Boolean(sale.partySettlement) || partyTitleOf(sale) !== null;
}

/** What a settlement's card and detail are headed — in place of "No receipt number" and "Ticket sale". */
export const PARTY_SETTLEMENT_LABEL = 'Party settlement';

/** One ledger sale as the History components read it. */
export function toTxn(sale: ApiSaleListItem, branch: { id?: string; name?: string }): HistoryTxn {
  const badge = badgeOf(sale);
  const bookingReference = bookingReferenceOf(sale);
  // A guest who booked online and is no member is not a walk-in (SCRUM-477).
  // SCRUM-917 — a party's settlement names its party where no member does.
  const guest =
    (sale.member ? sale.member.nickname || sale.member.name || sale.member.phone : null) ??
    (bookingReference ? BOOKED_ONLINE_LABEL : null) ??
    partyTitleOf(sale);
  return {
    id: sale.id,
    kind: kindOf(sale),
    isDropOff: isDropOff(sale),
    // SCRUM-917 — a settlement still open is headed as the party's settlement.
    reference: sale.receiptNumber === null && isPartySettlementSale(sale) ? PARTY_SETTLEMENT_LABEL : referenceOf(sale),
    createdAt: sale.occurredAt,
    total: baht(sale.totals.grossSatang),
    // `TxnSummary.status` only has words for a sale that was paid for; `badge`
    // above carries the two the ledger adds, and is what the card renders.
    status: badge === 'unpaid' || badge === 'on_tab' || badge === 'part_paid' || badge === 'voided' ? 'paid' : badge,
    badge,
    operatorName: sale.soldBy?.name ?? 'Unknown',
    ...(guest ? { customerLabel: guest } : {}),
    ...(bookingReference ? { bookingReference } : {}),
    ...(branch.id ? { branchId: branch.id } : {}),
    ...(branch.name ? { branchName: branch.name } : {}),
    ...(badge === 'part_paid' && sale.partPaid ? { balanceDue: baht(sale.partPaid.balanceSatang) } : {}),
    ledger: sale,
  };
}

/**
 * How many sales one History read asks for.
 *
 * `GET /sales` answers a page, not a day, and this is the page size. It is
 * named rather than written into the query string because the screen has to say
 * which of the two it is showing — see `saleCountLabel`.
 */
export const SALES_PAGE_LIMIT = 200;

/**
 * What the figure under the list means — SCRUM-320.
 *
 * The count is the number of rows THIS READ returned, which is the day's total
 * only while the day fits in one page. A busy Saturday does not: the read asks
 * for the newest 200, the ledger has more, and "200 sales recorded at Central
 * Floresta" then understates the takings of the branch it is standing in. So a
 * full page says it is a page. The handheld reads its figure from here so that
 * it never has to know the limit; `pages/History.tsx` still counts its own rows
 * inline and so still calls a full page a day — one import and two lines, left
 * to whoever next has that file open, and the reason this lives here rather
 * than inside the handheld component.
 */
export function saleCountLabel(shown: number, limit = SALES_PAGE_LIMIT): string {
  if (shown === limit) return `showing the newest ${limit} sales`;
  return `${shown} ${shown === 1 ? 'sale' : 'sales'}`;
}

/**
 * The branch's sales for one trading day, newest first.
 *
 * The date is the BUSINESS date, from the park's own day start. Since
 * SCRUM-1010 the day runs midnight to midnight, so it is the park's calendar
 * date; `businessDateToday` below still gets it from the branch itself, so a
 * park that sets another start is answered by its own rule.
 *
 * It answers at most `SALES_PAGE_LIMIT` rows; `saleCountLabel` is how a caller
 * tells the reader when that is what they are looking at.
 */
export type HistoryDateFilter = 'today' | 'yesterday' | 'week' | 'all';

/** The phone's date chips span park business dates; This week is seven days. */
export function historyDateRange(today: string, filter: HistoryDateFilter): { from?: string; to?: string } {
  if (filter === 'all') return {};
  const offset = filter === 'yesterday' ? 1 : filter === 'week' ? 6 : 0;
  const start = new Date(`${today}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - offset);
  const from = start.toISOString().slice(0, 10);
  return { from, to: filter === 'yesterday' ? from : today };
}

export async function listSales(
  branchId: string | null,
  opts: { familyHistory?: boolean; date?: string; from?: string; to?: string; memberId?: string; limit?: number; offset?: number; waitingFoodPickup?: boolean; pickupSearch?: string } = {},
): Promise<HistoryTxn[]> {
  const params = new URLSearchParams();
  if (branchId) params.set('branchId', branchId);
  if (opts.familyHistory) params.set('familyHistory', 'true');
  if (opts.date) params.set('businessDate', opts.date);
  if (opts.from) params.set('from', opts.from);
  if (opts.to) params.set('to', opts.to);
  if (opts.memberId) params.set('memberId', opts.memberId);
  if (opts.waitingFoodPickup) params.set('waitingFoodPickup', 'true');
  if (opts.pickupSearch) params.set('pickupSearch', opts.pickupSearch);
  if (opts.offset) params.set('offset', String(opts.offset));
  params.set('limit', String(opts.limit ?? SALES_PAGE_LIMIT));
  const { sales } = await api.get<{ sales: ApiSaleListItem[] }>(`/sales?${params.toString()}`);
  return sales.map((sale) => toTxn(sale, {}));
}

/** One sale with its lines and discounts — what the detail panel is built from. */
export function getSale(id: string): Promise<ApiSaleDetail> {
  return api.get<ApiSaleDetail>(`/sales/${id}`);
}

/**
 * The trading day the branch is on right now, from the branch's own clock and
 * day boundary. Falls back to the calendar date in the branch timezone when the
 * deployment has no such route, which agrees with a midnight day start (SCRUM-1010).
 */
export async function businessDateToday(
  branchId: string,
  timezone: string | undefined,
): Promise<string> {
  try {
    const { date } = await api.get<{ date: string }>(`/branches/${branchId}/pricing-mode`);
    return date;
  } catch {
    return calendarDateIn(timezone);
  }
}

/**
 * yyyy-mm-dd in a given timezone — the browser's own when the branch record
 * carries none, which is what every screen here did before the branch's
 * timezone existed.
 */
export function calendarDateIn(timezone: string | undefined): string {
  return new Intl.DateTimeFormat('en-CA', {
    ...(timezone ? { timeZone: timezone } : {}),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

// --- S2-11: finding a sale by a band or a phone -----------------------------

/**
 * WHAT THE SEARCH BOX WAS GIVEN — the universal search's one new decision
 * (S2-11). The prototype's box filtered the rows on screen by reference, name,
 * operator and amount (`pages/History.tsx`), and that filter stays. Two things
 * a guest hands over at the desk are not on any row, though: the band on their
 * wrist and their phone. Those are asked of the platform (`lookupSales`), which
 * finds them on any day, not just the one on screen.
 *
 *   band   the whole signed code, as a scanner reads the QR, or the short code
 *          printed under it and on the receipt (`T1-7KMQ4X`, the dash or a
 *          space between the two parts, any case);
 *   phone  nine digits or more that read as a phone in any format — "08…",
 *          "+66 …", "0066…". Fewer digits are an amount or part of a receipt
 *          number, which the on-screen filter already answers;
 *   text   anything else: the on-screen filter alone.
 */
export type HistorySearch =
  | { kind: 'band'; code: string; label: string }
  | { kind: 'phone'; phone: string }
  | { kind: 'text' };

export function parseHistorySearch(raw: string): HistorySearch {
  const text = raw.trim();
  if (!text) return { kind: 'text' };
  if (isBandCodeShape(text)) {
    const code = normaliseBandCode(text);
    return { kind: 'band', code, label: bandShortCode(code) ?? code };
  }
  const short = parseBandShortCode(text);
  if (short) {
    const code = `${short.prefix}-${short.tail}`;
    return { kind: 'band', code, label: code };
  }
  if (/^[+\d][\d\s\-().]*$/.test(text) && text.replace(/\D/g, '').length >= 9) {
    const phone = normalizePhone(text);
    if (phone) return { kind: 'phone', phone };
  }
  return { kind: 'text' };
}

/** What `GET /sales/lookup` matched, beside the sales it found. */
export type SaleLookupMatch =
  | { by: 'receipt'; receiptNumber: string }
  | { by: 'band'; bandIds: string[] }
  | { by: 'phone'; phone: string; memberIds: string[] };

export interface SaleLookupResult {
  match: SaleLookupMatch;
  sales: HistoryTxn[];
  relatedSales?: HistoryTxn[];
}

/**
 * The sales a band or a phone leads to, newest first, scoped as the day's list
 * is: this branch when the till names one, otherwise every branch the session
 * reaches. One of the two, never both — the platform refuses either way.
 */
export async function lookupSales(
  branchId: string | null,
  by: { band: string } | { phone: string } | { receipt: string },
  limit = 50,
  familyHistory = false,
): Promise<SaleLookupResult> {
  const params = new URLSearchParams();
  if ('band' in by) params.set('band', by.band);
  else if ('phone' in by) params.set('phone', by.phone);
  else params.set('receipt', by.receipt);
  if (familyHistory && branchId) params.set('familyHistory', 'true');
  if (branchId) params.set('branchId', branchId);
  params.set('limit', String(limit));
  const answer = await api.get<{ match: SaleLookupMatch; sales: ApiSaleListItem[]; relatedSales?: ApiSaleListItem[] }>(
    `/sales/lookup?${params.toString()}`,
  );
  return { match: answer.match, sales: answer.sales.map(sale => toTxn(sale, {})),
    ...(answer.relatedSales && { relatedSales: answer.relatedSales.map(sale => toTxn(sale, {})) }) };
}

/**
 * The rows a search shows: the lookup's finds and the day's own rows that the
 * on-screen filter kept, each sale once, newest first. A band sold yesterday
 * is found by the lookup and not by the filter, and a sale found both ways
 * must not appear twice.
 */
export function mergeLookup(
  local: readonly HistoryTxn[],
  found: readonly HistoryTxn[] | null,
): HistoryTxn[] {
  if (!found || found.length === 0) return [...local];
  const seen = new Set<string>();
  const rows: HistoryTxn[] = [];
  for (const t of [...found, ...local]) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    rows.push(t);
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * What a set of sales actually took, in baht, net of refunds: an order rung up
 * and never tendered, or one that was voided, is not spend (the prototype's
 * `totalSpent`, "net of refunds", `mockApi.ts:getTransactionsByMember`).
 */
export function spentOf(txns: readonly HistoryTxn[]): number {
  const satang = txns
    .filter((t) => t.badge !== 'unpaid' && t.badge !== 'part_paid' && t.badge !== 'voided')
    .reduce((sum, t) => sum + Math.max(0, t.ledger.totals.grossSatang - t.ledger.totals.refundedSatang), 0);
  return baht(satang);
}

// --- S2-11: refunds ------------------------------------------------------------

/**
 * One choice in the Refund dialog's "By item" list (`RefundModal.tsx`).
 *
 * The prototype listed one row per CART line — "2 Hours Play · 3 ppl", "2×
 * Iced Latte" (`TransactionDetail.tsx:150-166`) — and that is the grouping the
 * detail already draws (`cartLineId`). The platform refunds SALE lines, which
 * are the components of a cart line (kids, adults, socks), so a row carries
 * every component still unrefunded and the refund names them all.
 *
 * A line an earlier refund already covered is left out (the platform would
 * refuse it, `REFUND_LINE_ALREADY_REFUNDED`), and so is a row worth nothing: the
 * prototype listed no free promo item, and a ฿0 refund refunds nothing.
 */
export interface RefundItemOption {
  /** The cart line — the row's key. */
  id: string;
  label: string;
  /** Selecting the child ticket includes this part. */
  parentId?: string;
  /** The sale lines this row refunds. */
  lineIds: string[];
  amountSatang: number;
  units?: { sold: number; returned: number; grossSatang: number };
}

export function returnedUnitValue(option: NonNullable<RefundItemOption['units']>, count: number): number {
  return refundUnitAmount(option.grossSatang, option.sold, option.returned, count);
}

const ADMISSION_KINDS = new Set(['kids', 'adults_paid', 'adults_free']);

/**
 * SCRUM-934 — THE CHILD A CART LINE IS FOR. A drop-off or nanny child's cart
 * line is the child's stay, and every sale line of it names the child
 * (`childName`). Two children on one sale are two rows of the same package —
 * "1 Hour Play · 1 ppl" twice — and the name is what tells a manager which
 * row frees which child. Null on a line that is not a child's.
 */
export function childOfLines(lines: readonly Pick<ApiSaleLine, 'childName'>[]): string | null {
  return lines.find((line) => line.childName)?.childName ?? null;
}

/** A row's name with its child before it — "Mali · 1 Hour Play" — or the name as it was. */
export function withChildName(name: string, lines: readonly Pick<ApiSaleLine, 'childName'>[]): string {
  const child = childOfLines(lines);
  return child ? `${child} · ${name}` : name;
}

/**
 * SCRUM-953 — WHAT AN ITEM CARD IN HISTORY SAYS A LINE COST: the order panel's
 * figure for it (`OrderSummary`), so the cards, the Subtotal under them, each
 * discount and the total read as one sum, desk and phone.
 *
 * The panel lists each line at its price before any discount (a 10 percent
 * code on ฿1,605: ฿915 and ฿690), then Subtotal ฿1,605, the code −฿160.50 and
 * Total ฿1,444.50. History listed the line's share AFTER the discount (฿823.50
 * and ฿621) under the same Subtotal ฿1,605, so the cards did not add up to it.
 * The ledger keeps both: `baseSatang` is the line before discounts, service
 * charge and any tax added on top (the money card lists those below the
 * Subtotal), and the Subtotal is their sum. A voucher's free item is the one
 * line the panel shows at ฿0 though its shelf price is in the Subtotal: it
 * reads ฿0 here too, as it was.
 */
export function lineShownSatang(line: Pick<ApiSaleLine, 'kind' | 'baseSatang' | 'grossSatang'>): number {
  return line.kind === 'promo_item' ? line.grossSatang : line.baseSatang;
}

/** An item card's own figure: its lines' (`lineShownSatang`). */
export function linesShownSatang(lines: readonly Pick<ApiSaleLine, 'kind' | 'baseSatang' | 'grossSatang'>[]): number {
  return lines.reduce((sum, line) => sum + lineShownSatang(line), 0);
}

export function refundItemOptions(
  detail: Pick<ApiSaleDetail, 'lines' | 'refunds'>,
  nameOf: (line: ApiSaleLine) => string | null = () => null,
): RefundItemOption[] {
  const refunded = new Map<string, number>();
  for (const entry of (detail.refunds ?? []).flatMap(r => r.lines)) {
    if (!entry.restockOnly) refunded.set(entry.saleLineId, (refunded.get(entry.saleLineId) ?? 0) + entry.quantity);
  }
  const groups = new Map<string, ApiSaleLine[]>();
  for (const line of detail.lines) {
    const group = groups.get(line.cartLineId) ?? [];
    group.push(line);
    groups.set(line.cartLineId, group);
  }
  const options: RefundItemOption[] = [];
  for (const [cartLineId, lines] of groups) {
    const open = lines.filter((line) => (refunded.get(line.id) ?? 0) < line.quantity);
    const amountSatang = open.reduce((sum, line) => {
      const previous = refunded.get(line.id) ?? 0;
      return sum + refundUnitAmount(line.grossSatang, line.quantity, previous, line.quantity - previous);
    }, 0);
    if (open.length === 0 || amountSatang <= 0) continue;
    const first = lines[0]!;
    const people = lines
      .filter((line) => ADMISSION_KINDS.has(line.kind))
      .reduce((sum, line) => sum + line.quantity, 0);
    const name = nameOf(first) ?? first.stayDurationLabel ?? first.label;
    const label =
      people > 0
        ? `${name} · ${people} ppl`
        : lines.length === 1
          ? `${first.quantity}× ${first.label}`
          : name;
    const units = lines.length === 1 && first.kind === 'merch_item' && first.quantity > 1
      ? { sold: first.quantity, returned: refunded.get(first.id) ?? 0, grossSatang: first.grossSatang }
      : undefined;
    const optionLabel = units ? `${first.label} · ${units.sold} sold` : withChildName(label, lines);
    const ticket = lines.some(line => line.kind === 'kids');
    const childStillPaid = open.some(line => line.kind === 'kids' && line.grossSatang > 0);
    const parts = ticket ? open.filter(line => line.kind !== 'kids' && line.kind !== 'adults_free' && line.grossSatang > 0) : [];
    if (!parts.length || childStillPaid) {
      options.push({ id: cartLineId, label: parts.length ? `${optionLabel} · includes remaining paid extras` : optionLabel,
        lineIds: open.map(line => line.id), amountSatang, ...(units && { units }) });
    }
    for (const part of parts) {
      const previous = refunded.get(part.id) ?? 0;
      options.push({ id: part.id, ...(childStillPaid ? { parentId: cartLineId } : {}),
        label: withChildName(part.label, lines), lineIds: [part.id],
        amountSatang: refundUnitAmount(part.grossSatang, part.quantity, previous, part.quantity - previous) });
    }
  }
  return options;
}

/** One refund cannot select both a ticket and a part already included in that ticket. */
export function toggleRefundItem(selected: string[], id: string, options: readonly { id: string; parentId?: string }[]): string[] {
  if (selected.includes(id)) return selected.filter(value => value !== id);
  const parent = options.find(option => option.id === id)?.parentId;
  const children = new Set(options.filter(option => option.parentId === id).map(option => option.id));
  return [...selected.filter(value => value !== parent && !children.has(value)), id];
}

/** What a refund may still be for: the detail's figure when it has one, else the totals'. */
export function refundRemainingSatang(
  detail: Pick<ApiSaleDetail, 'refundableSatang'> | null,
  totals: Pick<ApiSaleTotals, 'grossSatang' | 'refundedSatang'>,
): number {
  if (detail?.refundableSatang !== undefined) return Math.max(0, detail.refundableSatang);
  return Math.max(0, totals.grossSatang - totals.refundedSatang);
}

/**
 * THE AMOUNT A REFUND IS FOR — the prototype's clamp (`RefundModal.tsx`
 * `amountTHB = Math.min(rawAmount, maxRefund)`, and again in
 * `mockApi.ts:recordRefund`), in satang, through the same `resolveRefundAmount`
 * the platform applies. `clamped` is what lets the dialog say "capped at"
 * rather than refund a different figure than the one keyed in without a word.
 */
export function refundAmountFor(input: {
  mode: RefundMode;
  remainingSatang: number;
  options: readonly RefundItemOption[];
  selected: readonly string[];
  customSatang: number;
}): { amountSatang: number; requestedSatang: number; clamped: boolean; lineIds: string[] } {
  const picked = input.options.filter((option) => input.selected.includes(option.id));
  const resolved = resolveRefundAmount({
    mode: input.mode,
    remainingSatang: input.remainingSatang,
    itemsSatang: picked.reduce((sum, option) => sum + option.amountSatang, 0),
    customSatang: Math.max(0, Math.round(input.customSatang)),
  });
  return {
    ...resolved,
    lineIds: input.mode === 'items' ? picked.flatMap((option) => option.lineIds) : [],
  };
}

/** What the Refund dialog sends. The platform decides where the money goes. */
export interface SaleRefundBody {
  mode: RefundMode;
  lineIds?: string[];
  quantities?: Record<string, number>;
  amountSatang?: number;
  reason: string;
  note?: string | null;
  actionId: string;
  /** SCRUM-1200 — the refund window's tick that the party's guests have arrived (a settlement only). */
  arrivalsAcknowledged?: boolean;
}

export interface SaleRefundAnswer {
  /** True when this press had already been recorded and nothing was written. */
  replay: boolean;
  refund: ApiRefund;
  sale: ApiSale;
  refundStatus: RefundStatus;
  refundableSatang: number;
  requestedSatang: number;
  clamped: boolean;
  /**
   * SCRUM-900 — the void and updated slips the kitchen and the bar were not
   * sent ("Void slip for the bar not printed — no bar printer at …"), in the
   * shape of a sale's printing notes. Empty when all is well; absent from an
   * api older than SCRUM-900.
   */
  printing?: { notes: string[] };
}

/** A short stable digest of a request body, for an idempotency key. FNV-1a, hex. */
function digest(value: unknown): string {
  const s = JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Refund a finalised sale (`POST /sales/:id/refunds`). Online only, and only
 * with a manager's approval: an account without `pos:refund:approve` is
 * refused `REFUND_APPROVAL_REQUIRED` in the platform's words.
 *
 * The action id is one per dialog, so a retry of the same press after a lost
 * answer replays the refund it recorded; the idempotency key carries the body,
 * so a corrected amount is a new request rather than a mismatch.
 */
export function refundSale(saleId: string, body: SaleRefundBody): Promise<SaleRefundAnswer> {
  return api.post<SaleRefundAnswer>(`/sales/${encodeURIComponent(saleId)}/refunds`, body, {
    idempotencyKey: `refund:${saleId}:${body.actionId}:${digest(body)}`,
    headers: { 'x-oto-action-id': body.actionId },
  });
}

/**
 * SCRUM-1200 — what a party settlement's refund window shows before anything
 * can be confirmed (`GET /sales/:id/party-arrivals`): the guests banded, those
 * still active, and the guests on the party's tab. `party` is null for any
 * other sale.
 */
export function readSalePartyArrivals(saleId: string): Promise<ApiResponse<'/sales/{id}/party-arrivals', 'get'>> {
  return api.get<ApiResponse<'/sales/{id}/party-arrivals', 'get'>>(`/sales/${encodeURIComponent(saleId)}/party-arrivals`);
}

/** A fresh action id for one Refund dialog, or one Reprint press. */
export const newActionId = (): string => idemKey();

/**
 * SCRUM-1203 — "Undo this entry" (`POST /sales/:id/undo-entry`): a closed
 * sale whose total is ฿0, undone with a reason. The same approval as a
 * refund; the action id is one per dialog, so a retry replays the undo.
 */
export function undoZeroEntry(saleId: string, body: { reason: string; actionId: string }) {
  return api.post<ApiResponse<'/sales/{id}/undo-entry', 'post'>>(`/sales/${encodeURIComponent(saleId)}/undo-entry`, body, {
    idempotencyKey: `undo-entry:${saleId}:${body.actionId}:${digest(body)}`,
    headers: { 'x-oto-action-id': body.actionId },
  });
}

// --- S2-11: reprints ------------------------------------------------------------

/**
 * One row in the Reprint dialog (`ReprintModal.tsx`), ported from
 * `TransactionDetail.tsx:171-197`: the full receipt, each bracelet group and
 * the F&B pick-up ticket. The prototype's credit-grant rows print with S2-14a
 * and are not offered. A shop sale's receipt is the same paper under its own
 * kind (`merch_receipt`).
 */
export interface ReprintOption {
  kind: SaleReprintKind;
  label: string;
  sublabel?: string;
}

export function reprintOptions(
  detail: Pick<ApiSaleDetail, 'lines' | 'bands' | 'printJobs' | 'pickupCode' | 'noServe'> & Pick<Partial<ApiSaleDetail>, 'issuedVouchers'>,
  kind: TxnKind,
): ReprintOption[] {
  // SCRUM-1203 — a Golden Ticket's code prints on the receipt, under its item:
  // the receipt is the ticket's slip, so its row says so. A ticket used by its
  // own sale prints no code.
  const codes = (detail.issuedVouchers ?? []).filter((v) => !v.usedOnIssuingSale).map((v) => `${v.nameEn} ${v.code}`);
  const options: ReprintOption[] = [
    {
      kind: kind === 'merch' ? 'merch_receipt' : 'receipt',
      label: 'Full receipt',
      ...(codes.length > 0 ? { sublabel: `with ${codes.join(', ')}` } : {}),
    },
  ];
  const count = (bandKind: 'kid' | 'adult', lineKinds: readonly string[]): number => {
    const bands = (detail.bands ?? []).filter((b) => b.kind === bandKind && b.status !== 'revoked');
    // A sale finalised while the platform had no band key has no bands yet;
    // reprinting them issues them, so the count comes from its lines.
    return bands.length > 0
      ? bands.length
      : detail.lines
          .filter((line) => lineKinds.includes(line.kind))
          .reduce((sum, line) => sum + line.quantity, 0);
  };
  const kids = count('kid', ['kids']);
  const adults = count('adult', ['adults_paid', 'adults_free']);
  if (kids > 0) options.push({ kind: 'kids_bands', label: 'Child bracelet', sublabel: `×${kids}` });
  if (adults > 0) {
    options.push({ kind: 'adult_bands', label: 'Adult bracelet', sublabel: `×${adults}` });
  }
  const hasPrep =
    (detail.printJobs ?? []).some((j) => j.kind === 'kitchen_ticket' || j.kind === 'bar_ticket') ||
    (kind === 'fnb' && detail.lines.some((line) => line.kind === 'fnb_item'));
  if (hasPrep && !detail.noServe) {
    options.push({
      kind: 'prep',
      label: 'Re-send kitchen / bar tickets',
      ...(detail.pickupCode ? { sublabel: `Pickup #${detail.pickupCode}` } : {}),
    });
  }
  return options;
}

/**
 * SCRUM-1203 — "PRINT WRISTBANDS": a finalised ticket sale that has none of its
 * bands yet — a group sale made before group sales were banded — issues them
 * through the reprint (`POST /sales/:id/reprints` mints what the sale owes, one
 * press at a time, never for a refunded sale) and prints them. The kinds to
 * send, kids first; empty once the sale has any band, or when it owes none (a
 * drop-off or nanny child's band is issued at check-in, not here).
 */
export function bandsToIssue(detail: Pick<ApiSaleDetail, 'lines' | 'bands'>, status: string): SaleReprintKind[] {
  if (status !== 'finalised' || (detail.bands ?? []).length > 0) return [];
  const owing = detail.lines.filter(
    (line) =>
      line.ticketPackageId !== null &&
      line.quantity > 0 &&
      !line.supervised &&
      !line.supervisedStay &&
      !line.pickupStay &&
      (!line.doorChoice || line.doorChoice.service === 'none'),
  );
  const kinds: SaleReprintKind[] = [];
  if (owing.some((line) => line.kind === 'kids')) kinds.push('kids_bands');
  if (owing.some((line) => line.kind === 'adults_paid' || line.kind === 'adults_free')) kinds.push('adult_bands');
  return kinds;
}

export const BANDS_TO_ISSUE_LABEL: Partial<Record<SaleReprintKind, string>> = {
  kids_bands: 'Child wristbands',
  adult_bands: 'Adult wristbands',
};

export interface SaleReprintAnswer {
  jobs: ApiSalePrintJob[];
  bands: ApiSaleBand[];
  /** "Bar ticket not printed — no bar printer at this station", and the like. */
  notes: string[];
}

/**
 * Print a finalised sale's paper again (`POST /sales/:id/reprints`), at the
 * station this session is at. A band keeps its id and its code; the job it
 * replaces is marked, and the new one names its original in `reprintOf`.
 */
export function reprintSale(
  saleId: string,
  kind: SaleReprintKind,
  actionId: string,
  bandId?: string,
): Promise<SaleReprintAnswer> {
  return api.post<SaleReprintAnswer>(
    `/sales/${encodeURIComponent(saleId)}/reprints`,
    { kind, actionId, ...(bandId && { bandId }) },
    {
      idempotencyKey: `reprint:${saleId}:${kind}:${actionId}`,
      headers: { 'x-oto-action-id': actionId },
    },
  );
}

// --- S2-11: which band goes on which bracelet row ---------------------------------

/**
 * The bands of a sale filed under the till's own cart lines, so the payment
 * confirmation can put each code beside the bracelet row it belongs to: the
 * band names its sale line, and the sale line names its cart line. The key is
 * `<cartLineId>:<kid|adult>`. A band whose line cannot be placed goes in
 * `unplaced`, and is still shown — a code staff cannot read out is no use.
 */
export function bandsByCartLine(
  bands: readonly ApiSaleBand[],
  lines: readonly Pick<ApiSaleLine, 'id' | 'cartLineId'>[],
): { byRow: Map<string, ApiSaleBand[]>; unplaced: ApiSaleBand[] } {
  const cartOf = new Map(lines.map((line) => [line.id, line.cartLineId]));
  const byRow = new Map<string, ApiSaleBand[]>();
  const unplaced: ApiSaleBand[] = [];
  for (const band of bands) {
    if (band.status === 'revoked') continue;
    const cart = band.saleLineId ? cartOf.get(band.saleLineId) : undefined;
    if (!cart) {
      unplaced.push(band);
      continue;
    }
    const key = `${cart}:${band.kind}`;
    byRow.set(key, [...(byRow.get(key) ?? []), band]);
  }
  return { byRow, unplaced };
}

/** "T1-7KMQ4X · Mali" — a band as staff read it out. */
export function bandLabel(band: Pick<ApiSaleBand, 'shortCode' | 'childName'>): string {
  const code = band.shortCode ?? 'No code';
  return band.childName ? `${code} · ${band.childName}` : code;
}


// Paid play extensions are separate charges: the original receipt stays unchanged.
export type ExtensionSelection =
  | { mode: 'bands'; bandIds: string[] }
  | { mode: 'count'; braceletCount: number };
/** SCRUM-797 — `unitSatang` is ONE child's price for the option's hours (hours × ฿300). */
export interface SaleExtensionOption { id: string; label: string; hours: number; minutes: number; unitSatang: number }
export interface ExtensionBand {
  id: string;
  shortCode: string;
  kind: string;
  /**
   * SCRUM-797 — a child's bracelet on one of the order's 1- or 2-hour tickets:
   * that child is charged for the extra hour, so the bracelet always carries it
   * and stays ticked. Absent from an older platform's answer.
   */
  charged?: boolean;
}
export interface SaleExtension {
  id: string;
  chargeSaleId: string;
  optionId: string;
  label: string;
  minutesAdded: number;
  braceletCount: number;
  amountSatang: number;
  selection: ExtensionSelection;
  status: 'pending' | 'applied' | 'voided';
  createdAt: string;
  createdByName: string | null;
  appliedAt: string | null;
  currentBandIds?: string[];
  needsReselection?: boolean;
  /** The configured tender codes that took this charge, oldest first. */
  paymentMethods?: string[];
  /** SCRUM-1223 — given as Pay later: who and when. */
  payLater?: { at: string; byName: string | null } | null;
  /** SCRUM-1223 — a manager marked it not collected at End of Day. */
  notCollected?: { at: string; reason: string } | null;
  /** SCRUM-1223 — a Pay later still unpaid: taken at pick-up. */
  owed?: boolean;
}
export interface SaleExtensionsRead {
  options: SaleExtensionOption[];
  /** SCRUM-797 — the children the extra hour is charged for: those on the order's 1- and 2-hour tickets. */
  children: number;
  /** ฿300 for one child for one hour, as the platform charges it. */
  perChildHourSatang: number;
  /** Why this order takes no extra hour (a Full Day pass, no child), in the platform's words. */
  refusal?: { code: string; message: string } | null;
  eligibleBands: ExtensionBand[];
  extensions: SaleExtension[];
  /** SCRUM-1223 — whether Pay later is offered here, and why not (only for a child in Drop-Off or Nanny care). */
  payLater?: { offered: boolean; reason: string | null };
}
export interface SaleExtensionBody {
  actionId: string;
  stationId: string;
  optionId: string;
  selection: ExtensionSelection;
}
export const readSaleExtensions = (saleId: string) =>
  api.get<SaleExtensionsRead>(`/sales/${encodeURIComponent(saleId)}/extensions`);
export const createSaleExtension = (saleId: string, body: SaleExtensionBody) =>
  api.post<{ extension: SaleExtension; sale: import('./sales').ApiSale; replay?: boolean }>(
    `/sales/${encodeURIComponent(saleId)}/extensions`, body,
    { idempotencyKey: `extension:${saleId}:${body.actionId}`, headers: { 'x-oto-action-id': body.actionId } },
  );

export const reselectExtensionBands = (saleId: string, extensionId: string, body: { actionId: string; stationId: string; bandIds: string[] }) =>
  api.post<{ replay: boolean }>(`/sales/${encodeURIComponent(saleId)}/extensions/${encodeURIComponent(extensionId)}/bands`, body,
    { idempotencyKey: `extension-reselect:${extensionId}:${body.actionId}`, headers: { 'x-oto-action-id': body.actionId } });

/** SCRUM-1223 — give a pending Add time as Pay later: the time goes on now, the charge is paid at pick-up. */
export const payLaterExtension = (saleId: string, extensionId: string, body: { actionId: string; stationId: string }) =>
  api.post<{ replay: boolean; extensionId: string; jobs: unknown[]; notes: string[] }>(
    `/sales/${encodeURIComponent(saleId)}/extensions/${encodeURIComponent(extensionId)}/pay-later`, body,
    { idempotencyKey: `extension-pay-later:${extensionId}:${body.actionId}`, headers: { 'x-oto-action-id': body.actionId } });

// SCRUM-1204 — Drop-Off or Nanny added to a child already inside: a separate
// charge linked to the admission, as Add time is. The form is the fresh
// flow's registration, written first; the child keeps the same wristband.
export interface SupervisionAdditionBand {
  childAgeYears?: number | null;
  id: string;
  shortCode: string;
  status: string;
  childId: string | null;
  childName: string | null;
  ticketLabel: string | null;
  stayHours: number | null;
  enteredAt: string | null;
  endsAt: string | null;
  eligible: boolean;
  refusal: { code: string; message: string } | null;
}
export interface SupervisionAddition {
  id: string;
  chargeSaleId: string;
  bandId: string;
  checkinId: string;
  registrationId: string;
  service: 'drop_off' | 'nanny';
  hours: number;
  feeSatang: number;
  foodSatang: number;
  amountSatang: number;
  status: 'pending' | 'applied' | 'voided';
  createdAt: string;
  createdByName: string | null;
  appliedAt: string | null;
  voidedAt: string | null;
  childName: string | null;
  stayStatus: string | null;
  paymentMethods: string[];
  /** The charge's own receipt number, for History's "Drop-Off added" card. Absent from an older platform. */
  receiptNumber?: string | null;
}
/**
 * SCRUM-1204 — on the sale detail of an Add Drop-Off charge still taking
 * money: its addition, the child and band it is for, the admission it is
 * linked to, and whether it may be paid now (`refusal` in plain words when
 * not). Null on every other sale; absent from an older platform.
 */
export interface FoundDropOffCharge {
  id: string;
  status: 'pending' | 'applied' | 'voided';
  sourceSaleId: string;
  sourceReceiptNumber: string | null;
  sourceCustomerTier: string | null;
  sourceMemberId: string | null;
  bandId: string;
  bandShortCode: string | null;
  checkinId: string;
  registrationId: string;
  childName: string | null;
  service: 'drop_off' | 'nanny';
  hours: number;
  feeSatang: number;
  foodSatang: number;
  amountSatang: number;
  createdAt: string;
  createdByName: string | null;
  stayHours: number | null;
  stayStatus: string | null;
  payable: boolean;
  refusal: { code: string; message: string } | null;
  /**
   * SCRUM-1204 — resumed, not refused, when only the form's photo did not
   * save (`missing`): the photo is asked again on the same form, then paid.
   * What the form saved, shown again: who collects and the number. Absent
   * from an older platform, which answers `payable` alone.
   */
  resumable?: boolean;
  missing?: 'photo'[];
  guardianName?: string | null;
  guardianPhone?: string | null;
  contactChannel?: string | null;
}
export interface SupervisionAdditionsRead {
  open: boolean;
  refusal: { code: string; message: string } | null;
  bands: SupervisionAdditionBand[];
  additions: SupervisionAddition[];
}
export interface SupervisionAdditionBody {
  nannyHours?: number;
  actionId: string;
  stationId: string;
  bandId: string;
  registrationId: string;
  checkinId: string;
}
export const readSupervisionAdditions = (saleId: string) =>
  api.get<SupervisionAdditionsRead>(`/sales/${encodeURIComponent(saleId)}/supervision-additions`);
export const createSupervisionAddition = (saleId: string, body: SupervisionAdditionBody) =>
  api.post<{ addition: SupervisionAddition; sale: import('./sales').ApiSale; replay?: boolean }>(
    `/sales/${encodeURIComponent(saleId)}/supervision-additions`, body,
    { idempotencyKey: `supervision-addition:${saleId}:${body.actionId}`, headers: { 'x-oto-action-id': body.actionId } },
  );
/**
 * SCRUM-1204 — Resume an Add Drop-Off charge left unpaid at this till: any
 * staff member here who may add a Drop-Off. The platform records who resumed
 * it and refuses, in plain words, a charge that can no longer be resumed.
 */
export const resumeSupervisionAdditionCharge = (chargeSaleId: string, body: { actionId: string; stationId: string }) =>
  api.post<ApiResponse<'/sales/{id}/supervision-addition/resume', 'post'>>(
    `/sales/${encodeURIComponent(chargeSaleId)}/supervision-addition/resume`, body,
    { idempotencyKey: `supervision-addition-resume:${chargeSaleId}:${body.actionId}`, headers: { 'x-oto-action-id': body.actionId } },
  );

// SCRUM-1204 — "Edit order": a sale added to a paid order. The added sale is
// written and paid as any sale is; this records which order it belongs to.
export interface SaleAddedItem {
  label: string;
  quantity: number;
}
export interface SaleAddedSale {
  saleId: string;
  receiptNumber: string | null;
  status: string;
  finalisedAt: string | null;
  totalSatang: number;
  refundedSatang: number;
  items: SaleAddedItem[];
}
export interface SaleAdditionsRead {
  originalHasAdult?: boolean;
  addedTo: { saleId: string; receiptNumber: string | null; status: string; finalisedAt: string | null } | null;
  added: SaleAddedSale[];
}
export const readSaleAdditions = (saleId: string) =>
  api.get<SaleAdditionsRead>(`/sales/${encodeURIComponent(saleId)}/additions`);
export const removeFreeSocks = (saleId: string, lineId: string, returnToStock: boolean) =>
  api.post<ApiResponse<'/sales/{id}/lines/{lineId}/remove-free-socks', 'post'>>(
    `/sales/${encodeURIComponent(saleId)}/lines/${encodeURIComponent(lineId)}/remove-free-socks`,
    { returnToStock }, { idempotencyKey: `remove-free-socks:${saleId}:${lineId}:${returnToStock}` },
  );
export const linkSaleAddition = (sourceSaleId: string, body: { actionId: string; addedSaleId: string }) =>
  api.post<{ addition: { id: string; sourceSaleId: string; addedSaleId: string; createdAt: string }; replay: boolean }>(
    `/sales/${encodeURIComponent(sourceSaleId)}/additions`, body,
    { idempotencyKey: `sale-addition:${body.addedSaleId}:${body.actionId}`, headers: { 'x-oto-action-id': body.actionId } },
  );
