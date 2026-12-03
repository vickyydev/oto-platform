/**
 * THE DEPOSIT TYPED BY HAND IS A MANAGER'S (SCRUM-1034).
 *
 * The owner kept the BEO's hand-typed deposit for a deposit taken in cash,
 * for managers only. "Manager" is the app's own check for it: the roles
 * `requireManager` lets through (server/auth-middleware.ts), the same list the
 * BEO editor already reads for the Billing section's money (`canManageBilling`).
 * The screen shows the deposit read-only to anyone else, and the BEO's Save
 * refuses a deposit changed by anyone else (server/lib/depositSaveGuard.ts,
 * `depositChangeRefused`). No deposit rule and no amount changes here.
 *
 * SCRUM-1100 (story H, H5; BUILD_PLAN.md R4, 2.6, 4.8; decisions D31, D32 A):
 * the typed deposit was kept as ONE action until the POS took a party's deposit.
 * It does now (H1: "Take a deposit", cash or bank transfer, into the cash drawer
 * and End of Day), so no screen of this app types a party's deposit any more:
 * a deposit is paid by link or taken at the POS, and the BEO only shows it. A
 * deposit typed before this stays the party's one deposit, read and counted as
 * it was ("recorded in the BEO"), never lost or zeroed: a Save that names
 * another figure keeps the stored one and says why (`pos`, depositSaveGuard.ts).
 * The Edit Event dialog shows a party's Total Value and deposit read-only (the
 * POS's base price and its deposit), and its Save keeps them as stored.
 *
 * SCRUM-1137: only at a park where the POS takes deposits (the per-park setting,
 * shared/beoPosDeposits.ts, `partyMoneyClosed` below). At a park where it does
 * not yet (every park's default) a manager types the deposit as above
 * (SCRUM-1034), as before SCRUM-1100 part 2.
 */
export const BEO_DEPOSIT_ROLES = ["global_admin", "operator_admin", "admin", "manager"] as const;

/** Whether this role may type or change the BEO's deposit by hand. */
export function mayChangeBeoDeposit(role: string | null | undefined): boolean {
  return typeof role === "string" && (BEO_DEPOSIT_ROLES as readonly string[]).includes(role);
}

/** What the screen says beside the read-only deposit, and the Save's refusal. */
export const BEO_DEPOSIT_MANAGERS_ONLY = "Only a manager can type or change the deposit.";

/**
 * SCRUM-1100 (H5): the events whose money is the POS's — the BEO's parties, birthdays and
 * private events. Their deposit is paid by link or taken at the POS, their base price is the
 * POS's; no screen of this app types either. Other events (a camp, a workshop, a school group)
 * keep their Prepayment and Total Value on the Events page as before.
 */
export const POS_MONEY_EVENT_TYPES = ["birthday", "private_event"] as const;

/** Whether an event's deposit and base price are the POS's (H5): never typed in this app. */
export function partyMoneyIsThePos(eventType: string | null | undefined): boolean {
  return typeof eventType === "string" && (POS_MONEY_EVENT_TYPES as readonly string[]).includes(eventType);
}

/**
 * SCRUM-1137: whether nothing of this app types this event's money NOW: a birthday or a private
 * event (`partyMoneyIsThePos`) at a park whose "The POS takes deposits here" is on
 * (shared/beoPosDeposits.ts). Off (every park's default), its deposit, Total Value and payment
 * method are typed by a manager as before SCRUM-1100 part 2. Every screen and door asks this with
 * the setting of the party's own park; another event is never closed.
 */
export function partyMoneyClosed(eventType: string | null | undefined, posTakesDeposits: boolean): boolean {
  return posTakesDeposits === true && partyMoneyIsThePos(eventType);
}

/**
 * The POS party page's button that takes a deposit (H1, apps/pos PartyDetail.tsx), as every
 * sentence here names it. The boards' "as a party payment" named no button of the POS: its party
 * page has "Take a deposit" and "Take balance", and Take balance settles the party. So the words
 * name the button (review of H5): a deposit a family already paid in cash or by transfer, with
 * no box to type it in here any more, is taken with it.
 */
export const POS_TAKE_A_DEPOSIT = "“Take a deposit”";

/** The heading where the typed deposit was (boards C-Money, C-Overview). */
export const BEO_DEPOSIT_AT_THE_POS_HEADING = "Deposit in cash or by bank transfer";
/** The board's words under it (boards C-Money, C-Overview, D32 A), naming the POS's button. */
export const BEO_DEPOSIT_AT_THE_POS =
  `Take it at the POS with ${POS_TAKE_A_DEPOSIT} on the party's page. It goes into the cash drawer and End of Day, and shows here once it is taken.`;
/** The short form, where there is less room (boards C-Phone, C-Tablet, the older BEO form). */
export const BEO_DEPOSIT_AT_THE_POS_SHORT = `Cash or bank deposit? Take it at the POS with ${POS_TAKE_A_DEPOSIT}. It shows here after.`;

/** The Edit Event dialog's words beside a party's read-only money (DESIGN.md section 3, D31, D32). */
export const EVENT_MONEY_FROM_THE_POS =
  `A party's price and deposit are the POS's. The deposit is paid by payment link or taken at the POS with ${POS_TAKE_A_DEPOSIT} on the party's page; the POS prices the party from its package.`;

/** The Events page's mark on a figure the POS could not give, so the app's own figure stands in (R5, D31). */
export const APP_ESTIMATE = "app estimate";
