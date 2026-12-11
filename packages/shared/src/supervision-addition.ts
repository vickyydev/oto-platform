import type { Satang } from './money';
import { dropOffServiceFee, type DropOffPricing, type SupervisionRequirement } from './supervision';

/**
 * SCRUM-1204 — DROP-OFF OR NANNY ADDED TO A VISIT ALREADY INSIDE.
 *
 * A family on a paid ticket sale is in the park and the parent decides to
 * leave. The child keeps the band and the ticket they have; reception takes
 * the supervision form and the service fee on a separate charge sale linked to
 * the admission (the Add time pattern), and the child's stay is tied to the
 * band they already wear. These are the pure rules both ends read: what the
 * charge is, and how the stay's clock is set from the band's own time.
 */

/** The online refusals of the add, in the counter's words. */
export const SUPERVISION_ADDITION_REFUSALS = {
  notTicketSale: 'Drop-Off can be added only to a paid ticket sale that has not been wholly refunded.',
  noKidBand: 'This sale has no child wristband that can take a Drop-Off.',
  bandNotOnSale: 'That wristband is not one of this sale’s child wristbands.',
  bandInactive: 'That wristband is no longer active. Replace it first, then add the Drop-Off.',
  alreadySupervised: 'This child is already under a Drop-Off or Nanny stay.',
  timeEnded: 'This child’s play time has ended. Add time first, then add the Drop-Off.',
  noService: 'At this age the park needs no Drop-Off or Nanny for this child, so there is nothing to add.',
  offline: 'Adding a Drop-Off needs a connection. Try again when the till is back online.',
} as const;

/** The services the add can sell: a child who needs none is told so and stopped. */
export function additionServiceRefusal(service: SupervisionRequirement): string | null {
  return service === 'none' ? SUPERVISION_ADDITION_REFUSALS.noService : null;
}

/**
 * The default service duration is the admission length, or the park's full-day
 * hours for an open day pass. Staff can book a shorter nanny service.
 */
export function additionServiceHours(stayHours: number | null | undefined, fullDayHours: number): number {
  return stayHours && stayHours > 0 ? stayHours : fullDayHours;
}

export interface SupervisionAdditionCharge {
  service: SupervisionRequirement;
  hours: number;
  feeSatang: Satang;
  foodSatang: Satang;
  totalSatang: Satang;
}

/**
 * The charge: exactly the service fee the fresh flow charges for this child
 * and service (`dropOffServiceFee`: the flat drop-off fee, or the nanny rate
 * × the ticket's hours), plus any prepaid food chosen on the form, and no
 * second play ticket.
 */
export function supervisionAdditionCharge(input: {
  service: SupervisionRequirement;
  stayHours: number | null | undefined;
  nannyHours?: number;
  pricing: DropOffPricing;
  foodPaidSatang?: number | null;
}): SupervisionAdditionCharge {
  const hours = input.service === 'nanny' && input.nannyHours !== undefined
    ? input.nannyHours : additionServiceHours(input.stayHours, input.pricing.fullDayHours);
  const feeSatang = dropOffServiceFee(input.service, hours, input.pricing);
  const foodSatang = input.foodPaidSatang && input.foodPaidSatang > 0 ? Math.round(input.foodPaidSatang) : 0;
  return { service: input.service, hours, feeSatang, foodSatang, totalSatang: feeSatang + foodSatang };
}

export type AdditionClock =
  | { ok: true; startNow: true; bookedMinutes: number | null; endsAt: Date | null }
  | { ok: true; startNow: false; bookedMinutes: number | null; endsAt: null }
  | { ok: false; code: 'SUPERVISION_ADDITION_TIME_ENDED'; message: string };

/**
 * The stay's clock from the band's own time. A band that has passed the
 * entrance: the stay starts now and is booked until the band's current end
 * (first entrance + ticket hours + time already added); a band whose end has
 * come is refused until time is added. A band not yet through the entrance:
 * the stay waits for its first entrance scan and is booked for the ticket's
 * hours plus the time already added. A ticket with no length (Full Day) has
 * no booked end, as a fresh Full Day drop-off has none.
 */
export function additionStayClock(input: {
  entryAt: Date | null;
  stayHours: number | null | undefined;
  extraMinutes: number;
  now: Date;
}): AdditionClock {
  const hours = input.stayHours && input.stayHours > 0 ? input.stayHours : null;
  const extra = input.extraMinutes > 0 ? input.extraMinutes : 0;
  if (!input.entryAt) {
    return { ok: true, startNow: false, bookedMinutes: hours === null ? null : hours * 60 + extra, endsAt: null };
  }
  if (hours === null) return { ok: true, startNow: true, bookedMinutes: null, endsAt: null };
  const endsAt = new Date(input.entryAt.getTime() + hours * 3_600_000 + extra * 60_000);
  const left = Math.ceil((endsAt.getTime() - input.now.getTime()) / 60_000);
  if (left <= 0) {
    return { ok: false, code: 'SUPERVISION_ADDITION_TIME_ENDED', message: SUPERVISION_ADDITION_REFUSALS.timeEnded };
  }
  return { ok: true, startNow: true, bookedMinutes: left, endsAt };
}
