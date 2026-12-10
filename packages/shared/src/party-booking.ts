import { z } from 'zod';
import { CustomPartyBuildSchema } from './custom-party';

/**
 * SCRUM-1200 — A BIRTHDAY PARTY BOOKED AT THE POS (plan
 * docs/progress/plans/birthday-pos-booking, CONTRACT.md §3 and §6).
 *
 * Reception or restaurant staff book a party at the till: the date and start
 * time, one of the OTO App's birthday packages at that date's price, the
 * host's details, one phone number (required before saving) and the host's
 * answer to one required question: "Who pays for what guests order during the
 * party?". The party is the OTO App's record (made through its
 * directory API, with its booking number); the deposit is then taken at the
 * counter through the party deposit the till already has.
 *
 * Money is satang. The api's routes and the till's booking flow share these
 * shapes, words and the derived label below.
 */

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** `HH:mm`, 00:00 to 23:59. */
const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** The host's answer, stored on the party (`core_events.guest_orders_paid_by`). */
export const PARTY_DEPOSIT_RULES = ['guests_pay', 'host_pays'] as const;
export type PartyDepositRule = (typeof PARTY_DEPOSIT_RULES)[number];

/** The one required question at booking, as the till and the BEO say it. */
export const PARTY_DEPOSIT_RULE_QUESTION = 'Who pays for what guests order during the party?';

/** The two answers, in the words staff read to the host. There is no third. */
export const PARTY_DEPOSIT_RULE_WORDS: Record<PartyDepositRule, string> = {
  guests_pay: 'Each guest pays their own order',
  host_pays: 'The host (on the party bill)',
};

// --- The derived label (CONTRACT §6) -----------------------------------------

export type PartyBookingLabel = 'pending_deposit' | 'confirmed';

export const PARTY_BOOKING_LABEL_WORDS: Record<PartyBookingLabel, string> = {
  pending_deposit: 'Pending deposit',
  confirmed: 'Confirmed',
};

/** Stored status values that end the label: the party is past booking. */
const UNLABELLED_STATUSES = new Set(['cancelled', 'completed', 'in_progress']);

/**
 * The booking's label, DERIVED, never stored: a birthday party whose stored
 * status is not cancelled, completed or in progress reads "Pending deposit"
 * with nothing paid and "Confirmed" with any deposit paid. Any other event has
 * no label. `depositSatang` is the party's one deposit as the api serves it
 * (the OTO App's, with deposits taken at the POS laid over).
 */
export function partyBookingLabelOf(input: {
  appEventType: string | null | undefined;
  appStatus: string | null | undefined;
  depositSatang: number | null | undefined;
}): PartyBookingLabel | null {
  if ((input.appEventType ?? '').trim().toLowerCase() !== 'birthday') return null;
  const status = (input.appStatus ?? '').trim().toLowerCase();
  if (UNLABELLED_STATUSES.has(status)) return null;
  return (input.depositSatang ?? 0) > 0 ? 'confirmed' : 'pending_deposit';
}

// --- The api's routes (CONTRACT §3.3) ----------------------------------------

/** `GET /parties/booking/packages?branchId=&date=`. */
export const PartyBookingPackagesQuerySchema = z.object({
  branchId: z.string().uuid(),
  date: IsoDate,
});
export type PartyBookingPackagesQuery = z.infer<typeof PartyBookingPackagesQuerySchema>;

/** One of the OTO App's birthday packages, priced for the date asked about. */
export const PartyBookingPackageSchema = z.object({
  templateId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  includedSummary: z.string().nullable(),
  kidsIncluded: z.number().int().nullable(),
  adultsIncluded: z.number().int().nullable(),
  hours: z.number().nullable(),
  /** The package's price on that date's rate (weekday or weekend). */
  priceSatang: z.number().int(),
  /** Per child beyond the included ones, on that date's rate; null when the package has none. */
  extraChildSatang: z.number().int().nullable(),
  /** Per adult beyond the included ones, on that date's rate; null when the package has none. */
  extraAdultSatang: z.number().int().nullable(),
  /** SCRUM-1200 (Custom Party, CUSTOM_PARTY_CONTRACT §7.1): `custom` for the package whose lines are built per party. */
  pricingMode: z.enum(['fixed', 'custom']).optional(),
  /** The package's add-on lines (decoration, reservations) a Custom Party can add, satang. */
  addOns: z
    .array(
      z.object({
        templateLineId: z.string(),
        label: z.string(),
        category: z.string().nullable(),
        unitSatang: z.number().int(),
        priceIsFrom: z.boolean(),
      }),
    )
    .optional(),
});
export type PartyBookingPackage = z.infer<typeof PartyBookingPackageSchema>;

/** A package is the Custom Party only by its pricing mode, never by its name. Absent reads as fixed. */
export const isCustomPartyPackage = (p: Pick<PartyBookingPackage, 'pricingMode'> | null | undefined): boolean =>
  p?.pricingMode === 'custom';

export const PartyBookingPackagesAnswerSchema = z.object({
  date: IsoDate,
  rateMode: z.enum(['weekday', 'weekend']),
  packages: z.array(PartyBookingPackageSchema),
});
export type PartyBookingPackagesAnswer = z.infer<typeof PartyBookingPackagesAnswerSchema>;

/** `POST /parties/bookings` — one press of Save. The id is the till's: a retry is a replay. */
export const PartyBookingBodySchema = z
  .object({
    id: z.string().uuid(),
    branchId: z.string().uuid(),
    eventDate: IsoDate,
    startTime: ClockTime,
    packageTemplateId: z.string().uuid(),
    /** As typed at the till; the api normalises it (E.164, default region TH) and refuses one it cannot read. */
    contactPhone: z.string().trim().min(1).max(40),
    hostName: z.string().trim().max(200).optional(),
    childName: z.string().trim().max(200).optional(),
    /**
     * The guest counts. SCRUM-1218: a Custom Party with its admission pair counts the pair's
     * quantities instead; one with no admission lines keeps these, as a fixed package does.
     */
    kids: z.number().int().min(0).max(100_000).optional(),
    adults: z.number().int().min(0).max(100_000).optional(),
    note: z.string().trim().max(2000).optional(),
    guestOrdersPaidBy: z.enum(PARTY_DEPOSIT_RULES),
    /** A manager's approval of a fourth party at the same time (CONTRACT §4). */
    approvalRequestId: z.string().uuid().optional(),
    /** SCRUM-1200 — a Custom Party's guest rate and lines (CUSTOM_PARTY_CONTRACT §7.2); only with the Custom Party package. */
    custom: CustomPartyBuildSchema.optional(),
    /** SCRUM-1200 — the till the party is booked at: its kitchen and bar slips print through that till first. */
    stationId: z.string().uuid().optional(),
  })
  .strict();
export type PartyBookingBody = z.infer<typeof PartyBookingBodySchema>;

export const PartyBookingAnswerSchema = z.object({
  eventId: z.string(),
  /** `B-1001`: the OTO App's booking number. */
  bookingNumber: z.string().nullable(),
  /** The other parties overlapping this one when it was made. */
  overlapCount: z.number().int(),
  replayed: z.boolean(),
  /** SCRUM-1200 — a Custom Party's lines' total, as the api priced them; absent for a fixed package. */
  totalSatang: z.number().int().optional(),
});
export type PartyBookingAnswer = z.infer<typeof PartyBookingAnswerSchema>;

/** The parties a fourth at the same time would overlap, as a refusal's `details` carries them. */
export const PartySlotOverlapSchema = z.object({
  overlapCount: z.number().int(),
  overlapping: z.array(
    z.object({
      id: z.string(),
      title: z.string().nullable().optional(),
      startTime: z.string().nullable().optional(),
      endTime: z.string().nullable().optional(),
      status: z.string().nullable().optional(),
    }),
  ),
});
export type PartySlotOverlap = z.infer<typeof PartySlotOverlapSchema>;

/** How many parties may overlap before a manager must approve the next one. */
export const PARTY_SLOT_LIMIT = 3;

/** The api's refusals of a booking, in plain words. */
export const PARTY_BOOKING_REFUSALS = {
  phone: {
    code: 'PARTY_BOOKING_PHONE',
    message: 'Type one phone number for the host, for example 081 234 5678 or +44 7700 900123.',
  },
  slotNeedsApproval: {
    code: 'PARTY_SLOT_NEEDS_APPROVAL',
    message: 'Three parties are already booked at this time. A manager must approve a fourth.',
  },
  packageNotFound: {
    code: 'PARTY_PACKAGE_NOT_FOUND',
    message: 'That package is no longer offered at this branch. Choose another.',
  },
  branchNotMapped: {
    code: 'PARTY_BRANCH_NOT_MAPPED',
    message: 'This branch is not linked to a branch in the OTO App, so a party cannot be booked here yet.',
  },
  idInUse: {
    code: 'PARTY_BOOKING_ID_IN_USE',
    message: 'This booking was already saved with other details. Start a new booking.',
  },
  unavailable: {
    code: 'PARTY_BOOKING_UNAVAILABLE',
    message: 'The OTO App did not answer, so the party was not booked. Press Save again.',
  },
} as const;
