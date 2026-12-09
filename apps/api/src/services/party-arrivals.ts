import { and, desc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { band, eventAttendeeLink, eventCheckin, partySettlement, sale } from '@oto/db';
import {
  PARTY_ARRIVAL_REFUSALS,
  bandShortCode,
  businessDate,
  deriveId,
  eventListedOn,
  newId,
  otoEventStatusOf,
  partyArrivalGuestName,
  partySettlementLive,
  type PartyPlanPackage,
  type PartyArrivalAnswer,
  type PartyArrivalBand,
  type PartyArrivalBody,
  type PartyArrivalKind,
  type PartyArrivalsView,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { bandDiscardsOf, currentBandKey, mintPartyArrivalBand } from './bands';
import { pushCheckin } from './event-checkins';
import { branchClockOf, staffNameOf, type EventWriteDeps } from './event-writes';
import type { SeamEvent } from './otoapp-events';
import type { DirectoryAttendeeBody, DirectoryCheckinBody } from './otoapp-directory';
import { partyOf, stationAt } from './parties';
import { readPartyPlan } from './party-plan';
import { partySettlementStateOf } from './party-tab';
import type { ActorContext } from './sale';
import { queueEventBandPrints, type SalePrintJobView } from './sale-printing';
import { withTx, type Exec, type OpContext } from './tx';

/**
 * SCRUM-1200 (wave 2, arrivals) — PARTY DAY: ONE WRISTBAND PER ARRIVING GUEST.
 *
 * "Issue Kids Band" and "Issue Adult Band" on the party page: one press, one
 * band, one guest, no name asked. Nothing new is invented for it — each press
 * is the event check-in every party band already is:
 *
 *   - an attendee on the party, written to the OTO App through the directory
 *     like any walk-up the till adds, named "Guest 7" or "Adult guest 3", at no
 *     price (`billing = 'free'`): what a guest beyond the package costs is the
 *     party's settlement's to charge, at the package's own extra price;
 *   - its check-in for the day, under the id the till minted (the press's
 *     replay key), written back to the OTO App after the commit as every
 *     check-in is (`pushCheckin`);
 *   - ONE band on that check-in (`mintPartyArrivalBand`): a kids band, which
 *     never opens the gate, or an adult band, which does — printed on the
 *     till's band printer through the event band pipeline.
 *
 * So the gate, the food counter and the other wave 2 lane find the guest's
 * party the way they find any party band: band → event check-in → the party's
 * event. ARRIVED counts every live band of the party's check-ins by kind, a
 * named guest checked in from the roster included. An arrival is a band: a
 * device that cannot print one (no station, no code prefix, no band key) is
 * refused with nothing written, so no nameless guest is ever left without
 * paper. A cancelled or completed party, or one not on today, is refused.
 *
 * Taking a band back: Discard (`services/band-discard.ts`) stops one band
 * issued by mistake; the arrived count drops, as it counts live bands.
 */

type CheckinRow = typeof eventCheckin.$inferSelect;

function refuse(status: number, r: { code: string; message: string }, details?: Record<string, unknown>): AppError {
  return new AppError(status, r.code, r.message, details);
}

/** The attendee an arrival is put on the party's roster as: derived from the arrival's id. */
const arrivalAttendeeId = (arrivalId: string) => deriveId(arrivalId, 'party-arrival:attendee');

/**
 * The guests who arrived on a band: every live band of the party's event
 * check-ins (not one the OTO App took back), by kind.
 */
export async function partyArrivalCountsOf(db: Exec, eventId: string): Promise<{ kids: number; adults: number }> {
  const rows = await db
    .select({ kind: band.kind, n: sql<number>`count(*)::int` })
    .from(band)
    .innerJoin(eventCheckin, eq(eventCheckin.id, band.eventCheckinId))
    .where(and(eq(eventCheckin.otoappEventId, eventId.toLowerCase()), isNull(eventCheckin.undoneAt), eq(band.status, 'active')))
    .groupBy(band.kind);
  return {
    kids: Number(rows.find((r) => r.kind === 'kid')?.n ?? 0),
    adults: Number(rows.find((r) => r.kind === 'adult')?.n ?? 0),
  };
}

/** The party's arrivals against what was booked: the party's own counts, else what the package includes. */
export async function partyArrivalsViewOf(db: Exec, branchId: string, event: SeamEvent): Promise<PartyArrivalsView> {
  const counts = await partyArrivalCountsOf(db, event.id);
  const { plan } = await readPartyPlan(db, { branchId, eventId: event.id });
  const pkg = plan?.package ?? null;
  // SCRUM-1200 — a Custom Party (no kids included, a ฿0 package: CUSTOM_PARTY_CONTRACT §5.4) includes no guests:
  // every guest is on its own line, so "extra" is measured against what was booked, not against 0. Words only.
  const custom = !!pkg && pkg.kidsIncluded === 0 && pkg.priceWeekdaySatang === 0 && pkg.priceWeekendSatang === 0;
  return {
    eventId: event.id,
    kidsArrived: counts.kids,
    adultsArrived: counts.adults,
    kidsBooked: plan?.counts.kidsExpected ?? event.expectedKids ?? pkg?.kidsIncluded ?? null,
    adultsBooked: plan?.counts.adultsExpected ?? event.expectedAdults ?? pkg?.adultsIncluded ?? null,
    kidsIncluded: custom ? null : (pkg?.kidsIncluded ?? null),
    adultsIncluded: custom ? null : (pkg?.adultsIncluded ?? null),
  };
}

/** `GET /parties/:id/arrivals` — the Arrivals block's counts. */
export async function getPartyArrivals(
  db: Exec,
  actor: Pick<ActorContext, 'operatorId' | 'assertBranchAllowed'>,
  partyId: string,
  q: { branchId: string },
): Promise<{ arrivals: PartyArrivalsView; bands: PartyArrivalBand[] }> {
  const clock = await branchClockOf(db, actor.operatorId, q.branchId);
  await actor.assertBranchAllowed?.(clock.id);
  const event = await partyOf(db, clock.id, partyId);
  return { arrivals: await partyArrivalsViewOf(db, clock.id, event), bands: await partyBandsOf(db, event.id) };
}

/**
 * SCRUM-1200 — every band of the party's check-ins (not one the OTO App took
 * back), newest first, with who discarded it: the Arrivals block's list, each
 * live band with Discard beside it.
 */
export async function partyBandsOf(db: Exec, eventId: string): Promise<PartyArrivalBand[]> {
  const rows = await db
    .select({ band, childName: eventCheckin.childName, parentName: eventCheckin.parentName })
    .from(band)
    .innerJoin(eventCheckin, eq(eventCheckin.id, band.eventCheckinId))
    .where(and(eq(eventCheckin.otoappEventId, eventId.toLowerCase()), isNull(eventCheckin.undoneAt)))
    .orderBy(desc(band.createdAt), desc(band.id));
  const discards = await bandDiscardsOf(
    db,
    rows.filter((r) => r.band.status === 'revoked').map((r) => r.band.id),
  );
  return rows.map(({ band: b, childName, parentName }) => ({
    id: b.id,
    kind: b.kind,
    shortCode: bandShortCode(b.code),
    guestName: (b.kind === 'kid' ? childName : parentName) ?? null,
    status: b.status,
    createdAt: b.createdAt.toISOString(),
    discarded: discards.get(b.id) ?? null,
  }));
}

/**
 * SCRUM-1200 — the party's live bands of one kind that hold a place the
 * settlement included: every live band of the party's check-ins except a
 * guest already on the tab as an extra (`billing = 'party_tab'`), who paid for
 * their own place and so uses up none of the package's.
 */
async function includedArrivalsOf(tx: Exec, eventId: string, kind: PartyArrivalKind): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(band)
    .innerJoin(eventCheckin, eq(eventCheckin.id, band.eventCheckinId))
    .leftJoin(eventAttendeeLink, eq(eventAttendeeLink.id, eventCheckin.linkId))
    .where(
      and(
        eq(eventCheckin.otoappEventId, eventId.toLowerCase()),
        isNull(eventCheckin.undoneAt),
        eq(band.status, 'active'),
        eq(band.kind, kind),
        or(isNull(eventAttendeeLink.id), ne(eventAttendeeLink.billing, 'party_tab')),
      ),
    );
  return Number(row?.n ?? 0);
}

/**
 * SCRUM-1200 — A GUEST BANDED AFTER THE PARTY IS SETTLED. The settlement
 * charged the counts it was settled with and nothing reaches it after, so a
 * guest beyond them — the party's bands of that kind so far that hold an
 * included place (the arrivals' not already charged on the tab, and the
 * settlement sale's own) already as many as it settled — goes on the
 * party's tab at the package's extra price as the settlement priced it (its
 * rate mode, its package): the price and where it is billed, or null while
 * the party is not settled or the guest is within its counts. A package with
 * no extra price for that kind is refused in words, with nothing written.
 */
async function extraOnSettledParty(
  tx: Exec,
  branchId: string,
  eventId: string,
  kind: PartyArrivalKind,
): Promise<{ priceSatang: number; settlementId: string } | null> {
  const rows = await tx
    .select({ s: partySettlement, saleStatus: sale.status })
    .from(partySettlement)
    .innerJoin(sale, eq(sale.id, partySettlement.saleId))
    .where(
      and(
        eq(partySettlement.branchId, branchId),
        eq(partySettlement.otoappEventId, eventId.toLowerCase()),
        isNull(partySettlement.releasedAt),
      ),
    );
  const live = rows.find((r) => partySettlementLive({ state: partySettlementStateOf(r.saleStatus) }));
  if (!live) return null;
  const [sold] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(band)
    .where(and(eq(band.saleId, live.s.saleId), eq(band.kind, kind), eq(band.status, 'active')));
  const banded = (await includedArrivalsOf(tx, eventId, kind)) + Number(sold?.n ?? 0);
  if (banded < (kind === 'kid' ? live.s.kids : live.s.adults)) return null;
  const pkg = (live.s.plan as { package?: Partial<PartyPlanPackage> } | null)?.package;
  const weekend = live.s.rateMode === 'weekend';
  const price =
    kind === 'kid'
      ? (weekend ? pkg?.extraChildWeekendSatang : pkg?.extraChildWeekdaySatang)
      : (weekend ? pkg?.extraAdultWeekendSatang : pkg?.extraAdultWeekdaySatang);
  if (price === null || price === undefined) {
    throw errors.conflict(
      'PARTY_ARRIVAL_NO_EXTRA_PRICE',
      `This party is settled and its package has no price for an extra ${kind === 'kid' ? 'kid' : 'adult'}, so this band cannot go on the party's tab. Sell this guest a ticket at the till instead. Nothing was issued.`,
      { settlementId: live.s.id, kind },
    );
  }
  return { priceSatang: price, settlementId: live.s.id };
}

const kindOf = (row: CheckinRow): PartyArrivalKind => (row.kidBandId === null && row.parentBandId !== null ? 'adult' : 'kid');

async function answerOf(
  db: Exec,
  branchId: string,
  event: SeamEvent,
  row: CheckinRow,
  replayed: boolean,
  jobs: SalePrintJobView[],
  notes: string[],
): Promise<PartyArrivalAnswer> {
  const kind = kindOf(row);
  const bandId = kind === 'kid' ? row.kidBandId : row.parentBandId;
  const [b] = bandId ? await db.select({ code: band.code }).from(band).where(eq(band.id, bandId)).limit(1) : [];
  return {
    arrivals: await partyArrivalsViewOf(db, branchId, event),
    arrival: { id: row.id, kind, guestName: row.childName, bandShortCode: b ? bandShortCode(b.code) : null },
    replayed,
    printJobs: jobs.map((j) => ({ ...j })),
    notes,
  };
}

/**
 * `POST /parties/:id/arrivals` — one band for one arriving guest, printed at
 * the station and counted. The same arrival id again answers what it made.
 */
export async function issuePartyArrival(
  deps: EventWriteDeps,
  ctx: OpContext,
  actor: ActorContext,
  partyId: string,
  body: PartyArrivalBody,
  now: Date = new Date(),
): Promise<PartyArrivalAnswer> {
  const db = deps.db;
  const clock = await branchClockOf(db, actor.operatorId, body.branchId);
  await actor.assertBranchAllowed?.(clock.id);
  const event = await partyOf(db, clock.id, partyId);
  const arrivalId = body.arrivalId.toLowerCase();
  const attendeeId = arrivalAttendeeId(arrivalId);

  const replay = async (row: CheckinRow): Promise<PartyArrivalAnswer> => {
    if (row.operatorId !== actor.operatorId || row.otoappEventId !== event.id || row.linkId !== attendeeId) {
      throw refuse(409, PARTY_ARRIVAL_REFUSALS.idInUse, { arrivalId });
    }
    return answerOf(db, clock.id, event, row, true, [], []);
  };
  // The same press again: answered before any rule that moves with the clock.
  const [prior] = await db.select().from(eventCheckin).where(eq(eventCheckin.id, arrivalId)).limit(1);
  if (prior) return replay(prior);

  if (event.archived) throw errors.conflict('EVENT_ARCHIVED', 'This party has been archived in the OTO App');
  const status = otoEventStatusOf(event.status);
  if (status === 'cancelled') throw refuse(409, PARTY_ARRIVAL_REFUSALS.cancelled);
  if (status === 'completed') throw refuse(409, PARTY_ARRIVAL_REFUSALS.completed);
  const today = businessDate(now, clock.timezone, clock.dayStartMinutes);
  if (!eventListedOn(event, today)) throw refuse(409, PARTY_ARRIVAL_REFUSALS.notToday, { partyDate: event.startDate, today });

  // An arrival IS its band: refused here, with nothing written, where none can be printed.
  const where = await stationAt(db, actor.operatorId, clock.id, body.stationId);
  if (!where) {
    throw errors.conflict('PARTY_ARRIVAL_NO_STATION', 'This device is not a till with a band printer, so no band can be issued here');
  }
  if (!where.codePrefix) {
    throw errors.conflict('PARTY_ARRIVAL_NO_PREFIX', 'This till has no band code prefix yet, so no band can be issued here');
  }
  if (!currentBandKey()) {
    throw new AppError(503, 'BAND_KEY_MISSING', 'This deployment has no band key, so no band can be issued');
  }
  const staffName = await staffNameOf(db, actor.accountId);
  const actionId = body.actionId ?? null;
  const kind = body.kind;

  const done: { raced: CheckinRow | null; row: CheckinRow | null; jobs: SalePrintJobView[]; notes: string[] } = {
    raced: null,
    row: null,
    jobs: [],
    notes: [],
  };
  await withTx(db, ctx, 'party.arrival', async (tx) => {
    // One party's presses one after the other, so each guest gets the next number.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`party-arrival:${event.id}`}, 0))`);
    const [again] = await tx.select().from(eventCheckin).where(eq(eventCheckin.id, arrivalId)).limit(1);
    if (again) {
      done.raced = again;
      return undefined;
    }
    const counts = await partyArrivalCountsOf(tx, event.id);
    // SCRUM-1200 — after the party is settled, a guest beyond the counts it settled is on the tab.
    const extra = await extraOnSettledParty(tx, clock.id, event.id, kind);
    const guestName = partyArrivalGuestName(kind, (kind === 'kid' ? counts.kids : counts.adults) + 1);
    const host = event.parentName ?? event.bookingName ?? null;
    const attendee: DirectoryAttendeeBody = {
      id: attendeeId,
      childFullName: guestName,
      parentName: host,
      parentPhone: null,
      parentAttending: kind === 'adult',
      attendanceDays: [],
      notes: `Party arrival: ${kind === 'kid' ? 'kids' : 'adult'} band issued at the till by ${staffName}`,
      source: 'pos',
      createdBy: staffName,
    };
    await tx.insert(eventAttendeeLink).values({
      id: attendeeId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      otoappEventId: event.id,
      eventType: event.type,
      // No price at the door: a guest beyond the package is the settlement's to charge. Once
      // the party is settled, a guest beyond the counts it settled goes on the party's tab at
      // the package's extra price, kept here, so Take balance collects it.
      billing: extra ? 'party_tab' : 'free',
      priceSnapshotSatang: extra?.priceSatang ?? 0,
      parentAttending: kind === 'adult',
      attendanceDays: [],
      source: 'till',
      syncState: 'pending',
      writeback: attendee,
      accountId: actor.accountId,
      stationId: where.id,
      boxId: where.boxId,
      actionId,
      createdAt: now,
      updatedAt: now,
    });
    const checkinBody: DirectoryCheckinBody = { id: arrivalId, date: today, checkedInAt: now.toISOString(), checkedInBy: staffName };
    await tx.insert(eventCheckin).values({
      id: arrivalId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      otoappEventId: event.id,
      attendeeId,
      linkId: attendeeId,
      eventType: event.type,
      attendanceDate: today,
      childName: guestName,
      parentName: kind === 'adult' ? guestName : host,
      parentAttending: kind === 'adult',
      eventTitle: event.title,
      startTime: event.startTime,
      endTime: event.endTime,
      checkedInAt: now,
      checkedInByAccountId: actor.accountId,
      checkedInByName: staffName,
      stationId: where.id,
      boxId: where.boxId,
      origin: 'till',
      syncState: 'pending',
      writeback: checkinBody,
      actionId,
      createdAt: now,
      updatedAt: now,
    });
    const minted = await mintPartyArrivalBand(
      tx,
      {
        operatorId: actor.operatorId,
        branchId: clock.id,
        eventCheckinId: arrivalId,
        childId: null,
        memberId: null,
        stationPrefix: where.codePrefix!,
        stationId: where.id,
        boxId: where.boxId,
        now,
        detail: { eventId: event.id, attendeeId, date: today, partyArrival: kind },
      },
      kind,
    );
    const [row] = await tx
      .update(eventCheckin)
      .set(kind === 'kid' ? { kidBandId: minted.id, updatedAt: now } : { parentBandId: minted.id, updatedAt: now })
      .where(eq(eventCheckin.id, arrivalId))
      .returning();
    const printed = await queueEventBandPrints(tx, {
      operatorId: actor.operatorId,
      branchId: clock.id,
      stationId: where.id,
      bands: [minted],
      actorAccountId: actor.accountId,
      actionId: actionId ?? newId(),
      ...(actor.requestId ? { requestId: actor.requestId } : {}),
      now,
    });
    done.jobs = printed.jobs;
    done.notes = printed.notes;
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      action: 'party.arrival',
      entityType: 'event_checkin',
      entityId: arrivalId,
      actionId,
      requestId: actor.requestId,
      after: {
        eventId: event.id,
        kind,
        guestName,
        attendeeId,
        date: today,
        bandId: minted.id,
        kidsArrived: counts.kids + (kind === 'kid' ? 1 : 0),
        adultsArrived: counts.adults + (kind === 'adult' ? 1 : 0),
        ...(extra ? { billing: 'party_tab', priceSatang: extra.priceSatang, settlementId: extra.settlementId } : {}),
        stationId: where.id,
        boxId: where.boxId,
      },
    });
    done.row = row ?? null;
    return undefined;
  });
  if (done.raced) return replay(done.raced);
  // Told to the OTO App after the commit, attendee first: never throws for the app's answer.
  await pushCheckin(deps, arrivalId, { requestId: actor.requestId ?? null });
  const [current] = await db.select().from(eventCheckin).where(eq(eventCheckin.id, arrivalId)).limit(1);
  return answerOf(db, clock.id, event, current ?? done.row!, false, done.jobs, done.notes);
}

