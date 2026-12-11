import { z } from 'zod';

/**
 * SCRUM-1200 — A SETTLED PARTY'S REFUND, AFTER ITS GUESTS ARRIVED.
 *
 * A guest banded after a party is settled goes on the party's tab at the
 * package's extra price. A refund of that settlement leaves the guest there,
 * and separately paid late guests keep their payment on the next settlement. A settled
 * party is not normally refunded once its guests are in: the refund window of
 * a settlement says so before anything can be confirmed, with the guests on
 * the tab and a "Discard wristband" beside each (the band discard, which stops
 * the band and takes its unpaid charge off). The refund itself stays possible
 * for whoever may refund today, with one tick that the warning was read. The
 * refund discards nothing.
 */

/** One guest on the party's tab, with the band they wear. */
export const PartyRefundGuestOnTabSchema = z.object({
  linkId: z.string().uuid(),
  guestName: z.string().nullable(),
  /** The guest's band; null when the tab line has no band of the party (a walk-up the board added without one). */
  bandId: z.string().uuid().nullable(),
  bandKind: z.enum(['kid', 'adult']).nullable(),
  bandShortCode: z.string().nullable(),
  bandStatus: z.string().nullable(),
  priceSatang: z.number().int(),
  /** Still owed on the tab: a discard takes it off. False once Take balance has collected it. */
  unpaid: z.boolean(),
  /** What discarding this particular band would do now, before another band's charge changes the balance. */
  discardChargeState: z.enum(['unpaid', 'paid', 'payment_waiting', 'unavailable']).optional(),
});
export type PartyRefundGuestOnTab = z.infer<typeof PartyRefundGuestOnTabSchema>;

/** What a settlement's refund window needs to know about the party's guests. */
export const PartyRefundNoticeSchema = z.object({
  eventId: z.string(),
  settlementId: z.string().uuid(),
  /** Wristbands issued to the party's guests as they arrived (its check-ins' bands; a replaced band once). */
  bandsIssued: z.number().int(),
  /** Of those, the ones still active: guests checked in on a band nobody stopped. */
  bandsActive: z.number().int(),
  /** The party's guests on its tab, oldest first. */
  onTab: z.array(PartyRefundGuestOnTabSchema),
});
export type PartyRefundNotice = z.infer<typeof PartyRefundNoticeSchema>;

/** `GET /sales/:id/party-arrivals` — null for a sale that is not a party's settlement. */
export const SalePartyArrivalsAnswerSchema = z.object({ party: PartyRefundNoticeSchema.nullable() });
export type SalePartyArrivalsAnswer = z.infer<typeof SalePartyArrivalsAnswerSchema>;

/** Whether the refund window warns: any guest wristband of the party issued. */
export function partyGuestsArrived(notice: Pick<PartyRefundNotice, 'bandsIssued'> | null | undefined): boolean {
  return !!notice && notice.bandsIssued > 0;
}

const baht = (satang: number) => `฿${(satang / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const guests = (n: number) => `${n} guest wristband${n === 1 ? '' : 's'}`;

/** The warning's sentences, in the counter's words. */
export function partyRefundWarning(notice: PartyRefundNotice): { title: string; lines: string[] } {
  const unpaid = notice.onTab.filter((g) => g.unpaid);
  return {
    title: "This party's guests have already arrived",
    lines: [
      `${guests(notice.bandsIssued)} issued, ${notice.bandsActive} still active.`,
      'A settled party is not normally refunded after its guests have arrived. The refund does not stop their wristbands.',
      ...(notice.onTab.length > 0
        ? [
            `${notice.onTab.length} guest${notice.onTab.length === 1 ? ' is' : 's are'} on the party's tab${
              unpaid.length > 0 ? ` (${baht(unpaid.reduce((n, g) => n + g.priceSatang, 0))} unpaid)` : ''
            }. Guests paid separately keep their payment after a refund. An unpaid guest on the tab can block a new settlement.`,
          ]
        : []),
    ],
  };
}

/** What a guest's row on the tab says beside its name. */
export function partyTabGuestLine(g: PartyRefundGuestOnTab): string {
  const band = g.bandKind ? `${g.bandKind === 'kid' ? 'Kids band' : 'Adult band'} ${g.bandShortCode ?? '(no code)'}` : 'No band';
  const state = g.bandStatus && g.bandStatus !== 'active' ? ' (stopped)' : '';
  const labels = { unpaid: 'unpaid', paid: 'already paid', payment_waiting: 'payment waiting', unavailable: 'payment status unavailable' };
  const label = g.discardChargeState ? labels[g.discardChargeState] : g.unpaid ? 'unpaid' : 'already paid';
  return `${band}${state} · ${baht(g.priceSatang)} ${label}`;
}

/** The tick the refund window asks for, when the guests have arrived. */
export const PARTY_REFUND_ACK_LABEL = 'I have read this warning. Refund the settlement anyway.';

/** The platform's refusal of a settlement refund sent without that tick. */
export const PARTY_GUESTS_ARRIVED_REFUSAL = {
  code: 'PARTY_GUESTS_ARRIVED',
  message:
    "This party's guests have already arrived on wristbands. Refund it at a counter till: its refund window lists the guests on the party's tab and asks you to tick that you have read the warning.",
} as const;

/** What a counter till says when that refusal comes back: its own window now shows the warning and the tick. */
export const PARTY_GUESTS_ARRIVED_AT_COUNTER =
  "This party's guests have already arrived on wristbands. Read the warning above, tick it, then confirm the refund again.";

/** The party page's line once a refund left guests on the tab: why Settle party is refused. */
export function partySettleBlockedByTabNote(count: number, satang: number): string {
  return `Settle party is refused: ${count} guest${count === 1 ? ' is' : 's are'} still on this party's tab (${baht(
    satang,
  )}), banded after the settlement that was refunded. Discard ${count === 1 ? 'that wristband' : 'those wristbands'} below to take the unpaid charge off, then settle.`;
}
