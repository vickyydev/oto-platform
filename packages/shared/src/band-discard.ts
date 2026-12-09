import { z } from 'zod';

/**
 * SCRUM-1200 — DISCARD A BAND ISSUED BY MISTAKE.
 *
 * One band, stopped on purpose by a member of staff: the band takes the
 * `revoked` state the gate already refuses (the box's deny list names it), and
 * a `revoked` band event records who discarded it, when, and why. Nothing is
 * refunded. A band already stopped (revoked or replaced) is refused, and so is
 * a band that carries a child's drop-off or nanny stay still open: that band is
 * how the child is handed back, so the stay is ended the proper way first.
 *
 * A discard is told apart from a full refund's revoke by its event's detail
 * (`discarded: true`), never by a new band state, so no gate release is needed.
 */

export const BandDiscardParamsSchema = z.object({ id: z.string().uuid() });

/** `POST /bands/:id/discard`. */
export const BandDiscardBodySchema = z.object({
  /** Why, in staff's words. Optional. */
  reason: z.string().trim().max(200).optional(),
  actionId: z.string().min(1).max(200).optional(),
});
export type BandDiscardBody = z.infer<typeof BandDiscardBodySchema>;

/** Who discarded a band, when, and why: what History and a scan show. */
export const BandDiscardViewSchema = z.object({
  at: z.string(),
  byName: z.string().nullable(),
  reason: z.string().nullable(),
});
export type BandDiscardView = z.infer<typeof BandDiscardViewSchema>;

export const BandDiscardAnswerSchema = z.object({
  band: z.object({
    id: z.string().uuid(),
    kind: z.enum(['kid', 'adult']),
    status: z.string(),
    shortCode: z.string().nullable(),
  }),
  discarded: BandDiscardViewSchema,
  /**
   * SCRUM-1200 — a party guest banded after the party was settled is on the
   * party's tab: its charge is taken off with the band while the tab's unpaid
   * balance still holds it; once Take balance has collected it, it stays, and
   * `note` says a manager must refund it. Absent for any other band.
   */
  tabCharge: z
    .object({
      priceSatang: z.number().int(),
      takenOff: z.boolean(),
      note: z.string(),
    })
    .optional(),
});
export type BandDiscardAnswer = z.infer<typeof BandDiscardAnswerSchema>;

/**
 * SCRUM-1200 — what a discard says about the band's charge on the party's tab, in the counter's words.
 * `paymentWaiting`: the charge stays because a payment on the party is still waiting for its answer.
 */
export function bandDiscardTabNote(priceSatang: number, takenOff: boolean, o: { paymentWaiting?: boolean } = {}): string {
  const baht = `฿${(priceSatang / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  if (takenOff) return `This band's ${baht} on the party's tab was taken off with it.`;
  if (o.paymentWaiting) {
    return `This band's ${baht} stays on the party's tab: a payment on the party is still waiting for its answer. Check the bill once that payment is finished.`;
  }
  return `This band's ${baht} on the party's tab was already taken with Take balance, so it stays on the bill. A manager must refund it.`;
}

/** The refusals a discard can meet, in the counter's words. */
export const BAND_DISCARD_REFUSALS = {
  notActive: {
    code: 'BAND_NOT_ACTIVE',
    message: 'This band is already discarded or no longer valid, so there is nothing to discard',
  },
  activeStay: {
    code: 'BAND_HAS_ACTIVE_STAY',
    message:
      'This band belongs to a child in a drop-off or nanny stay. Check the child out first: this band is how the child is handed back',
  },
} as const;

/** What a confirmation window names a band by: "kids band T1-7KMQ4X". */
export function bandDiscardTitle(band: { kind: 'kid' | 'adult'; shortCode: string | null }): string {
  return `${band.kind === 'kid' ? 'Kids band' : 'Adult band'} ${band.shortCode ?? '(no code)'}`;
}

/** "Discarded by Som at 14:05 · printed twice"; the time already formatted by the screen. */
export function bandDiscardLine(view: { byName: string | null; reason: string | null }, at: string): string {
  return `Discarded by ${view.byName ?? 'a member of staff'} at ${at}${view.reason ? ` · ${view.reason}` : ''}`;
}

/** Whether a band can still be discarded: an active band only. */
export function mayDiscardBand(band: { status: string }): boolean {
  return band.status === 'active';
}

/** The words every discard window carries: a discard never returns money. */
export const BAND_DISCARD_NO_REFUND = 'This does not refund the ticket.';
