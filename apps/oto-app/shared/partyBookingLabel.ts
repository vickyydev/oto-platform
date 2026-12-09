/**
 * SCRUM-1200 (birthday booking at the POS, wave 1): the label a birthday party
 * reads with, DERIVED from the deposit paid. Nothing stored changes: the
 * party's own status stays what it is (the Events board's columns still read
 * it) and this label is worked out wherever the party is shown.
 *
 *   - a birthday whose stored status is not cancelled, completed or in
 *     progress reads "Confirmed" once any deposit is paid, else
 *     "Pending deposit" (amber);
 *   - every other event, and a birthday in one of those three states, has no
 *     label (null).
 *
 * The deposit is the party's ONE deposit (`currentDeposit` in
 * server/lib/partyDeposit.ts, the order otoapp_v.events reads it in), whole
 * baht. The POS has the same rule over the same figure in satang
 * (`partyBookingLabelOf` in packages/shared/src/party-booking.ts).
 */

export type PartyBookingLabel = "pending_deposit" | "confirmed";

/** The stored status values a booking's label does not apply to: the party is off, over or under way. */
export const PARTY_BOOKING_LABEL_SKIPPED_STATUSES: ReadonlySet<string> = new Set(["cancelled", "completed", "in_progress"]);

export function partyBookingLabelOf(input: {
  eventType: string | null | undefined;
  status: string | null | undefined;
  depositThb: number | null | undefined;
}): PartyBookingLabel | null {
  if (input.eventType !== "birthday") return null;
  const status = (input.status ?? "").trim().toLowerCase();
  if (PARTY_BOOKING_LABEL_SKIPPED_STATUSES.has(status)) return null;
  const deposit = typeof input.depositThb === "number" && Number.isFinite(input.depositThb) ? input.depositThb : 0;
  return deposit > 0 ? "confirmed" : "pending_deposit";
}

/** What staff read: "Pending deposit" or "Confirmed". */
export const PARTY_BOOKING_LABEL_WORDS: Record<PartyBookingLabel, string> = {
  pending_deposit: "Pending deposit",
  confirmed: "Confirmed",
};

/** The host's answer to "Who pays for what guests order during the party?". */
export const GUEST_ORDERS_PAID_BY_VALUES = ["guests_pay", "host_pays"] as const;
export type GuestOrdersPaidBy = (typeof GUEST_ORDERS_PAID_BY_VALUES)[number];

export const GUEST_ORDERS_PAID_BY_QUESTION = "Who pays for what guests order during the party?";

/** The answer as the POS offered it. */
export const GUEST_ORDERS_PAID_BY_WORDS: Record<GuestOrdersPaidBy, string> = {
  guests_pay: "Each guest pays their own order",
  host_pays: "The host (on the party bill)",
};

/** The line the BEO and its print show: "Who pays for what guests order during the party? The host (on the party bill)". Null when not asked. */
export function guestOrdersPaidByLineOf(value: string | null | undefined): string | null {
  if (value === "host_pays") return `${GUEST_ORDERS_PAID_BY_QUESTION} ${GUEST_ORDERS_PAID_BY_WORDS.host_pays}`;
  if (value === "guests_pay") return `${GUEST_ORDERS_PAID_BY_QUESTION} ${GUEST_ORDERS_PAID_BY_WORDS.guests_pay}`;
  return null;
}
