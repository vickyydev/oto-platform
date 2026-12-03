import { POS_TAKE_A_DEPOSIT, partyMoneyClosed } from "@shared/beoDepositManager";

/**
 * THE EVENTS PAGE'S MONEY FIELDS ON A PARTY ARE THE POS'S (SCRUM-1100, story H, H5; BUILD_PLAN.md
 * 4.8, R4; DESIGN.md section 3; decisions D31, D32 A, D34).
 *
 * The Edit Event dialog shows four money fields: Total Value, the Prepayment's amount, its day and
 * its payment method. On a birthday or a private event (`partyMoneyIsThePos`) they are the POS's:
 * Total Value is the base price the POS's party tab is billed from (a manager changes it at the POS,
 * `pos:party:deposit_update`), and the deposit is paid by payment link or taken at the POS. So the
 * dialog shows them read-only, and the Save never writes them:
 *
 *   - the Prepayment's amount and day go through the deposit's own rule, closed
 *     (server/lib/depositSaveGuard.ts: kept, and said, when the Save names another figure);
 *   - Total Value and the payment method are left as stored here; a Save that names another value
 *     is answered with what was kept and why (`moneyKept`), the rest of the Save written.
 *
 * New Event (`POST /api/admin/events`) makes a party with none of the four: the POS prices it from
 * its package, and its deposit is paid by link or at the POS. Other events (a camp, a workshop, a
 * school group) keep all four on the Events page as before.
 *
 * SCRUM-1137: all of this only where the POS takes deposits at the party's park (the per-park
 * setting, shared/beoPosDeposits.ts; `partyMoneyClosed`). Elsewhere (every park's default) the four
 * are typed and written as before SCRUM-1100 part 2, and nothing is dropped.
 */

/** The dialog's money fields that are not the deposit itself (its amount and day are the deposit rule's). */
export const EVENT_MONEY_FIELDS = ["totalValue", "prepaymentMethod"] as const;
/** Every money field of the dialog, for New Event. */
export const EVENT_ALL_MONEY_FIELDS = ["totalValue", "prepaymentAmount", "prepaymentDate", "prepaymentMethod"] as const;

const LABELS: Record<(typeof EVENT_ALL_MONEY_FIELDS)[number], string> = {
  totalValue: "the Total Value",
  prepaymentAmount: "the prepayment",
  prepaymentDate: "the prepayment's day",
  prepaymentMethod: "the payment method",
};

/** What a Save says when it kept a party's money as stored: the fields, and the words for the person. */
export interface EventMoneyKept {
  fields: string[];
  message: string;
}

/** "Nothing", however the form says it: absent, null, blank or 0. */
const none = (v: unknown): unknown => (v === undefined || v === null || v === "" || v === 0 || v === "0" ? null : typeof v === "string" ? v.trim() : v);
const sameValue = (a: unknown, b: unknown) => {
  const x = none(a);
  const y = none(b);
  if (x === null || y === null) return x === y;
  const nx = Number(x);
  const ny = Number(y);
  return Number.isFinite(nx) && Number.isFinite(ny) ? nx === ny : String(x) === String(y);
};

const listOf = (items: string[]) => (items.length <= 1 ? items[0] ?? "" : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** The words when a party's money was kept as stored. */
export function eventMoneyKeptWords(fields: readonly string[]): string {
  const named = listOf(fields.map((f) => LABELS[f as keyof typeof LABELS] ?? f));
  const what = named.charAt(0).toUpperCase() + named.slice(1);
  return `${what} ${fields.length === 1 ? "was" : "were"} not changed: a party's price and deposit are the POS's (a deposit is paid by payment link or taken at the POS with ${POS_TAKE_A_DEPOSIT}). Your other changes were saved.`;
}

/**
 * An Events page Save of an event: which of `EVENT_MONEY_FIELDS` it may not write (`drop`: every one
 * it names, on a party whose money is the POS's), and the note when it named a value that is not the
 * stored one (`kept`). Other events drop nothing.
 */
export function eventMoneyKeptOf(input: {
  eventType: string | null | undefined;
  /** The type the Save changes it to, when it does: a party either way is the POS's. */
  savedType?: string | null;
  fields: Record<string, unknown>;
  stored: Record<string, unknown>;
  /** SCRUM-1137: whether the POS takes deposits at the party's park after this Save (its new park when it moves). */
  posTakesDeposits: boolean;
}): { drop: string[]; kept: EventMoneyKept | null } {
  if (!partyMoneyClosed(input.eventType, input.posTakesDeposits) && !partyMoneyClosed(input.savedType, input.posTakesDeposits)) return { drop: [], kept: null };
  const drop = EVENT_MONEY_FIELDS.filter((f) => f in input.fields);
  const changed = drop.filter((f) => !sameValue(input.fields[f], input.stored[f]));
  return { drop: [...drop], kept: changed.length ? { fields: changed, message: eventMoneyKeptWords(changed) } : null };
}

/**
 * New Event: the money fields a party is not made with (`drop`), and the note when the form carried
 * a value for one (the AI assistant may have read one from a chat): the party is made, without them.
 */
export function newEventMoneyOf(input: {
  eventType: string | null | undefined;
  fields: Record<string, unknown>;
  /** SCRUM-1137: whether the POS takes deposits at the park the party is made at. */
  posTakesDeposits: boolean;
}): { drop: string[]; kept: EventMoneyKept | null } {
  if (!partyMoneyClosed(input.eventType, input.posTakesDeposits)) return { drop: [], kept: null };
  const drop = EVENT_ALL_MONEY_FIELDS.filter((f) => f in input.fields);
  const carried = drop.filter((f) => none(input.fields[f]) !== null);
  if (carried.length === 0) return { drop: [...drop], kept: null };
  return {
    drop: [...drop],
    kept: {
      fields: carried,
      message: `${listOf(carried.map((f) => LABELS[f])).replace(/^./, (c) => c.toUpperCase())} ${carried.length === 1 ? "was" : "were"} not saved: a party's price and deposit are the POS's (a deposit is paid by payment link or taken at the POS with ${POS_TAKE_A_DEPOSIT}). The party was made.`,
    },
  };
}
