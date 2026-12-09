import { sql } from 'drizzle-orm';
import { isIsoDate } from '@oto/shared';
import type { Exec } from './tx';

/**
 * THE POS'S ONLY WINDOW ON THE OTO APP'S EVENTS — read-only (events-kiosk PLAN
 * s8 round 0, hazard H1).
 *
 * The OTO App is the master of every event, camp, party, registration and
 * check-in (PLAN Q1, conflict C10). The POS reads them through the four views
 * the app's own migrator publishes in schema `otoapp_v`
 * (`apps/oto-app/migrations/0004_otoapp_v_views.sql`) and writes back only
 * through the app's directory API. It never names an `otoapp` event table, and
 * `test/otoapp-events-seam.test.ts` holds this file — and every other file in
 * `src` — to that by reading the source: this is the only file that may name
 * `otoapp_v`, and it may only read.
 *
 * EVERY READ IS FENCED BY THE PLATFORM BRANCH. The views carry `branch_id`,
 * the platform branch an event's app branch is mapped to (SCRUM-268); an event
 * at an unmapped app branch has no row at all. A platform branch belongs to one
 * operator, so filtering on it is also the tenant fence: a caller that passes
 * its own branch cannot read another operator's events, attendees or children.
 * Callers pass the branch their permission was checked against — never one
 * taken from a request body.
 *
 * A deployment without the OTO App has schema `otoapp` (platform migration
 * 0008) and no `otoapp_v`; every read here then answers empty rather than
 * failing, the way `otoAppBranchesInstalled` does for the branch seam. A
 * deployment that HAS the seam but has not granted this role USAGE on
 * `otoapp_v` and SELECT on its views (the post-import step's grants) is not
 * answered empty: that would tell a till "no events today" when there are. It
 * gets an `OtoAppSeamNotGrantedError` naming the missing grant instead.
 *
 * Dates are the `yyyy-MM-dd` strings the app stores and the platform's
 * business dates are; money is satang; timestamps are real instants.
 */

export type SeamEventType = 'party' | 'camp' | 'event';

export interface SeamEvent {
  id: string;
  branchId: string;
  type: SeamEventType;
  /** The OTO App's own type: birthday, private_event, school_group, other, studio_event, workshop or camp. */
  appEventType: string;
  title: string;
  status: string;
  archived: boolean;
  startDate: string;
  /** A camp's last day; null for an open-ended camp. A one-day event's own date. */
  endDate: string | null;
  cancelledDays: string[];
  startTime: string;
  endTime: string | null;
  location: string | null;
  expectedKids: number | null;
  expectedAdults: number | null;
  entryPriceWeekdaySatang: number | null;
  entryPriceWeekendSatang: number | null;
  childName: string | null;
  kidTurningAge: number | null;
  bookingName: string | null;
  parentName: string | null;
  parentPhone: string | null;
  activities: string | null;
  decoration: string | null;
  totalValueSatang: number | null;
  depositSatang: number | null;
  depositDate: string | null;
  /**
   * S2-20 E4 — when the OTO App last changed the event. A till's edit made
   * before it is refused by the app (its later change stands), so it is not
   * shown over it either. Optional so a seam event built by hand still types.
   */
  updatedAt?: Date | null;
  /**
   * SCRUM-1200 — the OTO App's booking number (`B-1001`) and the host's answer
   * to "who pays for what guests order during the party?", for a party booked at the POS.
   * Optional so a seam event built by hand still types.
   */
  bookingNumber?: string | null;
  guestOrdersPaidBy?: 'guests_pay' | 'host_pays' | null;
}

export interface SeamAttendee {
  id: string;
  eventId: string;
  eventType: SeamEventType;
  recordKind: 'camp_registration' | 'event_attendee';
  childId: string;
  childName: string;
  parentName: string | null;
  parentPhone: string | null;
  parentAttending: boolean;
  attendanceDays: string[];
  /** The app's camp rule: a registration that names no day attends every day. */
  attendsAllDays: boolean;
  notes: string | null;
  isOneTime: boolean;
  source: string | null;
}

export interface SeamAttendance {
  id: string;
  checkinRef: string | null;
  attendeeId: string;
  eventId: string;
  recordKind: 'camp_registration' | 'event_attendee';
  attendanceDate: string;
  status: 'waiting' | 'checked_in' | 'checked_out';
  checkedInAt: Date | null;
  checkedInBy: string | null;
  checkedOutAt: Date | null;
  checkedOutBy: string | null;
  /**
   * When the app last changed this row. For a day the app's own "Undo check-in"
   * set back to "waiting", no earlier than that undo.
   */
  updatedAt: Date | null;
}

export interface SeamChild {
  id: string;
  eventId: string;
  recordKind: 'camp_registration' | 'event_attendee';
  childName: string;
  dateOfBirth: string | null;
  ageYears: number | null;
  language: string | null;
  allergies: string | null;
  allergyNotes: string | null;
  foodRestrictions: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** int8 arrives from the driver as a string. */
const money = (value: string | number | null): number | null =>
  value === null ? null : Number(value);

/**
 * The four views, always schema-qualified: a bare `event_attendees` is also
 * the name of the app's table, which the H1 grep rightly refuses here.
 */
const SEAM_VIEWS = [
  'otoapp_v.events',
  'otoapp_v.event_attendees',
  'otoapp_v.event_attendance',
  'otoapp_v.children',
] as const;

/**
 * The seam is on this database but this role may not read it: the deployment
 * is missing the post-import grants (USAGE on `otoapp_v`, SELECT on its
 * views). A fault to fix, never "no events".
 */
export class OtoAppSeamNotGrantedError extends Error {
  readonly code = 'otoapp_seam_not_granted';
  constructor(readonly missing: string[]) {
    super(
      `The OTO App events seam is installed but this database role lacks ${missing.join(', ')}; ` +
        'apply the post-import grants for schema otoapp_v',
    );
    this.name = 'OtoAppSeamNotGrantedError';
  }
}

/**
 * Is the seam on this database, and may this role read it?
 *
 * - No schema `otoapp_v`, or the schema with no views in it yet: false, and
 *   every read answers empty.
 * - The seam is there but a grant is missing: `OtoAppSeamNotGrantedError`.
 *
 * Asked through catalog functions only, so the check itself never raises:
 * `to_regclass` on a schema this role has no USAGE on raises "permission
 * denied for schema" (42501) rather than answering null, which would turn the
 * absent-or-not question into a failed read — and inside a transaction, a
 * failed transaction.
 */
export async function otoAppEventsInstalled(exec: Exec): Promise<boolean> {
  const schema = await exec.execute<{ usage: boolean | null }>(
    sql`select has_schema_privilege(to_regnamespace('otoapp_v')::oid, 'USAGE') as usage`,
  );
  const usage = schema.rows[0]?.usage ?? null;
  if (usage === null) return false;
  if (!usage) throw new OtoAppSeamNotGrantedError(['USAGE on schema otoapp_v']);
  // USAGE is held, so naming a relation in the schema can no longer raise. A
  // view that is missing answers null; one this role may not read, false.
  const views = await exec.execute<{ readable: Array<boolean | null> }>(
    sql`select array[${sql.join(
      SEAM_VIEWS.map((view) => sql`has_table_privilege(to_regclass(${view})::oid, 'SELECT')`),
      sql`, `,
    )}] as readable`,
  );
  const readable = views.rows[0]?.readable ?? [];
  // `otoapp_v.events` absent: a schema made ahead of the app's migrator, not a seam yet.
  if (readable[0] === null || readable[0] === undefined) return false;
  const missing = SEAM_VIEWS.filter((_, i) => readable[i] !== true);
  if (missing.length > 0) {
    throw new OtoAppSeamNotGrantedError(missing.map((view) => `SELECT on ${view}`));
  }
  return true;
}

type EventRow = {
  id: string;
  branch_id: string;
  type: SeamEventType;
  app_event_type: string;
  title: string;
  status: string;
  archived: boolean;
  start_date: string;
  end_date: string | null;
  cancelled_days: string[];
  start_time: string;
  end_time: string | null;
  location: string | null;
  expected_kids: number | null;
  expected_adults: number | null;
  entry_price_weekday_satang: string | null;
  entry_price_weekend_satang: string | null;
  child_name: string | null;
  kid_turning_age: number | null;
  booking_name: string | null;
  parent_name: string | null;
  parent_phone: string | null;
  activities: string | null;
  decoration: string | null;
  total_value_satang: string | null;
  deposit_satang: string | null;
  deposit_date: string | null;
  updated_at: Date | string | null;
  /** SCRUM-1200 — read tolerantly (`to_jsonb(ev) ->> …`): null before the OTO App's migration 0074. */
  booking_number: string | null;
  guest_orders_paid_by: string | null;
};

const EVENT_COLUMNS =
  sql.raw(`id, branch_id, type, app_event_type, title, status, archived, start_date,
  end_date, cancelled_days, start_time, end_time, location, expected_kids, expected_adults,
  entry_price_weekday_satang, entry_price_weekend_satang, child_name, kid_turning_age, booking_name,
  parent_name, parent_phone, activities, decoration, total_value_satang, deposit_satang, deposit_date,
  updated_at,
  to_jsonb(ev) ->> 'booking_number' as booking_number,
  to_jsonb(ev) ->> 'guest_orders_paid_by' as guest_orders_paid_by`);

/**
 * S2-20 E5 (closing audit, f; the plan's robustness note) — A STRAY DATE DROPS
 * ITS ROW, NEVER THE DAY. The views pass the OTO App's dates through as the
 * free text the app stores; every production date conforms today, but one that
 * does not — `7/10/2026`, `2026-10-7` — would reach an answer whose shape says
 * `yyyy-mm-dd`, and the whole day's list, passes list or box copy would fail
 * with it. Such an event is left out of every read here (and one asked for by
 * id is not found), so the rest of the day still answers.
 */
const datedSoundly = (r: Pick<EventRow, 'start_date' | 'end_date'>): boolean =>
  typeof r.start_date === 'string' &&
  isIsoDate(r.start_date) &&
  (r.end_date === null || (typeof r.end_date === 'string' && isIsoDate(r.end_date)));

const toEvent = (r: EventRow): SeamEvent => ({
  id: r.id,
  branchId: r.branch_id,
  type: r.type,
  appEventType: r.app_event_type,
  title: r.title,
  status: r.status,
  archived: r.archived,
  startDate: r.start_date,
  endDate: r.end_date,
  cancelledDays: r.cancelled_days,
  startTime: r.start_time,
  endTime: r.end_time,
  location: r.location,
  expectedKids: r.expected_kids,
  expectedAdults: r.expected_adults,
  entryPriceWeekdaySatang: money(r.entry_price_weekday_satang),
  entryPriceWeekendSatang: money(r.entry_price_weekend_satang),
  childName: r.child_name,
  kidTurningAge: r.kid_turning_age,
  bookingName: r.booking_name,
  parentName: r.parent_name,
  parentPhone: r.parent_phone,
  activities: r.activities,
  decoration: r.decoration,
  totalValueSatang: money(r.total_value_satang),
  depositSatang: money(r.deposit_satang),
  depositDate: r.deposit_date,
  updatedAt: r.updated_at === null ? null : new Date(r.updated_at),
  bookingNumber: r.booking_number ?? null,
  guestOrdersPaidBy:
    r.guest_orders_paid_by === 'guests_pay' || r.guest_orders_paid_by === 'host_pays' ? r.guest_orders_paid_by : null,
});

/**
 * The branch's events that touch the days `from`..`to` (inclusive): a one-day
 * event on one of them, a camp whose range overlaps them — an open-ended camp
 * from its first day on. Archived events are left out. Which of these a screen
 * shows on which day (a camp on every day of its range, PLAN Q4) is the
 * caller's rule, not this read's.
 */
export async function listBranchEvents(
  exec: Exec,
  q: { branchId: string; from: string; to: string },
): Promise<SeamEvent[]> {
  if (!UUID.test(q.branchId) || !DATE.test(q.from) || !DATE.test(q.to)) return [];
  if (!(await otoAppEventsInstalled(exec))) return [];
  const res = await exec.execute<EventRow>(sql`
    select ${EVENT_COLUMNS}
      from otoapp_v.events ev
     where branch_id = ${q.branchId}::uuid
       and not archived
       and start_date <= ${q.to}
       and (end_date is null or end_date >= ${q.from})
     order by start_date, start_time, title`);
  return res.rows.filter(datedSoundly).map(toEvent);
}

/** One event of the branch, archived or not; null when it is not this branch's. */
export async function getBranchEvent(
  exec: Exec,
  q: { branchId: string; eventId: string },
): Promise<SeamEvent | null> {
  if (!UUID.test(q.branchId) || !UUID.test(q.eventId)) return null;
  if (!(await otoAppEventsInstalled(exec))) return null;
  const res = await exec.execute<EventRow>(sql`
    select ${EVENT_COLUMNS}
      from otoapp_v.events ev
     where branch_id = ${q.branchId}::uuid and id = ${q.eventId}::uuid`);
  const row = res.rows[0];
  return row && datedSoundly(row) ? toEvent(row) : null;
}

/**
 * SCRUM-822 — one event by id, at whichever of these branches holds it,
 * archived or not; null when none of them does. For the OTO App's server,
 * which names an event and not a branch: the caller passes every branch of
 * its key's operator, so the fence is the same tenant fence as every read
 * here — another operator's event has no row.
 */
export async function getEventAtBranches(
  exec: Exec,
  q: { branchIds: readonly string[]; eventId: string },
): Promise<SeamEvent | null> {
  const branchIds = q.branchIds.filter((id) => UUID.test(id));
  if (!UUID.test(q.eventId) || branchIds.length === 0) return null;
  if (!(await otoAppEventsInstalled(exec))) return null;
  const res = await exec.execute<EventRow>(sql`
    select ${EVENT_COLUMNS}
      from otoapp_v.events ev
     where id = ${q.eventId}::uuid and branch_id in (${uuidList(branchIds)})`);
  const row = res.rows[0];
  return row && datedSoundly(row) ? toEvent(row) : null;
}

/**
 * SCRUM-820 — where an event stands in the Events module, for a caller that
 * holds its id (the inbox conversation it was booked from) and must not go on
 * offering an event that is no longer there:
 *
 *  - `live` or `archived`: the event is at one of these branches;
 *  - `gone`: the seam is installed and readable and holds no event of that id
 *    at any branch — deleted in the app (or moved to an app branch the
 *    platform has no branch for, which the views leave out the same way);
 *  - `unknown`: nothing definite can be said — a deployment without the seam,
 *    an id that is no uuid, or an event of that id at a branch that is not one
 *    of these. A caller treats it as "still there".
 *
 * A read that fails throws, as every read here does; the caller decides, and
 * a failure is never `gone`. The caller passes every branch of its operator:
 * only the standing of its own event is ever said.
 */
export type SeamEventStanding = 'live' | 'archived' | 'gone' | 'unknown';

export async function eventStandingAtBranches(
  exec: Exec,
  q: { branchIds: readonly string[]; eventId: string },
): Promise<SeamEventStanding> {
  const branchIds = new Set(q.branchIds.filter((id) => UUID.test(id)).map((id) => id.toLowerCase()));
  if (!UUID.test(q.eventId) || branchIds.size === 0) return 'unknown';
  if (!(await otoAppEventsInstalled(exec))) return 'unknown';
  const res = await exec.execute<{ branch_id: string | null; archived: boolean }>(sql`
    select branch_id, archived
      from otoapp_v.events
     where id = ${q.eventId}::uuid`);
  if (res.rows.length === 0) return 'gone';
  const own = res.rows.find((r) => r.branch_id !== null && branchIds.has(String(r.branch_id).toLowerCase()));
  if (!own) return 'unknown';
  return own.archived ? 'archived' : 'live';
}

/** The children registered on one of the branch's events. */
export async function listEventAttendees(
  exec: Exec,
  q: { branchId: string; eventId: string },
): Promise<SeamAttendee[]> {
  if (!UUID.test(q.eventId)) return [];
  return listAttendeesOfEvents(exec, { branchId: q.branchId, eventIds: [q.eventId] });
}

/** `sql` for `(id, id, …)`, the ids already checked to be uuids. */
const uuidList = (ids: readonly string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

/**
 * Some of the branch's events by id, archived or not, in one read — an id that
 * is not one of this branch's events has no row. S2-20 E4: End of Day asks
 * which day each paid party is held on, as the OTO App holds it when the day
 * is read (the prototype's `getPartiesForDate`).
 */
export async function getBranchEvents(
  exec: Exec,
  q: { branchId: string; eventIds: readonly string[] },
): Promise<SeamEvent[]> {
  const eventIds = [...new Set(q.eventIds.filter((id) => UUID.test(id)))];
  if (!UUID.test(q.branchId) || eventIds.length === 0) return [];
  if (!(await otoAppEventsInstalled(exec))) return [];
  const res = await exec.execute<EventRow>(sql`
    select ${EVENT_COLUMNS}
      from otoapp_v.events ev
     where branch_id = ${q.branchId}::uuid and id in (${uuidList(eventIds)})`);
  return res.rows.filter(datedSoundly).map(toEvent);
}

/**
 * The children registered on some of the branch's events, in one read — what
 * a day's list needs (S2-20 E1), where one read per event would be a round of
 * queries per camp. Ordered by event, then as `listEventAttendees` orders.
 */
export async function listAttendeesOfEvents(
  exec: Exec,
  q: { branchId: string; eventIds: readonly string[] },
): Promise<SeamAttendee[]> {
  const eventIds = q.eventIds.filter((id) => UUID.test(id));
  if (!UUID.test(q.branchId) || eventIds.length === 0) return [];
  if (!(await otoAppEventsInstalled(exec))) return [];
  const res = await exec.execute<{
    id: string;
    event_id: string;
    event_type: SeamEventType;
    record_kind: SeamAttendee['recordKind'];
    child_id: string;
    child_name: string;
    parent_name: string | null;
    parent_phone: string | null;
    parent_attending: boolean;
    attendance_days: string[];
    attends_all_days: boolean;
    notes: string | null;
    is_one_time: boolean;
    source: string | null;
  }>(sql`
    select id, event_id, event_type, record_kind, child_id, child_name, parent_name, parent_phone,
           parent_attending, attendance_days, attends_all_days, notes, is_one_time, source
      from otoapp_v.event_attendees
     where branch_id = ${q.branchId}::uuid and event_id in (${uuidList(eventIds)})
     order by event_id, child_name, id`);
  return res.rows.map((r) => ({
    id: r.id,
    eventId: r.event_id,
    eventType: r.event_type,
    recordKind: r.record_kind,
    childId: r.child_id,
    childName: r.child_name,
    parentName: r.parent_name,
    parentPhone: r.parent_phone,
    parentAttending: r.parent_attending,
    attendanceDays: r.attendance_days,
    attendsAllDays: r.attends_all_days,
    notes: r.notes,
    isOneTime: r.is_one_time,
    source: r.source,
  }));
}

/** The per-day check-in state of one of the branch's events, for one day or all of them. */
export async function listEventAttendance(
  exec: Exec,
  q: { branchId: string; eventId: string; date?: string },
): Promise<SeamAttendance[]> {
  if (!UUID.test(q.eventId)) return [];
  return listAttendanceOfEvents(exec, { branchId: q.branchId, eventIds: [q.eventId], date: q.date });
}

/**
 * The per-day check-in state of some of the branch's events, in one read, for
 * one day or all of them. Ordered by event, then as `listEventAttendance`
 * orders.
 */
export async function listAttendanceOfEvents(
  exec: Exec,
  q: { branchId: string; eventIds: readonly string[]; date?: string },
): Promise<SeamAttendance[]> {
  const eventIds = q.eventIds.filter((id) => UUID.test(id));
  if (!UUID.test(q.branchId) || eventIds.length === 0) return [];
  if (q.date !== undefined && !DATE.test(q.date)) return [];
  if (!(await otoAppEventsInstalled(exec))) return [];
  const res = await exec.execute<{
    id: string;
    checkin_ref: string | null;
    attendee_id: string;
    event_id: string;
    record_kind: SeamAttendance['recordKind'];
    attendance_date: string;
    status: SeamAttendance['status'];
    checked_in_at: Date | string | null;
    checked_in_by: string | null;
    checked_out_at: Date | string | null;
    checked_out_by: string | null;
    updated_at: Date | string | null;
  }>(sql`
    select id, checkin_ref, attendee_id, event_id, record_kind, attendance_date, status,
           checked_in_at, checked_in_by, checked_out_at, checked_out_by, updated_at
      from otoapp_v.event_attendance
     where branch_id = ${q.branchId}::uuid and event_id in (${uuidList(eventIds)})
       ${q.date === undefined ? sql`` : sql`and attendance_date = ${q.date}`}
     order by event_id, attendance_date, attendee_id`);
  const instant = (v: Date | string | null) => (v === null ? null : new Date(v));
  return res.rows.map((r) => ({
    id: r.id,
    checkinRef: r.checkin_ref,
    attendeeId: r.attendee_id,
    eventId: r.event_id,
    recordKind: r.record_kind,
    attendanceDate: r.attendance_date,
    status: r.status,
    checkedInAt: instant(r.checked_in_at),
    checkedInBy: r.checked_in_by,
    checkedOutAt: instant(r.checked_out_at),
    checkedOutBy: r.checked_out_by,
    updatedAt: instant(r.updated_at),
  }));
}

/** The children behind some of the branch's registrations, by registration id. */
export async function listSeamChildren(
  exec: Exec,
  q: { branchId: string; ids: string[] },
): Promise<SeamChild[]> {
  const ids = q.ids.filter((id) => UUID.test(id));
  if (!UUID.test(q.branchId) || ids.length === 0) return [];
  if (!(await otoAppEventsInstalled(exec))) return [];
  const res = await exec.execute<{
    id: string;
    event_id: string;
    record_kind: SeamChild['recordKind'];
    child_name: string;
    date_of_birth: string | null;
    age_years: number | null;
    language: string | null;
    allergies: string | null;
    allergy_notes: string | null;
    food_restrictions: string | null;
    guardian_name: string | null;
    guardian_phone: string | null;
  }>(sql`
    select id, event_id, record_kind, child_name, date_of_birth, age_years, language, allergies,
           allergy_notes, food_restrictions, guardian_name, guardian_phone
      from otoapp_v.children
     where branch_id = ${q.branchId}::uuid
       and id in (${uuidList(ids)})
     order by child_name, id`);
  return res.rows.map((r) => ({
    id: r.id,
    eventId: r.event_id,
    recordKind: r.record_kind,
    childName: r.child_name,
    dateOfBirth: r.date_of_birth,
    ageYears: r.age_years,
    language: r.language,
    allergies: r.allergies,
    allergyNotes: r.allergy_notes,
    foodRestrictions: r.food_restrictions,
    guardianName: r.guardian_name,
    guardianPhone: r.guardian_phone,
  }));
}

// --- The party plans (SCRUM-804) -------------------------------------------------

/**
 * `otoapp_v.event_packages` — the plan the OTO App publishes for a party with a
 * package (SCRUM-803): the package's limits and prices, the counts, the
 * add-ons, the entertainment, the set menu, the bar items, the food times and
 * the settlement. A later view than the four above, so it is asked about on its
 * own: a deployment whose app has not published it yet has events and no
 * plans, and every events read goes on answering as before.
 */
const PACKAGES_VIEW = 'otoapp_v.event_packages';

/** The refusal a plan read that is not granted makes, naming the grant, as the events reads do. */
export function eventPackagesNotGranted(): OtoAppSeamNotGrantedError {
  return new OtoAppSeamNotGrantedError([`SELECT on ${PACKAGES_VIEW}`]);
}

/** `ready`, or why the plans cannot be read: the view is not here, or this role may not read it. */
export type EventPackagesSeam = 'ready' | 'missing' | 'not_granted';

export async function otoAppEventPackagesSeam(exec: Exec): Promise<EventPackagesSeam> {
  const schema = await exec.execute<{ usage: boolean | null }>(
    sql`select has_schema_privilege(to_regnamespace('otoapp_v')::oid, 'USAGE') as usage`,
  );
  const usage = schema.rows[0]?.usage ?? null;
  if (usage === null) return 'missing';
  if (!usage) return 'not_granted';
  const view = await exec.execute<{ readable: boolean | null }>(
    sql`select has_table_privilege(to_regclass(${PACKAGES_VIEW})::oid, 'SELECT') as readable`,
  );
  const readable = view.rows[0]?.readable ?? null;
  if (readable === null) return 'missing';
  return readable ? 'ready' : 'not_granted';
}

/** One party's plan row as the view holds it: dates and times as text, the rest the app's jsonb. */
export interface SeamEventPackage {
  eventId: string;
  branchId: string;
  partyDate: string | null;
  startTime: string | null;
  endTime: string | null;
  package: unknown;
  counts: unknown;
  addOns: unknown;
  entertainment: unknown;
  setMenu: unknown;
  barItems: unknown;
  kitchen: unknown;
  settlement: unknown;
  /** SCRUM-906: the whole kitchen plan (app migration 0050); null from a view without it. */
  kitchenPlan: unknown;
  /** SCRUM-1100 (H3): the programme rows (app migration 0065); null from a view without them. */
  programme?: unknown;
}

/**
 * The plan of one of the branch's parties, or null when it has none. Fenced
 * by the platform branch as every read here is; `seam` says when the view
 * itself could not be read.
 */
export async function getEventPackage(
  exec: Exec,
  q: { branchId: string; eventId: string },
): Promise<{ seam: EventPackagesSeam; row: SeamEventPackage | null }> {
  if (!UUID.test(q.branchId) || !UUID.test(q.eventId)) return { seam: 'ready', row: null };
  const seam = await otoAppEventPackagesSeam(exec);
  if (seam !== 'ready') return { seam, row: null };
  const res = await exec.execute<{
    event_id: string;
    branch_id: string;
    party_date: string | null;
    start_time: string | null;
    end_time: string | null;
    package: unknown;
    counts: unknown;
    add_ons: unknown;
    entertainment: unknown;
    set_menu: unknown;
    bar_items: unknown;
    kitchen: unknown;
    settlement: unknown;
    kitchen_plan: unknown;
    programme: unknown;
  }>(sql`
    select event_id::text as event_id, core_branch_id::text as branch_id, party_date::text as party_date,
           start_time::text as start_time, end_time::text as end_time, package, counts, add_ons,
           entertainment, set_menu, bar_items, kitchen, settlement,
           -- SCRUM-906: the whole kitchen plan of app migration 0050; null on a view of before, so the api
           -- may go out before or after the app.
           to_jsonb(ep) -> 'kitchen_plan' as kitchen_plan,
           -- SCRUM-1100 (H3): the programme rows of app migration 0065; null on a view of before.
           to_jsonb(ep) -> 'programme' as programme
      from otoapp_v.event_packages ep
     where core_branch_id = ${q.branchId}::uuid and lower(event_id::text) = ${q.eventId.toLowerCase()}
     limit 1`);
  const r = res.rows[0];
  if (!r) return { seam, row: null };
  return {
    seam,
    row: {
      eventId: r.event_id,
      branchId: r.branch_id,
      partyDate: r.party_date,
      startTime: r.start_time,
      endTime: r.end_time,
      package: r.package,
      counts: r.counts,
      addOns: r.add_ons,
      entertainment: r.entertainment,
      setMenu: r.set_menu,
      barItems: r.bar_items,
      kitchen: r.kitchen,
      settlement: r.settlement,
      kitchenPlan: r.kitchen_plan,
      programme: r.programme,
    },
  };
}

/**
 * SCRUM-805 — every plan of the branch's parties on one day, in one read, for
 * the slips job: the parties whose kitchen and bar slips may be due. Read as
 * `getEventPackage` reads one; a deployment without the view answers none, and
 * one whose role may not read it is refused naming the grant, so the job that
 * asks fails loudly rather than printing nothing.
 */
export async function listEventPackagesOn(
  exec: Exec,
  q: { branchId: string; date: string },
): Promise<SeamEventPackage[]> {
  if (!UUID.test(q.branchId) || !DATE.test(q.date)) return [];
  const seam = await otoAppEventPackagesSeam(exec);
  if (seam === 'missing') return [];
  if (seam === 'not_granted') throw eventPackagesNotGranted();
  const res = await exec.execute<{
    event_id: string;
    branch_id: string;
    party_date: string | null;
    start_time: string | null;
    end_time: string | null;
    package: unknown;
    counts: unknown;
    add_ons: unknown;
    entertainment: unknown;
    set_menu: unknown;
    bar_items: unknown;
    kitchen: unknown;
    settlement: unknown;
    kitchen_plan: unknown;
    programme: unknown;
  }>(sql`
    select event_id::text as event_id, core_branch_id::text as branch_id, party_date::text as party_date,
           start_time::text as start_time, end_time::text as end_time, package, counts, add_ons,
           entertainment, set_menu, bar_items, kitchen, settlement,
           -- SCRUM-906: the whole kitchen plan of app migration 0050; null on a view of before, so the api
           -- may go out before or after the app.
           to_jsonb(ep) -> 'kitchen_plan' as kitchen_plan,
           -- SCRUM-1100 (H3): the programme rows of app migration 0065; null on a view of before.
           to_jsonb(ep) -> 'programme' as programme
      from otoapp_v.event_packages ep
     where core_branch_id = ${q.branchId}::uuid and party_date = ${q.date}::date
     order by start_time nulls last, event_id`);
  return res.rows.map((r) => ({
    eventId: r.event_id,
    branchId: r.branch_id,
    partyDate: r.party_date,
    startTime: r.start_time,
    endTime: r.end_time,
    package: r.package,
    counts: r.counts,
    addOns: r.add_ons,
    entertainment: r.entertainment,
    setMenu: r.set_menu,
    barItems: r.bar_items,
    kitchen: r.kitchen,
    settlement: r.settlement,
    kitchenPlan: r.kitchen_plan,
    programme: r.programme,
  }));
}

// --- The money read (SCRUM-1129) ----------------------------------------------------

/**
 * SCRUM-1129 — every column of `otoapp_v.event_packages` a party's price is
 * worked out from (`partyPlanOfRow` in `party-plan.ts`), named one by one, in
 * the order the money read asks for them: the party, the package and the
 * counts, the add-ons and the shows, the set menu and the bar (a view without
 * the whole kitchen plan), the food times, the deposit, and the whole kitchen
 * plan, whose EXTRA lines and party-only items are charged. Not `programme`:
 * only the party page reads it, and no price does.
 */
export const EVENT_PACKAGE_MONEY_COLUMNS = [
  'event_id',
  'core_branch_id',
  'party_date',
  'start_time',
  'end_time',
  'package',
  'counts',
  'add_ons',
  'entertainment',
  'set_menu',
  'bar_items',
  'kitchen',
  'settlement',
  'kitchen_plan',
] as const;

/**
 * SCRUM-1129 — THE MONEY READ: the plan rows of many of one park's parties, in
 * one read, for the Events page's figures (`partyBillingBatchForOtoApp`).
 *
 * Measured on staging (3 December 2026; docs/qa/proof-2026-12-03/SCRUM-1129):
 * a row of the view takes a millisecond or two to work out, but Postgres's JIT
 * compiler first spends 0.3 to 2.8 s compiling the query, because the planner
 * prices each JSON list of the kitchen plan at a hundred rows and the read's
 * estimated cost passes `jit_above_cost`; `getEventPackage`'s whole row
 * (`to_jsonb(ep)`) works every column out twice and adds the programme. So the
 * money read
 *   - names its columns one by one (`EVENT_PACKAGE_MONEY_COLUMNS`), never the
 *     whole row; `kitchen_plan` only where the view has it (null on a view of
 *     before, as `getEventPackage` reads it);
 *   - asks once for all the parties of the park it is given;
 *   - runs with the JIT compiler off for its own transaction (`set local`):
 *     the same plan and the same rows, without the compile.
 * Nothing is kept between reads. Each row is the one `getEventPackage` answers
 * for the party, without `programme`; `seam` is the view's standing, as there.
 * The kitchen's reads (`getEventPackage`, `listEventPackagesOn`) are unchanged.
 */
export async function listEventPackagesForMoney(
  exec: Exec,
  q: { branchId: string; eventIds: readonly string[] },
): Promise<{ seam: EventPackagesSeam; rows: Map<string, SeamEventPackage> }> {
  const rows = new Map<string, SeamEventPackage>();
  const ids = [...new Set(q.eventIds.filter((id) => UUID.test(id)).map((id) => id.toLowerCase()))];
  if (!UUID.test(q.branchId) || ids.length === 0) return { seam: 'ready', rows };
  const seam = await otoAppEventPackagesSeam(exec);
  if (seam !== 'ready') return { seam, rows };
  const res = await exec.transaction(async (tx) => {
    await tx.execute(sql`set local jit = off`);
    // Whether the view publishes the whole kitchen plan (app migration 0050), read off its row type.
    const shape = await tx.execute<{ kitchen_plan: boolean }>(
      sql`select to_jsonb(jsonb_populate_record(null::otoapp_v.event_packages, '{}'::jsonb)) ? 'kitchen_plan' as kitchen_plan`,
    );
    const kitchenPlan = shape.rows[0]?.kitchen_plan === true ? sql`kitchen_plan` : sql`null::jsonb`;
    return tx.execute<{
      event_id: string;
      branch_id: string;
      party_date: string | null;
      start_time: string | null;
      end_time: string | null;
      package: unknown;
      counts: unknown;
      add_ons: unknown;
      entertainment: unknown;
      set_menu: unknown;
      bar_items: unknown;
      kitchen: unknown;
      settlement: unknown;
      kitchen_plan: unknown;
    }>(sql`
      select event_id::text as event_id, core_branch_id::text as branch_id, party_date::text as party_date,
             start_time::text as start_time, end_time::text as end_time, package, counts, add_ons,
             entertainment, set_menu, bar_items, kitchen, settlement, ${kitchenPlan} as kitchen_plan
        from otoapp_v.event_packages
       where core_branch_id = ${q.branchId}::uuid and lower(event_id::text) in (${sql.join(
         ids.map((id) => sql`${id}`),
         sql`, `,
       )})`);
  });
  for (const r of res.rows) {
    const key = r.event_id.toLowerCase();
    if (rows.has(key)) continue;
    rows.set(key, {
      eventId: r.event_id,
      branchId: r.branch_id,
      partyDate: r.party_date,
      startTime: r.start_time,
      endTime: r.end_time,
      package: r.package,
      counts: r.counts,
      addOns: r.add_ons,
      entertainment: r.entertainment,
      setMenu: r.set_menu,
      barItems: r.bar_items,
      kitchen: r.kitchen,
      settlement: r.settlement,
      kitchenPlan: r.kitchen_plan,
    });
  }
  return { seam, rows };
}
