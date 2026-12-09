import { z } from 'zod';
import { PartyGuestOrderViewSchema } from './events';

/**
 * SCRUM-1200 (wave 2) — GUESTS' ORDERS DURING A PARTY, BY THE HOST'S CHOICE.
 *
 * At booking the host answers "Who pays for what guests order during the
 * party?" (stored on the party as `guestOrdersPaidBy`):
 *
 *   - `host_pays` — a guest's order goes on the party bill (`POST
 *     /parties/:id/charges`, the path the party page uses), recording which
 *     wristband ordered. Nothing is paid at the counter;
 *   - `guests_pay` — the guest pays their own order as a normal food sale, with
 *     its own receipt; it is recorded under the party (`POST
 *     /parties/:id/guest-orders`) and never added to the host's bill.
 *
 * A party with no stored answer works as parties always have: the host pays.
 * Staff may switch one order the other way before it is placed.
 */

export const PARTY_ORDER_PAYERS = ['host', 'guest'] as const;
export type PartyOrderPayer = (typeof PARTY_ORDER_PAYERS)[number];

/** Who pays for a guest's order by default, from the host's answer at booking. No answer: the host. */
export function partyOrderPayerOf(guestOrdersPaidBy: string | null | undefined): PartyOrderPayer {
  return guestOrdersPaidBy === 'guests_pay' ? 'guest' : 'host';
}

/** The banner's words for who pays. */
export const PARTY_ORDER_PAYER_WORDS: Record<PartyOrderPayer, string> = {
  host: "The host pays for guests' orders",
  guest: 'Each guest pays their own order',
};

/** `GET /parties/band` — a scanned wristband, resolved to its party. */
export const PartyBandQuerySchema = z.object({
  branchId: z.string().uuid(),
  /** The band's full code or its printed short code. */
  band: z.string().trim().min(1).max(128),
});
export type PartyBandQuery = z.infer<typeof PartyBandQuerySchema>;

/** Why a party band cannot take an order on its party. */
export const PARTY_BAND_REFUSALS = {
  BAND_NOT_ACTIVE: 'This wristband is no longer active. Ask the guest for their current wristband.',
  PARTY_CANCELLED: 'This party was cancelled. Orders cannot be linked to it.',
  PARTY_COMPLETED: 'This party is completed. Orders cannot be linked to it any more.',
  // SCRUM-1200 — a party's band orders on its party only on the party's own day.
  PARTY_NOT_TODAY: "This wristband is from a party on another day, so its orders cannot go on that party's bill.",
} as const;
export type PartyBandRefusalCode = keyof typeof PARTY_BAND_REFUSALS;

export const PartyBandAnswerSchema = z.discriminatedUnion('status', [
  /** Not a band of a party at this branch: the order is an ordinary one. */
  z.object({ status: z.literal('not_party') }),
  z.object({
    status: z.literal('refused'),
    code: z.enum(['BAND_NOT_ACTIVE', 'PARTY_CANCELLED', 'PARTY_COMPLETED', 'PARTY_NOT_TODAY']),
    message: z.string(),
    eventId: z.string().nullable(),
  }),
  z.object({
    status: z.literal('party'),
    band: z.object({
      id: z.string(),
      kind: z.enum(['kid', 'adult']),
      /** The wearer's name and the band's short code, as the party page shows it. */
      label: z.string(),
    }),
    party: z.object({
      eventId: z.string(),
      title: z.string(),
      bookingNumber: z.string().nullable(),
      date: z.string(),
      startTime: z.string().nullable(),
      endTime: z.string().nullable(),
      guestOrdersPaidBy: z.enum(['guests_pay', 'host_pays']).nullable(),
      /** The default payer, from the host's answer (none: the host). */
      payer: z.enum(PARTY_ORDER_PAYERS),
    }),
  }),
]);
export type PartyBandAnswer = z.infer<typeof PartyBandAnswerSchema>;

/** `POST /parties/:id/guest-orders` — record a guest's own paid food sale under the party. */
export const PartyGuestOrderBodySchema = z.object({
  branchId: z.string().uuid(),
  /** The link's id, minted by the till: the same id again is the same link. */
  linkId: z.string().uuid(),
  saleId: z.string().uuid(),
  bandId: z.string().uuid(),
  stationId: z.string().uuid().optional(),
  actionId: z.string().min(1).max(200).optional(),
});
export type PartyGuestOrderBody = z.infer<typeof PartyGuestOrderBodySchema>;

export const PartyGuestOrderAnswerSchema = z.object({
  replayed: z.boolean(),
  guestOrder: PartyGuestOrderViewSchema,
});
export type PartyGuestOrderAnswer = z.infer<typeof PartyGuestOrderAnswerSchema>;
