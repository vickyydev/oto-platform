import { z } from 'zod';
import { PartyAdditionalBillSchema, PartyChargeViewSchema, PartyPaymentViewSchema } from './events';
import {
  PARTY_LINE_ROLES,
  PARTY_SETTLEMENT_STATES,
  PartyLineSourceSchema,
  PartySettleQuoteSchema,
  partySocksIncludedFor,
  type PartyLineSource,
  type PartyPlan,
} from './party-settlement';

/**
 * SCRUM-822 — ONE PLACE FOR A PARTY'S MONEY: the till's payments are the
 * ledger, and the OTO App reads its figures from there.
 *
 * The OTO App plans the party (its BEO) and the till settles it as one sale
 * (SCRUM-804). Before this the app worked its own totals out of what staff
 * typed — Party Details' base price and extras, the billing module's invoice
 * rows, a package snapshot's satang read as baht (SCRUM-833) — and the figures
 * the family was told could differ from what the till charged. Now the app's
 * server asks the platform (its provisioning key, `GET
 * /otoapp/parties/:eventId/billing`), and the platform answers from the same
 * code the till uses:
 *
 *   - before the party is settled, the QUOTE: what the till's Settle form
 *     would show today, priced by the sale engine exactly as the settlement
 *     will be (`quotePartySettlement` in the api's `party-settlement.ts`) — the
 *     package at the party's day price, the extras, the add-ons and
 *     entertainment, the items the BEO added, the free lines at 0, the deposit
 *     recorded as paid in advance and the balance;
 *   - once a settlement sale holds the party (open or paid), the SALE: its
 *     receipt number, its lines, the payments taken on it (the deposit among
 *     them), its totals, when it was settled and at which till.
 *
 * The app shows these figures and computes none; it never types them twice.
 * The deposit stays the app's one figure (SCRUM-813): the BEO's billing writes
 * it, the till's plan reads it, and the quote shows what the till read.
 *
 * Money is satang throughout.
 */

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * The counts the till's Settle form opens with (`PartySettleModal`): the
 * plan's expected children and adults, else the party's own, at least one
 * child; the package's free socks for that many children; every add-on the
 * plan bought (a quantity above 0) and every entertainment line kept. The
 * quote the OTO App reads is priced on exactly these, so it is what the form
 * would show today.
 */
export function partySettleFormDefaults(
  plan: Pick<PartyPlan, 'counts' | 'package' | 'addOns' | 'entertainment'>,
  party: { expectedKids?: number | null; expectedAdults?: number | null },
): { kids: number; adults: number; socksGiven: number; addOnIds: string[]; entertainmentIds: string[] } {
  const kids = Math.max(1, plan.counts.kidsExpected ?? party.expectedKids ?? 1);
  return {
    kids,
    adults: Math.max(0, plan.counts.adultsExpected ?? party.expectedAdults ?? 0),
    socksGiven: partySocksIncludedFor(plan.package, kids),
    addOnIds: plan.addOns.filter((a) => a.qty > 0).map((a) => a.id),
    entertainmentIds: plan.entertainment.map((e) => e.id),
  };
}

/** `quote` before the party is settled; `sale` once a settlement sale holds it; `no_quote` when the till cannot price it. */
export const PARTY_BILLING_STATES = ['quote', 'sale', 'no_quote'] as const;
export type PartyBillingState = (typeof PARTY_BILLING_STATES)[number];

/** One line of the settlement sale, as its receipt lists it. `role` is null for a line that is not one of the party's. */
export const PartyBillingSaleLineSchema = z.object({
  role: z.enum(PARTY_LINE_ROLES).nullable(),
  label: z.string(),
  quantity: z.number().int(),
  unitSatang: z.number().int(),
  totalSatang: z.number().int(),
  /**
   * SCRUM-1100 (H4): where the line comes from, as the quote names it
   * (`PartyLineSourceSchema`). The BEO lines a charge covers are the ones the
   * settlement priced; a party settled before this names the kind only.
   */
  source: PartyLineSourceSchema.optional(),
});
export type PartyBillingSaleLine = z.infer<typeof PartyBillingSaleLineSchema>;

/** One payment taken on the settlement sale: the deposit paid in advance, then what the till took. */
export const PartyBillingPaymentSchema = z.object({
  id: z.string(),
  /** As the receipt words it: "Deposit paid in advance", "Cash", "Card •••• 4242". */
  label: z.string(),
  methodCode: z.string().nullable(),
  amountSatang: z.number().int(),
  /** The party's deposit, recorded on the sale as paid in advance (SCRUM-804). */
  deposit: z.boolean(),
  /** When it was taken; null when the record names no time. */
  paidAt: z.string().nullable(),
});
export type PartyBillingPayment = z.infer<typeof PartyBillingPaymentSchema>;

/** The settlement sale, read live. */
export const PartyBillingSaleSchema = z.object({
  saleId: z.string(),
  settlementId: z.string(),
  /** `open` while the balance is still to take; `settled` once it is paid and closed. */
  state: z.enum(PARTY_SETTLEMENT_STATES),
  receiptNumber: z.string().nullable(),
  lines: z.array(PartyBillingSaleLineSchema),
  payments: z.array(PartyBillingPaymentSchema),
  grossSatang: z.number().int(),
  /** Taken on the sale so far, the deposit included. */
  paidSatang: z.number().int(),
  depositSatang: z.number().int(),
  outstandingSatang: z.number().int(),
  kids: z.number().int(),
  adults: z.number().int(),
  createdAt: z.string(),
  settledAt: z.string().nullable(),
  /** The till it was settled at. */
  stationName: z.string().nullable(),
});
export type PartyBillingSale = z.infer<typeof PartyBillingSaleSchema>;

/**
 * SCRUM-1002 ruling 3 — one BEO line the till has billed since the party was settled, by the
 * line's id: the count billed (the main receipt's at settlement, plus every additional bill's) and
 * the count of those paid (the main receipt's once settled, plus the paid additional bills'). The
 * OTO App keeps a paid line from being lowered below that count or deleted.
 */
export const BeoBilledLineSchema = z.object({
  lineId: z.string(),
  billedQuantity: z.number().int(),
  paidQuantity: z.number().int(),
});
export type BeoBilledLine = z.infer<typeof BeoBilledLineSchema>;

/**
 * SCRUM-1097 (BEO redesign story E, E4; decision D7) — THE ADULTS' PREORDER, AS
 * THE POS PRICES IT: the BEO food lines of the adults' own menu that the bill
 * charges (the lines whose source is a `beo_line` naming food for the
 * `adults`, SCRUM-1100 H4), how many portions they are, and what they come to
 * at the POS's own prices. The BEO shows this figure beside its own count of
 * the adults' dishes ("Adults' preorder · 3 dishes, 7 portions · ฿1,190 (POS
 * prices)") and adds nothing up itself.
 *
 * One charge may cover the kids' and the adults' lines of one dish at one
 * price (one line on the receipt): the adults' share is its total by count,
 * rounded to the satang once per charge. A set-menu dish is in the package and
 * never a charge. SCRUM-1132: a dish on both lists is the kids' line and the
 * adults' line (the OTO App's view since app migration 0067), each charged for
 * its own count, so the adults' line of it is in the preorder; a view before
 * that folded it into the kids' line (the same name, count and till code,
 * SCRUM-829), charged once and not the adults'. Null when no line of the bill
 * is for the adults' own menu, and from a line priced before the sources (it
 * names none).
 */
export const PartyAdultsPreorderSchema = z.object({
  /** The adults' BEO lines the bill charges. */
  lines: z.number().int(),
  /** Their portions, each line's count added up. */
  portions: z.number().int(),
  /** What they come to at the POS's prices, in satang. */
  totalSatang: z.number().int(),
});
export type PartyAdultsPreorder = z.infer<typeof PartyAdultsPreorderSchema>;

/** The adults' preorder off the bill's own lines (the quote's before settlement, the sale's after). */
export function partyAdultsPreorderOf(
  lines: readonly { quantity: number; totalSatang: number; source?: PartyLineSource | undefined }[],
): PartyAdultsPreorder | null {
  let count = 0;
  let portions = 0;
  let totalSatang = 0;
  for (const line of lines) {
    if (line.source?.kind !== 'beo_line') continue;
    const adults = (line.source.beoLines ?? []).filter((b) => b.area === 'food' && b.audience === 'adults');
    if (adults.length === 0) continue;
    const qty = adults.reduce((sum, b) => sum + Math.max(0, b.qty), 0);
    count += adults.length;
    portions += qty;
    totalSatang += line.quantity > 0 && qty < line.quantity ? Math.round((line.totalSatang * qty) / line.quantity) : line.totalSatang;
  }
  return count === 0 ? null : { lines: count, portions, totalSatang };
}

/** `GET /otoapp/parties/:eventId/billing` — the party's money as the till holds it. */
export const PartyBillingAnswerSchema = z.object({
  additionalBills: z.array(PartyAdditionalBillSchema).optional(),
  unassignedTab: z.object({ charges: z.array(PartyChargeViewSchema), payments: z.array(PartyPaymentViewSchema) }).optional(),
  /** The BEO lines billed since the party was settled; empty before. */
  beoLines: z.array(BeoBilledLineSchema).optional(),
  eventId: z.string(),
  state: z.enum(PARTY_BILLING_STATES),
  /** The park: the operator's name, the branch's, and the branch's address. */
  park: z.object({ name: z.string(), branchName: z.string(), address: z.string().nullable() }),
  /** The party: its day and times, and the counts the figures are for (the quote's, or the sale's). */
  party: z.object({
    title: z.string(),
    date: IsoDate,
    startTime: z.string().nullable(),
    endTime: z.string().nullable(),
    packageName: z.string().nullable(),
    kids: z.number().int().nullable(),
    adults: z.number().int().nullable(),
  }),
  /** Before settlement: what the Settle form would show today. Null otherwise. */
  quote: PartySettleQuoteSchema.nullable(),
  /** After settlement: the sale. Null otherwise. */
  sale: PartyBillingSaleSchema.nullable(),
  /** Why there is no quote: no package in the OTO App, or counts the package cannot price — the till's own refusal. */
  noQuote: z.object({ code: z.string(), message: z.string() }).nullable(),
  /**
   * SCRUM-1097 (E4, D7): the adults' preorder off the quote's lines or the sale's
   * (`partyAdultsPreorderOf`); null when the bill charges nothing for the adults'
   * own menu, or there is no quote. Absent from a platform before.
   */
  adultsPreorder: PartyAdultsPreorderSchema.nullable().optional(),
});
export type PartyBillingAnswer = z.infer<typeof PartyBillingAnswerSchema>;

export const PartyBillingParamsSchema = z.object({ eventId: z.string().uuid() });

/**
 * SCRUM-1100 (H4, decision D31) — `GET /otoapp/parties/billing?eventIds=…`:
 * each party's deposit and what is still to pay, for the Events cards and the
 * month's totals, in ONE read. The figures are the single read's, party by
 * party (`GET /otoapp/parties/:eventId/billing`), so a card never disagrees
 * with the record: the deposit is the quote's (with every deposit the platform
 * took or confirmed that the app has not confirmed yet) or the sale's; still to
 * pay is the quote's balance, or the sale's outstanding plus every additional
 * bill still open (the BEO's `partyBillStateOf`).
 *
 * At most `PARTY_BILLING_BATCH_MAX` parties, and parties of at most one month
 * (`PARTY_BILLING_BATCH_DAYS` days from the first to the last): a wider ask is
 * refused (`PARTY_BILLING_BATCH_TOO_WIDE`), nothing read.
 */
export const PARTY_BILLING_BATCH_MAX = 200;
export const PARTY_BILLING_BATCH_DAYS = 31;

export const PARTY_BILLING_BATCH_REFUSALS = {
  NONE: { code: 'PARTY_BILLING_BATCH_EMPTY', message: 'Name at least one party (eventIds).' },
  TOO_MANY: { code: 'PARTY_BILLING_BATCH_TOO_MANY', message: `Ask for at most ${PARTY_BILLING_BATCH_MAX} parties at a time.` },
  TOO_WIDE: { code: 'PARTY_BILLING_BATCH_TOO_WIDE', message: `Ask for at most one month of parties at a time (${PARTY_BILLING_BATCH_DAYS} days).` },
} as const;

const UUID_PART = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

/** `eventIds`: the parties' ids, comma-separated. */
export const PartyBillingBatchQuerySchema = z.object({
  eventIds: z
    .string()
    .max(PARTY_BILLING_BATCH_MAX * 40)
    .regex(new RegExp(`^${UUID_PART}(,${UUID_PART})*$`), 'Event ids, each a uuid, comma-separated'),
});

/** The ids a batch read names, lower case, each once, in the order first named. */
export const partyBillingBatchIdsOf = (raw: string): string[] => [
  ...new Set(raw.split(',').map((id) => id.trim().toLowerCase()).filter((id) => id.length > 0)),
];

/** One party's two figures, as the single read answers them. */
export const PartyBillingBatchItemSchema = z.object({
  eventId: z.string(),
  state: z.enum(PARTY_BILLING_STATES),
  /** The party's day. */
  date: IsoDate,
  /** The deposit paid in advance; null when the POS cannot price the party (`no_quote`). */
  depositSatang: z.number().int().nullable(),
  /** What is left to take; null when the POS cannot price the party. */
  stillToPaySatang: z.number().int().nullable(),
  /** What the party comes to (the quote's total, or the sale's gross); null as above. */
  totalSatang: z.number().int().nullable(),
  /** The till's refusal of the counts, as the single read says it; null otherwise. */
  noQuote: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export type PartyBillingBatchItem = z.infer<typeof PartyBillingBatchItemSchema>;

export const PartyBillingBatchAnswerSchema = z.object({
  parties: z.array(PartyBillingBatchItemSchema),
  /** Ids that are not one of the operator's parties (another operator's, a camp, a deleted event). */
  notFound: z.array(z.string()),
});
export type PartyBillingBatchAnswer = z.infer<typeof PartyBillingBatchAnswerSchema>;

/** Newly staff-approved BEO extras, synchronized by source line identity and target quantity. */
export const BeoAdditionalChargesBodySchema = z.object({
  actorAppUserId: z.string().min(1).max(100),
  lines: z.array(z.object({ lineId: z.string().min(1).max(100), productCode: z.string().min(1).max(64).nullable(), area: z.enum(["food", "bar"]), name: z.string().min(1).max(300), quantity: z.number().int().min(1).max(1000), unitSatang: z.number().int().min(0).nullable(), included: z.boolean() }).strict()).max(200),
}).strict();
export const BeoAdditionalChargesAnswerSchema = z.object({ status: z.enum(['plan_only', 'synced']), added: z.number().int(), billIds: z.array(z.string()) });
export type BeoAdditionalChargesBody = z.infer<typeof BeoAdditionalChargesBodySchema>;
