import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { branch, type Db } from '@oto/db';
import {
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
  };
}

/** `GET /parties/booking/packages` — the app's birthday packages, priced for one date at this branch. */
export async function listBookingPackages(
  deps: PartyBookingDeps,
  actor: PartyBookingActor,
  q: { branchId: string; date: string },
): Promise<PartyBookingPackagesAnswer> {
  const park = await branchOf(deps.db, actor.operatorId, q.branchId);
  const rateMode = await rateModeOf(deps.db, park.id, q.date);
  const outcome = deps.directory?.listBirthdayPackages
    ? await deps.directory.listBirthdayPackages(park.id)
    : notConfigured<{ packages: DirectoryBirthdayPackage[] }>();
  if (!outcome.ok) {
    deps.log?.warn({ code: outcome.code, status: outcome.status }, 'birthday packages not read from the OTO App');
    throw refusalOf(outcome);
  }
  return { date: q.date, rateMode, packages: outcome.body.packages.map((p) => packageAtRate(p, rateMode)) };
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
        ...(body.kids === undefined ? {} : { kids: body.kids }),
        ...(body.adults === undefined ? {} : { adults: body.adults }),
        ...optional('note'),
        guestOrdersPaidBy: body.guestOrdersPaidBy,
        createdByName,
        ...(body.approvalRequestId ? { approvalRequestId: body.approvalRequestId } : {}),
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
  };
  // A replay made nothing new in the app, so it records nothing new here.
  if (!made.replayed) {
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
          bookingNumber: answer.bookingNumber,
          overlapCount: answer.overlapCount,
          status: made.event.status,
          packageName: made.event.packageName,
        },
      }),
    );
  }
  return answer;
}
