import type { Pool, PoolClient } from "pg";

/**
 * The directory API's two event writes (events-kiosk PLAN s8, round 0): add a
 * child to an event, and check an attendee in for a day.
 *
 * WHO CALLS THESE. The POS, writing back what happened at the till or the
 * door. This app stays the master of every registration and check-in (PLAN
 * Q1); the POS keeps a mirror and reads this app's state through the
 * `otoapp_v` views. So nothing here is a new rule: a camp child is added the
 * way the app's own one-time add adds one, and a check-in lands in the same
 * `camp_attendance` row the app's check-in screen writes.
 *
 * EVERY WRITE CARRIES THE CALLER'S OWN ID. The POS mints the attendee's id and
 * the check-in's id before it calls, and sends them again on a retry. The id
 * is looked up first, so a retry after a lost answer is a REPLAY — the stored
 * result comes back and nothing is written twice — and the same id offered for
 * a different event, attendee or day is refused rather than reused.
 *
 * THE TENANT IS THE KEY'S. Every lookup below is fenced by the tenant of the
 * directory key the request was authenticated with (`clientAuth.ts`), so an
 * event, attendee or booking in another tenant is "not found", exactly like
 * one that does not exist.
 *
 * Timestamps: `camp_attendance` and `camp_registrations` keep the app's naive
 * UTC timestamps, so every value written there is converted explicitly with
 * `at time zone 'UTC'` rather than left to the process time zone; the new
 * tables are `timestamptz`.
 */

type Queryable = Pool | PoolClient;

/** What the directory API answers with. `status` is the HTTP status. */
export type WriteOutcome<T> =
  | { ok: true; status: 200 | 201; body: T }
  | { ok: false; status: 400 | 404 | 409; error: string; message: string; details?: unknown };

const refuse = (
  status: 400 | 404 | 409,
  error: string,
  message: string,
  details?: unknown,
): { ok: false; status: 400 | 404 | 409; error: string; message: string; details?: unknown } =>
  details === undefined ? { ok: false, status, error, message } : { ok: false, status, error, message, details };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The app's placeholders for a parent, a phone and a date of birth nobody gave (its manager add). */
const NO_PARENT = "Manager Added";
const NO_PHONE = "MANAGER_ADDED";
const NO_SIGNATURE = "MANAGER_ADDED";
const NO_DATE_OF_BIRTH = "1900-01-01";

// --- The event --------------------------------------------------------------

export interface DirectoryEvent {
  id: string;
  tenantId: string;
  isCamp: boolean;
  branchTimezone: string;
  /**
   * One of the types that carry a BEO bill — birthday, private_event,
   * school_group — which the POS reads as a party (PLAN Q10, the
   * `otoapp_v.events` mapping). Only a party is edited from a till.
   */
  isParty?: boolean;
}

/** The app's event types the POS reads as a party (`otoapp_v.events`, migration 0004). */
const PARTY_EVENT_TYPES = new Set(["birthday", "private_event", "school_group"]);

/**
 * The event, if it is this tenant's and not archived. An id that is not a
 * uuid is simply not found: the column is a uuid and asking would raise.
 */
export async function findTenantEvent(
  db: Queryable,
  tenantId: string,
  eventId: string,
): Promise<DirectoryEvent | null> {
  if (!UUID.test(eventId)) return null;
  const { rows } = await db.query<{ id: string; tenant_id: string; event_type: string; timezone: string | null }>(
    `select e.id, e.tenant_id, e.event_type::text as event_type, b.timezone
       from core_events e
       left join branches b on b.id = e.branch_id
      where e.id = $1 and e.tenant_id = $2 and not e.is_archived`,
    [eventId, tenantId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    isCamp: row.event_type === "camp",
    branchTimezone: row.timezone || "Asia/Bangkok",
    isParty: PARTY_EVENT_TYPES.has(row.event_type),
  };
}

// --- Adding a child ---------------------------------------------------------

export interface AttendeeInput {
  id: string;
  childFullName: string;
  dateOfBirth?: string | null;
  ageYears?: number | null;
  primaryLanguage?: string | null;
  allergies?: string | null;
  foodRestrictions?: string | null;
  parentName?: string | null;
  parentPhone?: string | null;
  parentAttending: boolean;
  attendanceDays: string[];
  notes?: string | null;
  bookingId?: string | null;
  source: "pos" | "booking" | "kiosk";
  createdBy?: string | null;
}

export interface AttendeeResult {
  attendee: {
    id: string;
    eventId: string;
    recordKind: "camp_registration" | "event_attendee";
    childName: string;
    parentName: string | null;
    parentPhone: string | null;
    parentAttending: boolean;
    attendanceDays: string[];
    createdAt: string;
  };
  /** The same id was sent before; this is what that request made. */
  replayed: boolean;
  /**
   * A camp only: the child was already registered on this camp under the same
   * name and phone, so the days were added to that registration instead of a
   * second child being made (the app's own rule). `attendee.id` is then that
   * registration's id, not the one sent.
   */
  merged: boolean;
}

const blank = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

interface StoredAttendee {
  id: string;
  event_id: string;
  tenant_id: string;
  record_kind: "camp_registration" | "event_attendee";
  child_name: string;
  parent_name: string | null;
  parent_phone: string | null;
  parent_attending: boolean;
  attendance_days: unknown;
  created_at: Date;
}

/** One attendee by id, in either table — the id space the POS mints into is one space. */
async function storedAttendee(db: Queryable, id: string): Promise<StoredAttendee | null> {
  const { rows } = await db.query<StoredAttendee>(
    `select id, event_id, tenant_id, 'camp_registration' as record_kind, child_full_name as child_name,
            nullif(parent_guardian_name, '${NO_PARENT}') as parent_name,
            nullif(emergency_contact_number, '${NO_PHONE}') as parent_phone,
            parent_attending, attendance_days, created_at at time zone 'UTC' as created_at
       from camp_registrations where id = $1
     union all
     select id, event_id, tenant_id, 'event_attendee', child_full_name, parent_name, parent_phone,
            parent_attending, '[]'::jsonb, created_at
       from event_attendees where id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

const daysOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((d): d is string => typeof d === "string") : [];

function shape(row: StoredAttendee): AttendeeResult["attendee"] {
  return {
    id: row.id,
    eventId: row.event_id,
    recordKind: row.record_kind,
    childName: row.child_name,
    parentName: row.parent_name,
    parentPhone: row.parent_phone,
    parentAttending: row.parent_attending,
    attendanceDays: daysOf(row.attendance_days),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/** The answer for an id that is already taken: a replay if it is this event's, a conflict if not. */
function answerForTakenId(
  existing: StoredAttendee,
  event: DirectoryEvent,
): WriteOutcome<AttendeeResult> {
  if (existing.event_id === event.id && existing.tenant_id === event.tenantId) {
    return { ok: true, status: 200, body: { attendee: shape(existing), replayed: true, merged: false } };
  }
  return refuse(409, "id_in_use", "This id already belongs to another attendee");
}

export async function inTransaction<T>(pool: Pool, work: (tx: PoolClient) => Promise<T>): Promise<T> {
  const tx = await pool.connect();
  try {
    await tx.query("begin");
    const result = await work(tx);
    await tx.query("commit");
    return result;
  } catch (error) {
    await tx.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    tx.release();
  }
}

/**
 * Add a child to an event, by the caller's id.
 *
 * A camp: a `camp_registrations` row made the way the app's own ONE-TIME add
 * makes one (`POST /api/admin/events/:eventId/camp-registrations/manager`,
 * mode `one_time` — "minimum info only, convertible to a full profile later"),
 * which is what a walk-up added at the till is. Its placeholders for a missing
 * parent, phone and date of birth are the app's, its "waiting" attendance rows
 * are made for each day, and its duplicate rule holds: the same name and phone
 * already on this camp gets the new days merged in rather than a second row.
 * A camp add must name its days — an empty list means EVERY day to the app,
 * which no caller should get by leaving a field out.
 *
 * A one-off event or a party: an `event_attendees` row (PLAN Q7). There is no
 * duplicate rule for these in the app and none is invented here.
 */
export async function createEventAttendee(
  pool: Pool,
  event: DirectoryEvent,
  input: AttendeeInput,
): Promise<WriteOutcome<AttendeeResult>> {
  if (event.isCamp && input.attendanceDays.length === 0) {
    return refuse(400, "attendance_days_required", "A camp registration must name the days the child attends");
  }
  if (!event.isCamp && input.attendanceDays.length > 0) {
    return refuse(400, "attendance_days_not_applicable", "Only a camp registers a child for days");
  }
  if (event.isCamp && input.bookingId) {
    return refuse(400, "booking_not_applicable", "A camp registration does not belong to a group booking");
  }

  return inTransaction(pool, async (tx) => {
    const taken = await storedAttendee(tx, input.id);
    if (taken) return answerForTakenId(taken, event);
    return event.isCamp ? addCampChild(tx, event, input) : addEventChild(tx, event, input);
  });
}

async function addCampChild(
  tx: PoolClient,
  event: DirectoryEvent,
  input: AttendeeInput,
): Promise<WriteOutcome<AttendeeResult>> {
  const days = [...new Set(input.attendanceDays)];
  const name = input.childFullName.trim();
  const phone = blank(input.parentPhone);

  // The app's duplicate rule, as its manager add applies it: only with a real
  // phone, because a missing phone cannot say two entries are one child.
  if (phone) {
    const { rows } = await tx.query<{ id: string; attendance_days: unknown }>(
      `select id, attendance_days from camp_registrations
        where tenant_id = $1 and event_id = $2
          and lower(trim(child_full_name)) = lower($3)
          and emergency_contact_number = $4
        order by created_at
        limit 1
        for update`,
      [event.tenantId, event.id, name, phone],
    );
    const same = rows[0];
    if (same) {
      const current = daysOf(same.attendance_days);
      const added = days.filter((d) => !current.includes(d));
      if (added.length > 0) {
        await tx.query(
          `update camp_registrations
              set attendance_days = $2::jsonb, updated_at = now() at time zone 'UTC'
            where id = $1`,
          [same.id, JSON.stringify([...current, ...added])],
        );
        await seedWaitingDays(tx, event, same.id, added);
      }
      const merged = await storedAttendee(tx, same.id);
      return { ok: true, status: 200, body: { attendee: shape(merged!), replayed: false, merged: true } };
    }
  }

  const notes = [blank(input.notes), input.ageYears != null ? `Age: ${input.ageYears}` : null]
    .filter((line): line is string => line !== null)
    .join("\n");

  const inserted = await tx.query<{ id: string }>(
    `insert into camp_registrations (
        id, tenant_id, event_id, child_full_name, date_of_birth, parent_guardian_name,
        emergency_contact_number, allergies, food_restrictions, special_notes, primary_language,
        attendance_days, agreed_camp_rules, agreed_child_healthy, agreed_camp_rules_date,
        parent_signature, signature_date, is_one_time, added_by_manager, parent_attending)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, true, true,
             now() at time zone 'UTC', $13, to_char(now() at time zone $14, 'YYYY-MM-DD'),
             true, true, $15)
     on conflict do nothing
     returning id`,
    [
      input.id,
      event.tenantId,
      event.id,
      name,
      input.dateOfBirth || NO_DATE_OF_BIRTH,
      blank(input.parentName) ?? NO_PARENT,
      phone ?? NO_PHONE,
      blank(input.allergies),
      blank(input.foodRestrictions),
      notes || null,
      blank(input.primaryLanguage),
      JSON.stringify(days),
      NO_SIGNATURE,
      event.branchTimezone,
      input.parentAttending,
    ],
  );
  if (inserted.rowCount === 0) {
    // The same id, sent twice at once: the other request made it.
    const taken = await storedAttendee(tx, input.id);
    if (taken) return answerForTakenId(taken, event);
    throw new Error("camp registration insert conflicted, and no row holds its id");
  }
  await seedWaitingDays(tx, event, input.id, days);
  const made = await storedAttendee(tx, input.id);
  return { ok: true, status: 201, body: { attendee: shape(made!), replayed: false, merged: false } };
}

/** The "waiting" attendance rows the app makes for each day a camp child is registered for. */
async function seedWaitingDays(tx: PoolClient, event: DirectoryEvent, registrationId: string, days: string[]) {
  for (const day of days) {
    await tx.query(
      `insert into camp_attendance (camp_registration_id, tenant_id, event_id, attendance_date, status)
       values ($1, $2, $3, $4, 'waiting')
       on conflict do nothing`,
      [registrationId, event.tenantId, event.id, day],
    );
  }
}

async function addEventChild(
  tx: PoolClient,
  event: DirectoryEvent,
  input: AttendeeInput,
): Promise<WriteOutcome<AttendeeResult>> {
  if (input.bookingId) {
    const { rowCount } = await tx.query(
      `select 1 from studio_event_bookings where id = $1 and event_id = $2`,
      [input.bookingId, event.id],
    );
    if (!rowCount) return refuse(404, "booking_not_found", "No such booking on this event");
  }
  const inserted = await tx.query<{ id: string }>(
    `insert into event_attendees (
        id, tenant_id, event_id, booking_id, child_full_name, date_of_birth, age_years,
        primary_language, allergies, food_restrictions, parent_name, parent_phone,
        parent_attending, notes, source, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     on conflict do nothing
     returning id`,
    [
      input.id,
      event.tenantId,
      event.id,
      input.bookingId ?? null,
      input.childFullName.trim(),
      input.dateOfBirth ?? null,
      input.ageYears ?? null,
      blank(input.primaryLanguage),
      blank(input.allergies),
      blank(input.foodRestrictions),
      blank(input.parentName),
      blank(input.parentPhone),
      input.parentAttending,
      blank(input.notes),
      input.source,
      blank(input.createdBy),
    ],
  );
  if (inserted.rowCount === 0) {
    const taken = await storedAttendee(tx, input.id);
    if (taken) return answerForTakenId(taken, event);
    throw new Error("event attendee insert conflicted, and no row holds its id");
  }
  const made = await storedAttendee(tx, input.id);
  return { ok: true, status: 201, body: { attendee: shape(made!), replayed: false, merged: false } };
}

// --- Checking in ------------------------------------------------------------

export interface CheckinInput {
  /** The caller's id for this check-in. */
  id: string;
  /** The day, `yyyy-MM-dd`, in the branch's calendar — the caller's business date. */
  date: string;
  /** When it happened, if not now: a check-in queued offline arrives late. */
  checkedInAt?: string | null;
  checkedInBy?: string | null;
}

export interface CheckinResult {
  checkin: {
    id: string;
    checkinRef: string | null;
    attendeeId: string;
    eventId: string;
    date: string;
    status: "waiting" | "checked_in" | "checked_out";
    checkedInAt: string | null;
    checkedInBy: string | null;
  };
  replayed: boolean;
}

/**
 * The two tables a check-in can land in, and how each keeps its time. The
 * app's own `camp_attendance` stores naive UTC; the new one-off table stores
 * `timestamptz`.
 */
interface CheckinTable {
  table: "camp_attendance" | "event_attendee_checkins";
  attendeeColumn: "camp_registration_id" | "attendee_id";
  /** A `timestamptz` parameter, as this table's column wants it written. */
  write: (param: string) => string;
  /** This table's column, read back as `timestamptz`. */
  read: (column: string) => string;
}

const CAMP: CheckinTable = {
  table: "camp_attendance",
  attendeeColumn: "camp_registration_id",
  write: (p) => `(${p}::timestamptz at time zone 'UTC')`,
  read: (c) => `${c} at time zone 'UTC'`,
};

const ONE_OFF: CheckinTable = {
  table: "event_attendee_checkins",
  attendeeColumn: "attendee_id",
  write: (p) => `${p}::timestamptz`,
  read: (c) => c,
};

interface StoredCheckin {
  id: string;
  checkin_ref: string | null;
  attendee_id: string;
  event_id: string;
  attendance_date: string;
  status: "waiting" | "checked_in" | "checked_out";
  checked_in_at: Date | null;
  checked_in_by: string | null;
}

function checkinSelect(t: CheckinTable): string {
  return `select id, checkin_ref, ${t.attendeeColumn} as attendee_id, event_id,
                 to_char(attendance_date, 'YYYY-MM-DD') as attendance_date, status::text as status,
                 ${t.read("checked_in_at")} as checked_in_at, checked_in_by
            from ${t.table}`;
}

const checkinShape = (row: StoredCheckin): CheckinResult["checkin"] => ({
  id: row.id,
  checkinRef: row.checkin_ref,
  attendeeId: row.attendee_id,
  eventId: row.event_id,
  date: row.attendance_date,
  status: row.status,
  checkedInAt: row.checked_in_at ? new Date(row.checked_in_at).toISOString() : null,
  checkedInBy: row.checked_in_by,
});

/**
 * Check an attendee in for a day, by the caller's id.
 *
 * - The id was used before: for this attendee and day it is a replay, and the
 *   row as it stands now comes back; for anything else it is refused.
 * - The day's row is "waiting" (the app seeds these for camp days) or absent:
 *   it becomes "checked_in" with the caller's time and name, and the id is
 *   kept on it.
 * - The day's row already carries this id: a copy of this same check-in got
 *   there first while this one queued on the row's lock (both passed the
 *   lookup above before either committed). That is a replay too.
 * - The day's row is already checked in or out under some other id — the app's
 *   own check-in screen, or another caller — so this is refused as
 *   `already_checked_in` with the row that stands. One check-in per attendee
 *   per day, held by the table's unique key and by the row lock taken here.
 *
 * Ids are compared as Postgres returns them, lowercase, so the attendee id from
 * the path and the check-in id are lowercased first: an id the caller sends in
 * capitals is the same id.
 */
export async function recordAttendeeCheckin(
  pool: Pool,
  event: DirectoryEvent,
  rawAttendeeId: string,
  rawInput: CheckinInput,
): Promise<WriteOutcome<CheckinResult>> {
  if (!UUID.test(rawAttendeeId)) return refuse(404, "attendee_not_found", "No such attendee on this event");
  const attendeeId = rawAttendeeId.toLowerCase();
  const input: CheckinInput = { ...rawInput, id: rawInput.id.toLowerCase() };
  const t = event.isCamp ? CAMP : ONE_OFF;
  const attendeeTable = event.isCamp ? "camp_registrations" : "event_attendees";

  return inTransaction(pool, async (tx) => {
    const owner = await tx.query(
      `select 1 from ${attendeeTable} where id = $1 and event_id = $2 and tenant_id = $3`,
      [attendeeId, event.id, event.tenantId],
    );
    if (!owner.rowCount) return refuse(404, "attendee_not_found", "No such attendee on this event");

    const replay = await replayOf(tx, t, input, attendeeId);
    if (replay) return replay;

    const at = input.checkedInAt ?? new Date().toISOString();
    const by = blank(input.checkedInBy);

    let day = await dayRow(tx, t, attendeeId, input.date);
    if (!day) {
      const inserted = await tx.query(
        `insert into ${t.table} (id, ${t.attendeeColumn}, tenant_id, event_id, attendance_date, status,
                                 checked_in_at, checked_in_by, checkin_ref)
         values ($1, $2, $3, $4, $5, 'checked_in', ${t.write("$6")}, $7, $1)
         on conflict do nothing`,
        [input.id, attendeeId, event.tenantId, event.id, input.date, at, by],
      );
      if (inserted.rowCount) return { ok: true, status: 201, body: { checkin: (await checkinShapeById(tx, t, input.id))!, replayed: false } };
      // Somebody else made the day's row first, or the same id arrived twice
      // at once. Either way the row exists now and is decided below.
      const raced = await replayOf(tx, t, input, attendeeId);
      if (raced) return raced;
      day = await dayRow(tx, t, attendeeId, input.date);
      if (!day) throw new Error(`${t.table} insert conflicted, and the day has no row`);
    }

    // This attendee's row for this day, read under its lock, already holds this
    // very id: another copy of this check-in committed while this one waited
    // for the lock, after both had passed the replay lookup above. Same id,
    // same attendee, same day — a replay, not a second check-in.
    if (day.checkin_ref === input.id) {
      return { ok: true, status: 200, body: { checkin: checkinShape(day), replayed: true } };
    }

    if (day.status !== "waiting") {
      return refuse(409, "already_checked_in", "This child is already checked in for that day", {
        checkin: checkinShape(day),
      });
    }

    await tx.query("savepoint checkin_write");
    try {
      await tx.query(
        `update ${t.table}
            set status = 'checked_in', checked_in_at = ${t.write("$2")}, checked_in_by = $3,
                checkin_ref = $4, updated_at = ${t.write("now()")}
          where id = $1`,
        [day.id, at, by, input.id],
      );
    } catch (err) {
      if ((err as { code?: string }).code !== "23505") throw err;
      // Another waiting row took this very id while this one held only its
      // own day's lock (two days, or two attendees, sent with one id). The
      // savepoint keeps the transaction alive, and the id's owner decides
      // the answer: by now the winner has committed, so this refuses as
      // `id_in_use` rather than surfacing a 500.
      await tx.query("rollback to savepoint checkin_write");
      const taken = await replayOf(tx, t, input, attendeeId);
      if (taken) return taken;
      throw err;
    }
    return { ok: true, status: 201, body: { checkin: (await checkinShapeById(tx, t, day.id))!, replayed: false } };
  });
}

/** The row an id was already used for: a replay when it is this attendee's day, a refusal when not. */
async function replayOf(
  tx: PoolClient,
  t: CheckinTable,
  input: CheckinInput,
  attendeeId: string,
): Promise<WriteOutcome<CheckinResult> | null> {
  const { rows } = await tx.query<StoredCheckin>(`${checkinSelect(t)} where checkin_ref = $1`, [input.id]);
  const used = rows[0];
  if (used) {
    if (used.attendee_id === attendeeId && used.attendance_date === input.date) {
      return { ok: true, status: 200, body: { checkin: checkinShape(used), replayed: true } };
    }
    return refuse(409, "id_in_use", "This check-in id already belongs to another attendee or day");
  }
  // One id space across both tables, as the module header promises: an id
  // spent on a one-off event is not accepted again on a camp day, or the
  // other way round, even though each table holds its own unique key.
  const other = t === CAMP ? ONE_OFF : CAMP;
  const elsewhere = await tx.query(`select 1 from ${other.table} where checkin_ref = $1`, [input.id]);
  if (elsewhere.rowCount) {
    return refuse(409, "id_in_use", "This check-in id already belongs to another attendee or day");
  }
  return null;
}

async function dayRow(tx: PoolClient, t: CheckinTable, attendeeId: string, date: string): Promise<StoredCheckin | null> {
  const { rows } = await tx.query<StoredCheckin>(
    `${checkinSelect(t)} where ${t.attendeeColumn} = $1 and attendance_date = $2 for update`,
    [attendeeId, date],
  );
  return rows[0] ?? null;
}

async function checkinShapeById(tx: PoolClient, t: CheckinTable, id: string): Promise<CheckinResult["checkin"] | null> {
  const { rows } = await tx.query<StoredCheckin>(`${checkinSelect(t)} where id = $1`, [id]);
  return rows[0] ? checkinShape(rows[0]) : null;
}

// --- Editing a party ----------------------------------------------------------

/**
 * The party fields a till may change, as this app names them on `core_events`
 * (events-kiosk PLAN s3, `updateParty`: identity, the branch and the POS's own
 * ledgers are never among them). Money is whole baht, as the app keeps it.
 */
export interface EventEditFields {
  title?: string;
  status?: string;
  eventDate?: string;
  startTime?: string;
  endTime?: string | null;
  location?: string | null;
  numChildren?: number | null;
  numAdults?: number | null;
  childName?: string | null;
  kidTurningAge?: number | null;
  parentName?: string | null;
  /** E.164, as the POS normalised it. */
  whatsappPhone?: string | null;
  decoration?: string | null;
  activities?: string | null;
  totalValueThb?: number | null;
  prepaymentAmountThb?: number | null;
  prepaymentDate?: string | null;
  /**
   * The till's sale that settled the party (SCRUM-803). Not a field of the
   * event: it is kept in `beo_event_billing.pos_order_ref` and read back by the
   * platform as `otoapp_v.event_packages.settlement.pos_sale_id`.
   */
  posSaleId?: string | null;
}

export interface EventEditInput {
  /** The caller's id for this edit. */
  id: string;
  /** When the edit was made at the till: the app's own later changes win over it. */
  editedAt: string;
  fields: EventEditFields;
  /**
   * SCRUM-825 — a fact the platform settled (a gateway-paid deposit): taken whatever this app changed since.
   * SCRUM-1100 (H1) — `pos_deposit`: a deposit taken at the POS, taken the same way, and never lowering the deposit.
   */
  fact?: "gateway_deposit" | "pos_deposit";
  /**
   * SCRUM-1100 (H2, D34 A) — the platform says the till's edit of the base
   * price, the deposit or its date was made by an account holding
   * `pos:party:deposit_update` (a branch manager, an administrator). Without
   * it a till's edit naming any of the three is refused; a fact needs none.
   */
  depositUpdate?: true;
}

/** SCRUM-1100 (H2): the till's fields a manager's edit alone may change (the base price, the deposit and its day). */
export const TILL_MONEY_EDIT_FIELDS = ["totalValueThb", "prepaymentAmountThb", "prepaymentDate"] as const;

export interface EventEditResult {
  edit: { id: string; eventId: string; editedAt: string; fields: string[] };
  /** The edited fields as the event now holds them. */
  event: Record<string, unknown> & { id: string; updatedAt: string };
  /** The same edit was applied before: the event already says what it says. */
  replayed: boolean;
}

/** Each field's column; the WhatsApp number fills the app's four phone columns; the settlement sale is the billing's. */
const EDIT_COLUMNS: Record<Exclude<keyof EventEditFields, "whatsappPhone" | "posSaleId">, string> = {
  title: "title",
  status: "status",
  eventDate: "event_date",
  startTime: "start_time",
  endTime: "end_time",
  location: "location_text",
  numChildren: "num_children",
  numAdults: "num_adults",
  childName: "child_name",
  kidTurningAge: "kid_turning_age",
  parentName: "parent_name",
  decoration: "decoration",
  activities: "activities",
  totalValueThb: "total_value",
  prepaymentAmountThb: "prepayment_amount",
  prepaymentDate: "prepayment_date",
};

/** The free-text fields, where a blank means "none" rather than an empty string. */
const EDIT_TEXT_FIELDS = new Set<keyof EventEditFields>([
  "endTime",
  "location",
  "childName",
  "parentName",
  "whatsappPhone",
  "decoration",
  "activities",
  "prepaymentDate",
  "posSaleId",
]);

/** The party's settlement sale as the billing holds it, with the event's row read back. */
const POS_SALE_ID_SELECT = `(select nullif(btrim(b.pos_order_ref), '') from beo_event_billing b where b.event_id = core_events.id) as "posSaleId"`;

async function recordPosSaleId(tx: PoolClient, eventId: string, posSaleId: string | null) {
  await tx.query(
    `insert into beo_event_billing (event_id, pos_order_ref, created_at, updated_at)
     values ($1, $2, now() at time zone 'UTC', now() at time zone 'UTC')
     on conflict (event_id) do update
       set pos_order_ref = excluded.pos_order_ref, updated_at = now() at time zone 'UTC'`,
    [eventId, posSaleId],
  );
}

/**
 * ONE DEPOSIT (SCRUM-813, server/lib/partyDeposit.ts): a till's edit of the
 * party's deposit is the BEO's deposit too. Once the event's prepayment holds
 * the till's figure, the BEO billing (where the BEO keeps one) takes the same:
 * its deposit paid and Party Details' prepayment received and date, Party
 * Details' other keys kept. A party the BEO never opened has no billing row,
 * and `otoapp_v.event_packages` reads the event's prepayment for it.
 */
async function mirrorDepositToBilling(tx: PoolClient, eventId: string) {
  await tx.query(
    `with d as (
       select e.id,
              case when e.prepayment_amount > 0 then e.prepayment_amount end as amount,
              case
                when e.prepayment_amount > 0 and e.prepayment_date ~ '^\\d{4}-\\d{2}-\\d{2}$' and pg_input_is_valid(e.prepayment_date, 'date')
                  then e.prepayment_date
              end as day
         from core_events e
        where e.id = $1
     )
     update beo_event_billing b
        set deposit_paid = d.amount is not null,
            deposit_paid_amount = d.amount,
            deposit_paid_at = case when d.day is not null then d.day::date::timestamp end,
            add_ons = (case when jsonb_typeof(b.add_ons) = 'object' then b.add_ons else '{}'::jsonb end)
              || jsonb_build_object(
                   'partyDetails',
                   ((case when jsonb_typeof(b.add_ons -> 'partyDetails') = 'object' then b.add_ons -> 'partyDetails' else '{}'::jsonb end) - 'depositDate')
                     || jsonb_build_object('prepaymentReceived', coalesce(d.amount, 0))
                     || (case when d.day is not null then jsonb_build_object('depositDate', d.day) else '{}'::jsonb end)
                 ),
            updated_at = now() at time zone 'UTC'
       from d
      where b.event_id = d.id`,
    [eventId],
  );
}

/**
 * Change a party's own fields, as a till edited them (`updateParty`).
 *
 * ORDER, NOT A STORED ID. An edit sets values, so sending it twice sets the
 * same values twice: the second send is a replay by nature, with nothing kept
 * to recognise it by. What could go wrong is ORDER — an older edit arriving
 * after a newer change and putting old values back. So the edit carries the
 * moment it was made at the till, and:
 *
 *   - the event's `updated_at` is LATER than that — somebody changed the event
 *     here after the till's edit (the app's own screens, or a newer edit from
 *     a till): refused as `edit_superseded`, nothing written. The app is the
 *     master (PLAN Q1) and its later change stands;
 *   - otherwise the fields are written and `updated_at` becomes the edit's
 *     moment, so the same edit again finds `updated_at` equal to it (a
 *     replay, answered `replayed: true`) and any older edit finds it later.
 *
 * Only a party is edited this way, only its listed fields, and only this
 * tenant's event (the key's): another tenant's is "not found".
 *
 * THE SETTLEMENT SALE (SCRUM-803) is a fact the till reports, not a change to
 * the party: an edit that names only `posSaleId` is written to the billing
 * whatever the app changed since, and leaves the event and its `updated_at`
 * alone, so it can neither be refused by a later BEO save nor move the order
 * the other edits are judged by. Sent again with the same sale it is a
 * replay. Named beside the party's own fields, it follows their rule.
 *
 * A GATEWAY-PAID DEPOSIT (SCRUM-825, `fact: "gateway_deposit"`) is a fact the
 * platform settled: the family paid, and the one deposit figure (SCRUM-813)
 * must say so here however the BEO was saved since — otherwise the chat says
 * "received" while the Billing section, the Day-of view, the Quote PDF and
 * the till's "Deposit paid in advance" keep the old figure for ever, since a
 * retry carries the same stamp. So an edit so marked, naming only the
 * deposit's amount and day, is written whatever `updated_at` says, and
 * `updated_at` becomes NOW — or a microsecond past the last stamp, whichever
 * is later (the deposit did change now, and an older till edit that would
 * put the old figure back, even a replay of the last one applied, is rightly
 * refused after it). The same fact again finds the figures already as it
 * says them: a replay, nothing written. Marked but naming any other field,
 * it follows the order rule.
 *
 * A DEPOSIT TAKEN AT THE POS (SCRUM-1100, `fact: "pos_deposit"`) is the same
 * kind of fact: the money is in the POS's drawer, and the platform names the
 * party's one deposit after it (what it read, plus the deposit). It is written
 * the same way, with one more rule: it NEVER LOWERS the deposit held here. A
 * deposit this app already holds at or above the fact's figure (a payment by
 * link that landed first and already counted it, a second deposit at the POS
 * whose fact arrived before this one) is the fact already said: a replay,
 * nothing written.
 *
 * THE BASE PRICE AND THE DEPOSIT ARE A MANAGER'S (SCRUM-1100, D34 A). A till's
 * edit naming the base price, the deposit or its day is refused
 * (`deposit_update_not_allowed`, nothing written) unless the platform says it
 * was made by an account holding `pos:party:deposit_update`
 * (`depositUpdate`): the platform refuses such an edit from anyone else
 * first, and this is the second lock on the same door. A deposit FACT is money
 * the platform took or confirmed, not a till's change, and needs none.
 */
export async function editPartyEvent(
  pool: Pool,
  event: DirectoryEvent,
  input: EventEditInput,
): Promise<WriteOutcome<EventEditResult>> {
  if (!event.isParty) return refuse(409, "not_a_party", "Only a party's details are edited from a till");
  const keys = (Object.keys(input.fields) as Array<keyof EventEditFields>).filter(
    (key) => input.fields[key] !== undefined,
  );
  if (keys.length === 0) return refuse(400, "nothing_to_change", "The edit names no field to change");
  const settlementOnly = keys.length === 1 && keys[0] === "posSaleId";
  const posSaleId = keys.includes("posSaleId") ? blank(input.fields.posSaleId) : undefined;
  const depositFact =
    (input.fact === "gateway_deposit" || input.fact === "pos_deposit") &&
    keys.every((key) => key === "prepaymentAmountThb" || key === "prepaymentDate");
  const posDeposit = depositFact && input.fact === "pos_deposit";
  if (
    !depositFact &&
    input.depositUpdate !== true &&
    keys.some((key) => (TILL_MONEY_EDIT_FIELDS as readonly string[]).includes(key))
  ) {
    return refuse(
      409,
      "deposit_update_not_allowed",
      "Only a manager changes a party's base price, deposit or deposit date from the till, so the edit was not applied",
    );
  }

  return inTransaction(pool, async (tx) => {
    if (settlementOnly) {
      const { rows: found } = await tx.query<{ held: string | null }>(
        `select (select nullif(btrim(b.pos_order_ref), '') from beo_event_billing b where b.event_id = core_events.id) as held
           from core_events
          where id = $1 and tenant_id = $2 and not is_archived
          for update`,
        [event.id, event.tenantId],
      );
      if (!found[0]) return refuse(404, "event_not_found", "Event not found");
      const replayed = found[0].held === posSaleId;
      if (!replayed) await recordPosSaleId(tx, event.id, posSaleId ?? null);
      return { ok: true, status: 200, body: await editAnswer(tx, event, input, keys, replayed) };
    }

    const { rows } = await tx.query<{ newer: boolean; same: boolean; amount: number | null; day: string | null }>(
      `select (updated_at at time zone 'UTC') > $3::timestamptz as newer,
              (updated_at at time zone 'UTC') = $3::timestamptz as same,
              prepayment_amount as amount, prepayment_date as day
         from core_events
        where id = $1 and tenant_id = $2 and not is_archived
        for update`,
      [event.id, event.tenantId, input.editedAt],
    );
    const current = rows[0];
    if (!current) return refuse(404, "event_not_found", "Event not found");
    if (posDeposit) {
      // SCRUM-1100 — never lower: the one deposit as every reader reads it (0045's
      // `otoapp_v.events`), not only the event's own column, is compared.
      const { rows: shown } = await tx.query<{ amount: number | null }>(
        `select (deposit_satang / 100)::integer as amount from otoapp_v.events where id = $1 and tenant_id = $2`,
        [event.id, event.tenantId],
      );
      const holds = shown[0]?.amount ?? current.amount ?? 0;
      const says = input.fields.prepaymentAmountThb ?? 0;
      if (holds >= says) return { ok: true, status: 200, body: await editAnswer(tx, event, input, keys, true) };
    } else if (depositFact) {
      // The fact already stands here: nothing to write, and `updated_at` stays
      // where the last real change put it.
      const alreadySaid =
        (!keys.includes("prepaymentAmountThb") || current.amount === input.fields.prepaymentAmountThb) &&
        (!keys.includes("prepaymentDate") || current.day === input.fields.prepaymentDate);
      if (alreadySaid) return { ok: true, status: 200, body: await editAnswer(tx, event, input, keys, true) };
    } else if (current.newer) {
      return refuse(
        409,
        "edit_superseded",
        "This party was changed in the OTO App after the edit was made at the till, so the edit was not applied",
      );
    }

    const params: unknown[] = [event.id, event.tenantId];
    const sets: string[] = [];
    const set = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    for (const key of keys) {
      if (key === "posSaleId") continue;
      const raw = input.fields[key];
      const value = EDIT_TEXT_FIELDS.has(key) ? blank(raw as string | null | undefined) : raw;
      if (key === "whatsappPhone") {
        set("whatsapp_phone_raw", value);
        set("whatsapp_phone_e164", value);
        set("whatsapp_parse_valid", true);
        set("whatsapp_parse_error", null);
        continue;
      }
      set(EDIT_COLUMNS[key], typeof value === "string" ? value.trim() : value);
    }
    // SCRUM-813: an edit of one half of the deposit (only its amount, or only
    // its day: the till sends what changed) keeps the other half as the till
    // showed it, the party's one deposit as `otoapp_v.events` reads it (0045),
    // so a party saved before the one-deposit rule, whose BEO holds another
    // figure than the event's own Prepayment, keeps the BEO's figure or day.
    const namesAmount = keys.includes("prepaymentAmountThb");
    const namesDay = keys.includes("prepaymentDate");
    if (namesAmount !== namesDay) {
      const { rows: shown } = await tx.query<{ amount: number | null; day: string | null }>(
        `select (deposit_satang / 100)::integer as amount, deposit_date as day
           from otoapp_v.events
          where id = $1 and tenant_id = $2`,
        [event.id, event.tenantId],
      );
      const was = shown[0];
      if (was && !namesAmount && was.amount !== null && was.amount > 0) set("prepayment_amount", was.amount);
      if (was && !namesDay && was.day !== null) set("prepayment_date", was.day);
    }
    if (depositFact) {
      // The deposit changed now, whatever the edit's stamp says — and strictly
      // after every stamp seen here, so no edit stamped before the fact (not
      // even a replay of the last one applied, which an equal stamp would
      // re-apply) can put the old figure back.
      sets.push(`updated_at = greatest(updated_at, now() at time zone 'UTC') + interval '1 microsecond'`);
    } else {
      params.push(input.editedAt);
      sets.push(`updated_at = ($${params.length}::timestamptz at time zone 'UTC')`);
    }
    await tx.query(`update core_events set ${sets.join(", ")} where id = $1 and tenant_id = $2`, params);
    if (posSaleId !== undefined) await recordPosSaleId(tx, event.id, posSaleId);
    if (keys.includes("prepaymentAmountThb") || keys.includes("prepaymentDate")) await mirrorDepositToBilling(tx, event.id);

    return { ok: true, status: 200, body: await editAnswer(tx, event, input, keys, depositFact ? false : current.same) };
  });
}

/** The edit as applied, and the party's edited fields as the event (and its billing) now hold them. */
async function editAnswer(
  tx: PoolClient,
  event: DirectoryEvent,
  input: EventEditInput,
  keys: Array<keyof EventEditFields>,
  replayed: boolean,
): Promise<EventEditResult> {
  const { rows: after } = await tx.query<Record<string, unknown>>(
    `select id, title, status, event_date as "eventDate", start_time as "startTime", end_time as "endTime",
            location_text as location, num_children as "numChildren", num_adults as "numAdults",
            child_name as "childName", kid_turning_age as "kidTurningAge", parent_name as "parentName",
            whatsapp_phone_e164 as "whatsappPhone", decoration, activities,
            total_value as "totalValueThb", prepayment_amount as "prepaymentAmountThb",
            prepayment_date as "prepaymentDate", ${POS_SALE_ID_SELECT},
            updated_at at time zone 'UTC' as "updatedAt"
       from core_events where id = $1`,
    [event.id],
  );
  const row = after[0]!;
  return {
    edit: { id: input.id, eventId: event.id, editedAt: new Date(input.editedAt).toISOString(), fields: keys },
    event: { ...row, id: event.id, updatedAt: new Date(row.updatedAt as string | Date).toISOString() },
    replayed,
  };
}

// --- Booking a birthday from the inbox (SCRUM-775) ------------------------------

/**
 * The statuses this app gives a park group that has none yet — the same four,
 * in the same order and colours, as `GET /api/admin/event-statuses` makes on
 * first read (routes.ts). Written here only when a booking from the inbox is
 * the first thing to need a status, so the board still opens with its four
 * columns and not with Tentative alone.
 */
export const DEFAULT_EVENT_STATUSES = [
  { name: "Upcoming", value: "upcoming", color: "blue", sortOrder: 0 },
  { name: "In Progress", value: "in_progress", color: "yellow", sortOrder: 1 },
  { name: "Completed", value: "completed", color: "green", sortOrder: 2 },
  { name: "Cancelled", value: "cancelled", color: "gray", sortOrder: 3 },
] as const;

/** The status a date booked from the inbox waits in until a person confirms it. */
export const TENTATIVE_STATUS = { name: "Tentative", value: "tentative", color: "orange" } as const;

export interface InboxEventInput {
  /** The inbox's own id for the event: a retry is a replay, never a second party. */
  id: string;
  /** The platform branch the conversation is at; the app's branch is the one mapped to it. */
  coreBranchId: string;
  /** The conversation the date was booked from: the event says so ("From the inbox"). */
  inboxConversationId: string;
  title: string;
  eventDate: string;
  startTime: string;
  numChildren?: number | null;
  numAdults?: number | null;
  childName?: string | null;
  kidTurningAge?: number | null;
  /** Who booked: the contact's name, as the app's "Booking name". */
  bookingName?: string | null;
  parentName?: string | null;
  /** E.164, as the platform normalised it. */
  whatsappPhone?: string | null;
  verifiedDeposit?: { draftId: string; attemptId: string; amountSatang: number; paidDate: string; provider: '2c2p' | 'simulator' };
}

export interface InboxEventResult {
  event: {
    id: string;
    branchId: string;
    coreBranchId: string;
    eventType: "birthday";
    title: string;
    status: string;
    statusName: string;
    eventDate: string;
    startTime: string;
    numChildren: number | null;
    numAdults: number | null;
    inboxConversationId: string;
    createdAt: string;
  };
  /** The same id was booked before: the event already says what it says. */
  replayed: boolean;
}

interface StoredInboxEvent {
  id: string;
  tenant_id: string;
  branch_id: string;
  core_branch_id: string | null;
  title: string;
  status: string;
  status_name: string | null;
  event_date: string;
  start_time: string;
  num_children: number | null;
  num_adults: number | null;
  inbox_conversation_id: string | null;
  created_at: Date;
}

async function storedInboxEvent(tx: PoolClient, id: string): Promise<StoredInboxEvent | null> {
  const { rows } = await tx.query<StoredInboxEvent>(
    `select e.id, e.tenant_id, e.branch_id, b.core_branch_id, e.title, e.status,
            (select s.name from event_statuses s
              where s.tenant_id = e.tenant_id and s.value = e.status
              order by s.sort_order limit 1) as status_name,
            e.event_date, e.start_time, e.num_children, e.num_adults, e.inbox_conversation_id,
            e.created_at at time zone 'UTC' as created_at
       from core_events e
       left join branches b on b.id = e.branch_id
      where e.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

function inboxEventShape(row: StoredInboxEvent, coreBranchId: string): InboxEventResult["event"] {
  return {
    id: row.id,
    branchId: row.branch_id,
    coreBranchId: (row.core_branch_id ?? coreBranchId).toLowerCase(),
    eventType: "birthday",
    title: row.title,
    status: row.status,
    statusName: row.status_name ?? row.status,
    eventDate: row.event_date,
    startTime: row.start_time,
    numChildren: row.num_children,
    numAdults: row.num_adults,
    inboxConversationId: row.inbox_conversation_id ?? "",
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/**
 * The status value the board shows as "Tentative" for this park group: the
 * one named so if a person already made it, otherwise made now at the end of
 * the board — after the four defaults when the park group has none yet, so a
 * first read of the board still makes no second set. Named once per park
 * group, case and spaces aside, as the app's own status form insists.
 */
async function tentativeStatusValue(tx: PoolClient, tenantId: string): Promise<string> {
  // One maker at a time per park group: two first bookings at once would
  // otherwise both find no status and write two columns.
  await tx.query(`select pg_advisory_xact_lock(hashtextextended('otoapp.event_statuses:' || $1, 0))`, [tenantId]);
  const { rows } = await tx.query<{ name: string; value: string; sort_order: number }>(
    `select name, value, sort_order from event_statuses where tenant_id = $1 order by sort_order`,
    [tenantId],
  );
  const named = rows.find((s) => s.name.trim().toLowerCase() === TENTATIVE_STATUS.name.toLowerCase());
  if (named) return named.value;
  const all = [...rows];
  if (all.length === 0) {
    for (const s of DEFAULT_EVENT_STATUSES) {
      await tx.query(
        `insert into event_statuses (tenant_id, name, value, color, sort_order, is_default)
         values ($1, $2, $3, $4, $5, true)`,
        [tenantId, s.name, s.value, s.color, s.sortOrder],
      );
      all.push({ name: s.name, value: s.value, sort_order: s.sortOrder });
    }
  }
  // The app's own rule for a new status's stored value: a free one.
  const taken = new Set(all.map((s) => s.value));
  let value: string = TENTATIVE_STATUS.value;
  for (let n = 2; taken.has(value); n++) value = `${TENTATIVE_STATUS.value}_${n}`;
  const nextOrder = Math.max(...all.map((s) => s.sort_order), -1) + 1;
  await tx.query(
    `insert into event_statuses (tenant_id, name, value, color, sort_order, is_default)
     values ($1, $2, $3, $4, $5, false)`,
    [tenantId, TENTATIVE_STATUS.name, value, TENTATIVE_STATUS.color, nextOrder],
  );
  return value;
}

/**
 * A birthday booked from the inbox (SCRUM-775, owner decision 4 November: the
 * Events module is the one home for birthday orders). The inbox's Book Date
 * makes a TENTATIVE birthday here, at the app branch mapped to the
 * conversation's park, carrying what a person confirmed from the chat; its BEO
 * is the event's own, filled in this app afterwards.
 *
 * The row is the one the app's own "New event" writes (`POST
 * /api/admin/events`: event type birthday, a title, a date and a start time,
 * the child, the booking name, the WhatsApp number, the guest counts), with
 * two differences: its status is Tentative rather than Upcoming, and it
 * names the conversation it came from.
 *
 * BY THE CALLER'S ID. The id is looked up first: the same id for the same
 * conversation is a replay (the stored event comes back, nothing is
 * written); the same id for anything else is refused `id_in_use`. Two
 * arrivals at once under one new id meet the primary key, and the second is
 * then answered as the replay it is.
 *
 * THE TENANT IS THE KEY'S, and the branch must be one of its branches mapped
 * to the platform's: a park the app has no branch for is refused
 * `branch_not_mapped`, and nothing is written.
 */
export async function createInboxBirthdayEvent(
  pool: Pool,
  tenantId: string,
  input: InboxEventInput,
): Promise<WriteOutcome<InboxEventResult>> {
  return inTransaction(pool, async (tx) => {
    const replay = async (): Promise<WriteOutcome<InboxEventResult> | null> => {
      const held = await storedInboxEvent(tx, input.id);
      if (!held) return null;
      if (
        held.tenant_id === tenantId &&
        held.inbox_conversation_id?.toLowerCase() === input.inboxConversationId.toLowerCase()
      ) {
        if (input.verifiedDeposit) {
          const { rows } = await tx.query<{ receipt: Record<string, unknown> | null }>(`select add_ons->'prebookingDeposit' as receipt from beo_event_billing where event_id=$1`, [held.id]);
          const receipt = rows[0]?.receipt;
          if (!receipt || Object.entries(input.verifiedDeposit).some(([key, value]) => receipt[key] !== value)) return refuse(409, "deposit_receipt_mismatch", "This booking already holds a different deposit receipt");
        }
        return { ok: true, status: 200, body: { event: inboxEventShape(held, input.coreBranchId), replayed: true } };
      }
      return refuse(409, "id_in_use", "This event id already belongs to another event");
    };
    const earlier = await replay();
    if (earlier) return earlier;

    const deposit = input.verifiedDeposit;
    if (!deposit || deposit.draftId !== input.id || !UUID.test(deposit.attemptId) || !['2c2p', 'simulator'].includes(deposit.provider) || !Number.isSafeInteger(deposit.amountSatang) || deposit.amountSatang <= 0 || deposit.amountSatang % 100 !== 0 || !/^\d{4}-\d{2}-\d{2}$/.test(deposit.paidDate)) {
      return refuse(409, "deposit_required", "A full gateway-verified deposit is required before creating this booking");
    }

    const { rows: branchRows } = await tx.query<{ id: string }>(
      `select id from branches where tenant_id = $1 and lower(core_branch_id) = lower($2) limit 1`,
      [tenantId, input.coreBranchId],
    );
    const branch = branchRows[0];
    if (!branch) {
      return refuse(409, "branch_not_mapped", "This park has no branch in the OTO App, so no event was made");
    }

    const status = await tentativeStatusValue(tx, tenantId);
    const phone = blank(input.whatsappPhone);
    await tx.query("savepoint inbox_event_write");
    try {
      await tx.query(
        `insert into core_events
           (id, tenant_id, branch_id, event_type, title, event_date, start_time,
            num_children, num_adults, child_name, kid_turning_age, booking_name, parent_name,
            whatsapp_phone_raw, whatsapp_phone_e164, whatsapp_parse_valid, status, inbox_conversation_id, prepayment_amount, prepayment_date)
         values ($1, $2, $3, 'birthday', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13, true, $14, $15, $16, $17)`,
        [
          input.id,
          tenantId,
          branch.id,
          input.title.trim(),
          input.eventDate,
          input.startTime,
          input.numChildren ?? null,
          input.numAdults ?? null,
          blank(input.childName),
          input.kidTurningAge ?? null,
          blank(input.bookingName),
          blank(input.parentName),
          phone,
          status,
          input.inboxConversationId,
          deposit.amountSatang / 100,
          deposit.paidDate,
        ],
      );
    } catch (err) {
      if ((err as { code?: string }).code !== "23505") throw err;
      // Another arrival under this very id committed first: its event decides.
      await tx.query("rollback to savepoint inbox_event_write");
      const taken = await replay();
      if (taken) return taken;
      throw err;
    }
    await tx.query(`insert into beo_event_billing (event_id, deposit_paid, deposit_paid_amount, deposit_paid_at, add_ons)
      values ($1, true, $2, $3::date, jsonb_build_object('partyDetails', jsonb_build_object('prepaymentReceived', $2::integer, 'depositDate', $3::text), 'prebookingDeposit', $4::jsonb))`, [input.id, deposit.amountSatang / 100, deposit.paidDate, JSON.stringify(deposit)]);
    const made = await storedInboxEvent(tx, input.id);
    return { ok: true, status: 201, body: { event: inboxEventShape(made!, input.coreBranchId), replayed: false } };
  });
}
