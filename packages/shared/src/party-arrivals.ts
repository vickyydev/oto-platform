import { z } from 'zod';
import { BandDiscardViewSchema } from './band-discard';
import { EventPrintJobViewSchema } from './event-checkin';

/**
 * SCRUM-1200 (wave 2, arrivals) — PARTY DAY: ONE WRISTBAND PER ARRIVING GUEST.
 *
 * As each guest arrives staff press "Issue Kids Band" or "Issue Adult Band" on
 * the party page; one press prints ONE band for ONE guest, with no name asked,
 * and raises the count shown as arrived against booked ("Kids 7 / 10").
 *
 * Each band is a party band like any other: an event check-in of the party
 * (`pos.band.event_checkin_id`), so the gate, the food counter and the party's
 * settlement all read it the way they read a named guest's band. ARRIVED is
 * every live band of the party's event check-ins, by kind: a named guest
 * checked in from the roster counts as arrived too.
 */

export const PARTY_ARRIVAL_KINDS = ['kid', 'adult'] as const;
export type PartyArrivalKind = (typeof PARTY_ARRIVAL_KINDS)[number];

export const PartyArrivalParamsSchema = z.object({ id: z.string().uuid() });
export const PartyArrivalsQuerySchema = z.object({ branchId: z.string().uuid() });

/** `POST /parties/:id/arrivals` — one band for one arriving guest. */
export const PartyArrivalBodySchema = z.object({
  branchId: z.string().uuid(),
  /** The till's station: its band printer prints the band. A device that is no station issues no band. */
  stationId: z.string().uuid().optional(),
  kind: z.enum(PARTY_ARRIVAL_KINDS),
  /** Minted by the till: the arrival's check-in id. The same id again answers what it made. */
  arrivalId: z.string().uuid(),
  actionId: z.string().min(1).max(200).optional(),
});
export type PartyArrivalBody = z.infer<typeof PartyArrivalBodySchema>;

/** The party's arrivals against what was booked and what the package includes. */
export const PartyArrivalsViewSchema = z.object({
  eventId: z.string().uuid(),
  kidsArrived: z.number().int().min(0),
  adultsArrived: z.number().int().min(0),
  /** The party's own counts, else what the package includes; null when neither is known. */
  kidsBooked: z.number().int().min(0).nullable(),
  adultsBooked: z.number().int().min(0).nullable(),
  /** What the package includes; null when the party has no package plan yet. */
  kidsIncluded: z.number().int().min(0).nullable(),
  adultsIncluded: z.number().int().min(0).nullable(),
});
export type PartyArrivalsView = z.infer<typeof PartyArrivalsViewSchema>;

/**
 * SCRUM-1200 — one band of the party, as the Arrivals block lists it (newest
 * first) with Discard beside it: an arrival's band or a named guest's.
 */
export const PartyArrivalBandSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(PARTY_ARRIVAL_KINDS),
  shortCode: z.string().nullable(),
  /** "Guest 7", "Adult guest 3", or the named guest the band was issued to. */
  guestName: z.string().nullable(),
  status: z.string(),
  createdAt: z.string(),
  /** Who discarded it, when and why; null when it was never discarded. */
  discarded: BandDiscardViewSchema.nullable(),
});
export type PartyArrivalBand = z.infer<typeof PartyArrivalBandSchema>;

export const PartyArrivalsAnswerSchema = z.object({
  arrivals: PartyArrivalsViewSchema,
  /** SCRUM-1200 — every band of the party's check-ins, newest first. */
  bands: z.array(PartyArrivalBandSchema).optional(),
});
export type PartyArrivalsAnswer = z.infer<typeof PartyArrivalsAnswerSchema>;

export const PartyArrivalAnswerSchema = z.object({
  arrivals: PartyArrivalsViewSchema,
  arrival: z.object({
    id: z.string().uuid(),
    kind: z.enum(PARTY_ARRIVAL_KINDS),
    /** "Guest 7", "Adult guest 3": the name the guest is on the party's roster by. */
    guestName: z.string(),
    /** The printed short code; null when no band could be issued (see `notes`). */
    bandShortCode: z.string().nullable(),
  }),
  /** The same arrival id was sent before; this is what that press made. */
  replayed: z.boolean(),
  printJobs: z.array(EventPrintJobViewSchema),
  /** What did not reach paper, in the till's words; empty when the band was queued. */
  notes: z.array(z.string()),
});
export type PartyArrivalAnswer = z.infer<typeof PartyArrivalAnswerSchema>;

/** The refusals an arrival press can meet, in the counter's words. */
export const PARTY_ARRIVAL_REFUSALS = {
  cancelled: { code: 'PARTY_ARRIVAL_CANCELLED', message: 'This party is cancelled, so no band can be issued for it' },
  completed: { code: 'PARTY_ARRIVAL_COMPLETED', message: 'This party is completed, so no band can be issued for it' },
  notToday: { code: 'PARTY_ARRIVAL_NOT_TODAY', message: 'This party is not on today, so no band can be issued for it' },
  idInUse: { code: 'PARTY_ARRIVAL_ID_IN_USE', message: 'That arrival id already belongs to another band' },
} as const;

/** The name an unnamed arriving guest is put on the party's roster by. */
export function partyArrivalGuestName(kind: PartyArrivalKind, number: number): string {
  return kind === 'kid' ? `Guest ${number}` : `Adult guest ${number}`;
}

/** What the Arrivals block shows: arrived against booked, and the guests beyond the package. */
export interface PartyArrivalsDisplay {
  kids: string;
  adults: string;
  extraKids: number;
  extraAdults: number;
  /** "+2 extra kids · +1 extra adult"; null when nobody is beyond the package. */
  extra: string | null;
}

const plural = (n: number, one: string, many: string) => `+${n} extra ${n === 1 ? one : many}`;

export function partyArrivalsDisplay(
  v: Pick<PartyArrivalsView, 'kidsArrived' | 'adultsArrived' | 'kidsBooked' | 'adultsBooked' | 'kidsIncluded' | 'adultsIncluded'>,
): PartyArrivalsDisplay {
  const of = (arrived: number, booked: number | null) => (booked === null ? `${arrived}` : `${arrived} / ${booked}`);
  // Beyond what the package includes; with no package known, beyond what was booked.
  const kidsCover = v.kidsIncluded ?? v.kidsBooked;
  const adultsCover = v.adultsIncluded ?? v.adultsBooked;
  const extraKids = kidsCover === null ? 0 : Math.max(0, v.kidsArrived - kidsCover);
  const extraAdults = adultsCover === null ? 0 : Math.max(0, v.adultsArrived - adultsCover);
  const parts = [
    ...(extraKids > 0 ? [plural(extraKids, 'kid', 'kids')] : []),
    ...(extraAdults > 0 ? [plural(extraAdults, 'adult', 'adults')] : []),
  ];
  return {
    kids: `Kids ${of(v.kidsArrived, v.kidsBooked)}`,
    adults: `Adults ${of(v.adultsArrived, v.adultsBooked)}`,
    extraKids,
    extraAdults,
    extra: parts.length > 0 ? parts.join(' · ') : null,
  };
}

/**
 * The counts a party is settled with once guests arrived on bands: the real
 * arrivals, never fewer than the package includes (the package price covers
 * them whether they came or not), and at least one child, as every settlement
 * has. Null when nobody arrived on a band: the counts staff confirm stand, as
 * before arrivals existed.
 */
export function partySettleCountsFromArrivals(
  arrived: { kids: number; adults: number },
  pkg: { kidsIncluded: number; adultsIncluded: number },
): { kids: number; adults: number } | null {
  if (arrived.kids + arrived.adults === 0) return null;
  return {
    kids: Math.max(1, arrived.kids, pkg.kidsIncluded),
    adults: Math.max(arrived.adults, pkg.adultsIncluded),
  };
}
