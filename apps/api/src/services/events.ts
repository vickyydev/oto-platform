import { createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { branch } from '@oto/db';
import {
  EVENTS_FAR_FUTURE,
  ageOnDate,
  attendanceDaysOf,
  attendsOn,
  businessDate,
  eventAllergyOf,
  eventText,
  parseDayStart,
  eventListedOn,
  eventPassOfferedOn,
  eventRosterBucket,
  eventRosterStats,
  otoEventStatusOf,
  type EventAttendeeView,
  type EventCheckinView,
  type EventDayAnswer,
  type EventDetailAnswer,
  type EventEntryPrice,
  type EventPartyWalkUpCharge,
  type EventPassesAnswer,
  type EventRosterAnswer,
  type EventRosterBucket,
  type EventView,
  type EventsCacheItem,
  type OtoEventType,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import {
  OtoAppSeamNotGrantedError,
  getBranchEvent,
  listAttendanceOfEvents,
  listAttendeesOfEvents,
  listBranchEvents,
  listSeamChildren,
  type SeamAttendance,
  type SeamAttendee,
  type SeamChild,
  type SeamEvent,
} from './otoapp-events';
import type { Exec } from './tx';
import { linksOfEvents, walkUpChargeOf } from './event-writes';
import { checkinsOfEvents, type RosterCheckin } from './event-checkins';
import type { DirectoryAttendeeBody } from './otoapp-directory';
import {
  billOfParty,
  editSyncOf,
  lastEditedOf,
  overlayPartyEdits,
  partyLedgersOf,
  type PartyLedgers,
} from './party-tab';

/** A link the POS wrote for a child it added, with who added them (S2-20 E2). */
type LinkWithStaff = Awaited<ReturnType<typeof linksOfEvents>>[number];

/**
 * S2-20 E1 — THE EVENTS READ SEAM (SCRUM-217; plan
 * docs/progress/plans/events-kiosk/PLAN.md §9 E1).
 *
 * The day's events, one event, the passes the till sells and a day's roster,
 * read from the OTO App through the read-only repository
 * (`otoapp-events.ts`) and nothing else — this file names no OTO App table
 * and no view; the H1 grep holds it to that. The prototype's rules are ported
 * in `@oto/shared` (`events.ts`): which events a day lists (a camp on every
 * day of its range, Q4), which are sold as passes, and where each child sits
 * on a day's roster.
 *
 * "Today" is the branch's business date, never the UTC date the prototype
 * read (`toISOString().slice(0, 10)`, plan §4): between midnight and the
 * branch's day start the trading day is still yesterday's, exactly as the End
 * of Day and the sale service count it.
 *
 * Every read is branch-scoped twice: the route's guard checks
 * `pos:event:read` at the branch in the query, and the branch is loaded here
 * inside the caller's operator (404 for anybody else's) before the
 * repository — which fences every view by that platform branch — is asked.
 */

export const EVENTS_CACHE_REFRESH_JOB = 'job:events.cache_refresh';

interface BranchClock {
  id: string;
  timezone: string;
  dayStartMinutes: number;
}

/** The branch, inside the caller's operator — 404 for anybody else's, as `branchClockFor` answers. */
async function branchClockOf(db: Exec, operatorId: string, branchId: string): Promise<BranchClock> {
  const [row] = await db
    .select({ id: branch.id, timezone: branch.timezone, dayStart: branch.businessDayStart })
    .from(branch)
    .where(and(eq(branch.id, branchId), eq(branch.operatorId, operatorId)))
    .limit(1);
  if (!row) throw errors.notFound('Branch not found');
  return { id: row.id, timezone: row.timezone, dayStartMinutes: parseDayStart(row.dayStart) };
}

/** The day asked about, or the branch's business date now. */
const dayOf = (clock: BranchClock, date: string | undefined, now: Date): string =>
  date ?? businessDate(now, clock.timezone, clock.dayStartMinutes);

/**
 * The OTO App's seam is installed but this database role may not read it — a
 * deployment missing the post-import grants. Answered as a 503 that says so,
 * never as "no events": an empty list would tell a till there is nothing on
 * today when there is.
 */
async function seamRead<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (err) {
    if (err instanceof OtoAppSeamNotGrantedError) {
      throw new AppError(503, 'EVENTS_SEAM_NOT_GRANTED', err.message, { missing: err.missing });
    }
    throw err;
  }
}

function entryPriceOf(e: SeamEvent): EventEntryPrice | null {
  // Both halves or none: a pass priced on one kind of day only cannot be sold
  // on the other, and the POS has no rule for which half to borrow.
  if (e.entryPriceWeekdaySatang === null || e.entryPriceWeekendSatang === null) return null;
  return { weekdaySatang: e.entryPriceWeekdaySatang, weekendSatang: e.entryPriceWeekendSatang };
}

/** The OTO App's free text, or null when nothing was written. */
const text = eventText;

/**
 * The allergy and medical line, as the OTO App itself flags it: any text in
 * either field (Q13's default, `eventAllergyOf` in `@oto/shared`) — the same
 * line the kid band prints and the food counter's scan reads (S2-20 E3).
 */
function allergyOf(child: SeamChild | undefined): string | null {
  return eventAllergyOf(child?.allergies, child?.allergyNotes);
}

const instant = (d: Date | null): string | null => (d === null ? null : d.toISOString());

function checkinOf(row: SeamAttendance): EventCheckinView | null {
  // A row the OTO App seeded as `waiting` is a child expected, not one who
  // arrived: the roster has no check-in for them.
  if (row.status === 'waiting') return null;
  return {
    date: row.attendanceDate,
    status: row.status,
    checkedInAt: instant(row.checkedInAt),
    checkedInBy: row.checkedInBy,
    checkedOutAt: instant(row.checkedOutAt),
    checkedOutBy: row.checkedOutBy,
    checkinRef: row.checkinRef,
    posCheckinId: null,
    kidBandShortCode: null,
    parentBandShortCode: null,
    syncState: null,
  };
}

/**
 * S2-20 E3 — A CHILD'S DAYS, the OTO App's and the POS's together. The app is
 * the master of attendance (Q1); the POS's mirror adds what only the till
 * knows — the bands it printed and whether the app has its check-in yet — and
 * stands for a day the app does not show yet (a write-back still pending, or a
 * check-out the app's directory cannot take). A check-out recorded on either
 * side is a check-out.
 *
 * A POS check-in the app HAS (`synced`) is the app's from then on: when the
 * app's day no longer reads in or out — its own "Undo check-in" set it back to
 * "waiting" — the mirror does not bring the child back (`takenBackBy`).
 */
function mergedCheckins(appRows: readonly SeamAttendance[], pos: readonly RosterCheckin[]): EventCheckinView[] {
  const byDate = new Map<string, EventCheckinView>();
  for (const row of appRows) {
    const view = checkinOf(row);
    if (view) byDate.set(view.date, view);
  }
  for (const p of pos) {
    const app = byDate.get(p.row.attendanceDate);
    if (p.row.syncState === 'synced' && !app) continue;
    const appOut = app?.status === 'checked_out' ? app : null;
    const outAt = p.row.checkedOutAt?.toISOString() ?? appOut?.checkedOutAt ?? null;
    byDate.set(p.row.attendanceDate, {
      date: p.row.attendanceDate,
      status: outAt ? 'checked_out' : 'checked_in',
      checkedInAt: p.row.checkedInAt.toISOString(),
      checkedInBy: p.row.checkedInByName ?? app?.checkedInBy ?? null,
      checkedOutAt: outAt,
      checkedOutBy: p.row.checkedOutByName ?? appOut?.checkedOutBy ?? null,
      checkinRef: app?.checkinRef ?? p.row.id,
      posCheckinId: p.row.id,
      kidBandShortCode: p.kidShortCode,
      parentBandShortCode: p.parentShortCode,
      syncState: p.row.syncState,
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function attendeeView(
  event: SeamEvent,
  a: SeamAttendee,
  child: SeamChild | undefined,
  rows: readonly SeamAttendance[],
  date: string,
  pos: readonly RosterCheckin[] = [],
): EventAttendeeView {
  const isCamp = event.type === 'camp';
  const attendanceDays = attendanceDaysOf(event, a, date);
  // S2-20 E3 (E1 review, finding 1) — from the camp's range, never from the
  // written-out list, which is bounded: an open-ended camp that began over a
  // year ago still expects its every-day child today.
  const attendsOnDate = isCamp ? attendsOn(event, a, date) : true;
  const checkins = mergedCheckins(rows, pos);
  const onDate = checkins.find((c) => c.date === date) ?? null;
  return {
    id: a.id,
    childId: a.childId,
    recordKind: a.recordKind,
    name: a.childName,
    age: child?.ageYears ?? ageOnDate(child?.dateOfBirth ?? null, date),
    dateOfBirth: child?.dateOfBirth ?? null,
    language: text(child?.language),
    allergy: allergyOf(child),
    dietary: text(child?.foodRestrictions),
    parentName: text(a.parentName),
    parentPhone: text(a.parentPhone),
    parentAttending: a.parentAttending,
    attendanceDays,
    attendsAllDays: a.attendsAllDays,
    attendsOnDate,
    notes: text(a.notes),
    isOneTime: a.isOneTime,
    source: a.source,
    checkins,
    bucket: eventRosterBucket(onDate, isCamp, attendsOnDate),
    syncState: null,
  };
}

/**
 * S2-20 E2 — A CHILD THE POS ADDED THAT THE OTO APP DOES NOT HAVE YET: the
 * write-back is pending or was refused. The roster shows them from the POS's
 * own record of what it sent, marked, rather than leaving them off the list
 * (plan §4) — a child with a paid pass is at the door either way. The app has
 * no check-in to give for them; the POS's own (S2-20 E3) is laid over.
 */
function unsyncedAttendeeView(
  event: SeamEvent,
  link: LinkWithStaff,
  date: string,
  pos: readonly RosterCheckin[] = [],
): EventAttendeeView | null {
  const sent = link.writeback as DirectoryAttendeeBody | null;
  if (!sent || link.syncState === 'synced') return null;
  const isCamp = event.type === 'camp';
  const attendanceDays = isCamp ? [...link.attendanceDays].sort() : [];
  const attendsOnDate = isCamp ? attendanceDays.includes(date) : true;
  const dateOfBirth = sent.dateOfBirth ?? null;
  const checkins = mergedCheckins([], pos);
  const onDate = checkins.find((c) => c.date === date) ?? null;
  return {
    id: link.id,
    childId: link.id,
    recordKind: isCamp ? 'camp_registration' : 'event_attendee',
    name: sent.childFullName,
    age: sent.ageYears ?? ageOnDate(dateOfBirth, date),
    dateOfBirth,
    language: text(sent.primaryLanguage),
    allergy: text(sent.allergies),
    dietary: text(sent.foodRestrictions),
    parentName: text(sent.parentName),
    parentPhone: text(sent.parentPhone),
    parentAttending: sent.parentAttending,
    attendanceDays,
    attendsAllDays: false,
    attendsOnDate,
    notes: text(sent.notes),
    isOneTime: true,
    source: 'pos',
    checkins,
    bucket: eventRosterBucket(onDate, isCamp, attendsOnDate),
    syncState: link.syncState,
  };
}

function eventView(
  e: SeamEvent,
  attendees: EventAttendeeView[] | null,
  walkUpCharges: EventPartyWalkUpCharge[] = [],
  tab: PartyLedgers | null = null,
): EventView {
  return {
    id: e.id,
    branchId: e.branchId,
    type: e.type,
    appEventType: e.appEventType,
    status: otoEventStatusOf(e.status),
    appStatus: e.status,
    archived: e.archived,
    title: e.title,
    startDate: e.startDate,
    endDate: e.endDate,
    cancelledDays: e.cancelledDays,
    startTime: e.startTime,
    endTime: e.endTime,
    location: e.location,
    expectedKids: e.expectedKids,
    expectedAdults: e.expectedAdults,
    entryPrice: entryPriceOf(e),
    party:
      e.type === 'party'
        ? {
            childName: e.childName,
            kidTurningAge: e.kidTurningAge,
            bookingName: e.bookingName,
            parentName: e.parentName,
            parentPhone: e.parentPhone,
            activities: e.activities,
            decoration: e.decoration,
            totalValueSatang: e.totalValueSatang,
            depositSatang: e.depositSatang,
            depositDate: e.depositDate,
            // SCRUM-1200 — a party booked at the POS: its booking number and the host's answer.
            bookingNumber: e.bookingNumber ?? null,
            guestOrdersPaidBy: e.guestOrdersPaidBy ?? null,
            walkUpCharges,
            // S2-20 E4 — the party tab: the POS's ledgers, the till's edit
            // stamp and the bill. Read wherever the attendees are (a day's
            // list, one event, a roster); the passes list reads neither.
            ...(tab
              ? {
                  charges: tab.charges,
                  payments: tab.payments,
                  // SCRUM-1100 (H1) — deposits taken at the POS: inside `depositSatang`, never `payments`.
                  deposits: tab.deposits,
                  lastEdited: lastEditedOf(tab.edits),
                  editSync: editSyncOf(tab.edits),
                  bill: billOfParty(
                    e,
                    walkUpCharges.reduce((sum, c) => sum + c.amountSatang, 0),
                    tab,
                  ),
                  // SCRUM-804 — the settlement sale, when the till settled the party.
                  settlement: tab.settlement,
                  additionalBills: tab.additionalBills ?? [],
                  // SCRUM-1200 — guests' own orders, apart from the bill.
                  ...(tab.guestOrders?.length ? { guestOrders: tab.guestOrders } : {}),
                  // SCRUM-1200 — cancelled at the till: what went back, what was kept.
                  ...(tab.cancellation ? { cancellation: tab.cancellation } : {}),
                }
              : {}),
          }
        : null,
    attendeeCount: attendees === null ? null : attendees.length,
    ...(attendees === null ? {} : { attendees }),
    roster: attendees === null ? null : eventRosterStats(attendees.map((a) => a.bucket)),
  };
}

/**
 * The events with their children: three reads for all of them together — the
 * registrations, the check-ins (of `date` only, or of every day) and the
 * children behind the registrations — never a round per event.
 */
async function withAttendees(
  db: Exec,
  branchId: string,
  events: readonly SeamEvent[],
  q: { date: string; checkinsOf: 'date' | 'all' },
): Promise<EventView[]> {
  if (events.length === 0) return [];
  const eventIds = events.map((e) => e.id);
  const registrations = await listAttendeesOfEvents(db, { branchId, eventIds });
  const attendance = await listAttendanceOfEvents(db, {
    branchId,
    eventIds,
    ...(q.checkinsOf === 'date' ? { date: q.date } : {}),
  });
  const children = await listSeamChildren(db, {
    branchId,
    ids: [...new Set(registrations.map((r) => r.childId))],
  });
  const childById = new Map(children.map((c) => [c.id, c]));
  const rowsOf = new Map<string, SeamAttendance[]>();
  for (const row of attendance) {
    rowsOf.set(row.attendeeId, [...(rowsOf.get(row.attendeeId) ?? []), row]);
  }
  // S2-20 E2 — the POS's own record of the children it added.
  const links = await linksOfEvents(db, { branchId, eventIds });
  // S2-20 E4 — the parties' tabs: the till's charges, payments and edits.
  const tabs = await partyLedgersOf(db, {
    branchId,
    eventIds: events.filter((e) => e.type === 'party').map((e) => e.id),
  });
  // S2-20 E3 — and of the check-ins it made, the day's or every day's.
  const posCheckins = await checkinsOfEvents(db, {
    branchId,
    eventIds,
    ...(q.checkinsOf === 'date' ? { date: q.date } : {}),
  });
  const posOf = (eventId: string, attendeeId: string) =>
    posCheckins.filter((c) => c.row.otoappEventId === eventId && c.names.includes(attendeeId));
  return events.map((seamEvent) => {
    const tab = seamEvent.type === 'party' ? (tabs.get(seamEvent.id) ?? null) : null;
    // A party is shown as the till last edited it, until the OTO App takes the edit.
    const e = tab ? overlayPartyEdits(seamEvent, tab.edits) : seamEvent;
    const own = links.filter((l) => l.otoappEventId === e.id);
    const seam = registrations.filter((r) => r.eventId === e.id);
    const inApp = new Set(seam.map((r) => r.id));
    // The link's state for a child the app does hold: by the app's id (a
    // merged registration's is not the till's), and by the till's own id for
    // a write the app took but whose answer never came back.
    const stateOf = new Map<string, EventAttendeeView['syncState']>();
    for (const l of own) {
      if (l.otoappAttendeeId && inApp.has(l.otoappAttendeeId)) stateOf.set(l.otoappAttendeeId, 'synced');
      else if (inApp.has(l.id)) stateOf.set(l.id, l.syncState);
    }
    const attendees = [
      ...seam.map((r) => ({
        ...attendeeView(e, r, childById.get(r.childId), rowsOf.get(r.id) ?? [], q.date, posOf(e.id, r.id)),
        syncState: stateOf.get(r.id) ?? null,
      })),
      ...own
        .filter((l) => !inApp.has(l.id) && !(l.otoappAttendeeId && inApp.has(l.otoappAttendeeId)))
        .map((l) => unsyncedAttendeeView(e, l, q.date, posOf(e.id, l.id)))
        .filter((a): a is EventAttendeeView => a !== null),
    ];
    const nameOf = new Map(attendees.map((a) => [a.id, a.name]));
    const charges =
      e.type === 'party'
        ? own
            .filter((l) => l.billing === 'party_tab')
            .map((l) =>
              walkUpChargeOf(
                l,
                (l.writeback as DirectoryAttendeeBody | null)?.childFullName ??
                  nameOf.get(l.otoappAttendeeId ?? l.id) ??
                  'Guest',
              ),
            )
        : [];
    return eventView(e, attendees, charges, tab);
  });
}

/** The prototype's day order: by start time (`getEventsForDate`), then title for a stable tie. */
const byStartTime = (a: EventView, b: EventView) =>
  a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title);

/**
 * `GET /events` — the branch's events on a day (`getEventsForDate`): every
 * type, a camp on every day of its range (Q4), each with its children and the
 * day's check-in state and roster counts. Archived events are not listed.
 */
export async function eventsForDay(
  db: Exec,
  q: { operatorId: string; branchId: string; date?: string; type?: OtoEventType; now: Date },
): Promise<EventDayAnswer> {
  const clock = await branchClockOf(db, q.operatorId, q.branchId);
  const date = dayOf(clock, q.date, q.now);
  return seamRead(async () => {
    const events = (await listBranchEvents(db, { branchId: clock.id, from: date, to: date })).filter(
      (e) => eventListedOn(e, date) && (q.type === undefined || e.type === q.type),
    );
    const views = await withAttendees(db, clock.id, events, { date, checkinsOf: 'date' });
    return { branchId: clock.id, date, events: views.sort(byStartTime) };
  });
}

/**
 * `GET /events/passes` — what the till sells as an event pass on a day
 * (`getActiveEventPasses`): a camp running that day and a one-off event that
 * day or later, never a party, and only at a price. Sorted by date, then start
 * time. The children are not read: a pass card shows none.
 */
export async function eventPassesFor(
  db: Exec,
  q: { operatorId: string; branchId: string; date?: string; now: Date },
): Promise<EventPassesAnswer> {
  const clock = await branchClockOf(db, q.operatorId, q.branchId);
  const date = dayOf(clock, q.date, q.now);
  return seamRead(async () => {
    const events = await listBranchEvents(db, {
      branchId: clock.id,
      from: date,
      to: EVENTS_FAR_FUTURE,
    });
    const passes = events
      .map((e) => eventView(e, null))
      .filter((v) => eventPassOfferedOn(v, date))
      .sort((a, b) => a.startDate.localeCompare(b.startDate) || byStartTime(a, b));
    return { branchId: clock.id, date, passes };
  });
}

/**
 * `GET /events/:id` — one of the branch's events with every child and every
 * day's check-ins (`getEventById`); the buckets and counts are for `date`,
 * today's by default. An archived event is still answered by its id, marked.
 */
export async function eventById(
  db: Exec,
  q: { operatorId: string; branchId: string; eventId: string; date?: string; now: Date },
): Promise<EventDetailAnswer> {
  return (await eventByIdWithSeam(db, q)).answer;
}

/**
 * The same read, with the event as the OTO App's view holds it (`seam`: before
 * the till's edits it has not taken are laid over it), so a caller that needs
 * both reads the view once (SCRUM-1200: the party page's first read).
 */
export async function eventByIdWithSeam(
  db: Exec,
  q: { operatorId: string; branchId: string; eventId: string; date?: string; now: Date },
): Promise<{ answer: EventDetailAnswer; seam: SeamEvent }> {
  const clock = await branchClockOf(db, q.operatorId, q.branchId);
  const date = dayOf(clock, q.date, q.now);
  return seamRead(async () => {
    const event = await getBranchEvent(db, { branchId: clock.id, eventId: q.eventId });
    if (!event) throw errors.notFound('Event not found');
    const [view] = await withAttendees(db, clock.id, [event], { date, checkinsOf: 'all' });
    return { answer: { branchId: clock.id, date, event: view! }, seam: event };
  });
}

/**
 * `GET /events/:id/roster` — one event's roster on a day: its children with
 * that day's check-ins, the headline counts and the four groups, in the
 * roster's order (`groupAttendees`, `computeRosterStats`).
 */
export async function eventRoster(
  db: Exec,
  q: { operatorId: string; branchId: string; eventId: string; date?: string; now: Date },
): Promise<EventRosterAnswer> {
  const clock = await branchClockOf(db, q.operatorId, q.branchId);
  const date = dayOf(clock, q.date, q.now);
  return seamRead(async () => {
    const event = await getBranchEvent(db, { branchId: clock.id, eventId: q.eventId });
    if (!event) throw errors.notFound('Event not found');
    const [view] = await withAttendees(db, clock.id, [event], { date, checkinsOf: 'date' });
    const attendees = view!.attendees ?? [];
    const idsIn = (bucket: EventRosterBucket) =>
      attendees.filter((a) => a.bucket === bucket).map((a) => a.id);
    return {
      branchId: clock.id,
      date,
      event: view!,
      stats: view!.roster ?? eventRosterStats([]),
      groups: {
        in: idsIn('in'),
        out: idsIn('out'),
        outstanding: idsIn('outstanding'),
        notToday: idsIn('notToday'),
      },
    };
  });
}

// --- The box's copy -------------------------------------------------------------

/**
 * THE `events` CACHE SCOPE'S ONE ITEM: the branch's events on its business day,
 * as a box holds them for the offline path — the same day's list the till
 * reads (`eventsForDay`), cut down to what a counter needs to find a child,
 * refuse a second check-in and print the bands with no internet. No phone, no
 * emergency contact, no party bill. Its version is over the day and the
 * events, never over when it was built, so an unchanged day is an unchanged
 * copy.
 */
export async function eventsCacheItem(
  db: Exec,
  scope: { operatorId: string; branchId: string },
  now: Date,
): Promise<EventsCacheItem> {
  const day = await eventsForDay(db, { operatorId: scope.operatorId, branchId: scope.branchId, now });
  // S2-20 E3 — the bands behind the day's POS check-ins, by id: the codes are
  // in the box's `bands` copy, which a reprint and a food counter read offline.
  const bandsOf = new Map(
    (
      await checkinsOfEvents(db, { branchId: day.branchId, eventIds: day.events.map((e) => e.id), date: day.date })
    ).map((c) => [c.row.id, { kidBandId: c.row.kidBandId, parentBandId: c.row.parentBandId }]),
  );
  const events: EventsCacheItem['events'] = day.events.map((e) => ({
    id: e.id,
    type: e.type,
    status: e.status,
    title: e.title,
    startDate: e.startDate,
    endDate: e.endDate,
    startTime: e.startTime,
    endTime: e.endTime,
    location: e.location,
    entryPrice: e.entryPrice,
    attendees: (e.attendees ?? []).map((a) => {
      const onDate = a.checkins.find((c) => c.date === day.date) ?? null;
      return {
        id: a.id,
        name: a.name,
        age: a.age,
        allergy: a.allergy,
        dietary: a.dietary,
        parentName: a.parentName,
        parentAttending: a.parentAttending,
        attendsOnDate: a.attendsOnDate,
        ...(e.type === 'camp' && !a.attendsAllDays ? { attendanceDays: a.attendanceDays } : {}),
        bucket: a.bucket,
        checkin: onDate
          ? {
              status: onDate.status,
              checkedInAt: onDate.checkedInAt,
              checkedOutAt: onDate.checkedOutAt,
              posCheckinId: onDate.posCheckinId,
              kidBandId: onDate.posCheckinId ? (bandsOf.get(onDate.posCheckinId)?.kidBandId ?? null) : null,
              parentBandId: onDate.posCheckinId ? (bandsOf.get(onDate.posCheckinId)?.parentBandId ?? null) : null,
            }
          : null,
      };
    }),
  }));
  const version = createHash('sha256')
    .update(JSON.stringify({ date: day.date, events }))
    .digest('hex')
    .slice(0, 16);
  return { branchId: day.branchId, date: day.date, version, generatedAt: now.toISOString(), events };
}

export interface EventsCacheRefreshDetail extends Record<string, unknown> {
  branches: number;
  events: number;
  attendees: number;
}

/**
 * `job:events.cache_refresh` — TODAY'S EVENTS, BUILT FOR THE BOXES (plan §5,
 * §10, hazard H19).
 *
 * On the rollup cadence, every live branch's box copy is built exactly as a
 * box is served it (`eventsCacheItem`), from the OTO App's seam. A box serves
 * its counter from the copy it last pulled; what makes that copy stale is the
 * seam it is built from failing — a view dropped by an app release, the
 * post-import grants missing — and the box's own pull leaves the scope out
 * rather than failing a whole cache pull over it (`cacheBundle`). This job is
 * where that failure is loud: it fails, the watchdog raises `ops.failing`
 * after three ticks in a row, and a job that stops running at all raises
 * `ops.missing` against the expectation registering it wrote. Counts only in
 * its detail, never a name.
 */
export async function runEventsCacheRefresh(db: Exec, now: Date): Promise<EventsCacheRefreshDetail> {
  const branches = await db
    .select({ id: branch.id, operatorId: branch.operatorId })
    .from(branch)
    .where(isNull(branch.archivedAt));
  const detail: EventsCacheRefreshDetail = { branches: 0, events: 0, attendees: 0 };
  for (const b of branches) {
    const item = await eventsCacheItem(db, { operatorId: b.operatorId, branchId: b.id }, now);
    detail.branches += 1;
    detail.events += item.events.length;
    detail.attendees += item.events.reduce((n, e) => n + e.attendees.length, 0);
  }
  return detail;
}
