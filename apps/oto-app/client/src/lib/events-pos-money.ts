import { APP_ESTIMATE } from "@shared/beoDepositManager";
import { TILL_BATCH_MAX, bahtOfSatang, isTillPartyEventType, type PosMoneyParty, type PosMoneyReading } from "@shared/tillBilling";

/**
 * THE EVENTS PAGE'S MONEY, FROM THE POS (SCRUM-1100, story H, H5; BUILD_PLAN.md 3.4, 4.8, R5;
 * DESIGN.md section 3; decision D31 A).
 *
 * The app adds nothing up for a party. Its card, the calendar's month totals and the calendar
 * preview read the POS's figures through ONE batch read (`GET /api/till-billing/parties`, which asks
 * the platform's `GET /otoapp/parties/billing`): what the party comes to, its deposit and what is
 * still to pay, the same figures the BEO record and the POS's party page show. Where the POS cannot
 * answer, the app's own figure stands in, marked "app estimate"; where there is no figure at all,
 * the words say why: never ฿0 for an unknown. An event the POS never settles (a camp, a workshop)
 * shows the app's own figure, as before and unmarked: its money is the app's.
 *
 * The page asks for the POS's parties of one window (the calendar's month; the next weeks on the
 * board and the list), at most one read's worth (`POS_MONEY_MAX`); a party outside it shows the
 * app's figure, marked.
 */

/** A row of `GET /api/admin/events` as far as its money is read here. */
export interface EventMoneyRow {
  id: string;
  eventType: string;
  eventDate: string;
  billing?: {
    totalCalculated?: number | string | null;
    depositPaid?: boolean | null;
    depositPaidAmount?: number | string | null;
    prepaymentReceived?: number | string | null;
    depositDate?: string | null;
  } | null;
}

/** At most the parties one batch read answers. */
export const POS_MONEY_MAX = TILL_BATCH_MAX;

/** A figure as the page shows it, and whether it is the app's own standing in for the POS's. */
export interface MoneyWords {
  words: string;
  estimate: boolean;
}

/** A local day as the events' dates are written: "2026-12-03". */
const dayOf = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * The days the page asks the POS about. The calendar: its whole grid, Monday to Sunday, so the
 * days of the months beside it that the grid shows (and whose parties a preview opens) are read too;
 * at most six weeks, one read of the page (the server asks the platform in reads of at most
 * `TILL_BATCH_DAYS` days). The board and the list: this month and the next 62 days.
 */
export function posMoneyWindowOf(view: string, calendarMonth: Date, today: Date): { from: string; to: string } {
  if (view === "calendar") {
    const first = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1);
    const last = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0);
    const start = new Date(first.getFullYear(), first.getMonth(), first.getDate() - ((first.getDay() + 6) % 7));
    const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + ((7 - last.getDay()) % 7));
    return { from: dayOf(start), to: dayOf(end) };
  }
  return {
    from: dayOf(new Date(today.getFullYear(), today.getMonth(), 1)),
    to: dayOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 62)),
  };
}

/** The POS's parties dated within the window, first by day, at most `POS_MONEY_MAX`. */
export function posMoneyIdsOf(events: readonly EventMoneyRow[] | null | undefined, window: { from: string; to: string }): string[] {
  const seen = new Set<string>();
  return [...(events ?? [])]
    .filter((e) => isTillPartyEventType(e.eventType) && e.eventDate >= window.from && e.eventDate <= window.to)
    .sort((a, b) => (a.eventDate < b.eventDate ? -1 : a.eventDate > b.eventDate ? 1 : a.id < b.id ? -1 : 1))
    .map((e) => e.id)
    .filter((eventId) => (seen.has(eventId) ? false : (seen.add(eventId), true)))
    .slice(0, POS_MONEY_MAX);
}

const thb = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 0;
};
/** The app's own total for the event (its invoice rows, else its billing's), whole baht. */
const appTotalThb = (e: EventMoneyRow) => thb(e.billing?.totalCalculated);
/** The app's own deposit received (the party's one deposit, as the list reads it), whole baht. */
const appDepositThb = (e: EventMoneyRow) => (e.billing?.depositPaid ? thb(e.billing?.depositPaidAmount) || thb(e.billing?.prepaymentReceived) : thb(e.billing?.prepaymentReceived));
/** A reading that is not one (an answer of another shape) is no reading: every figure then stands in, marked. */
const posOf = (read: PosMoneyReading | null | undefined, eventId: string): PosMoneyParty | undefined => {
  const parties = read && typeof read === "object" ? read.parties : undefined;
  return parties && typeof parties === "object" && !Array.isArray(parties) ? parties[eventId] : undefined;
};
const okOf = (read: PosMoneyReading | null | undefined, eventId: string) => {
  const pos = posOf(read, eventId);
  return pos && pos.status === "ok" ? pos : null;
};

/** The words when the POS gave no figure for a party. */
export function posProblemWords(pos: PosMoneyParty | undefined, loading: boolean): string {
  if (!pos) return loading ? "Reading the POS…" : "POS not reachable";
  switch (pos.status) {
    case "no_quote":
      return "No quote from the POS";
    case "not_linked":
      return "Park not linked to the POS";
    case "not_found":
      return "Not known to the POS";
    case "not_a_party":
      return "Not settled at the POS";
    default:
      return "POS not reachable";
  }
}

/** A card's figure: what the party comes to at the POS (green once a deposit is paid); else the app's, marked; else nothing. */
export function cardMoneyOf(e: EventMoneyRow, read: PosMoneyReading | null | undefined): { words: string; estimate: boolean; depositPaid: boolean } | null {
  if (!isTillPartyEventType(e.eventType)) {
    const own = appTotalThb(e);
    return own > 0 ? { words: bahtOfSatang(own * 100), estimate: false, depositPaid: !!e.billing?.depositPaid } : null;
  }
  const pos = okOf(read, e.id);
  if (pos) return { words: bahtOfSatang(pos.totalSatang), estimate: false, depositPaid: pos.depositSatang > 0 };
  const own = appTotalThb(e);
  return own > 0 ? { words: bahtOfSatang(own * 100), estimate: true, depositPaid: appDepositThb(e) > 0 } : null;
}

/** The calendar's month totals: what the month's events come to, the deposits paid, and how many have one. */
export interface MonthMoney {
  events: number;
  revenue: MoneyWords;
  deposits: MoneyWords;
  confirmed: number;
}

/**
 * SCRUM-1167 (W12 of the check at Robinson Chalong): why a total has no figure, from the words of its
 * parties with none (`posProblemWords`, as their cards and previews say them). A platform not reached
 * is said first, as an outage; else what the platform answered ("No quote from the POS" for parties it
 * cannot price), never "POS not reachable" for a platform that answered.
 */
const TOTAL_WHY_ORDER = ["Reading the POS…", "POS not reachable", "Park not linked to the POS", "Not known to the POS", "Not settled at the POS", "No quote from the POS"];
const totalWhyOf = (why: ReadonlySet<string>): string => TOTAL_WHY_ORDER.find((words) => why.has(words)) ?? "POS not reachable";

/** `events` are the month's. */
export function monthMoneyOf(events: readonly EventMoneyRow[], read: PosMoneyReading | null | undefined, loading: boolean): MonthMoney {
  const sum = { revenue: 0, deposits: 0 };
  const stand = { revenue: 0, deposits: 0 }; // parties whose figure is not the POS's
  const unknown = { revenue: 0, deposits: 0 }; // parties with no figure at all: neither the POS's nor the app's
  const why = { revenue: new Set<string>(), deposits: new Set<string>() }; // what the POS said of those parties
  let confirmed = 0;
  for (const e of events) {
    if (!isTillPartyEventType(e.eventType)) {
      sum.revenue += appTotalThb(e) * 100;
      sum.deposits += e.billing?.depositPaid ? thb(e.billing?.depositPaidAmount) * 100 : 0;
      if (e.billing?.depositPaid) confirmed += 1;
      continue;
    }
    const pos = okOf(read, e.id);
    if (pos) {
      sum.revenue += pos.totalSatang;
      sum.deposits += pos.depositSatang;
      if (pos.depositSatang > 0) confirmed += 1;
      continue;
    }
    stand.revenue += 1;
    stand.deposits += 1;
    const total = appTotalThb(e);
    const deposit = appDepositThb(e);
    const said = posProblemWords(posOf(read, e.id), loading && !read);
    if (total > 0) sum.revenue += total * 100;
    else {
      unknown.revenue += 1;
      why.revenue.add(said);
    }
    if (deposit > 0) {
      sum.deposits += deposit * 100;
      confirmed += 1;
    } else {
      unknown.deposits += 1;
      why.deposits.add(said);
    }
  }
  const words = (key: "revenue" | "deposits"): MoneyWords => {
    // A party the POS gave no figure for and the app has none for either is unknown, not ฿0: with
    // nothing else counted the total says so in words (review of H5: a free camp's ฿0 beside
    // such parties read "฿0 · app estimate"). With a figure counted, the sum stands, marked.
    // SCRUM-1167: the words say why, as the parties' own cards do (`totalWhyOf`).
    if (unknown[key] > 0 && sum[key] === 0) return { words: totalWhyOf(why[key]), estimate: false };
    return { words: bahtOfSatang(sum[key]), estimate: stand[key] > 0 };
  };
  return { events: events.length, revenue: words("revenue"), deposits: words("deposits"), confirmed };
}

/** The calendar preview's two lines: the deposit, and what is still to pay (none for an event the POS never settles). */
export function previewMoneyOf(
  e: EventMoneyRow,
  read: PosMoneyReading | null | undefined,
  loading: boolean,
): { deposit: MoneyWords; still: MoneyWords | null } {
  if (!isTillPartyEventType(e.eventType)) {
    return { deposit: { words: bahtOfSatang(appDepositThb(e) * 100), estimate: false }, still: null };
  }
  const pos = okOf(read, e.id);
  if (pos) {
    return {
      deposit: { words: pos.depositSatang > 0 ? bahtOfSatang(pos.depositSatang) : "No deposit yet", estimate: false },
      still: { words: pos.state === "sale" && pos.stillToPaySatang <= 0 ? "Paid" : bahtOfSatang(Math.max(0, pos.stillToPaySatang)), estimate: false },
    };
  }
  const problem = posProblemWords(posOf(read, e.id), loading && !read);
  const own = appDepositThb(e);
  return {
    deposit: own > 0 ? { words: bahtOfSatang(own * 100), estimate: true } : { words: problem, estimate: false },
    still: { words: problem, estimate: false },
  };
}

/** The mark beside a figure that is the app's own. */
export const appEstimateMark = (m: { estimate: boolean } | null | undefined): string | null => (m?.estimate ? APP_ESTIMATE : null);
