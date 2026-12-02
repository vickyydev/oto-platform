import { z } from "zod";

/**
 * A PARTY'S MONEY, FROM THE TILL (SCRUM-822).
 *
 * The owner's ruling (10 November): one place for the money — the till's
 * payments are the ledger. The BEO's billing stays, mounted in the editor, but
 * the figures a party is quoted and charged are read from the till over the
 * platform's API (`GET /otoapp/parties/:eventId/billing`, with this app's
 * provisioning key: server/lib/tillBilling.ts), never worked out here:
 *
 *   - before the party is settled, the QUOTE: what the till's Settle form
 *     would show today — the package at the party's day price, the extras,
 *     add-ons, entertainment, the items the BEO added, free lines at 0, the
 *     deposit (the BEO's one figure, SCRUM-813) as paid in advance, the balance;
 *   - once settled, the SALE: the receipt number, its lines, the payments
 *     taken (the deposit among them), its totals, when and at which till.
 *
 * Every screen that shows a party's money — the Billing section's "From the
 * till" panel, the Party Details box, the Day-of view's POS section, the
 * view-only page, the BEO PDF and the Quote PDF — reads the same three figures
 * from here (`tillFiguresOf`). Money
 * arrives in SATANG and is shown in baht by `bahtOfSatang` only: a package
 * snapshot's satang read as baht printed ฿1,690,000 for a ฿16,900 package
 * (SCRUM-833). When the till cannot be reached the screens say so ("Till not
 * reachable"), never a figure of their own; for an event the till never
 * settles (a camp, a workshop) they say "Not settled at the till".
 */

const Int = z.number().int();

const TillLineSchema = z.object({
  role: z.string().nullable(),
  label: z.string(),
  quantity: Int,
  unitSatang: Int,
  totalSatang: Int,
});

/** The platform's answer (its `PartyBillingAnswerSchema`), as far as this app reads it. */
export const TillBillingSchema = z.object({
  additionalBills: z.array(z.object({
    id: z.string(), eventId: z.string(), mainSettlementId: z.string(), state: z.enum(["open", "paid"]),
    totalSatang: Int, paidSatang: Int, outstandingSatang: Int, createdAt: z.string(), paidAt: z.string().nullable(),
    charges: z.array(z.object({ id: z.string(), items: z.array(z.object({ name: z.string(), qty: Int, lineTotalSatang: Int })), totalSatang: Int })),
    payments: z.array(z.object({ id: z.string(), amountSatang: Int, method: z.string(), takenAt: z.string() })),
  })).optional(),
  unassignedTab: z.object({ charges: z.array(z.object({ id: z.string(), totalSatang: Int })), payments: z.array(z.object({ id: z.string(), amountSatang: Int })) }).optional(),
  /**
   * SCRUM-1002 ruling 3: once the party is settled, each BEO line the till has billed, by its id:
   * how many, and how many of those are paid. The BEO keeps a paid line from going below that
   * count (shared/beoPaidLines.ts). A platform from before the field answers none.
   */
  beoLines: z.array(z.object({ lineId: z.string(), billedQuantity: Int, paidQuantity: Int })).optional(),
  eventId: z.string(),
  state: z.enum(["quote", "sale", "no_quote"]),
  park: z.object({ name: z.string(), branchName: z.string(), address: z.string().nullable() }),
  party: z.object({
    title: z.string(),
    date: z.string(),
    startTime: z.string().nullable(),
    endTime: z.string().nullable(),
    packageName: z.string().nullable(),
    kids: Int.nullable(),
    adults: Int.nullable(),
  }),
  quote: z
    .object({
      partyDate: z.string(),
      rateMode: z.enum(["weekday", "weekend"]),
      packageName: z.string(),
      lines: z.array(TillLineSchema),
      packageSatang: Int,
      totalSatang: Int,
      creditSatang: Int,
      depositSatang: Int,
      balanceSatang: Int,
      walkUps: Int,
      walkUpsSatang: Int,
    })
    .nullable(),
  sale: z
    .object({
      saleId: z.string(),
      settlementId: z.string(),
      state: z.enum(["open", "settled", "voided", "refunded"]),
      receiptNumber: z.string().nullable(),
      lines: z.array(TillLineSchema),
      payments: z.array(
        z.object({
          id: z.string(),
          label: z.string(),
          methodCode: z.string().nullable(),
          amountSatang: Int,
          deposit: z.boolean(),
          paidAt: z.string().nullable(),
        }),
      ),
      grossSatang: Int,
      paidSatang: Int,
      depositSatang: Int,
      outstandingSatang: Int,
      kids: Int,
      adults: Int,
      createdAt: z.string(),
      settledAt: z.string().nullable(),
      stationName: z.string().nullable(),
    })
    .nullable(),
  noQuote: z.object({ code: z.string(), message: z.string() }).nullable(),
  /**
   * SCRUM-1097 (BEO redesign E4, D7): the adults' preorder as the POS prices it: the adults' own
   * dishes the bill charges, their portions, and what they come to at the POS's prices (the
   * platform's `partyAdultsPreorderOf`). The record shows the figure beside its own count of the
   * adults' dishes and adds nothing up. Null when the bill charges nothing for them; absent from a
   * platform before.
   */
  adultsPreorder: z.object({ lines: Int, portions: Int, totalSatang: Int }).nullable().optional(),
});
export type TillBilling = z.infer<typeof TillBillingSchema>;
export type TillLine = z.infer<typeof TillLineSchema>;

/**
 * What `GET /api/events/:eventId/beo/till-billing` answers the browser: the
 * till's figures, or why there are none. Never a figure of the app's own.
 * `not_a_party`: the event is not one the till settles (see
 * `TILL_PARTY_EVENT_TYPES`), so the platform is never asked.
 */
export type TillBillingReading =
  | { status: "ok"; billing: TillBilling; readAt: string }
  | { status: "not_reachable" | "not_linked" | "unconfigured" | "not_a_party"; message: string };

/**
 * The app's event types the till settles as a party: the ones the platform's
 * events seam reads as a party (`otoapp_v.events`, migration 0045: birthday,
 * private_event and school_group are 'party'). The platform answers no other
 * event's money, so the app does not ask it for one.
 */
export const TILL_PARTY_EVENT_TYPES = ["birthday", "private_event", "school_group"] as const;
export const isTillPartyEventType = (eventType: string | null | undefined): boolean =>
  (TILL_PARTY_EVENT_TYPES as readonly string[]).includes(eventType ?? "");

/** The words every screen shows when it has no figures from the till. */
export const TILL_NOT_REACHABLE = "Till not reachable";
/** The words for an event the till never settles (a camp, a workshop, …): nothing is wrong with the till. */
export const NOT_SETTLED_AT_THE_TILL = "Not settled at the till";

/** The party's money as every screen shows it: from the till, in satang. */
export interface TillFigures {
  /** `quote` before the party is settled; `sale` once a settlement sale holds it. */
  kind: "quote" | "sale";
  /** What the party comes to: the quote's total, or the sale's gross. */
  expectedSatang: number;
  /** The deposit paid in advance, as the till reads it. */
  depositSatang: number;
  /** What is left to take at the till. */
  outstandingSatang: number;
  /** The package's own line (its price for the party's day). */
  packageSatang: number;
  packageName: string | null;
  lines: TillLine[];
  /** The sale's, once settled. */
  receiptNumber: string | null;
  saleState: "open" | "settled" | "voided" | "refunded" | null;
}

/** The three figures and the breakdown, or null when the till gave none (not reachable, or it cannot price the party). */
export function tillFiguresOf(reading: TillBillingReading | null | undefined): TillFigures | null {
  if (!reading || reading.status !== "ok") return null;
  const b = reading.billing;
  if (b.state === "quote" && b.quote) {
    return {
      kind: "quote",
      expectedSatang: b.quote.totalSatang,
      depositSatang: b.quote.depositSatang,
      outstandingSatang: b.quote.balanceSatang,
      packageSatang: b.quote.packageSatang,
      packageName: b.quote.packageName,
      lines: b.quote.lines,
      receiptNumber: null,
      saleState: null,
    };
  }
  if (b.state === "sale" && b.sale) {
    return {
      kind: "sale",
      expectedSatang: b.sale.grossSatang,
      depositSatang: b.sale.depositSatang,
      outstandingSatang: b.sale.outstandingSatang,
      packageSatang: b.sale.lines.filter((l) => l.role === "package").reduce((sum, l) => sum + l.totalSatang, 0),
      packageName: b.party.packageName,
      lines: b.sale.lines,
      receiptNumber: b.sale.receiptNumber,
      saleState: b.sale.state,
    };
  }
  return null;
}

/**
 * Why there are no figures, in words a screen shows under "Till not
 * reachable" (or the till's own refusal, for a party it cannot price; or "Not
 * settled at the till", for an event the till never settles); null when there
 * are figures.
 */
export function tillProblemOf(reading: TillBillingReading | null | undefined): { headline: string; detail: string } | null {
  if (!reading) return null;
  if (reading.status === "not_a_party") return { headline: NOT_SETTLED_AT_THE_TILL, detail: reading.message };
  if (reading.status !== "ok") return { headline: TILL_NOT_REACHABLE, detail: reading.message };
  if (reading.billing.state === "no_quote") {
    return { headline: "No quote from the till", detail: reading.billing.noQuote?.message ?? "The till cannot price this party yet." };
  }
  return tillFiguresOf(reading) ? null : { headline: TILL_NOT_REACHABLE, detail: "The till's answer could not be read." };
}

/**
 * SCRUM-1001: the party's additional bills still open at the till (items added in the BEO after
 * the main bill was settled, each on a bill of its own): how many, what is left to take on them
 * (each bill's own outstanding, as the till says it), and the words for them. None when the till
 * gave no figures.
 */
export function openAdditionalBillsOf(reading: TillBillingReading | null | undefined): { count: number; outstandingSatang: number; words: string | null } {
  const open = reading?.status === "ok" ? (reading.billing.additionalBills ?? []).filter((bill) => bill.state === "open") : [];
  const words = open.length === 0 ? null : open.length === 1 ? "Additional bill open" : `${open.length} additional bills open`;
  return { count: open.length, outstandingSatang: open.reduce((sum, bill) => sum + bill.outstandingSatang, 0), words };
}

/**
 * SCRUM-1001: what the BEO says of the party's bills, in one place for the Billing section's badge
 * and the Financial Summary. While the main bill is owed, what is left on it (as before). Once it is
 * paid, an additional bill still open at the till is said with what is left on it, so "Paid" is
 * said only when the main bill and every additional bill are paid. Null when the till gave no figures.
 */
export function partyBillStateOf(reading: TillBillingReading | null | undefined): { words: string; paid: boolean; outstandingSatang: number } | null {
  const figures = tillFiguresOf(reading);
  if (!figures) return null;
  const open = openAdditionalBillsOf(reading);
  const outstandingSatang = figures.outstandingSatang + open.outstandingSatang;
  if (figures.outstandingSatang > 0) {
    return { words: `${bahtOfSatang(outstandingSatang)} outstanding`, paid: false, outstandingSatang };
  }
  if (open.words) return { words: `${open.words} · ${bahtOfSatang(open.outstandingSatang)} outstanding`, paid: false, outstandingSatang: open.outstandingSatang };
  return { words: "Paid", paid: true, outstandingSatang: 0 };
}

// ─── SCRUM-1100 (H5; BUILD_PLAN.md 3.4, 4.8, R5; D31): the Events page's figures, one read ──

/**
 * The platform's batch read (`GET /otoapp/parties/billing?eventIds=…`, its
 * `PartyBillingBatchAnswerSchema`): each party's deposit, what is still to pay
 * and what it comes to, as the single read answers them. Null figures with the
 * till's refusal (`noQuote`) where it cannot price the party. At most
 * `TILL_BATCH_MAX` parties of at most one month a read.
 */
export const TillBillingBatchSchema = z.object({
  parties: z.array(
    z.object({
      eventId: z.string(),
      state: z.enum(["quote", "sale", "no_quote"]),
      date: z.string(),
      depositSatang: Int.nullable(),
      stillToPaySatang: Int.nullable(),
      totalSatang: Int.nullable(),
      noQuote: z.object({ code: z.string(), message: z.string() }).nullable(),
    }),
  ),
  notFound: z.array(z.string()),
});
export type TillBillingBatch = z.infer<typeof TillBillingBatchSchema>;

/** The platform's limits on one batch read: parties, and days from the first party to the last. */
export const TILL_BATCH_MAX = 200;
/** Kept under the platform's 31 so a party a till moved by a day never tips a read over. */
export const TILL_BATCH_DAYS = 28;
/**
 * Parties the app asks the platform in one read (SCRUM-1100, H5; seen on staging 3 Dec 2026): the
 * platform prices each party as the till's Settle preview, about a second each, so a read of 12
 * took 13 s and a read must answer within the app's 30 s wait. The Events page still asks the app
 * once (up to `TILL_BATCH_MAX`); the app asks the platform in reads of this many, one at a time.
 */
export const TILL_BATCH_READ_PARTIES = 8;

/**
 * One party's figures on the Events page (`GET /api/till-billing/parties`):
 * the POS's, or why there are none. Never a figure of the app's own.
 */
export type PosMoneyParty =
  | { status: "ok"; state: "quote" | "sale"; depositSatang: number; stillToPaySatang: number; totalSatang: number }
  | { status: "no_quote" | "not_reachable" | "not_linked" | "unconfigured" | "not_a_party" | "not_found"; message: string };

/** What the Events page reads: each party it asked for that the person may see, by id. */
export interface PosMoneyReading {
  readAt: string;
  parties: Record<string, PosMoneyParty>;
}

/** Satang in baht, as the till writes money: "฿16,900", "฿125.50", "-฿3,000". */
export function bahtOfSatang(satang: number): string {
  const sign = satang < 0 ? "-" : "";
  const abs = Math.abs(Math.round(satang));
  const whole = Math.floor(abs / 100);
  const cents = abs % 100;
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}฿${grouped}${cents ? `.${cents.toString().padStart(2, "0")}` : ""}`;
}
