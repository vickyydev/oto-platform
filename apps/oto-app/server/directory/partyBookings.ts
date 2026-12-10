import type { Pool, PoolClient } from "pg";
import { and, eq, isNull, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@shared/schema";
import { applyPackageSnapshot, type DbExecutor } from "../lib/packageSnapshot";
import { approvalCoversPartySlot, type ApprovalCoversPartySlot } from "../lib/approvalCoversPartySlot";
import type { GuestOrdersPaidBy } from "@shared/partyBookingLabel";
import { DEFAULT_EVENT_STATUSES, inTransaction } from "./eventWrites";
import type { BeoSaveWriters } from "../lib/tillKitchenEdit";
import {
  CUSTOM_PARTY_PRICING_MODE,
  CustomPartyRefusal,
  checkCustomPartyBuild,
  customBuildHash,
  customPartyBuildSchema,
  writeCustomPartyBuild,
  type CustomPartyBuild,
  type CustomPartyBuildInput,
} from "./customPartyLines";

/**
 * SCRUM-1200 (birthday booking at the POS, wave 1; CONTRACT.md 3.1, 3.2): a
 * birthday party booked at a till. The party is this app's: the POS asks for
 * it through the directory API and reads it back through otoapp_v.events.
 *
 *   POST /api/directory/party-bookings   createPartyBooking
 *   GET  /api/directory/birthday-packages listBirthdayPackages
 *
 * THE PARTY. A birthday at the app branch mapped to the platform branch the
 * till is at, in the status the board shows as Upcoming, with the package the
 * host chose applied exactly as the BEO's package module applies one
 * (`applyPackageSnapshot`), an empty BEO billing row, the host's phone, a
 * booking number ("B-1001") and the host's answer to "Who pays for what guests
 * order during the party?". No deposit: the till takes it afterwards
 * through the platform's own counter deposit.
 *
 * THREE AT A TIME. Parties at one branch on one day are counted under one
 * advisory lock per branch and day, so two tills booking the same slot at
 * once are counted one after the other. A party whose time overlaps three
 * others (a party not cancelled, birthday, private event or school group) is
 * refused `party_slot_needs_approval` unless a manager's approval covers it
 * (`approvalCoversPartySlot`), and nothing is written.
 *
 * BY THE CALLER'S ID. The api mints the event id; the same id with the same
 * booking is a replay (the stored party comes back, nothing is written); the
 * same id for anything else is refused `id_in_use`.
 */

export type BookingOutcome<T> =
  | { ok: true; status: 200 | 201; body: T }
  | { ok: false; status: 400 | 404 | 409 | 422; error: string; message: string; details?: unknown };

const refuse = (
  status: 400 | 404 | 409 | 422,
  error: string,
  message: string,
  details?: unknown,
): { ok: false; status: 400 | 404 | 409 | 422; error: string; message: string; details?: unknown } =>
  details === undefined ? { ok: false, status, error, message } : { ok: false, status, error, message, details };

/** E.164: the platform normalises the phone (default region TH) before it calls. */
export const E164 = /^\+[1-9]\d{6,14}$/;

/** A party's length when its package names none, and the span of a party with no valid end time. */
export const DEFAULT_PARTY_HOURS = 2;

/** From the fourth party whose time overlaps three others, a manager approves. */
export const PARTIES_AT_ONE_TIME = 3;

/** The app's event types the POS reads as a party, the ones that share the party slots. */
export const SLOT_EVENT_TYPES = ["birthday", "private_event", "school_group"] as const;

export interface PartyBookingInput {
  id: string;
  coreBranchId: string;
  eventDate: string;
  startTime: string;
  packageTemplateId: string;
  /** E.164; checked here, so a missing one is `phone_required` rather than a validation error. */
  contactPhone?: string | null;
  hostName?: string | null;
  childName?: string | null;
  kids?: number | null;
  adults?: number | null;
  note?: string | null;
  guestOrdersPaidBy: GuestOrdersPaidBy;
  createdByName: string;
  approvalRequestId?: string | null;
  /**
   * SCRUM-1200 (Custom Party, CUSTOM_PARTY_CONTRACT.md 7.2): the priced lines of a party on the
   * Custom Party package; required with that package, refused with any other.
   */
  custom?: CustomPartyBuildInput | null;
}

export interface PartyBookingEvent {
  id: string;
  bookingNumber: string;
  branchId: string;
  coreBranchId: string;
  status: string;
  statusName: string;
  eventDate: string;
  startTime: string;
  endTime: string | null;
  packageTemplateId: string | null;
  packageName: string | null;
  guestOrdersPaidBy: GuestOrdersPaidBy | null;
  createdAt: string;
}

export interface PartyBookingResult {
  event: PartyBookingEvent;
  /** The other parties overlapping this one when it was made (0 on a replay's stored answer is not kept: it is recounted). */
  overlapCount: number;
  replayed: boolean;
}

export interface OverlappingParty {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  status: string;
}

// --- Times -----------------------------------------------------------------

const CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;

/** Minutes after midnight of "14:00" or "14:00:00"; null when it is not a time. */
export function minuteOfClock(value: string | null | undefined): number | null {
  if (typeof value !== "string") return null;
  const m = CLOCK.exec(value.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** "HH:mm" of minutes after midnight, on the clock (a party past midnight wraps). */
export function clockOfMinute(minute: number): string {
  const onClock = ((minute % 1440) + 1440) % 1440;
  return `${String(Math.floor(onClock / 60)).padStart(2, "0")}:${String(onClock % 60).padStart(2, "0")}`;
}

/**
 * A party's span in minutes, [start, end): its end time when it has a valid
 * one after its start, else start + 2 hours. Null when its start is not a time.
 */
export function spanOf(startTime: string | null | undefined, endTime: string | null | undefined): [number, number] | null {
  const start = minuteOfClock(startTime);
  if (start === null) return null;
  const end = minuteOfClock(endTime);
  return [start, end !== null && end > start ? end : start + DEFAULT_PARTY_HOURS * 60];
}

export const spansOverlap = (a: [number, number], b: [number, number]): boolean => a[0] < b[1] && b[0] < a[1];

/**
 * The parties at this app branch on this day whose time overlaps [startTime,
 * endTime): not archived, not cancelled, of the party types. The caller holds
 * the branch-and-day lock (`lockPartySlot`).
 */
export async function countOverlappingParties(
  tx: PoolClient,
  input: {
    tenantId: string;
    branchId: string;
    eventDate: string;
    startTime: string;
    endTime: string;
    excludeEventId?: string | null;
    /** The party's own length when it is known (a party past midnight keeps its length). */
    durationMinutes?: number;
  },
): Promise<{ overlapCount: number; overlapping: OverlappingParty[] }> {
  const start = minuteOfClock(input.startTime);
  const mine: [number, number] | null =
    start !== null && input.durationMinutes && input.durationMinutes > 0
      ? [start, start + input.durationMinutes]
      : spanOf(input.startTime, input.endTime);
  if (!mine) return { overlapCount: 0, overlapping: [] };
  const { rows } = await tx.query<{ id: string; title: string; start_time: string; end_time: string | null; status: string }>(
    `select e.id, e.title, e.start_time, e.end_time, e.status
       from core_events e
      where e.tenant_id = $1 and e.branch_id = $2 and e.event_date = $3
        and e.event_type::text = any($4::text[])
        and not e.is_archived and e.status <> 'cancelled'
        and ($5::uuid is null or e.id <> $5::uuid)
      order by e.start_time, e.id`,
    [input.tenantId, input.branchId, input.eventDate, [...SLOT_EVENT_TYPES], input.excludeEventId ?? null],
  );
  const overlapping: OverlappingParty[] = [];
  for (const row of rows) {
    const span = spanOf(row.start_time, row.end_time);
    if (!span || !spansOverlap(mine, span)) continue;
    overlapping.push({ id: row.id, title: row.title, startTime: clockOfMinute(span[0]), endTime: clockOfMinute(span[1]), status: row.status });
  }
  return { overlapCount: overlapping.length, overlapping };
}

/** One booking at a time per app branch and day, until the transaction ends. */
export async function lockPartySlot(tx: PoolClient, branchId: string, eventDate: string): Promise<void> {
  await tx.query(`select pg_advisory_xact_lock(hashtextextended('otoapp.party_slot:' || $1 || ':' || $2, 0))`, [branchId, eventDate]);
}

// --- The status --------------------------------------------------------------

/**
 * The status value the board shows as Upcoming for this park group: the one
 * stored as 'upcoming', else the one named "Upcoming" (case and spaces aside).
 * A park group with no statuses gets the board's four defaults, as the
 * inbox's booking makes them; one with statuses but no Upcoming gets
 * "Upcoming" appended at the end of its board.
 */
export async function upcomingStatusValue(tx: PoolClient, tenantId: string): Promise<string> {
  await tx.query(`select pg_advisory_xact_lock(hashtextextended('otoapp.event_statuses:' || $1, 0))`, [tenantId]);
  const { rows } = await tx.query<{ name: string; value: string; sort_order: number }>(
    `select name, value, sort_order from event_statuses where tenant_id = $1 order by sort_order`,
    [tenantId],
  );
  if (rows.some((s) => s.value === "upcoming")) return "upcoming";
  const named = rows.find((s) => s.name.trim().toLowerCase() === "upcoming");
  if (named) return named.value;
  if (rows.length === 0) {
    for (const s of DEFAULT_EVENT_STATUSES) {
      await tx.query(
        `insert into event_statuses (tenant_id, name, value, color, sort_order, is_default)
         values ($1, $2, $3, $4, $5, true)`,
        [tenantId, s.name, s.value, s.color, s.sortOrder],
      );
    }
    return "upcoming";
  }
  const upcoming = DEFAULT_EVENT_STATUSES[0];
  const nextOrder = Math.max(...rows.map((s) => s.sort_order), -1) + 1;
  await tx.query(
    `insert into event_statuses (tenant_id, name, value, color, sort_order, is_default)
     values ($1, $2, $3, $4, $5, false)`,
    [tenantId, upcoming.name, upcoming.value, upcoming.color, nextOrder],
  );
  return "upcoming";
}

// --- The party ---------------------------------------------------------------

/**
 * The title a party booked at the till gets: the child's, else the host's, else plain. A Custom
 * Party says so in its title (CUSTOM_PARTY_CONTRACT.md D6.1), the calendar's only label.
 */
export function bookingTitleOf(input: { childName?: string | null; hostName?: string | null; custom?: boolean }): string {
  const child = input.childName?.trim();
  const host = input.hostName?.trim();
  if (input.custom) {
    if (child) return `${child}'s Custom Party`;
    if (host) return `Custom Party – ${host}`;
    return "Custom Party";
  }
  if (child) return `${child}'s birthday`;
  if (host) return `Birthday – ${host}`;
  return "Birthday party";
}

const blank = (value: string | null | undefined): string | null => {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed ? trimmed : null;
};

interface StoredBooking {
  id: string;
  tenant_id: string;
  branch_id: string;
  core_branch_id: string | null;
  booking_number: string | null;
  status: string;
  status_name: string | null;
  event_date: string;
  start_time: string;
  end_time: string | null;
  whatsapp_phone_e164: string | null;
  guest_orders_paid_by: string | null;
  pos_created_by_name: string | null;
  template_id: string | null;
  package_name: string | null;
  /** The Custom Party's build fingerprint, kept through later changes of its lines; null on every other party. */
  custom_hash: string | null;
  created_at: Date;
}

async function storedBooking(tx: PoolClient, id: string): Promise<StoredBooking | null> {
  const { rows } = await tx.query<StoredBooking>(
    `select e.id, e.tenant_id, e.branch_id, b.core_branch_id, e.booking_number, e.status,
            (select s.name from event_statuses s
              where s.tenant_id = e.tenant_id and s.value = e.status
              order by s.sort_order limit 1) as status_name,
            e.event_date, e.start_time, e.end_time, e.whatsapp_phone_e164, e.guest_orders_paid_by,
            e.pos_created_by_name, s.template_id::text as template_id, s.package_name,
            s.custom_party->>'bookingHash' as custom_hash,
            e.created_at at time zone 'UTC' as created_at
       from core_events e
       left join branches b on b.id = e.branch_id
       left join beo_package_snapshots s on s.event_id = e.id
      where e.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

function bookingShape(row: StoredBooking, coreBranchId: string): PartyBookingEvent {
  return {
    id: row.id,
    bookingNumber: row.booking_number ?? "",
    branchId: row.branch_id,
    coreBranchId: (row.core_branch_id ?? coreBranchId).toLowerCase(),
    status: row.status,
    statusName: row.status_name ?? row.status,
    eventDate: row.event_date,
    startTime: row.start_time,
    endTime: row.end_time,
    packageTemplateId: row.template_id,
    packageName: row.package_name,
    guestOrdersPaidBy: row.guest_orders_paid_by === "guests_pay" || row.guest_orders_paid_by === "host_pays" ? row.guest_orders_paid_by : null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/** The same booking sent again: the fields a retry cannot change. */
function sameBooking(row: StoredBooking, tenantId: string, input: PartyBookingInput, customHash: string | null): boolean {
  return (
    (row.custom_hash ?? null) === customHash &&
    row.tenant_id === tenantId &&
    row.booking_number !== null &&
    (row.core_branch_id ?? "").toLowerCase() === input.coreBranchId.toLowerCase() &&
    row.event_date === input.eventDate &&
    minuteOfClock(row.start_time) === minuteOfClock(input.startTime) &&
    (row.template_id ?? "").toLowerCase() === input.packageTemplateId.toLowerCase() &&
    row.whatsapp_phone_e164 === (input.contactPhone ?? null) &&
    row.guest_orders_paid_by === input.guestOrdersPaidBy
  );
}

/** The app branch mapped to the platform branch, in this tenant. */
export async function appBranchOf(db: Pool | PoolClient, tenantId: string, coreBranchId: string): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `select id from branches where tenant_id = $1 and lower(core_branch_id) = lower($2) order by id limit 1`,
    [tenantId, coreBranchId],
  );
  return rows[0]?.id ?? null;
}

const BRANCH_NOT_MAPPED = () =>
  refuse(409, "branch_not_mapped", "This park has no branch in the OTO App, so no party was booked");

/**
 * Book a birthday party from the POS (CONTRACT.md 3.1). `covers` is the
 * approval check; the route passes the real one, a check passes a stub.
 */
export async function createPartyBooking(
  pool: Pool,
  tenantId: string,
  input: PartyBookingInput,
  options: { covers?: ApprovalCoversPartySlot; writers?: BeoSaveWriters } = {},
): Promise<BookingOutcome<PartyBookingResult>> {
  try {
    return await bookParty(pool, tenantId, input, options);
  } catch (error) {
    // A Custom Party's line refused after the party was begun: the transaction rolled back, nothing was kept.
    if (error instanceof CustomPartyRefusal) return error.outcome;
    throw error;
  }
}

async function bookParty(
  pool: Pool,
  tenantId: string,
  input: PartyBookingInput,
  options: { covers?: ApprovalCoversPartySlot; writers?: BeoSaveWriters },
): Promise<BookingOutcome<PartyBookingResult>> {
  const covers = options.covers ?? approvalCoversPartySlot;
  const phone = typeof input.contactPhone === "string" ? input.contactPhone.trim() : "";
  if (!E164.test(phone)) {
    return refuse(422, "phone_required", "A phone number is needed to book a party");
  }
  let custom: CustomPartyBuild | null = null;
  if (input.custom) {
    const parsed = customPartyBuildSchema.safeParse(input.custom);
    if (!parsed.success) {
      return refuse(422, "custom_line_invalid", "A line of the Custom Party is not valid", parsed.error.flatten());
    }
    custom = parsed.data;
  }
  const customHash = custom ? customBuildHash(custom) : null;
  const booking: PartyBookingInput = {
    ...input,
    contactPhone: phone,
    // A Custom Party's counts are its admission lines' quantities (CUSTOM_PARTY_CONTRACT.md 7.2).
    // SCRUM-1218: one with no admission lines keeps the booking's own counts, as a fixed package does.
    ...(custom?.kids && custom.adults ? { kids: custom.kids.quantity, adults: custom.adults.quantity } : {}),
  };

  return inTransaction(pool, async (tx) => {
    const replay = async (): Promise<BookingOutcome<PartyBookingResult> | null> => {
      const held = await storedBooking(tx, booking.id);
      if (!held) return null;
      if (!sameBooking(held, tenantId, booking, customHash)) {
        return refuse(409, "id_in_use", "This id already belongs to another event");
      }
      const span = spanOf(held.start_time, held.end_time);
      const { overlapCount } = span
        ? await countOverlappingParties(tx, {
            tenantId,
            branchId: held.branch_id,
            eventDate: held.event_date,
            startTime: clockOfMinute(span[0]),
            endTime: clockOfMinute(span[1]),
            excludeEventId: held.id,
            durationMinutes: span[1] - span[0],
          })
        : { overlapCount: 0 };
      return { ok: true, status: 200, body: { event: bookingShape(held, booking.coreBranchId), overlapCount, replayed: true } };
    };
    const earlier = await replay();
    if (earlier) return earlier;

    const branchId = await appBranchOf(tx, tenantId, booking.coreBranchId);
    if (!branchId) return BRANCH_NOT_MAPPED();

    const dz = drizzle(tx, { schema }) as unknown as DbExecutor;
    const t = schema.birthdayPackageTemplates;
    const [template] = await dz
      .select()
      .from(t)
      .where(
        and(
          eq(t.id, booking.packageTemplateId),
          eq(t.tenantId, tenantId),
          eq(t.isActive, true),
          or(isNull(t.branchId), eq(t.branchId, branchId)),
        ),
      );
    if (!template) {
      return refuse(404, "package_not_found", "That birthday package is not offered at this park");
    }
    // SCRUM-1200 (CUSTOM_PARTY_CONTRACT.md 7.2): a template is a Custom Party's only by its pricing mode.
    const isCustom = template.pricingMode === CUSTOM_PARTY_PRICING_MODE;
    if (custom && !isCustom) {
      return refuse(422, "custom_not_custom_package", "Lines of a Custom Party were sent with a fixed package");
    }
    if (!custom && isCustom) {
      return refuse(422, "custom_build_required", "A Custom Party needs its lines: build the party first");
    }
    const checked = custom ? await checkCustomPartyBuild(tx, tenantId, template.id, custom) : null;
    if (checked && !checked.ok) return checked;

    const start = minuteOfClock(booking.startTime)!;
    const hours = template.hours && template.hours > 0 ? template.hours : DEFAULT_PARTY_HOURS;
    const startTime = clockOfMinute(start);
    const endTime = clockOfMinute(start + hours * 60);

    await lockPartySlot(tx, branchId, booking.eventDate);
    const { overlapCount, overlapping } = await countOverlappingParties(tx, {
      tenantId,
      branchId,
      eventDate: booking.eventDate,
      startTime,
      endTime,
      excludeEventId: booking.id,
      durationMinutes: hours * 60,
    });
    if (overlapCount >= PARTIES_AT_ONE_TIME) {
      const covered = booking.approvalRequestId
        ? await covers(tx, {
            tenantId,
            branchId,
            approvalRequestId: booking.approvalRequestId,
            eventDate: booking.eventDate,
            startTime,
            eventId: booking.id,
          })
        : false;
      if (!covered) {
        return refuse(
          409,
          "party_slot_needs_approval",
          `${overlapCount} parties already overlap this time. A manager must approve a fourth.`,
          { overlapCount, overlapping },
        );
      }
    }

    const status = await upcomingStatusValue(tx, tenantId);
    const host = blank(booking.hostName);
    await tx.query("savepoint party_booking_write");
    try {
      await tx.query(
        `insert into core_events
           (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
            num_children, num_adults, child_name, booking_name, parent_name,
            whatsapp_phone_raw, whatsapp_phone_e164, whatsapp_parse_valid, internal_staff_notes, status,
            booking_number, guest_orders_paid_by, pos_created_by_name)
         values ($1, $2, $3, 'birthday', $4, $5, $6, $7, $8, $9, $10, $11, $11, $12, $12, true, $13, $14,
                 'B-' || nextval('core_event_booking_number_seq'), $15, $16)`,
        [
          booking.id,
          tenantId,
          branchId,
          bookingTitleOf({ ...booking, custom: isCustom }),
          booking.eventDate,
          startTime,
          endTime,
          booking.kids ?? null,
          booking.adults ?? null,
          blank(booking.childName),
          host,
          phone,
          blank(booking.note),
          status,
          booking.guestOrdersPaidBy,
          booking.createdByName.trim(),
        ],
      );
    } catch (err) {
      if ((err as { code?: string }).code !== "23505") throw err;
      // Another arrival under this very id committed first: its party decides.
      await tx.query("rollback to savepoint party_booking_write");
      const taken = await replay();
      if (taken) return taken;
      throw err;
    }
    await tx.query(`insert into beo_event_billing (event_id) values ($1) on conflict (event_id) do nothing`, [booking.id]);
    await applyPackageSnapshot(dz, { eventId: booking.id, template });
    if (custom && checked?.ok) {
      await writeCustomPartyBuild(tx, {
        tenantId,
        eventId: booking.id,
        build: custom,
        programmes: checked.programmes,
        createdByName: booking.createdByName,
        writers: options.writers,
      });
    }

    const made = await storedBooking(tx, booking.id);
    return { ok: true, status: 201, body: { event: bookingShape(made!, booking.coreBranchId), overlapCount, replayed: false } };
  });
}

// --- The packages --------------------------------------------------------------

export interface BirthdayPackageOffer {
  templateId: string;
  name: string;
  description: string | null;
  includedSummary: string | null;
  kidsIncluded: number | null;
  adultsIncluded: number | null;
  hours: number | null;
  priceWeekdaySatang: number;
  priceWeekendSatang: number;
  extraChildWeekdaySatang: number | null;
  extraChildWeekendSatang: number | null;
  extraAdultWeekdaySatang: number | null;
  extraAdultWeekendSatang: number | null;
  sortOrder: number;
  /** SCRUM-1200 (CUSTOM_PARTY_CONTRACT.md 7.1): `custom` for the Custom Party package (its prices set per party). */
  pricingMode: "fixed" | "custom";
  /** The package's add-on lines (not included), in the settings' order: what the Custom Party's Build step offers. */
  addOns: BirthdayPackageAddOn[];
}

export interface BirthdayPackageAddOn {
  templateLineId: string;
  label: string;
  category: string;
  unitSatang: number;
  priceIsFrom: boolean;
}

/**
 * The birthday packages a till offers at this park (CONTRACT.md 3.2): active,
 * this park group's, for any park or this one, in the settings' order. Both
 * day prices, in satang, with the fallbacks otoapp_v.event_packages reads
 * (weekday else the base price; weekend else the weekday's); the api picks
 * the date's.
 */
export async function listBirthdayPackages(
  pool: Pool,
  tenantId: string,
  coreBranchId: string,
): Promise<BookingOutcome<{ packages: BirthdayPackageOffer[] }>> {
  const branchId = await appBranchOf(pool, tenantId, coreBranchId);
  if (!branchId) return BRANCH_NOT_MAPPED();
  const { rows } = await pool.query<{
    id: string;
    name: string;
    description: string | null;
    included_summary: string | null;
    kids_included: number | null;
    adults_included: number | null;
    hours: number | null;
    base_price: number;
    price_weekday: number | null;
    price_weekend: number | null;
    extra_child_weekday: number | null;
    extra_child_weekend: number | null;
    extra_adult_weekday: number | null;
    extra_adult_weekend: number | null;
    sort_order: number;
    pricing_mode: string | null;
  }>(
    `select id, name, description, included_summary, kids_included, adults_included, hours, base_price,
            price_weekday, price_weekend, extra_child_weekday, extra_child_weekend,
            extra_adult_weekday, extra_adult_weekend, sort_order, pricing_mode
       from birthday_package_templates
      where tenant_id = $1 and is_active and (branch_id is null or branch_id = $2)
      order by sort_order, name, id`,
    [tenantId, branchId],
  );
  const { rows: addOnRows } = rows.length
    ? await pool.query<{ id: string; package_template_id: string; label: string; category: string; default_unit_price: number; price_is_from: boolean }>(
        `select id::text as id, package_template_id::text as package_template_id, label, category, default_unit_price, price_is_from
           from package_line_item_templates
          where package_template_id = any($1::uuid[]) and not included
          order by sort_order, label, id`,
        [rows.map((r) => r.id)],
      )
    : { rows: [] };
  const addOnsOf = (templateId: string): BirthdayPackageAddOn[] =>
    addOnRows
      .filter((a) => a.package_template_id.toLowerCase() === templateId.toLowerCase())
      .map((a) => ({ templateLineId: a.id, label: a.label, category: a.category, unitSatang: a.default_unit_price, priceIsFrom: a.price_is_from }));
  return {
    ok: true,
    status: 200,
    body: {
      packages: rows.map((r) => {
        const weekday = r.price_weekday ?? r.base_price;
        return {
          templateId: r.id,
          name: r.name,
          description: r.description,
          includedSummary: r.included_summary,
          kidsIncluded: r.kids_included,
          adultsIncluded: r.adults_included,
          hours: r.hours,
          priceWeekdaySatang: weekday,
          priceWeekendSatang: r.price_weekend ?? weekday,
          extraChildWeekdaySatang: r.extra_child_weekday,
          extraChildWeekendSatang: r.extra_child_weekend,
          extraAdultWeekdaySatang: r.extra_adult_weekday,
          extraAdultWeekendSatang: r.extra_adult_weekend,
          sortOrder: r.sort_order,
          pricingMode: r.pricing_mode === CUSTOM_PARTY_PRICING_MODE ? "custom" : "fixed",
          addOns: addOnsOf(r.id),
        };
      }),
    },
  };
}
