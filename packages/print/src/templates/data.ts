/**
 * What each printout is given.
 *
 * Money and times arrive **already formatted**. That is not laziness: this
 * package must produce the same bytes on a Raspberry Pi with no real-time clock
 * and on a cloud instance in whatever locale the container happens to have, so
 * it owns no clock, no timezone and no number formatter. Baht strings come from
 * `formatTHB` in `@oto/shared` — `฿1,090` whole, `฿1,090.50` otherwise — and
 * times from the caller's branch-timezone helpers. `test/money-contract.test.ts`
 * pins the fixture strings to what `formatTHB` actually emits, so the two
 * cannot drift.
 */

export interface PrintLine {
  discounts?: { label: string; amount: string }[];
  unitPrice?: string;
  qty: number;
  name: string;
  /** Pre-formatted, e.g. "฿700". Omitted on a prep ticket, which has no prices. */
  price?: string;
  note?: string;
}

export interface ReceiptData {
  /** Guest sale, as distinct from a refund or account statement. */
  guestReceipt?: true;
  /** Staff copy of the amount due before payment. */
  amountDue?: string;
  taxRows?: { label: string; amount: string; kind: string }[];
  /** Staff lookup QR printed at the bottom of a child-only sale receipt. */
  foodPickupLabel?: string;
  childPickupReference?: string;
  childPickupTimes?: string[];
  /** The caps sub-title under the header, e.g. "Receipt". */
  title: string;
  /**
   * The abbreviated tax-invoice header block (S2-11).
   *
   * A slot, not a schema. PROJECT_CONTEXT §8 says the receipt-number prefix
   * scheme is still to be confirmed with the park's accountant against Thai
   * abbreviated tax-invoice rules, and the required fields
   * (ใบกำกับภาษีอย่างย่อ — seller name and TIN, the Thai document title, a
   * running number, date, description, the VAT-inclusive amount and a statement
   * that VAT is included) are settled in no repository document. Lines given
   * here print between the header and the receipt number.
   */
  taxInvoiceLines?: string[];
  /** Receipt number with its per-station prefix (PROJECT_CONTEXT §8). */
  receiptNumber?: string;
  dateTime?: string;
  staffName?: string;
  memberNickname?: string;
  lines: PrintLine[];
  subtotal?: string;
  /**
   * SCRUM-527 — the sale's discounts, in the order they were applied: promo
   * codes, manual discounts and the staff benefit, worded as History shows
   * them. `amount` is pre-formatted with its sign ("−฿100"); `detail` is the
   * small line under it (the reason, a note, who applied it).
   */
  discounts?: { label: string; amount: string; detail?: string }[];
  service?: string;
  vat?: string;
  total: string;
  tenders?: { label: string; amount: string }[];
  /** Band codes issued by this sale, printed so staff can match band to sale. */
  bandCodes?: string[];
  /** "฿100 credit", "2× Grip socks to collect" — as the prototype phrases them. */
  creditGrants?: string[];
  /** F&B receipts carry only the whole-order note (`printRouting.tsx:180-184`). */
  orderNote?: string;
  /**
   * The F&B credit this sale loaded, one entry per wallet it granted: what a
   * separate credit voucher used to carry — the credit, the wallet's ONE QR,
   * its holder and the band it also spends from — printed at the foot of the
   * receipt, so a sale comes out as one slip with one cut. Absent or empty
   * prints no credit section, which is every receipt that granted nothing and
   * every receipt a box composed offline.
   */
  creditVouchers?: CreditVoucherData[];
  /**
   * SCRUM-1021 — the credit left on each band a food or shop sale was paid
   * from, printed under the tenders: the words (English and Thai), the figure
   * the band held right after the sale, and whose band it is. Absent prints
   * nothing, as every receipt did before it.
   */
  creditLeft?: { label: string; amount: string; detail?: string }[];
}

export interface PrepTicketData {
  /** Separate the kitchen pickup reference from the till receipt number. */
  saleOrder?: { pickupCode?: string; number?: string };
  /** Set by the box for the staff check printer. */
  checkCopy?: boolean;
  /** `Kitchen` or `Bar` — the titles `lib/fnb.ts:204` gives them. */
  title: string;
  orderRef: string;
  takeaway?: boolean;
  time: string;
  holderName?: string;
  /** The band's allergy/medical text, before the "⚠ ALLERGY (name):" wrapper. */
  allergiesMedical?: string;
  lines: PrepLine[];
  orderNote?: string;
  /**
   * SCRUM-805 — a party's slip (`PartySlipDocument` in `@oto/shared`): the
   * "Birthday party" heading over the order line, which then names the party
   * without a `#`; the party's room and children; and READY BY, or in its
   * place the note that the kitchen plan has no kids' food time. Absent on a
   * sale's ticket, which prints as it always has.
   */
  heading?: string;
  details?: string[];
  readyBy?: string;
  readyByNote?: string;
  /**
   * SCRUM-861 — a void slip or an updated-items slip for an order the station
   * already has (`PrepSlipDocument` in `@oto/shared`): the renderer draws the
   * word as an inverted band under the header and always prints the order
   * line. Absent on a first ticket. A box whose renderer predates this field
   * prints the rest, and the `title` the api sends carries the word for it.
   */
  variant?: 'void' | 'updated';
  /**
   * SCRUM-1208 — what the slip says under the order line and on its "For"
   * line, each optional: a document without them (one a box composed before
   * them, or stored on its disk) prints the slip with those lines left out,
   * and a box whose renderer predates them prints the slip it always printed.
   *
   * `date` is the day the order was rung up on the park's clock ("9 Dec"),
   * `till` the station it was rung up on ("Till 1"), `takenBy` the first name
   * of the staff member who took it.
   */
  date?: string;
  till?: string;
  takenBy?: string;
  /** The short code of the wristband the order was taken on ("PI1-8NJZGF"), printed beside the holder. */
  bandCode?: string;
  /** True when the order was taken on no wristband: the slip says so where a holder would be. */
  guestOrder?: boolean;
  /** True on a reprint: the foot says COPY, as a receipt's copy says so. */
  copy?: boolean;
}

/** A prep ticket's line: a party's set menu may print a dish with no count. */
export interface PrepLine {
  qty?: number;
  /**
   * The dish as a renderer before SCRUM-1208 prints it: its options folded in
   * after the name, "Iced latte (Large, No sugar)".
   */
  name: string;
  note?: string;
  /**
   * SCRUM-1208 — the dish's plain name and its chosen options (the size, the
   * modifiers), each printed on a line of its own under the name. Sent only
   * for a dish with options; `name` still carries them folded in for a box
   * whose renderer predates these fields.
   */
  dishName?: string;
  options?: string[];
  /**
   * SCRUM-1051 — a party dish's own serving time, "HH:MM", and the group it
   * is served under (`PartySlipLine` in `@oto/shared`). Lines sharing a group
   * and time print together under a small heading of the group's name and
   * time; a dish with a time and no group prints the time beside it. Absent
   * on a sale's line and on a party line served at its menu's time, which
   * print as they always have. A box whose renderer predates these fields
   * prints the lines without them, in the order the slip gives them.
   */
  time?: string;
  group?: string;
}

export type SupervisionMode = 'DROP-OFF' | 'NANNY';

export interface BandData {
  /**
   * NOT PRINTED since 1 December 2026 (SCRUM-1109: the owner, "remove the
   * name and nanny name an tel number"), and no composer sends it any more.
   * Kept in the type because a document queued on a box's disk before then
   * still carries it, and the builder must be seen to ignore it.
   */
  holderName?: string;
  supervisionMode?: SupervisionMode;
  nannyNickname?: string;
  /** e.g. "10:00 – 12:00" */
  startEndTime?: string;
  /** e.g. "2 hours · valid until 16:32" */
  duration?: string;
  /**
   * SCRUM-1109 — the band's own lines, as the owner asked for them on 1
   * December: the ticket plan as sold ("2 Hours Play"), the day ("1 Dec") and
   * the play window on its own line ("14:05 – 16:05").
   *
   * New keys rather than new content in `duration` and `startEndTime`: a box
   * whose renderer predates them ignores them and prints the band it always
   * printed, from the old fields, which the composers still send unchanged. A
   * document with none of them (one queued on a box's disk before the update)
   * prints the old fields in the new layout.
   */
  plan?: string;
  date?: string;
  timeRange?: string;
  printedTime?: string;
  /** Ticket facts supplied by the sale composer. Event bands carry their scheduled times instead. */
  ticketTiming?: {
    bandId: string;
    timezone: string;
    stayHours: number | null;
    extraMinutes: number;
    entryStartedAt: string | null;
  };
  partyName?: string;
  dietaryRequirement?: string;
  /** NOT PRINTED since 1 December 2026, as `holderName`. The NANNY badge stays. */
  assignedNannyName?: string;
  /**
   * NOT PRINTED since 1 December 2026, as `holderName`: the owner took the
   * adult's number (SCRUM-762, asked by the park on 30 October) off the kids
   * band on his word.
   */
  guardianPhone?: string;
  /** Kids bands only; the adult template has no allergy field at all. */
  allergy?: string;
  /**
   * The signed band code — a station-prefixed ULID plus an HMAC (D4,
   * PROJECT_CONTEXT §8). Printed as a QR, because it does not fit a 1D strip.
   */
  bandCode?: string;
  /** The short human-readable code under the QR, e.g. "HKT-4821". */
  shortCode?: string;
}

export interface CreditVoucherData {
  /** Pre-formatted, e.g. "฿150". Wins over `balanceTHB` when both are sent. */
  balance?: string;
  /**
   * The credit as the prototype's voucher carried it (`printRouting.tsx:18-26`,
   * `CreditVoucherData.balanceTHB`), in baht. S2-14a's platform sends both;
   * a template given only this formats it the way every printout writes money.
   */
  balanceTHB?: number;
  /** The wallet key; the same QR resolves the wallet the band does. */
  qrCode?: string;
  holderName?: string;
  /**
   * The short code of the band this credit is also on (`T1-A7K3M1`), when the
   * wallet carries one: on a receipt with several credits it says whose each
   * QR is, which "For Walk-in guest" three times over cannot.
   */
  bandCode?: string;
}

export interface ItemVoucherData {
  /** e.g. "Free: Ice Cream Cone" */
  label: string;
  quantity: number;
  /**
   * Seeds from the grant id — the same seed the customer display uses, so the
   * printed slip and the on-screen QR resolve identically
   * (`printRouting.tsx:122-123`).
   */
  qrCode?: string;
}

/**
 * The booth voucher (S2-07a).
 *
 * **Nullable rather than optional, almost everywhere.** `staff`, `expiresAt`
 * and `prizeLineThai` are each a fact the booth genuinely may not have — nobody
 * is on today's roster, the prize never expires, the Thai name was never filled
 * in — and each is nullable in the shape it comes from: `SpinResponse.staffLabel`
 * and `.expiresAt` in `@oto/shared`, `booth_prize.name_th` in the config
 * bundle. Optional (`?`) would let a caller reach the printer having simply
 * forgotten one, and the slip would come out silently short a row. Required and
 * nullable makes the caller write the word `null`, and the template prints a
 * visible answer for it.
 */
export interface BoothVoucherData {
  /** "Oto — Kids Play Park · Central Phuket" (DEVICE_INVENTORY §7). */
  venueLine: string;
  /** The prize in English — `booth_prize.name_en`, e.g. "150 THB VOUCHER". */
  prizeLine: string;
  /**
   * The same prize in Thai — `booth_prize.name_th`, which is nullable in the
   * bundle. Null prints the English line alone: a prize whose Thai name an
   * administrator has not filled in, not a rendering failure.
   */
  prizeLineThai: string | null;
  /** "Show this QR at OTO Reception and get 150 THB off your ticket order." */
  redemptionLine: string;
  /**
   * The terms, one line each — `promo.voucher_definition.terms_en` and
   * `terms_th`, both nullable columns, so an empty array is a real value and
   * prints no terms at all. That is the definition missing its terms, and the
   * place to fix it is the definition.
   */
  terms: string[];
  /**
   * Ten characters: two of booth prefix and eight drawn from the unambiguous
   * alphabet (D8, `boothCode` in `@oto/shared`), or the type's fixed code.
   * Also the QR payload unless a temporary existing-POS override is set.
   */
  voucherCode: string;
  /** A fixed code is shared across wins; only generated codes are single-use. */
  codeMode?: 'generated' | 'fixed';
  /** Exact existing-POS payload. Replaces only the QR, never the tracking code. */
  legacyQrPayload?: string | null;
  /** Frozen with the job so a reprint keeps the version that won. */
  design?: {
    layout: 'classic' | 'showcase';
    venueLine: string | null;
    winnerLine: string;
    winnerLineThai: string;
    codeLabel: string;
    issuedLabel: string;
    expiresLabel: string;
    termsLabel: string;
    singleUseLabel: string;
  };
  /** Date-only stamp for the showcase's side-by-side dates. */
  issuedDate?: string;
  /** Separate languages let the showcase number each term once. */
  termsEn?: string[];
  termsTh?: string[];
  /**
   * When it was printed, date and time together, e.g. "17 Sep 2026 15:04".
   *
   * This is the sample's `Date` row and the specification's "issue time" at
   * finer grain: one fact, so one row. Formatted by the caller in the branch's
   * timezone — this package owns no clock (see the note at the top of the file)
   * and a booth box has no real-time clock to own one with.
   */
  issuedAt: string;
  /** Which booth printed it, e.g. "Central Phuket · G floor". */
  booth: string;
  /**
   * Today's roster label from Console → Booths → Today's staff, e.g.
   * "Tom and Jerry" (SCRUM-694: nobody signs in at the booth).
   *
   * **Null is expected, not exceptional.** It means nobody is on today's
   * roster: the wheel still spins, issuing never waits on it, and the spin is
   * flagged unattributed. The template prints "unattributed" on the slip
   * rather than leaving the row off, because the row going missing and the row
   * saying "nobody" look identical to reception otherwise — and "unattributed"
   * is the word the Console's alert uses for the same spins.
   */
  staff: string | null;
  /**
   * "Reprint · 24 Sep 2026 16:40" on a copy staff asked for, absent on the
   * first slip (SCRUM-223). Optional because only a reprint has one: the
   * first print of every voucher leaves it out, and a job stored before this
   * field existed is a first print.
   */
  reprintNote?: string | null;
  /** Formatted by the caller. Null when the voucher never expires. */
  expiresAt: string | null;
  /**
   * The booth's own last line (SCRUM-471, `voucher_footer_text` on the
   * booth's settings, published with the wheel). Empty prints nothing.
   */
  footerLine: string;
  /**
   * The booth's voucher slip choices (SCRUM-471): Console → Booths → Voucher
   * slip, published with the wheel and resolved on the box
   * (`boothVoucherSlip` in `@oto/shared`).
   *
   * **Optional, like `reprintNote`, and absent is today's slip**: a job
   * stored before these fields existed — a voucher remembered for reprint on a
   * box that has since updated — prints exactly as its first copy did. So
   * absent `showLogo`, `showStaff` and `showTerms` each mean true, and an
   * absent or empty `headerLine` prints no line.
   */
  showLogo?: boolean;
  /** A line of its own under the venue line — never in its place. */
  headerLine?: string | null;
  /** The Staff row; off, the row is left out rather than reading "unattributed". */
  showStaff?: boolean;
  /** The voucher type's terms at the foot of the slip. */
  showTerms?: boolean;
}

export interface TestPageData {
  deviceLabel: string;
  model: string;
  address: string;
  /**
   * SCRUM-952 — where the printer the page ran on stands, and when the test
   * was asked for, as the platform composes the page for that printer. Each
   * is a row of its own under the address; left out, the row is left out, so
   * the committed fixture's page is unchanged.
   */
  station?: string;
  box?: string;
  time?: string;
  transport: string;
  /** As rendered, so a 512-dot unit is visibly a 512-dot unit. */
  widthDots: number;
  rendererVersion: string;
  fontVersions: string[];
  /** The templates currently seeded for the branch, by name. */
  seededTemplates: string[];
  /** A sample code, so the QR and the Code 128 are exercised at real sizes. */
  sampleCode: string;
}
