import { z } from 'zod';
import { addDaysToIsoDate, wallClockMinutesInTz } from './business-date';
import { isoDateInTz } from './dates';

/**
 * STORED VALUE — S2-14a (plan docs/progress/plans/wallet/PLAN.md §2.1-2.2).
 *
 * The words a wallet, its keys and its ledger may use, and THE GRANT LAW: who
 * on a ticket sale earns F&B/merch credit, and how much. The law is the
 * prototype's, ported rule for rule from `lib/sale.ts:140-224`
 * (`unitCredit`, `creditApplies`, `buildPersonGrants`, `buildCreditGrants`):
 *
 *   - one PERSON at a time, per regular play line: the line's adults first —
 *     the paid ones, then the free ones — then its kids;
 *   - promo lines and drop-off lines are skipped (a drop-off child's food is
 *     their own prepaid wallet, loaded at check-in);
 *   - each person's credit is read from THAT line's package `creditRule`:
 *     `appliesTo` (none | adults | kids | both) chooses who earns, `basis`
 *     how much — `full_price` the price that person's ticket lists,
 *     `fixed` the rule's value, `percent` the value's percent of the list
 *     price — never negative;
 *   - so a free adult earns nothing under `full_price` and the rule's value
 *     under `fixed`;
 *   - one wallet per person who earns more than nothing.
 *
 * Money is satang here, where the prototype counted whole baht; a percent of
 * a price in satang is rounded to the satang.
 *
 * THE LIST PRICE (OD-W2): credit is computed from the unit the ticket lists
 * at the sale's tier and rate mode, before any promo or manual discount — the
 * prototype's unstated behaviour (`buildCreditGrants` is handed the cart
 * lines, never the discounts' effect on them), made explicit.
 */

export const WALLET_KEY_KINDS = ['band', 'voucher_qr', 'child', 'phone'] as const;
export type WalletKeyKind = (typeof WALLET_KEY_KINDS)[number];

export const WALLET_ENTRY_KINDS = ['grant', 'spend', 'refund', 'expire', 'reactivate'] as const;
export type WalletEntryKind = (typeof WALLET_ENTRY_KINDS)[number];

export const WALLET_ENTRY_SOURCES = [
  'ticket_sale',
  'prepaid_food',
  'fnb_order',
  'merch_order',
  'refund',
  'expiry',
  'reactivation',
  /**
   * S2-14a round 5: credit a promotional `wallet_credit` voucher loaded when
   * the sale carrying it closed (migration 0047). A `grant`, like every load.
   */
  'promo_voucher',
] as const;
export type WalletEntrySource = (typeof WALLET_ENTRY_SOURCES)[number];

export const WALLET_STATUSES = ['active', 'expired'] as const;
export type WalletStatus = (typeof WALLET_STATUSES)[number];

export const WALLET_EXPIRY_POLICIES = ['same_day', 'days_n', 'never'] as const;
export type WalletExpiryPolicy = (typeof WALLET_EXPIRY_POLICIES)[number];

export const WALLET_PREPAID_UNUSED_POLICIES = ['refund', 'forfeit'] as const;
export type WalletPrepaidUnusedPolicy = (typeof WALLET_PREPAID_UNUSED_POLICIES)[number];

/** ฿300 per wallet per day on a box with no internet (OD-14), the seeded `wallet_policy` cap. */
export const DEFAULT_WALLET_OFFLINE_CAP_SATANG = 30_000;

/** The seeded policy for a new branch: same-day expiry, the ฿300 cap, unused prepaid refunded. */
export const DEFAULT_WALLET_POLICY = {
  expiry: 'same_day' as WalletExpiryPolicy,
  expiryDays: null as number | null,
  offlineCapSatang: DEFAULT_WALLET_OFFLINE_CAP_SATANG,
  prepaidUnused: 'refund' as WalletPrepaidUnusedPolicy,
};

// --- The grant law -------------------------------------------------------------

/** A ticket package's give-back rule (`TicketCreditRule` in the prototype's types.ts). */
export interface WalletCreditRule {
  appliesTo: 'none' | 'adults' | 'kids' | 'both';
  basis: 'full_price' | 'fixed' | 'percent';
  /** Whole baht for `fixed` (as the package editor stores it); a percent (0-100) for `percent`. */
  value?: number;
}

/**
 * Read a stored `credit_rule` jsonb into a rule, or null when it is absent or
 * not one. A package written before S2-14a with no rule earns nothing.
 */
export function walletCreditRuleOf(raw: unknown): WalletCreditRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const appliesTo = r.appliesTo;
  const basis = r.basis;
  if (appliesTo !== 'none' && appliesTo !== 'adults' && appliesTo !== 'kids' && appliesTo !== 'both') return null;
  if (basis !== 'full_price' && basis !== 'fixed' && basis !== 'percent') return null;
  const value = typeof r.value === 'number' && Number.isFinite(r.value) ? r.value : undefined;
  return { appliesTo, basis, ...(value === undefined ? {} : { value }) };
}

/**
 * The credit ONE person earns given the list price of their ticket, in
 * satang (prototype `unitCredit`). Never negative.
 *
 * A `fixed` rule's value is WHOLE BAHT, as stored: the package editor writes
 * the figure staff typed (`TicketTypeForm.tsx` → `ticketTypeToApiBody`, which
 * converts the prices to satang and passes the credit rule through untouched)
 * and the row chip reads it back as `฿<value>` (`creditRuleSummary`). So it is
 * the one figure in a package that is not satang, and is converted here.
 */
export function unitCreditSatang(listSatang: number, rule: WalletCreditRule): number {
  switch (rule.basis) {
    case 'full_price':
      return Math.max(0, listSatang);
    case 'fixed':
      return Math.max(0, Math.round((rule.value ?? 0) * 100));
    case 'percent':
      return Math.max(0, Math.round(listSatang * ((rule.value ?? 0) / 100)));
    default:
      return 0;
  }
}

/** Whether a rule pays out to a person of this role (prototype `creditApplies`). */
export function creditApplies(rule: WalletCreditRule | null | undefined, role: 'adult' | 'kid'): boolean {
  if (!rule || rule.appliesTo === 'none') return false;
  if (rule.appliesTo === 'both') return true;
  return role === 'adult' ? rule.appliesTo === 'adults' : rule.appliesTo === 'kids';
}

/** One cart line of a sale, as the grant law reads it. */
export interface GrantLine {
  cartLineId: string;
  /** A free-item promo line or a drop-off / nanny line: skipped entirely. */
  skip: boolean;
  /** Kids on the line, and the list price of one kid's ticket. */
  kids: number;
  kidListSatang: number;
  /** Paid adults and the list price of one; free adults (priced at nothing). */
  paidAdults: number;
  adultListSatang: number;
  freeAdults: number;
  creditRule: WalletCreditRule | null;
  gateAccess: boolean;
  /**
   * SCRUM-798 — a Golden Ticket admitted this line. "Free entry with no food
   * voucher" covers the gift's own people only: its child (the line's first
   * kid) and the parent who stays (the line's first free adult, else its first
   * paid adult — `giftTicketAdultOrdinal`). Anyone else on the line pays and
   * earns as on any other line.
   */
  gift?: boolean;
}

/**
 * SCRUM-798 — which adult on a Golden Ticket's line is the parent the gift
 * lets in: the rate's own free adult when it has one (the gift then takes no
 * adult off, `giftTicketValue` in the api), else the first paid adult. Null
 * when the line has no adult — a drop-off.
 */
export function giftTicketAdultOrdinal(line: Pick<GrantLine, 'paidAdults' | 'freeAdults'>): number | null {
  const paid = Math.max(0, line.paidAdults);
  if (Math.max(0, line.freeAdults) > 0) return paid;
  return paid > 0 ? 0 : null;
}

/** One person on a sale's regular play lines (prototype `PersonGrant`, plus where they sit). */
export interface PersonGrant {
  cartLineId: string;
  role: 'adult' | 'kid';
  /** Their place among the line's adults (paid first) or among its kids. */
  ordinal: number;
  /** The list price the credit was read from: the ticket's unit, 0 for a free adult. */
  listSatang: number;
  /** 0 when this person earns no credit. */
  creditSatang: number;
  /** Adults on a gate-access ticket; kids never. */
  gateAccess: boolean;
}

/**
 * Every person on the sale's regular play lines, in the prototype's order —
 * per line, adults (paid then free) then kids (`buildPersonGrants`).
 */
export function personGrantsOf(lines: readonly GrantLine[]): PersonGrant[] {
  const out: PersonGrant[] = [];
  for (const line of lines) {
    if (line.skip) continue;
    const rule = line.creditRule;
    const adultPrices = [
      ...Array<number>(Math.max(0, line.paidAdults)).fill(line.adultListSatang),
      ...Array<number>(Math.max(0, line.freeAdults)).fill(0),
    ];
    // SCRUM-798 — the Golden Ticket's child and parent keep their place (and
    // their band) and earn nothing; everyone else on the line earns as usual.
    const giftAdult = line.gift ? giftTicketAdultOrdinal(line) : null;
    adultPrices.forEach((listSatang, ordinal) => {
      out.push({
        cartLineId: line.cartLineId,
        role: 'adult',
        ordinal,
        listSatang,
        gateAccess: line.gateAccess,
        creditSatang:
          ordinal !== giftAdult && creditApplies(rule, 'adult') ? unitCreditSatang(listSatang, rule!) : 0,
      });
    });
    for (let ordinal = 0; ordinal < line.kids; ordinal += 1) {
      out.push({
        cartLineId: line.cartLineId,
        role: 'kid',
        ordinal,
        listSatang: line.kidListSatang,
        gateAccess: false,
        creditSatang:
          !(line.gift && ordinal === 0) && creditApplies(rule, 'kid')
            ? unitCreditSatang(line.kidListSatang, rule!)
            : 0,
      });
    }
  }
  return out;
}

/** The persons who earn credit — one wallet each (prototype `buildCreditGrants`, the fnb_credit half). */
export function earningPersonsOf(lines: readonly GrantLine[]): PersonGrant[] {
  return personGrantsOf(lines).filter((p) => p.creditSatang > 0);
}

/**
 * SCRUM-1048 — WHICH CHILD AN EXTRA FOOD CREDIT LINE IS FOR (the owner's
 * answer of 19 November 2026: extra food credit can be added on any child
 * ticket, as its own line on the order). The ticket line of the same cart,
 * by its id, and the child's place among that line's kids, 0 first: the same
 * place `personGrantsOf` gives the child and the kids band is minted in.
 */
export interface ExtraCreditFor {
  cartLineId: string;
  kidOrdinal: number;
}

/** The `creditFor` a sale line's payload carries, or null on every other line. */
export function extraCreditForOf(payload: unknown): ExtraCreditFor | null {
  const raw = (payload as { creditFor?: unknown } | null | undefined)?.creditFor as
    | { cartLineId?: unknown; kidOrdinal?: unknown }
    | null
    | undefined;
  if (!raw || typeof raw.cartLineId !== 'string' || typeof raw.kidOrdinal !== 'number') return null;
  if (!Number.isInteger(raw.kidOrdinal) || raw.kidOrdinal < 0) return null;
  return { cartLineId: raw.cartLineId, kidOrdinal: raw.kidOrdinal };
}

/** One sale-ledger row, as `grantLinesOfLedger` reads it. */
export interface GrantLedgerRow {
  cartLineId: string;
  kind: string;
  ticketPackageId: string | null;
  quantity: number;
  unitSatang: number;
  lineNo: number;
}

/**
 * The cart lines of a FINALISED sale's ledger, for the grant law.
 *
 * A cart line's units share its id (`sale_line.cart_line_id`): `kids`,
 * `adults_paid`, `adults_free` carry the counts and the list unit; a line is
 * skipped when one of its units is a free-item promo (`promo_item`) or a
 * drop-off fee or prepaid food (`service_fee`, `food_provision`), or when the
 * caller knows it is a supervised child's line (`supervisedCartLineIds`).
 * A line a Golden Ticket admitted (`giftCartLineIds`, SCRUM-798) is not
 * skipped: it is marked `gift`, so only the gift's child and parent earn
 * nothing on it. Lines come back in receipt order.
 */
export function grantLinesOfLedger(
  rows: readonly GrantLedgerRow[],
  packages: ReadonlyMap<string, { creditRule: unknown; gateAccess: boolean }>,
  supervisedCartLineIds: ReadonlySet<string> = new Set(),
  giftCartLineIds: ReadonlySet<string> = new Set(),
): GrantLine[] {
  const order: string[] = [];
  const byCart = new Map<string, GrantLedgerRow[]>();
  for (const row of [...rows].sort((a, b) => a.lineNo - b.lineNo)) {
    const group = byCart.get(row.cartLineId);
    if (group) group.push(row);
    else {
      byCart.set(row.cartLineId, [row]);
      order.push(row.cartLineId);
    }
  }
  const out: GrantLine[] = [];
  for (const cartLineId of order) {
    const group = byCart.get(cartLineId)!;
    const packageId = group.find((r) => r.ticketPackageId)?.ticketPackageId ?? null;
    if (!packageId) continue;
    const pkg = packages.get(packageId);
    const kidsRow = group.find((r) => r.kind === 'kids');
    const paidRow = group.find((r) => r.kind === 'adults_paid');
    const freeRow = group.find((r) => r.kind === 'adults_free');
    out.push({
      cartLineId,
      skip:
        supervisedCartLineIds.has(cartLineId) ||
        group.some((r) => r.kind === 'promo_item' || r.kind === 'service_fee' || r.kind === 'food_provision'),
      kids: kidsRow?.quantity ?? 0,
      kidListSatang: kidsRow?.unitSatang ?? 0,
      paidAdults: paidRow?.quantity ?? 0,
      adultListSatang: paidRow?.unitSatang ?? 0,
      freeAdults: freeRow?.quantity ?? 0,
      creditRule: walletCreditRuleOf(pkg?.creditRule),
      gateAccess: pkg?.gateAccess ?? false,
      ...(giftCartLineIds.has(cartLineId) ? { gift: true } : {}),
    });
  }
  return out;
}

/**
 * SCRUM-1021 — THE TICKET CREDIT A SUPERVISED CHILD'S LINE INCLUDES (the
 * owner's answer of 19 November: a dropped-off or nanny child on a ticket
 * with food credit, Eat & Play, gets the ticket's credit on their band, as a
 * child playing with a parent does, and the form shows it as included).
 *
 * The figure is the grant law's for the line's kids, read from the line's own
 * ledger rows with the drop-off fee and the prepaid food left out: those two
 * rows are what made `grantLinesOfLedger` skip the line, and neither changes
 * what the ticket itself earns. A Golden Ticket's child earns nothing, as on
 * any line (`giftCartLineIds`, SCRUM-798). The sale's own grant still passes
 * the line by (`grantSaleCredit`); this credit loads with the child's band
 * at check-in, beside their prepaid food, so it is granted once.
 */
export function supervisedLineCreditSatang(
  rows: readonly GrantLedgerRow[],
  packages: ReadonlyMap<string, { creditRule: unknown; gateAccess: boolean }>,
  cartLineId: string,
  giftCartLineIds: ReadonlySet<string> = new Set(),
): number {
  const own = rows.filter(
    (r) => r.cartLineId === cartLineId && r.kind !== 'service_fee' && r.kind !== 'food_provision',
  );
  return personGrantsOf(grantLinesOfLedger(own, packages, new Set(), giftCartLineIds))
    .filter((p) => p.role === 'kid')
    .reduce((sum, p) => sum + p.creditSatang, 0);
}

// --- Keys -------------------------------------------------------------------------

const QR_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * A fresh voucher QR value: `QR-` and twenty Crockford base-32 characters
 * (100 bits) from the platform's CSPRNG. The voucher is a bearer instrument —
 * whoever holds it can spend the credit — so it is not derived from an id
 * anybody else can read. ONE value per wallet, used everywhere: the printed
 * voucher, the till's confirmation and the customer display's thank-you
 * (the prototype seeded the display from the grant id and printed
 * `QR-<band id>`, two codes for one wallet — plan §6).
 */
export function mintVoucherQr(): string {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  let out = 'QR-';
  for (const b of bytes) out += QR_ALPHABET[b & 31];
  return out;
}

/**
 * Is this string a wallet's voucher QR, by its shape? (SCRUM-731)
 *
 * `QR-` and what follows it: twenty characters as `mintVoucherQr` makes them,
 * or a wallet id as older demo data spells it, read the way the lookup reads a
 * key (`normaliseWalletKeyValue`). A shape test and nothing more: whether a
 * wallet carries it is `walletFor`'s answer, and only the platform or the box's
 * snapshot can give that. The twenty is what keeps it off a band's short code
 * (`T1-7KMQ4X`), whose tail is six characters.
 */
const WALLET_QR_SHAPE = /^QR-[0-9A-Z-]{20,48}$/;

export function isWalletQrCode(raw: string): boolean {
  return WALLET_QR_SHAPE.test(raw.trim().toUpperCase());
}

/** A scanned key as the lookup stores it: trimmed, and a voucher QR upper-cased. */
export function normaliseWalletKeyValue(kind: WalletKeyKind, value: string): string {
  const trimmed = value.trim();
  if (kind === 'voucher_qr' || kind === 'band') return trimmed.toUpperCase();
  return trimmed;
}

// --- Expiry -----------------------------------------------------------------------

/**
 * The instant a business day ENDS at a branch: the next day's start on the
 * branch's wall clock (`branch.business_day_start`, midnight since SCRUM-1010). A
 * `same_day` grant stops being spendable then. Pure; Asia/Bangkok has no DST,
 * and a zone that has it is resolved by correcting the guess once against the
 * wall clock the instant actually shows.
 */
export function businessDayEndsAt(businessDate: string, timeZone: string, dayStartMinutes: number): Date {
  const next = addDaysToIsoDate(businessDate, 1);
  const [y, m, d] = next.split('-').map(Number) as [number, number, number];
  const wanted = Date.UTC(y, m - 1, d, Math.floor(dayStartMinutes / 60), dayStartMinutes % 60);
  let guess = wanted;
  for (let i = 0; i < 2; i += 1) {
    const at = new Date(guess);
    const shownDate = isoDateInTz(at, timeZone);
    const [sy, sm, sd] = shownDate.split('-').map(Number) as [number, number, number];
    const shown = Date.UTC(sy, sm - 1, sd) + wallClockMinutesInTz(at, timeZone) * 60_000;
    guess += wanted - shown;
  }
  return new Date(guess);
}

/** When a grant made on `businessDate` expires under a policy, or null for `never`. */
export function grantExpiresAt(
  policy: { expiry: WalletExpiryPolicy; expiryDays: number | null },
  businessDate: string,
  timeZone: string,
  dayStartMinutes: number,
): Date | null {
  if (policy.expiry === 'never') return null;
  const days = policy.expiry === 'days_n' ? Math.max(1, policy.expiryDays ?? 1) : 1;
  return businessDayEndsAt(addDaysToIsoDate(businessDate, days - 1), timeZone, dayStartMinutes);
}

// --- What the API answers ---------------------------------------------------------

/** One wallet a sale granted, as the finalise answer and the sale detail carry it. */
export const WalletGrantViewSchema = z.object({
  walletId: z.string().uuid(),
  role: z.enum(['adult', 'kid']),
  /** The person's place among the sale's earning persons — the till's grant row order. */
  personIndex: z.number().int().min(0),
  creditSatang: z.number().int().positive(),
  /** The ONE QR for this wallet: printed on the voucher, shown on the till and the display. */
  qrCode: z.string(),
  holderName: z.string().nullable(),
  gateAccess: z.boolean(),
  /** The band this wallet is carried on, by its short code, once it is minted. */
  bandShortCode: z.string().nullable(),
  expiresAt: z.string().nullable(),
});
export type WalletGrantView = z.infer<typeof WalletGrantViewSchema>;

export const WalletEntryViewSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(WALLET_ENTRY_KINDS),
  source: z.enum(WALLET_ENTRY_SOURCES),
  amountSatang: z.number().int(),
  balanceAfterSatang: z.number().int(),
  saleId: z.string().uuid().nullable(),
  refundId: z.string().uuid().nullable(),
  branchId: z.string().uuid().nullable(),
  stationId: z.string().uuid().nullable(),
  offline: z.boolean(),
  businessDate: z.string().nullable(),
  /** Who wrote it, as a display name; null for an entry no person wrote. */
  actorName: z.string().nullable(),
  expiresAt: z.string().nullable(),
  at: z.string(),
});
export type WalletEntryView = z.infer<typeof WalletEntryViewSchema>;

export const WalletViewSchema = z.object({
  id: z.string().uuid(),
  branchId: z.string().uuid().nullable(),
  memberId: z.string().uuid().nullable(),
  holderName: z.string().nullable(),
  status: z.enum(WALLET_STATUSES),
  balanceSatang: z.number().int().min(0),
  /** The keys that find it — never a band's signed code, which is a gate credential. */
  keys: z.array(
    z.object({
      kind: z.enum(WALLET_KEY_KINDS),
      /** The voucher QR and the child id as they are; a band by its short code; a phone masked. */
      display: z.string(),
    }),
  ),
  createdAt: z.string(),
  /**
   * Round 3: when the wallet's credit stops being spendable — the expiry its
   * latest grant or reactivation recorded from the branch's policy; null for
   * `never`. Optional so an answer from before round 3 still parses.
   */
  expiresAt: z.string().nullable().optional(),
  /**
   * Round 3 fix: how much of the balance has already expired by the clock —
   * each credit by its own date — and the day-end job has not taken yet. A
   * counter may spend `balanceSatang - lapsedSatang`, nothing more. Optional
   * so an answer from before the fix still parses (read as 0).
   */
  lapsedSatang: z.number().int().min(0).optional(),
  shareableCreditSatang: z.number().int().min(0).optional(),
});
export type WalletView = z.infer<typeof WalletViewSchema>;

// --- Round 3: expiry, reactivation, the figures ----------------------------------

/** The longest reason a reactivation may carry; the shortest is one typed character. */
export const WALLET_REACTIVATE_REASON_MAX = 500;

export const WalletReactivateBodySchema = z.object({
  /** Why expired credit is coming back — typed by the manager, kept on the entry and the audit row. */
  // Absent or blank reaches the service, which refuses it in the counter's words.
  reason: z.string().max(WALLET_REACTIVATE_REASON_MAX).default(''),
});
export type WalletReactivateBody = z.infer<typeof WalletReactivateBodySchema>;

export const WalletPolicyViewSchema = z.object({
  branchId: z.string().uuid(),
  expiry: z.enum(WALLET_EXPIRY_POLICIES),
  expiryDays: z.number().int().nullable(),
  offlineCapSatang: z.number().int().min(0),
  prepaidUnused: z.enum(WALLET_PREPAID_UNUSED_POLICIES),
});
export type WalletPolicyViewDto = z.infer<typeof WalletPolicyViewSchema>;

/**
 * THE WALLET & PROMO REPORT'S CREDIT HALF (prototype `WalletLedgerSummary`,
 * `lib/reporting.ts:497-504`), off the ledger. Each figure is a sum of entries
 * by KIND over the range's business dates, positive: `spent` every spend
 * (counter spending and a stay's unused prepaid food handed back in cash),
 * `refunded` credit a refund put BACK on a wallet. `outstandingSatang` is the
 * snapshot the prototype called "live balance (today)": the sum of the live
 * wallet balances, never date-ranged; `ledgerOutstandingSatang` is the same
 * figure summed from the entries, and the two are always equal.
 */
export const WalletReportSummarySchema = z.object({
  grantedSatang: z.number().int(),
  spentSatang: z.number().int(),
  refundedSatang: z.number().int(),
  expiredSatang: z.number().int(),
  reactivatedSatang: z.number().int(),
  outstandingSatang: z.number().int(),
  ledgerOutstandingSatang: z.number().int(),
  entryCount: z.number().int(),
});
export type WalletReportSummary = z.infer<typeof WalletReportSummarySchema>;

/** One ledger row as the report lists it (prototype `WalletLedgerRow`). */
export const WalletReportRowSchema = z.object({
  entryId: z.string().uuid(),
  walletId: z.string().uuid(),
  /** The band's short code, else the voucher QR — never a band's signed code. */
  keyDisplay: z.string(),
  holderName: z.string().nullable(),
  kind: z.enum(WALLET_ENTRY_KINDS),
  source: z.enum(WALLET_ENTRY_SOURCES),
  amountSatang: z.number().int(),
  businessDate: z.string(),
  at: z.string(),
  by: z.string().nullable(),
});
export type WalletReportRow = z.infer<typeof WalletReportRowSchema>;

export const WalletReportQuerySchema = z.object({
  /** A branch, or omitted for every branch the account reads. */
  branchId: z.string().uuid().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});

/**
 * THE END OF DAY `credit` LINE (prototype `getEndOfDay`, `mockApi.ts:2228-2324`):
 * credit redeemed at the F&B and shop counters on the business date, net of
 * what refunds put back through those same spends.
 */
export const WalletCreditDaySchema = z.object({
  branchId: z.string().uuid(),
  businessDate: z.string(),
  redeemedSatang: z.number().int(),
  restoredSatang: z.number().int(),
  netSatang: z.number().int(),
});
export type WalletCreditDay = z.infer<typeof WalletCreditDaySchema>;

export const WalletLookupQuerySchema = z.object({
  /** What was scanned or typed: a band code (full or short), a voucher QR. */
  key: z.string().trim().min(1).max(200),
});
