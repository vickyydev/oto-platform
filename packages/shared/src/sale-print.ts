import { receiptCompanyLines, type ReceiptCompanyDetails } from './receipt-company';
import { bandShortCode } from './band-code';
import { childOnlyAdmission, childPickupReference } from './child-pickup';
import { wallClockMinutesInTz } from './business-date';
import { isoDateInTz } from './dates';
import { formatTHB } from './money';
import { nameIsPhoneNumber } from './phone';
import { groupPrepTickets, type PrintKind } from './print';
import { summarizeTax, type TaxBreakdown } from './tax';

/**
 * WHAT A SALE PUTS ON PAPER — ONE COMPOSER, TWO FEEDERS (offline plan §2.5,
 * Round 4; S2-11).
 *
 * The receipt, the bands, the prep tickets and the item vouchers a finalised
 * sale prints are composed here from one snapshot of the sale, by pure
 * functions that own no clock, no database and no formatter of their own. The
 * platform feeds them the ledger's rows (`services/sale-printing.ts`, which
 * builds `SalePrintSnapshot` from `pos.sale`, its lines, its attempts and its
 * bands); a box with no internet feeds them the sale it has just finalised on
 * its own disk (`packages/box-agent`, `SaleQueue.record`). Same snapshot in,
 * same document out — so the paper a guest is handed at an offline counter is
 * the paper History would reprint, and the renderer (`@oto/print`) turns both
 * into the same bytes.
 *
 * THE ROUTING IS THE PROTOTYPE'S (`lib/printRouting.tsx`), ported rule by rule
 * when S2-11 wrote it for the platform and moved here unchanged:
 *
 *   - a TICKET sale: one receipt, carrying a credit section — QR and figure —
 *     for each wallet the sale granted, where the prototype printed a credit
 *     voucher per wallet on a slip of its own; a kids band per child and an
 *     adult band per adult; one item voucher per add-on / free-item grant,
 *     grouped by label. Socks are on the receipt only (SCRUM-765): its line
 *     and its "to collect" row, and no slip of their own;
 *   - an F&B order: one receipt carrying only the whole-order note, and one
 *     prep ticket per station that has items — kitchen, then bar — each with
 *     the allergy line, its own items' notes and the order note;
 *   - a SHOP sale: the receipt.
 *
 * The document shapes are `@oto/print`'s (`templates/data.ts`), declared here
 * structurally because this package is read by browsers and that one is Node
 * only; `apps/api/test/sales-printing.test.ts` and the box's print queue hold
 * the two to one another.
 */

// --- What a sale is, for printing ------------------------------------------------

export interface PickupStayTiming {
  service?: 'drop_off' | 'nanny';
  checkedInAt: string | null;
  bookedMinutes: number | null;
  scheduledFor: string | null;
}

/** One line of the sale as the ledger files it: one priced unit. */
export interface SalePrintLine {
  /** The sale line's id (`deriveSaleLineId`), so a band and a voucher can name it. */
  id: string;
  /** The ledger's kind: `kids`, `adults_paid`, `socks`, `fnb_item`, `merch_item`… */
  kind: string;
  label: string;
  quantity: number;
  grossSatang: number;
  /** True on a ticket line's units (`ticket_package_id` set). */
  ticket: boolean;
  /** What the line carries beside its money — see `SaleLinePayload` in the api. */
  payload: {
    modifiers?: { optionName: string }[];
    variant?: { variantLabel: string };
    note?: string;
    prepStation?: string;
    pickupCode?: string;
    takeaway?: boolean;
    noServe?: boolean;
    doorChoice?: { service: string; arrival?: string; nannyHours?: number };
    /** SCRUM-1203 — the campaign the line was sold under (api `services/campaigns.ts`). */
    campaign?: { name?: string; voucherRequired?: boolean; mode?: string; goldenOption?: string | null; goldenSoldNow?: boolean };
  } | null;
  pickupStay?: PickupStayTiming;
  stayHours: number | null;
  stayDurationLabel: string | null;
  /**
   * SCRUM-1109 — the name of the ticket package the line sold ("2 Hours
   * Play"), the plan its bands print. Absent on a line sold from no package,
   * and on a snapshot written before it was carried, whose bands then print
   * the stay label as their plan.
   */
  packageName?: string | null;
  /**
   * SCRUM-765 — the catalogue code of the product the line sold, when it sold
   * one: `AO-SOCKS` names socks picked from a ticket's add-ons. Absent on a
   * snapshot written before it was carried, which then prints as it did.
   */
  productCode?: string | null;
  /**
   * SCRUM-798 — the gift voucher codes this line's item sold (a Golden Ticket
   * per unit), printed under the line: the receipt is the family's voucher.
   * Absent on every other line, and on a snapshot written before it existed.
   */
  voucherCodes?: readonly string[];
  /**
   * SCRUM-1048 — an extra food credit line: the band its credit is loaded on,
   * by its short code, and the child's name when the band carries one, so the
   * receipt says which wrist holds it. Absent on every other line, on a sale
   * whose bands are not minted, and on a snapshot written before it existed.
   */
  creditBand?: { shortCode: string; childName: string | null };
}

/** Money taken, as the receipt lists it. Only tenders that took money belong here. */
export interface SalePrintTender {
  /** The configured token staff chose, else the ledger's method word. */
  method: string;
  last4: string | null;
  amountSatang: number;
  tenderedSatang: number | null;
  changeSatang: number | null;
}

/** A band the sale issued, with what its paper says about who wears it. */
export interface SalePrintBand {
  id: string;
  kind: 'kid' | 'adult';
  /** The signed code — a gate credential. Printed as the QR, never on the receipt. */
  code: string;
  saleLineId: string | null;
  childName: string | null;
  allergies: string | null;
  medicalNotes: string | null;
  dietary: string | null;
  /**
   * S2-13 — the supervision badge of a dropped-off or nanny-supervised child,
   * and the nanny assigned. Configured on the kids band template since the
   * prototype and never printed by it (R-50); the badge prints. The nanny's
   * name printed too until 1 December 2026, when the owner took it off every
   * band (SCRUM-1109); it is still carried, and read by nothing on paper.
   * Absent on every band that is not a supervised child's, and on a box's
   * offline snapshot until round 4 carries it.
   */
  supervisionBadge?: 'DROP-OFF' | 'NANNY' | null;
  pickupStay?: PickupStayTiming;
  /** Older print snapshots omit this field. Current admissions wait for a confirmed Entrance. */
  entryStartedAt?: string | null;
  issuedAt?: string;
  nannyName?: string | null;
  /** Only the assigned employee’s nickname may appear on a kids band. */
  nannyNickname?: string | null;
  /**
   * SCRUM-861 — the extra play paid for THIS band after the sale (SCRUM-797's
   * Add time), in minutes: every applied extension that named the band and
   * was not taken back by a void or a refund. The band's "valid until" moves
   * by it, so the copy printed when the time is added — and any reprint after
   * — reads the leave time the family paid for. Absent on a band with none,
   * and on a snapshot written before it existed, which then prints as it did.
   */
  extraMinutes?: number | null;
}

/** A child on the order, for the kitchen's allergy line. */
export interface SalePrintChild {
  name: string;
  allergies: string | null;
  medicalNotes: string | null;
}

export interface SalePrintSnapshot extends ReceiptCompanyDetails {
  saleId: string;
  receiptNumber: string | null;
  /** When the sale closed (else when it was rung up), ISO. Every printed time is read from it. */
  at: string;
  /** The branch's zone. The composer owns no clock and no zone of its own. */
  timezone: string;
  operatorName: string | null;
  branchName: string | null;
  staffName: string | null;
  /**
   * SCRUM-1208 — the till the sale was rung up on, by its name ("Till 1"),
   * for the kitchen and bar slips. Optional: a snapshot written before it, and
   * a box's offline one, print their slips without it.
   */
  stationName?: string | null;
  memberNickname: string | null;
  /**
   * SCRUM-762 — the number the family gave at the counter (else the member's
   * own), E.164. It was printed on a child's band when an adult stayed with
   * the child; since 1 December 2026 no band prints a number (SCRUM-1109, the
   * owner's word), and nothing on paper reads it. Still carried, so a box and
   * the platform keep writing the same snapshot. Optional so a snapshot
   * written before it existed (a box's stored printout) reads as it did.
   */
  customerPhone?: string | null;
  lines: SalePrintLine[];
  subtotalSatang: number;
  grossSatang: number;
  taxBreakdown: TaxBreakdown;
  tenders: SalePrintTender[];
  /**
   * SCRUM-1200 — on a party's settlement only: the deposit beyond the sale's
   * total, carried onto the party's tab as a payment. Printed under the
   * tenders as "Deposit carried to the party's tab". Absent everywhere else,
   * and on a snapshot written before it existed.
   */
  partyDepositCarriedSatang?: number;
  /** In the order they were minted. */
  bands: SalePrintBand[];
  orderChildren: SalePrintChild[];
  /**
   * SCRUM-494 — the child whose band the F&B order was taken against (the
   * design's `buildPrepTickets` reads the band holder). When present the prep
   * ticket carries this child's own name and allergy line and nobody else's.
   */
  bandHolder?: SalePrintBandHolder | null;
  note: string | null;
  /**
   * SCRUM-527 — the sale's discounts in the order they were applied: promo
   * codes, manual discounts and the staff benefit, each as History's money
   * card shows it. Optional so a snapshot written before it existed (a box's
   * stored printout) prints exactly as it did.
   */
  discounts?: SalePrintDiscount[];
  /**
   * The F&B credit the sale loaded, one wallet per person its tickets paid
   * credit to (S2-14a), in person order — printed at the foot of the receipt,
   * where the separate credit vouchers used to follow it. Optional: a box's
   * offline snapshot grants no wallets, and its receipt prints none.
   */
  credits?: SalePrintCredit[];
  /**
   * SCRUM-1021 — every wallet a food or shop sale was paid from, in whole or
   * in part, with what it held right after this sale (the owner's answer of
   * 19 November: the credit left is printed on every food and shop receipt
   * paid from a band). Optional: a snapshot from before it, and a box's
   * offline one, print as they did.
   */
  walletsLeft?: SalePrintWalletLeft[];
}

/** SCRUM-1021 — one wallet a sale spent from, and what it held after the sale. */
export interface SalePrintWalletLeft {
  usedSatang?: number;
  /** The wallet's balance right after this sale's spend, not what it holds now. */
  balanceAfterSatang: number;
  /** The band it is on, as its short code; null for a wallet on no band. */
  bandShortCode: string | null;
  holderName: string | null;
}

/** One wallet the sale granted, as its credit section prints it. */
export interface SalePrintCredit {
  /** The credit it was granted, not what is left of it. */
  creditSatang: number;
  /** The wallet's ONE voucher QR; null when it has none. */
  qrCode: string | null;
  holderName: string | null;
  /** The band the wallet is also on, as its short code; null until a band is paired with it. */
  bandShortCode: string | null;
}

/**
 * One discount row as the sale filed it (`pos.sale_discount`), carrying the
 * words History shows beside its amount (`DiscountLabel`, `SaleDetail.tsx`).
 * A voucher's label arrives already masked: a receipt is never a credential.
 */
export interface SalePrintDiscount {
  targetLineId?: string;
  percentBp?: number;
  kind: 'manual' | 'promo';
  label: string | null;
  targetLabel: string | null;
  amountSatang: number;
  reason: string | null;
  note: string | null;
  appliedByName: string | null;
}

/** The band holder of an F&B order, for the prep ticket. */
export interface SalePrintBandHolder {
  name: string;
  /** Allergies and medical notes, joined; null when the parent declared none. */
  allergiesMedical: string | null;
  /**
   * SCRUM-1208 — the short code of the band the order was taken on
   * ("PI1-8NJZGF"), printed beside the holder on the kitchen and bar slips.
   * Optional: absent when the stay has no band, and on a snapshot written
   * before it, whose slips name the holder alone.
   */
  shortCode?: string | null;
}

// --- The documents (`@oto/print` `templates/data.ts`, structurally) ----------------

export interface SalePrintedLine {
  discounts?: { label: string; amount: string }[];
  unitPrice?: string;
  qty: number;
  name: string;
  price?: string;
  note?: string;
}

/**
 * SCRUM-1208 — a prep slip's line: the printed line, and for a dish with
 * options its plain name and the options one by one (`PrepLine` in
 * `@oto/print`). `name` keeps the options folded in for a box whose renderer
 * predates the two.
 */
export interface SalePrepLine extends SalePrintedLine {
  dishName?: string;
  options?: string[];
}

export interface FoodPickupOptions {
  takeaway?: boolean;
  noServe?: boolean;
}

/** The options apply to the whole order. Every F&B line stores them with its pickup number. */
export function foodPickupOptionsOf(lines: readonly { kind: string; payload?: unknown }[]): FoodPickupOptions {
  const payload = lines.find(line => line.kind === 'fnb_item')?.payload as FoodPickupOptions | null | undefined;
  return { ...(payload?.takeaway === true && { takeaway: true }), ...(payload?.noServe === true && { noServe: true }) };
}

export interface SaleReceiptDocument {
  /** Guest sale, as distinct from a refund or account statement. */
  guestReceipt?: true;
  amountDue?: string;
  foodPickupLabel?: string;
  childPickupReference?: string;
  childPickupTimes?: string[];
  title: string;
  taxInvoiceLines?: string[];
  receiptNumber?: string;
  dateTime?: string;
  staffName?: string;
  memberNickname?: string;
  lines: SalePrintedLine[];
  subtotal?: string;
  /** SCRUM-527 — one row per discount, between the subtotal and the service charge. */
  discounts?: SaleReceiptDiscountRow[];
  service?: string;
  vat?: string;
  total: string;
  tenders?: { label: string; amount: string }[];
  bandCodes?: string[];
  creditGrants?: string[];
  orderNote?: string;
  /** One section per wallet the sale granted: `CreditVoucherData` in `@oto/print`. */
  creditVouchers?: SaleReceiptCreditVoucher[];
  /** SCRUM-1021 — the credit left on each band the sale was paid from, under the tenders. */
  creditLeft?: SaleReceiptCreditLeftRow[];
  /** Each row of `summarizeTax(sale.tax_breakdown)`: service, VAT included, VAT added. */
  taxRows?: { label: string; amount: string; kind: string }[];
  /** True on a copy History (or the box's reprint) asked for. */
  copy?: boolean;
}

/** A wallet's credit on the receipt: the figure, its QR, its holder, its band. */
export interface SaleReceiptCreditVoucher {
  balance: string;
  qrCode?: string;
  holderName?: string;
  bandCode?: string;
}

/** SCRUM-1021 — a band's credit left on paper: the words in English and Thai, "฿500", and whose band. */
export interface SaleReceiptCreditLeftRow {
  label: string;
  amount: string;
  detail?: string;
}

/** SCRUM-1021 — the receipt's words for the credit left on a band: English on the row, Thai under it. */
export const RECEIPT_CREDIT_LEFT_LABEL = 'Credit left';
export const RECEIPT_CREDIT_LEFT_LABEL_TH = 'เครดิตคงเหลือ';

/**
 * SCRUM-1021 — one band's credit left as the receipt prints it: the figure
 * the wallet held right after the sale on the row, and under it the Thai
 * words and the band it is on (its short code, never the signed one), else
 * the holder's name. Two lines rather than one long label, which the receipt
 * head would break inside the Thai word.
 */
export function receiptCreditLeftRow(left: SalePrintWalletLeft): SaleReceiptCreditLeftRow {
  const whose = left.bandShortCode ? `Band ${left.bandShortCode}` : left.holderName?.trim() || null;
  return {
    label: RECEIPT_CREDIT_LEFT_LABEL,
    amount: formatTHB(Math.max(0, left.balanceAfterSatang)),
    detail: [RECEIPT_CREDIT_LEFT_LABEL_TH, whose, left.usedSatang !== undefined ? `Used ${formatTHB(left.usedSatang)}` : null].filter(Boolean).join(' · '),
  };
}

/** A discount on paper: its words, "−฿100", and the small line under it when there is one. */
export interface SaleReceiptDiscountRow {
  label: string;
  amount: string;
  detail?: string;
}

export interface SalePrepDocument {
  /** Separate the kitchen pickup reference from the till receipt number. */
  saleOrder?: { pickupCode?: string; number?: string };
  title: string;
  orderRef: string;
  takeaway?: boolean;
  time: string;
  holderName?: string;
  allergiesMedical?: string;
  lines: SalePrepLine[];
  orderNote?: string;
  /**
   * SCRUM-1208 — each optional, so a renderer that predates them prints the
   * slip it always printed and the current one leaves out what is not sent:
   * the day ("9 Dec"), the till ("Till 1"), the first name of who took the
   * order, the band's short code beside the holder, that the order was taken
   * on no wristband, and that this is a reprint.
   */
  date?: string;
  till?: string;
  takenBy?: string;
  bandCode?: string;
  guestOrder?: boolean;
  copy?: boolean;
}

/**
 * One band's paper. NO NAME AND NO NUMBER since 1 December 2026 (SCRUM-1109,
 * the owner: "remove the name and nanny name an tel number"): no holder name,
 * no nanny's name and no adult's phone are sent, so a box that has not been
 * updated, whose renderer still draws them when a document carries them,
 * prints none of them either. The short code under the QR is the band's only
 * reference.
 */
export interface SaleBandDocument {
  /**
   * What a renderer from before SCRUM-1109 prints: "2 hours · valid until
   * 16:05". Still sent, unchanged, so a box that has not been updated prints
   * the band it always printed; the current renderer prints `plan`, `date`
   * and `timeRange` instead.
   */
  duration?: string;
  /** SCRUM-1109 — the ticket plan as sold, "2 Hours Play" ("+ 1 hour" after an Add time). */
  plan?: string;
  /** Printable stamp in the branch's zone. Older documents carry only the date. */
  date?: string;
  /** The printer refreshes these words at dispatch, including on a retry. */
  printedTime?: string;
  ticketTiming?: TicketBandTiming;
  /** SCRUM-1109 — the play window, "14:05 – 16:05"; "From 14:05" for a ticket with no stay hours. */
  timeRange?: string;
  dietaryRequirement?: string;
  allergy?: string;
  /** S2-13 — the badge on a supervised child's kids band. The template's own field names (`BandData`). */
  supervisionMode?: 'DROP-OFF' | 'NANNY';
  nannyNickname?: string;
  bandCode?: string;
  shortCode?: string;
}

export interface SaleItemVoucherDocument {
  label: string;
  quantity: number;
}

export type SalePrintDocument =
  | { kind: 'receipt'; data: SaleReceiptDocument }
  | { kind: 'kitchen_ticket' | 'bar_ticket'; data: SalePrepDocument }
  | { kind: 'kids_wristband' | 'adult_wristband'; data: SaleBandDocument }
  | { kind: 'item_voucher'; data: SaleItemVoucherDocument };

/** One printout a sale owes, named by what it is about. */
export interface SalePrintRequest {
  kind: Extract<
    PrintKind,
    'receipt' | 'kitchen_ticket' | 'bar_ticket' | 'kids_wristband' | 'adult_wristband' | 'item_voucher'
  >;
  subjectType: 'sale' | 'band' | 'sale_line';
  subjectId: string;
}

// --- The small rules -----------------------------------------------------------------

/** The ticket units that are things to collect rather than admission (`buildCreditGrants`). */
const ITEM_VOUCHER_KINDS = new Set(['socks', 'addon', 'promo_item']);

/**
 * The socks products' catalogue codes: Regular Socks (`AO-SOCKS`, the code the
 * till, the box and the stock lane already know socks by) and Grip Socks.
 */
export const SOCKS_PRODUCT_CODES: readonly string[] = ['AO-SOCKS', 'AO-GRIPSOCKS'];

/**
 * SCRUM-765 — the things to collect that print on the receipt only.
 *
 * Socks are handed over at the counter with the receipt, which already lists
 * them twice: as a priced line and as "2× Regular Socks to collect". So a slip
 * of their own is not asked for. Add-ons and free items keep theirs.
 *
 * Socks reach the ledger two ways, and neither is told apart by its label: the
 * ticket line's socks count (the engine's socks row, ledger kind `socks`), and
 * a socks product picked from the add-ons (kind `addon`, a catalogue code in
 * `SOCKS_PRODUCT_CODES`). A socks slip queued before this rule still reprints
 * from History (`saleItemVoucherDocument` answers for any line to collect).
 */
export function printsOnReceiptOnly(line: Pick<SalePrintLine, 'kind' | 'productCode'>): boolean {
  return line.kind === 'socks' || (!!line.productCode && SOCKS_PRODUCT_CODES.includes(line.productCode));
}

function hhmm(instant: Date, timezone: string): string {
  const minutes = wallClockMinutesInTz(instant, timezone);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** `2026-09-30 14:05` in the branch's own time. */
function stampIn(instant: Date, timezone: string): string {
  return `${isoDateInTz(instant, timezone)} ${hhmm(instant, timezone)}`;
}

/** A line's chosen options: the size, then the modifiers, as the till took them. */
function lineOptions(line: SalePrintLine): string[] {
  const payload = line.payload ?? {};
  return [
    payload.variant?.variantLabel,
    ...(payload.modifiers ?? []).map((m) => m.optionName),
  ].filter((v): v is string => !!v);
}

function lineName(line: SalePrintLine): string {
  const extras = lineOptions(line);
  return extras.length ? `${line.label} (${extras.join(', ')})` : line.label;
}

/** The admission duration sold on this line, on the original receipt and on a copy. */
function receiptLineName(line: SalePrintLine): string {
  const name = lineName(line);
  if (line.kind !== 'kids' && line.kind !== 'adults_paid' && line.kind !== 'adults_free') return name;
  const duration = line.stayDurationLabel?.trim() ||
    (line.stayHours && line.stayHours > 0 ? extraPlayLabel(Math.round(line.stayHours * 60)) : line.packageName?.trim());
  if (!duration || name.toLowerCase().includes(duration.toLowerCase())) return name;
  return `${name} · ${duration}`;
}

/** SCRUM-1208 — a prep slip's line: the printed line, and a dish's options one by one. */
function prepLineOf(line: SalePrintLine): SalePrepLine {
  const options = lineOptions(line);
  return {
    qty: line.quantity,
    name: lineName(line),
    note: lineNote(line),
    ...(options.length ? { dishName: line.label, options } : {}),
  };
}

/** SCRUM-1208 — the first name of whoever took the order: the first word of the name the receipt prints. */
function firstNameOf(name: string | null | undefined): string | undefined {
  return name?.trim().split(/\s+/)[0] || undefined;
}

function lineNote(line: SalePrintLine): string | undefined {
  const note = line.payload?.note?.trim();
  // SCRUM-798 — a gift voucher's code under the item that sold it.
  const codes = (line.voucherCodes ?? []).map((code) => `Voucher code: ${code}`);
  // SCRUM-1048 — which band an extra food credit is on, as the band prints it.
  const band = line.creditBand
    ? [`On band ${line.creditBand.shortCode}${line.creditBand.childName ? ` · ${line.creditBand.childName}` : ''}`]
    : [];
  // SCRUM-1203 — a campaign ticket sold against a physical voucher (the Thai
  // Kid Voucher) or a physical Golden Ticket: what was collected is attached
  // to this receipt for accounting, one voucher per child.
  const campaign = line.kind === 'kids' ? line.payload?.campaign : undefined;
  // SCRUM-1203 — a Golden Ticket sold and entered on at once was bought on
  // this receipt: nothing was collected.
  const voucher = campaign?.goldenSoldNow && campaign.goldenOption
    ? ['Golden Ticket bought and used on this sale']
    : campaign?.voucherRequired
    ? [campaign.goldenOption
        ? 'Golden Ticket collected: attach it to this receipt'
        : line.quantity > 1
          ? `Attach the ${line.quantity} collected vouchers to this receipt (one per child)`
          : 'Voucher collected: attach it to this receipt']
    : [];
  // A group admission (School, International): the number of children and the
  // price per child, under the ticket's name.
  const group = campaign?.mode === 'group' && line.quantity > 0
    ? [`${line.quantity} ${line.quantity === 1 ? 'child' : 'children'} × ${formatTHB(Math.round(line.grossSatang / line.quantity))} per child`]
    : line.kind === 'adults_free' && line.payload?.campaign?.mode === 'group' && line.quantity > 0
      ? [`${line.quantity} accompanying ${line.quantity === 1 ? 'adult' : 'adults'}, included`]
      // SCRUM-1203 — "Adults pay": the accompanying adults at the ticket's adult price.
      : line.kind === 'adults_paid' && line.payload?.campaign?.mode === 'group' && line.quantity > 0
        ? [`${line.quantity} accompanying ${line.quantity === 1 ? 'adult' : 'adults'} × ${formatTHB(Math.round(line.grossSatang / line.quantity))} per adult`]
        : [];
  // A Golden Ticket entry names what it redeemed: the entry and its length.
  const golden = campaign?.goldenOption
    ? [[campaign.name ?? 'Golden Ticket Entry', line.stayDurationLabel].filter((v) => !!v).join(' · ')]
    : [];
  // A child left with us on a Golden Ticket: the supervision is included.
  const service = campaign?.goldenOption ? line.payload?.doorChoice?.service : undefined;
  const included = service === 'nanny' ? ['Nanny included'] : service === 'drop_off' ? ['Drop-Off included'] : [];
  const parts = [...(note ? [note] : []), ...codes, ...band, ...group, ...golden, ...included, ...voucher];
  return parts.length > 0 ? parts.join('\n  ') : undefined;
}

/**
 * How a tender reads on the receipt: "Cash", "Card •••• 4242", "QR". Exported
 * for the OTO App's read of a party's sale (SCRUM-822), so its payments are
 * worded as the receipt words them.
 */
export function receiptTenderLabel(tender: Pick<SalePrintTender, 'method' | 'last4'>): string {
  const token = tender.method;
  const word = token.charAt(0).toUpperCase() + token.slice(1).replace(/_/g, ' ');
  return tender.last4 ? `${word} •••• ${tender.last4}` : word;
}

/**
 * SCRUM-527 — a discount's row on paper, worded as History's money card words
 * it (`DiscountLabel` and the reason line under it in `SaleDetail.tsx`): the
 * label, else "Promo" or "Discount"; " · " and what it was aimed at; and under
 * it the reason, " — " the note, " · by " who applied it.
 */
export function receiptDiscountRow(d: SalePrintDiscount): SaleReceiptDiscountRow {
  const label = `${d.label ?? (d.kind === 'promo' ? 'Promo' : 'Discount')}${
    d.targetLabel ? ` · ${d.targetLabel}` : ''
  }`;
  const detail =
    d.reason || d.appliedByName
      ? `${d.reason ?? ''}${d.note ? ` — ${d.note}` : ''}${d.appliedByName ? ` · by ${d.appliedByName}` : ''}`
      : undefined;
  return { label, amount: `−${formatTHB(d.amountSatang)}`, ...(detail ? { detail } : {}) };
}

/**
 * A wallet's credit section on the receipt: what its credit voucher said —
 * the credit it was granted, the QR, the holder — and the band it is also on.
 */
export function receiptCreditVoucher(credit: SalePrintCredit): SaleReceiptCreditVoucher {
  return {
    balance: formatTHB(credit.creditSatang),
    ...(credit.qrCode ? { qrCode: credit.qrCode } : {}),
    ...(credit.holderName ? { holderName: credit.holderName } : {}),
    ...(credit.bandShortCode ? { bandCode: credit.bandShortCode } : {}),
  };
}

/**
 * The allergy line for a prep ticket: each child's allergies and medical notes,
 * named. Every child on the order, because the kitchen cannot know which child
 * a plate is for and an allergy left off is the one mistake that matters.
 */
function allergyTextOf(rows: readonly SalePrintChild[]): string | undefined {
  const parts = rows
    .map((c) => {
      const bits = [c.allergies?.trim(), c.medicalNotes?.trim()].filter((v): v is string => !!v);
      return bits.length ? `${c.name}: ${bits.join('; ')}` : null;
    })
    .filter((v): v is string => v !== null);
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * What a ticket sale's lines owe to collect: one group per label, the first
 * line standing for the group. The receipt lists every group as "to collect";
 * `saleItemSlipGroups` says which of them also print a slip.
 */
export function saleItemVoucherGroups(
  lines: readonly SalePrintLine[],
): { lineId: string; label: string; quantity: number }[] {
  const groups = new Map<string, { lineId: string; label: string; quantity: number }>();
  for (const line of lines) {
    if (!line.ticket || !ITEM_VOUCHER_KINDS.has(line.kind) || line.quantity <= 0) continue;
    const found = groups.get(line.label);
    if (found) found.quantity += line.quantity;
    else groups.set(line.label, { lineId: line.id, label: line.label, quantity: line.quantity });
  }
  return [...groups.values()];
}

/** The groups that print an item voucher of their own: every group but socks (SCRUM-765). */
export function saleItemSlipGroups(
  lines: readonly SalePrintLine[],
): { lineId: string; label: string; quantity: number }[] {
  return saleItemVoucherGroups(lines.filter((line) => !printsOnReceiptOnly(line)));
}

// --- The documents ---------------------------------------------------------------------

/**
 * SCRUM-1019 — the member's name as paper prints it. A member created from a
 * number with no name is held under the number itself until a name is given
 * (the owner's answer of 19 November, R1); paper never prints that number in
 * a name's place, so a receipt, a kitchen or bar slip and an adult's band
 * gain no full number they did not print before. Such a member prints as a
 * sale with no member name does.
 */
function printedMemberName(snapshot: Pick<SalePrintSnapshot, 'memberNickname'>): string | undefined {
  const name = snapshot.memberNickname?.trim();
  return name && !nameIsPhoneNumber(name) ? snapshot.memberNickname! : undefined;
}

/** Each supervised child can have a different care duration and start time. */
function childPickupTimes(snapshot: SalePrintSnapshot): string[] {
  const times = snapshot.lines.flatMap(line => {
    // A separately paid care addition carries the stay on its fee line.
    if (line.kind === 'service_fee' && line.pickupStay) {
      const minutes = line.pickupStay.bookedMinutes ?? 0;
      if (minutes <= 0) return ['Ask reception for the pickup time.'];
      const entered = line.pickupStay.checkedInAt;
      if (!entered) return [`${extraPlayLabel(minutes)} after entry`];
      const due = new Date(new Date(entered).getTime() + minutes * 60_000);
      return [`${hhmm(due, snapshot.timezone)} (${bandDayLabel(isoDateInTz(due, snapshot.timezone))})`];
    }
    if (!line.ticket || line.kind !== 'kids' || line.quantity <= 0) return [];
    const care = line.payload?.doorChoice;
    const bands = snapshot.bands.filter(b => b.saleLineId === line.id && (b.supervisionBadge === 'DROP-OFF' || b.supervisionBadge === 'NANNY'));
    const wholeLine = line.pickupStay || care?.service === 'drop_off' || care?.service === 'nanny';
    return Array.from({ length: wholeLine ? line.quantity : bands.length }, (_, i) => {
      const band = bands[i];
      const stay = band?.pickupStay ?? line.pickupStay;
      const minutes = stay?.bookedMinutes ?? (care?.service === 'nanny' && care.nannyHours
        ? care.nannyHours * 60 : (line.stayHours ?? 0) * 60 + (band?.extraMinutes ?? 0));
      if (minutes <= 0) return 'Ask reception for the pickup time.';
      const entered = stay?.checkedInAt ?? band?.entryStartedAt;
      const scheduled = stay?.scheduledFor;
      const duration = extraPlayLabel(minutes);
      if (!entered && !scheduled && line.payload?.doorChoice?.arrival === 'later') return `${duration} after entry`;
      const start = new Date(entered ?? scheduled ?? snapshot.at);
      const due = new Date(start.getTime() + minutes * 60_000);
      const time = `${hhmm(due, snapshot.timezone)} (${bandDayLabel(isoDateInTz(due, snapshot.timezone))})`;
      return entered ? time : `Estimated ${time} - ${duration} after entry`;
    });
  });
  return times.every(time => time === times[0]) ? times.slice(0, 1) : times.map((time, i) => `Child ${i + 1}: ${time}`);
}

export function saleReceiptDocument(snapshot: SalePrintSnapshot, copy = false): SaleReceiptDocument {
  const rows = summarizeTax(snapshot.taxBreakdown);
  const included = rows.filter((r) => r.kind === 'tax_included').reduce((sum, r) => sum + r.amount, 0);
  const service = rows.filter((r) => r.kind === 'service').reduce((sum, r) => sum + r.amount, 0);
  const tenders: { label: string; amount: string }[] = [];
  for (const tender of snapshot.tenders) {
    tenders.push({ label: receiptTenderLabel(tender), amount: formatTHB(tender.amountSatang) });
    if (tender.tenderedSatang !== null && tender.changeSatang !== null && tender.changeSatang > 0) {
      tenders.push({ label: 'Cash tendered', amount: formatTHB(tender.tenderedSatang) });
      tenders.push({ label: 'Change', amount: formatTHB(tender.changeSatang) });
    }
  }
  // SCRUM-1200 — a party's deposit beyond the sale's total, carried to its tab (`PARTY_DEPOSIT_CARRY`'s words).
  if (snapshot.partyDepositCarriedSatang && snapshot.partyDepositCarriedSatang > 0) {
    tenders.push({ label: "Deposit carried to the party's tab", amount: formatTHB(snapshot.partyDepositCarriedSatang) });
  }
  const hasFnb = snapshot.lines.some((l) => l.kind === 'fnb_item');
  const vouchers = saleItemVoucherGroups(snapshot.lines);
  const pickupTimes = snapshot.receiptNumber && (childOnlyAdmission(snapshot.lines.filter(line => line.ticket))
    || snapshot.lines.some(line => (line.kind === 'service_fee' && line.pickupStay)
      || (line.kind === 'kids' && (line.pickupStay?.service === 'nanny' || line.payload?.doorChoice?.service === 'nanny')))
    || snapshot.bands.some(band => band.supervisionBadge === 'NANNY'))
    ? childPickupTimes(snapshot) : [];
  const food = snapshot.lines.find(line => line.kind === 'fnb_item')?.payload;
  const named = snapshot.operatorName && snapshot.branchName;
  const discountsByLine = new Map<string, { label: string; amount: string }[]>();
  for (const discount of snapshot.discounts ?? []) {
    if (!discount.targetLineId) continue;
    const name = discount.label ?? 'Discount';
    const label = discount.percentBp && !name.includes('%') ? `${name} (${discount.percentBp / 100}%)` : name;
    const rows = discountsByLine.get(discount.targetLineId) ?? [];
    rows.push({ label, amount: `−${formatTHB(discount.amountSatang)}` });
    discountsByLine.set(discount.targetLineId, rows);
  }
  return {
    guestReceipt: true,
    title: copy ? 'Receipt (copy)' : 'Receipt',
    taxInvoiceLines: [
      'ใบกำกับภาษีอย่างย่อ',
      'ABBREVIATED TAX INVOICE',
      ...(named ? [`${snapshot.operatorName} · ${snapshot.branchName}`] : []),
      ...receiptCompanyLines(snapshot),
      ...(included > 0 ? ['VAT included'] : []),
    ],
    receiptNumber: snapshot.receiptNumber ?? undefined,
    ...(food?.pickupCode ? { foodPickupLabel: food.takeaway ? `TAKEAWAY - #${food.pickupCode}` : `Pick-up #${food.pickupCode}` } : {}),
    ...(pickupTimes.length ? { childPickupReference: childPickupReference(snapshot.saleId) ?? undefined, childPickupTimes: pickupTimes } : {}),
    dateTime: stampIn(new Date(snapshot.at), snapshot.timezone),
    staffName: snapshot.staffName ?? undefined,
    memberNickname: printedMemberName(snapshot),
    lines: snapshot.lines
      .filter((l) => l.quantity > 0)
      .map((l) => ({ qty: l.quantity, name: receiptLineName(l), price: formatTHB(l.grossSatang), note: lineNote(l),
        ...(discountsByLine.has(l.id) ? { discounts: discountsByLine.get(l.id) } : {}),
        ...(l.quantity > 1 && l.grossSatang % l.quantity === 0 ? { unitPrice: formatTHB(l.grossSatang / l.quantity) } : {}) })),
    subtotal: formatTHB(snapshot.subtotalSatang),
    ...(snapshot.discounts?.length ? { discounts: snapshot.discounts.map(receiptDiscountRow) } : {}),
    service: service > 0 ? formatTHB(service) : undefined,
    vat: included > 0 ? formatTHB(included) : undefined,
    total: formatTHB(snapshot.grossSatang),
    tenders,
    creditGrants: vouchers.map((v) => `${v.quantity}× ${v.label} to collect`),
    ...(snapshot.credits?.length ? { creditVouchers: snapshot.credits.map(receiptCreditVoucher) } : {}),
    ...(snapshot.walletsLeft?.length ? { creditLeft: snapshot.walletsLeft.map(receiptCreditLeftRow) } : {}),
    orderNote: hasFnb && snapshot.note ? snapshot.note : undefined,
    taxRows: rows.map((r) => ({ label: r.label, amount: formatTHB(r.amount), kind: r.kind })),
    copy,
  };
}

/** Only the sale facts that belong on paper handed over before payment. */
export function pendingBillDocument(snapshot: SalePrintSnapshot, amountDueSatang: number): SaleReceiptDocument {
  const receipt = saleReceiptDocument(snapshot);
  return {
    guestReceipt: true,
    title: 'Pending payment',
    receiptNumber: snapshot.saleId.slice(-8).toUpperCase(),
    dateTime: receipt.dateTime,
    staffName: receipt.staffName,
    taxInvoiceLines: [...receiptCompanyLines(snapshot), ...(snapshot.branchName ? [snapshot.branchName] : [])],
    lines: receipt.lines,
    subtotal: receipt.subtotal,
    discounts: receipt.discounts,
    taxRows: receipt.taxRows,
    service: receipt.service,
    vat: receipt.vat,
    total: receipt.total,
    amountDue: formatTHB(amountDueSatang),
    orderNote: `Amount to pay: ${formatTHB(amountDueSatang)}`,
  };
}

/** One prep station's ticket: its own items, the pick-up code and the allergy line. */
export function salePrepDocument(
  snapshot: SalePrintSnapshot,
  station: 'kitchen' | 'bar',
  copy = false,
): SalePrepDocument {
  const lines = snapshot.lines.filter((l) => l.kind === 'fnb_item');
  const ticket = groupPrepTickets(
    lines.map((l) => ({ ...l, prepStation: l.payload?.prepStation ?? null })),
  ).find((t) => t.station === station);
  const pickup = lines[0]?.payload?.pickupCode;
  const at = new Date(snapshot.at);
  // An order taken against a band prints that band's holder and their own
  // allergy line (the design's `buildPrepTickets`), never a sibling's.
  const holder = snapshot.bandHolder ?? null;
  return {
    title: ticket?.title ?? (station === 'kitchen' ? 'Kitchen' : 'Bar'),
    ...(pickup && foodPickupOptionsOf(lines).takeaway ? { takeaway: true } : {}),
    saleOrder: { pickupCode: pickup, number: snapshot.receiptNumber ?? undefined },
    orderRef: pickup ?? snapshot.receiptNumber ?? snapshot.saleId.slice(-6),
    time: hhmm(at, snapshot.timezone),
    holderName: holder ? holder.name || undefined : printedMemberName(snapshot),
    allergiesMedical: holder
      ? holder.allergiesMedical?.trim() || undefined
      : allergyTextOf(snapshot.orderChildren),
    lines: (ticket?.lines ?? []).map(prepLineOf),
    orderNote: snapshot.note ?? undefined,
    // SCRUM-1208 — the day, the till, who took it, the band, and a reprint's mark.
    date: bandDayLabel(isoDateInTz(at, snapshot.timezone)),
    ...(snapshot.stationName?.trim() ? { till: snapshot.stationName.trim() } : {}),
    ...(firstNameOf(snapshot.staffName) ? { takenBy: firstNameOf(snapshot.staffName) } : {}),
    ...(holder?.shortCode ? { bandCode: holder.shortCode } : {}),
    ...(holder ? {} : { guestOrder: true }),
    ...(copy ? { copy: true } : {}),
  };
}

/** "1 hour", "2 hours", "90 min" — the extra play a band carries, as its paper says it. */
function extraPlayLabel(minutes: number): string {
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }
  return `${minutes} min`;
}

/**
 * When a band's play ends — the band print's "valid until": the admission start
 * plus the line's stay hours, plus the extra play
 * paid for that band since (SCRUM-861). Null when the line sells no stay
 * hours: such a band has no end time. The gate reads the same instant from
 * its bands copy (SCRUM-68), so the paper and the gate cannot disagree.
 */
export function bandValidUntil(
  start: Date,
  stayHours: number | null | undefined,
  extraMinutes: number | null | undefined,
): Date | null {
  if (!stayHours || stayHours <= 0) return null;
  const extra = extraMinutes && extraMinutes > 0 ? extraMinutes : 0;
  return new Date(start.getTime() + stayHours * 3_600_000 + extra * 60_000);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * SCRUM-1109 — a day as a band prints it: `2026-12-01` is "1 Dec". Written
 * out rather than asked of `Intl`, so the Pi and the cloud print the same
 * letters whatever locale data either has. Anything that is not an ISO date
 * comes back as it was given.
 */
export function bandDayLabel(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${Number(m[3])} ${month}` : isoDate;
}

export interface TicketBandTiming {
  bandId: string;
  timezone: string;
  stayHours: number | null;
  extraMinutes: number;
  entryStartedAt: string | null;
}

/** Only a credited entry fixes the end of play. An unused ticket can be printed again at any time. */
export function ticketBandPrintTimes(timing: TicketBandTiming, printedAt: Date) {
  const { timezone, stayHours, extraMinutes } = timing;
  const day = isoDateInTz(printedAt, timezone);
  const entered = timing.entryStartedAt ? new Date(timing.entryStartedAt) : null;
  const end = bandValidUntil(entered ?? printedAt, stayHours, extraMinutes);
  let timeRange = entered ? `From ${hhmm(entered, timezone)}` : 'Starts at entry';
  if (end) {
    const endDay = isoDateInTz(end, timezone);
    const endTime = hhmm(end, timezone) + (endDay === day ? '' : ` · ${bandDayLabel(endDay)}`);
    timeRange = entered ? `${hhmm(entered, timezone)} – ${endTime}` : `Est. end ${endTime}`;
  }
  const printedTime = `Printed ${hhmm(printedAt, timezone)}`;
  // Boxes with the previous renderer already print the date line as supplied.
  return { date: `${printedTime} · ${bandDayLabel(day)}`, printedTime, timeRange };
}

/**
 * One band's paper: for how long, what about the child needs care, what the
 * gate reads. Never who wears it.
 *
 * SCRUM-1109 — the band the owner asked for on 1 December prints the plan, the
 * day and the play window as lines of their own. They are sent beside
 * `duration`, which keeps exactly what it said before for a box whose renderer
 * has not been updated. The same evening he took the name, the nanny's name
 * and the phone number off every band, so none of them is sent: not the
 * child's or the member's name, not the nanny's, and not the adult's number
 * SCRUM-762 printed on a kids band (reversed on his word).
 */
export function saleBandDocument(
  snapshot: SalePrintSnapshot, band: SalePrintBand, printedAt = new Date(snapshot.at),
): SaleBandDocument {
  const line = band.saleLineId ? snapshot.lines.find((l) => l.id === band.saleLineId) : undefined;
  const start = new Date(band.entryStartedAt ?? band.issuedAt ?? snapshot.at);
  // SCRUM-861 — the extra play paid later moves the leave time, and the label
  // says so ("2 hours + 1 hour"), so a band printed after an Add time is not
  // mistaken for the one it replaces.
  const extraMinutes = band.extraMinutes && band.extraMinutes > 0 ? band.extraMinutes : 0;
  const until = bandValidUntil(start, line?.stayHours, extraMinutes);
  const duration =
    line?.stayHours && line.stayHours > 0 && until
      ? `${line.stayDurationLabel ?? `${line.stayHours} hours`}${
          extraMinutes > 0 ? ` + ${extraPlayLabel(extraMinutes)}` : ''
        } · valid until ${hhmm(until, snapshot.timezone)}`
      : (line?.stayDurationLabel ?? undefined);
  const allergy =
    band.kind === 'kid'
      ? [band.allergies?.trim(), band.medicalNotes?.trim()]
          .filter((v): v is string => !!v)
          .join('; ') || undefined
      : undefined;
  const stay =
    line?.stayDurationLabel ?? (line?.stayHours && line.stayHours > 0 ? `${line.stayHours} hours` : undefined);
  const planName = line?.packageName?.trim() || stay;
  const plan = planName ? `${planName}${extraMinutes > 0 ? ` + ${extraPlayLabel(extraMinutes)}` : ''}` : undefined;
  const ticketTiming: TicketBandTiming = {
    bandId: band.id, timezone: snapshot.timezone, stayHours: line?.stayHours ?? null,
    extraMinutes, entryStartedAt: band.entryStartedAt ?? null,
  };
  return {
    duration: ticketTiming.entryStartedAt === null ? (stay ? `${stay} from entry` : 'Starts at entry') : duration,
    ...(plan ? { plan } : {}),
    ticketTiming,
    ...ticketBandPrintTimes(ticketTiming, printedAt),
    dietaryRequirement: band.kind === 'kid' ? band.dietary?.trim() || undefined : undefined,
    allergy,
    ...(band.kind === 'kid' && band.supervisionBadge ? { supervisionMode: band.supervisionBadge } : {}),
    ...(band.kind === 'kid' && band.supervisionBadge === 'NANNY' && band.nannyNickname?.trim()
      ? { nannyNickname: band.nannyNickname.trim() } : {}),
    bandCode: band.code,
    shortCode: bandShortCode(band.code) ?? undefined,
  };
}

/** An item voucher: the label and how many of it the sale owes. */
export function saleItemVoucherDocument(
  snapshot: SalePrintSnapshot,
  lineId: string,
): SaleItemVoucherDocument | null {
  const line = snapshot.lines.find((l) => l.id === lineId);
  if (!line) return null;
  // A slip counts only the lines that print slips; a socks slip queued before
  // SCRUM-765, reprinted, counts the socks it was printed for.
  const groups = printsOnReceiptOnly(line)
    ? saleItemVoucherGroups(snapshot.lines.filter(printsOnReceiptOnly))
    : saleItemSlipGroups(snapshot.lines);
  const group = groups.find((g) => g.label === line.label);
  return { label: line.label, quantity: group?.quantity ?? line.quantity };
}

/**
 * Everything a finalised sale prints, in the order it is asked for: the
 * receipt, the kids bands, the adult bands, the item vouchers (none for socks,
 * which the receipt carries — SCRUM-765), then one prep ticket per station
 * with items. A box that polls the oldest first prints the receipt before the
 * vouchers behind it.
 */
export function salePrintRequests(snapshot: SalePrintSnapshot): SalePrintRequest[] {
  const requests: SalePrintRequest[] = [
    { kind: 'receipt', subjectType: 'sale', subjectId: snapshot.saleId },
  ];
  if (snapshot.lines.some((l) => l.ticket)) {
    for (const band of snapshot.bands.filter((b) => b.kind === 'kid')) {
      requests.push({ kind: 'kids_wristband', subjectType: 'band', subjectId: band.id });
    }
    for (const band of snapshot.bands.filter((b) => b.kind === 'adult')) {
      requests.push({ kind: 'adult_wristband', subjectType: 'band', subjectId: band.id });
    }
    for (const group of saleItemSlipGroups(snapshot.lines)) {
      requests.push({ kind: 'item_voucher', subjectType: 'sale_line', subjectId: group.lineId });
    }
  }
  const fnb = snapshot.lines.filter((l) => l.kind === 'fnb_item');
  if (foodPickupOptionsOf(fnb).noServe) return requests;
  for (const ticket of groupPrepTickets(
    fnb.map((l) => ({ id: l.id, prepStation: l.payload?.prepStation ?? null })),
  )) {
    requests.push({
      kind: ticket.station === 'kitchen' ? 'kitchen_ticket' : 'bar_ticket',
      subjectType: 'sale',
      subjectId: snapshot.saleId,
    });
  }
  return requests;
}

/** The document one request prints, or null when the snapshot has nothing for it. */
export function salePrintDocumentOf(
  snapshot: SalePrintSnapshot,
  request: SalePrintRequest,
  copy = false,
  printedAt?: Date,
): SalePrintDocument | null {
  switch (request.kind) {
    case 'receipt':
      return { kind: 'receipt', data: saleReceiptDocument(snapshot, copy) };
    case 'kitchen_ticket':
    case 'bar_ticket':
      if (foodPickupOptionsOf(snapshot.lines).noServe) return null;
      return {
        kind: request.kind,
        data: salePrepDocument(snapshot, request.kind === 'kitchen_ticket' ? 'kitchen' : 'bar', copy),
      };
    case 'kids_wristband':
    case 'adult_wristband': {
      const band = snapshot.bands.find((b) => b.id === request.subjectId);
      return band
        ? {
            kind: band.kind === 'kid' ? 'kids_wristband' : 'adult_wristband',
            data: saleBandDocument(snapshot, band, printedAt),
          }
        : null;
    }
    case 'item_voucher': {
      const data = saleItemVoucherDocument(snapshot, request.subjectId);
      return data ? { kind: 'item_voucher', data } : null;
    }
  }
}
