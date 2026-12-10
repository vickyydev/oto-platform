import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { branch, station, type Db } from '@oto/db';
import {
  CUSTOM_PARTY_REFUSALS,
  PARTY_BOOKING_REFUSALS,
  normalizePhone,
  type PartyBookingAnswer,
  type PartyBookingBody,
  type PartyBookingPackage,
  type PartyBookingPackagesAnswer,
  type RateMode,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { priceCustomBuild, programmesReaderOf, type PricedCustomBuild } from './custom-party';
import { staffNameOf } from './event-writes';
import {
  DIRECTORY_NOT_CONFIGURED,
  type DirectoryBirthdayPackage,
  type DirectoryOutcome,
  type OtoAppDirectory,
} from './otoapp-directory';
import { rateModeOf } from './party-settlement';
import { withTx, type Exec, type OpContext } from './tx';

/**
 * SCRUM-1200 — A BIRTHDAY PARTY BOOKED AT THE POS (plan
 * docs/progress/plans/birthday-pos-booking, CONTRACT.md §3.3).
 *
 * The party is the OTO App's record: the api makes it through the app's
 * directory API (`createPartyBooking`) and stores nothing of its own but the
 * audit row. The till's id names the party, so the same Save again is a replay
 * in the app, never a second party. The app counts the parties overlapping the
 * new one and refuses a fourth without a manager's approval; that refusal
 * reaches the till with the overlap it carries (`details`).
 *
 * The packages are the app's birthday packages, priced for the date asked
 * about by the one rule the party settlement already uses (`rateModeOf`:
 * Saturday, Sunday or a branch holiday is the weekend rate).
 *
 * The deposit is not taken here: once the party is made, the till takes it
 * through the counter deposit (`POST /parties/:id/deposits`).
 */

export const PARTY_BOOKING_ACTION = 'party.booking.create';

export interface PartyBookingDeps {
  db: Db;
  directory?: OtoAppDirectory | null;
  log?: FastifyBaseLogger;
}

export interface PartyBookingActor {
  accountId: string;
  operatorId: string;
  requestId?: string;
  /** SCRUM-1200 — the session's station, when it has one. */
  stationId?: string | null;
}

const notConfigured = <T>(): DirectoryOutcome<T> => ({
  ok: false,
  status: null,
  code: DIRECTORY_NOT_CONFIGURED,
  message: 'This deployment has no OTO App directory configured',
  retryable: true,
});

/** The branch, inside the caller's operator and not archived, or 404. */
async function branchOf(db: Exec, operatorId: string, branchId: string): Promise<{ id: string }> {
  const [row] = await db
    .select({ id: branch.id })
    .from(branch)
    .where(and(eq(branch.id, branchId), eq(branch.operatorId, operatorId), isNull(branch.archivedAt)))
    .limit(1);
  if (!row) throw errors.notFound('Branch not found');
  return row;
}

/** The app's refusal, in the api's own codes and the till's words. */
function refusalOf(outcome: Extract<DirectoryOutcome<unknown>, { ok: false }>): AppError {
  switch (outcome.code) {
    case 'OTOAPP_PARTY_SLOT_NEEDS_APPROVAL':
      return errors.conflict(
        PARTY_BOOKING_REFUSALS.slotNeedsApproval.code,
        PARTY_BOOKING_REFUSALS.slotNeedsApproval.message,
        outcome.details,
      );
    case 'OTOAPP_PHONE_REQUIRED':
      return new AppError(422, PARTY_BOOKING_REFUSALS.phone.code, PARTY_BOOKING_REFUSALS.phone.message);
    case 'OTOAPP_PACKAGE_NOT_FOUND':
      return new AppError(404, PARTY_BOOKING_REFUSALS.packageNotFound.code, PARTY_BOOKING_REFUSALS.packageNotFound.message);
    case 'OTOAPP_BRANCH_NOT_MAPPED':
      return errors.conflict(PARTY_BOOKING_REFUSALS.branchNotMapped.code, PARTY_BOOKING_REFUSALS.branchNotMapped.message);
    case 'OTOAPP_ID_IN_USE':
      return errors.conflict(PARTY_BOOKING_REFUSALS.idInUse.code, PARTY_BOOKING_REFUSALS.idInUse.message);
    // SCRUM-1200 — the Custom Party (CUSTOM_PARTY_CONTRACT §7.2).
    case 'OTOAPP_CUSTOM_BUILD_REQUIRED':
      return new AppError(422, CUSTOM_PARTY_REFUSALS.buildRequired.code, CUSTOM_PARTY_REFUSALS.buildRequired.message);
    case 'OTOAPP_CUSTOM_NOT_CUSTOM_PACKAGE':
      return new AppError(422, CUSTOM_PARTY_REFUSALS.notCustom.code, CUSTOM_PARTY_REFUSALS.notCustom.message);
  }
  if (outcome.retryable || outcome.code === DIRECTORY_NOT_CONFIGURED) {
    return new AppError(503, PARTY_BOOKING_REFUSALS.unavailable.code, PARTY_BOOKING_REFUSALS.unavailable.message);
  }
  return new AppError(502, 'PARTY_BOOKING_REFUSED', `The OTO App did not take the booking: ${outcome.message}`, {
    code: outcome.code,
  });
}

/** One package at the date's rate. A weekend price the app has not set falls back to its weekday price. */
export function packageAtRate(p: DirectoryBirthdayPackage, rateMode: RateMode): PartyBookingPackage {
  const weekend = rateMode === 'weekend';
  return {
    templateId: p.templateId,
    name: p.name,
    description: p.description ?? null,
    includedSummary: p.includedSummary ?? null,
    kidsIncluded: p.kidsIncluded ?? null,
    adultsIncluded: p.adultsIncluded ?? null,
    hours: p.hours ?? null,
    priceSatang: weekend ? (p.priceWeekendSatang ?? p.priceWeekdaySatang) : p.priceWeekdaySatang,
    extraChildSatang: weekend
      ? (p.extraChildWeekendSatang ?? p.extraChildWeekdaySatang ?? null)
      : (p.extraChildWeekdaySatang ?? null),
    extraAdultSatang: weekend
      ? (p.extraAdultWeekendSatang ?? p.extraAdultWeekdaySatang ?? null)
      : (p.extraAdultWeekdaySatang ?? null),
    // SCRUM-1200 — the Custom Party (CUSTOM_PARTY_CONTRACT §7.1): an app without them reads as a fixed package.
    pricingMode: p.pricingMode === 'custom' ? 'custom' : 'fixed',
    addOns: (p.addOns ?? []).map((a) => ({ ...a })),
  };
}

/** The branch's birthday packages as the app lists them, or the app's refusal. */
export async function directoryPackagesOf(deps: PartyBookingDeps, coreBranchId: string): Promise<DirectoryBirthdayPackage[]> {
  const outcome = deps.directory?.listBirthdayPackages
    ? await deps.directory.listBirthdayPackages(coreBranchId)
    : notConfigured<{ packages: DirectoryBirthdayPackage[] }>();
  if (!outcome.ok) {
    deps.log?.warn({ code: outcome.code, status: outcome.status }, 'birthday packages not read from the OTO App');
    throw refusalOf(outcome);
  }
  return outcome.body.packages;
}

/**
 * SCRUM-1200 — a Custom Party's build, priced (CUSTOM_PARTY_CONTRACT §7.2):
 * only with the package whose pricing mode is `custom`, at the party date's
 * rate, with that package's add-ons and the app's programmes.
 */
async function customBuildOf(
  deps: PartyBookingDeps,
  actor: PartyBookingActor,
  q: { branchId: string; body: PartyBookingBody; setByName: string },
): Promise<PricedCustomBuild> {
  const custom = q.body.custom!;
  const pkg = (await directoryPackagesOf(deps, q.branchId)).find(
    (p) => p.templateId.toLowerCase() === q.body.packageTemplateId.toLowerCase(),
  );
  if (!pkg) throw new AppError(404, PARTY_BOOKING_REFUSALS.packageNotFound.code, PARTY_BOOKING_REFUSALS.packageNotFound.message);
  if (pkg.pricingMode !== 'custom') {
    throw new AppError(422, CUSTOM_PARTY_REFUSALS.notCustom.code, CUSTOM_PARTY_REFUSALS.notCustom.message);
  }
  return priceCustomBuild(deps.db, {
    operatorId: actor.operatorId,
    branchId: q.branchId,
    rateMode: await rateModeOf(deps.db, q.branchId, q.body.eventDate),
    guestRate: custom.guestRate,
    lines: custom.lines,
    addOns: pkg.addOns ?? [],
    programmes: programmesReaderOf(deps.directory),
    setByName: q.setByName,
    withFood: true,
  });
}

/** `GET /parties/booking/packages` — the app's birthday packages, priced for one date at this branch. */
export async function listBookingPackages(
  deps: PartyBookingDeps,
  actor: PartyBookingActor,
  q: { branchId: string; date: string },
): Promise<PartyBookingPackagesAnswer> {
  const park = await branchOf(deps.db, actor.operatorId, q.branchId);
  const rateMode = await rateModeOf(deps.db, park.id, q.date);
  const packages = await directoryPackagesOf(deps, park.id);
  return { date: q.date, rateMode, packages: packages.map((p) => packageAtRate(p, rateMode)) };
}

/**
 * SCRUM-1200 — the till a party is booked at: the station the till names (else
 * the session's), kept only when it is a live station of the branch. Never a
 * refusal: a booking is not lost over where it was made.
 */
async function bookedAtTillOf(db: Exec, operatorId: string, branchId: string, claimed: string | null | undefined): Promise<string | null> {
  if (!claimed) return null;
  const [row] = await db
    .select({ id: station.id })
    .from(station)
    .where(and(eq(station.id, claimed), eq(station.branchId, branchId), eq(station.operatorId, operatorId), isNull(station.archivedAt)))
    .limit(1);
  return row?.id ?? null;
}

/** The phone in the audit row: its last four digits only. */
const phoneTail = (e164: string) => `…${e164.replace(/\D/g, '').slice(-4)}`;

/** `POST /parties/bookings` — make the party in the OTO App. */
export async function createPartyBooking(
  deps: PartyBookingDeps,
  op: OpContext,
  actor: PartyBookingActor,
  body: PartyBookingBody,
): Promise<PartyBookingAnswer> {
  const park = await branchOf(deps.db, actor.operatorId, body.branchId);
  const phone = normalizePhone(body.contactPhone);
  if (!phone) throw new AppError(422, PARTY_BOOKING_REFUSALS.phone.code, PARTY_BOOKING_REFUSALS.phone.message);
  const id = body.id.toLowerCase();
  const createdByName = await staffNameOf(deps.db, actor.accountId);
  // SCRUM-1200 — a Custom Party's lines, priced here; the counts are its admission quantities.
  // SCRUM-1218 — a Custom Party with no admission lines keeps the booking's own counts, as a fixed package does.
  const custom = body.custom ? await customBuildOf(deps, actor, { branchId: park.id, body, setByName: createdByName }) : null;
  const kids = custom?.directory.kids ? custom.directory.kids.quantity : body.kids;
  const adults = custom?.directory.adults ? custom.directory.adults.quantity : body.adults;
  const optional = <K extends 'hostName' | 'childName' | 'note'>(key: K) =>
    body[key] && body[key]!.trim() ? { [key]: body[key]!.trim() } : {};

  const outcome = deps.directory?.createPartyBooking
    ? await deps.directory.createPartyBooking({
        id,
        coreBranchId: park.id,
        eventDate: body.eventDate,
        startTime: body.startTime,
        packageTemplateId: body.packageTemplateId,
        contactPhone: phone,
        ...optional('hostName'),
        ...optional('childName'),
        ...(kids === undefined ? {} : { kids }),
        ...(adults === undefined ? {} : { adults }),
        ...optional('note'),
        guestOrdersPaidBy: body.guestOrdersPaidBy,
        createdByName,
        ...(body.approvalRequestId ? { approvalRequestId: body.approvalRequestId } : {}),
        ...(custom ? { custom: custom.directory } : {}),
      })
    : notConfigured<never>();

  if (!outcome.ok) {
    deps.log?.warn({ eventId: id, code: outcome.code, status: outcome.status }, 'party booking refused by the OTO App');
    throw refusalOf(outcome);
  }

  const made = outcome.body;
  const answer: PartyBookingAnswer = {
    eventId: made.event.id,
    bookingNumber: made.event.bookingNumber ?? null,
    overlapCount: made.overlapCount,
    replayed: made.replayed,
    ...(custom ? { totalSatang: custom.totalSatang } : {}),
  };
  // A replay made nothing new in the app, so it records nothing new here.
  if (!made.replayed) {
    // SCRUM-1200 — where it was booked: the party's kitchen and bar slips go through that till first.
    const stationId = await bookedAtTillOf(deps.db, actor.operatorId, park.id, body.stationId ?? actor.stationId);
    await withTx(deps.db, op, PARTY_BOOKING_ACTION, (tx) =>
      audit.record(tx, {
        actorAccountId: actor.accountId,
        operatorId: actor.operatorId,
        branchId: park.id,
        action: PARTY_BOOKING_ACTION,
        entityType: 'party',
        entityId: made.event.id,
        requestId: actor.requestId,
        after: {
          ...body,
          id,
          contactPhone: phoneTail(phone),
          stationId,
          bookingNumber: answer.bookingNumber,
          overlapCount: answer.overlapCount,
          status: made.event.status,
          packageName: made.event.packageName,
          ...(custom
            ? { kids, adults, custom: { guestRate: custom.directory.guestRate, rateMode: custom.directory.rateMode, lines: custom.lines, adultsIncluded: custom.adultsIncluded, totalSatang: custom.totalSatang } }
            : {}),
        },
      }),
    );
  }
  return answer;
}
