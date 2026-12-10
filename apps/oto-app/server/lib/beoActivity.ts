import { and, eq, inArray, like, sql } from "drizzle-orm";
import { activityLog, coreEvents } from "@shared/schema";
import { db } from "../db";
import { storage } from "../storage";
import type { DbExecutor } from "./packageSnapshot";
import {
  BEO_PARTS,
  BEO_PART_ROW_TYPES,
  changedFieldsOf,
  READERS,
  rowSavedPart,
  versionOfPart,
  type BeoPart,
  type BeoPartVersions,
} from "./beoPartVersions";

/**
 * SCRUM-1093 (BEO redesign story A, A4; BUILD_PLAN.md 2.8): RECORDS OF WHO
 * DID WHAT TO A BEO, in the Activity Logbook (`activity_log`).
 *
 * One row per change, written by the writer that made it, as the AI Fill's
 * `beo_ai_fill` rows are: counts, field names and times only, never the words
 * of a note, a request, an allergy or a chat, never a phone number. Every row
 * says, in its `metadataJson`, which part it changed and the part versions it
 * left (`{ eventId, part, parts?, partVersions, fields, … }`), so a window's
 * Save refused because the part moved can name who moved it
 * (`partChangedWords`, server/lib/beoPartVersions.ts).
 *
 *   beo_part_saved           a part's edit window (server/beo-part-routes.ts),
 *                            and the editor's Save (`PUT /api/events/:eventId/beo`)
 *   beo_timeline_row_hidden  a row the BEO makes hidden from the timeline
 *   beo_timeline_row_shown   hidden rows shown again ("Restore auto items")
 *   beo_programme_changed    the Programme window saved (server/beo-programme-routes.ts)
 *   beo_plan_moved, beo_steps_finished
 *                            written by the routes of stories C and I with
 *                            `recordBeoActivity`, in the same shape.
 *
 * The contract: docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md.
 */

export type BeoActivityType = (typeof BEO_PART_ROW_TYPES)[number];

/** The party a row is about: its park group and park, and the name the logbook shows. */
export interface BeoActivityParty {
  id: string;
  tenantId: string;
  branchId: string | null;
  title: string | null;
}

export const BEO_PART_WORDS: Record<BeoPart, string> = { event: "Event", food: "Food & Drinks", notes: "Notes", programme: "Programme" };

/** A part's field as the logbook says it. */
const FIELD_WORDS: Record<string, string> = {
  title: "name",
  eventDate: "date",
  startTime: "start time",
  endTime: "end time",
  locationText: "room",
  childName: "child",
  kidTurningAge: "age",
  numChildren: "kids",
  numAdults: "adults",
  expectedExtraKids: "expected extra kids",
  expectedExtraAdults: "expected extra adults",
  socksArrangement: "socks",
  socksNote: "socks note",
  bookingName: "booking name",
  whatsappPhoneRaw: "WhatsApp number",
  color: "calendar colour",
  guestOrdersPaidBy: "who pays for guests' orders",
  partyHost: "hosts",
  package: "package and add-ons",
  allergiesNotes: "allergies",
  decoration: "decoration",
  kitchenPlan: "kitchen plan",
  barPlan: "bar",
  setupPlan: "setup",
  hasPackage: "package",
  slipsTime: "slips time",
  requests: "requests and notes for the team",
  finalMessage: "final message",
  reminders: "reminders",
  posNotes: "older POS notes",
  activities: "activities",
  stepWords: "words on the timeline",
  typedRows: "older timeline rows",
  hiddenRows: "hidden timeline rows",
};
/** The fields a row names, in the logbook's words: "activities, words on the timeline". */
export const fieldWords = (fields: string[]): string => fields.map((field) => FIELD_WORDS[field] ?? field).join(", ");

const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
/** A count or a clock time as a row keeps it; empty is none. */
const heldOf = (value: unknown): string | number | null =>
  typeof value === "number" ? value : typeof value === "string" && value.trim() ? value.trim() : null;

/** The guests and times of a part as stored (counts and clock times only: what a row may say before and after). */
export function guestsAndTimesOf(part: BeoPart, stored: unknown): Record<string, string | number | null> {
  const held = recordOf(stored);
  if (part === "event") {
    const event = recordOf(held.event);
    return Object.fromEntries(
      (["eventDate", "startTime", "endTime", "numChildren", "numAdults", "expectedExtraKids", "expectedExtraAdults"] as const).map((key) => [key, heldOf(event[key])]),
    );
  }
  if (part === "food") {
    const kitchen = recordOf(held.kitchenPlan);
    const menus = recordOf(kitchen.menus);
    return {
      kidsFoodTime: heldOf(menus.kidsFoodTime),
      adultsFoodTime: heldOf(menus.adultsFoodTime),
      cakeTime: heldOf(kitchen.cakeTime),
      barTime: heldOf(recordOf(held.barPlan).serviceTime),
      setupReadyBy: heldOf(recordOf(recordOf(held.setupPlan).setupTasks).readyBy),
      slipsTime: heldOf(held.slipsTime),
    };
  }
  return {};
}

/** Only the guests and times that moved, as `{ before, after }`; nothing when none did. */
function movedOf(before: Record<string, string | number | null>, after: Record<string, string | number | null>): { before?: Record<string, unknown>; after?: Record<string, unknown> } {
  const keys = Object.keys({ ...before, ...after }).filter((key) => (before[key] ?? null) !== (after[key] ?? null));
  if (keys.length === 0) return {};
  return {
    before: Object.fromEntries(keys.map((key) => [key, before[key] ?? null])),
    after: Object.fromEntries(keys.map((key) => [key, after[key] ?? null])),
  };
}

/** "BEO "ZZ TEST Mila turns 6": …", the party named as the logbook names a BEO. */
const onBeo = (party: BeoActivityParty, said: string): string => `BEO "${party.title ?? "untitled"}": ${said}`.slice(0, 2000);

/**
 * One BEO activity row, written through the caller's transaction when it holds one (so the row
 * and the change it records are one), by the app's own writer (`storage.createActivityLog`,
 * which marks a row written while viewing as someone else). `metadataJson` keeps its keys in
 * this order: `eventId`, `part`, `parts` (when it changed several), `partVersions`, `fields`,
 * then the row's own.
 */
export async function recordBeoActivity(
  ex: DbExecutor,
  row: {
    type: BeoActivityType;
    party: BeoActivityParty;
    userId: string | null;
    summary: string;
    part: BeoPart | "beo";
    parts?: BeoPart[];
    partVersions: Partial<BeoPartVersions>;
    fields: string[];
    extra?: Record<string, unknown>;
  },
): Promise<void> {
  await storage.createActivityLog(
    {
      tenantId: row.party.tenantId,
      branchId: row.party.branchId,
      activityType: row.type,
      createdBy: row.userId,
      summaryText: onBeo(row.party, row.summary),
      metadataJson: JSON.stringify({
        eventId: row.party.id,
        part: row.part,
        ...(row.parts ? { parts: row.parts } : {}),
        partVersions: row.partVersions,
        fields: row.fields,
        ...(row.extra ?? {}),
      }),
    },
    ex,
  );
}

/**
 * A part's window saved (`beo_part_saved`), inside the Save's own transaction once its writes are
 * done: the part as it was when the Save held it and as the Save leaves it, the versions it
 * leaves. A Save that changed nothing writes no row.
 */
export async function recordPartSaved(
  ex: DbExecutor,
  input: {
    party: BeoActivityParty;
    userId: string;
    part: BeoPart;
    before: unknown;
    after: unknown;
    partVersions: BeoPartVersions;
    /** Another part this Save's own writes moved too (the Event window's package moves the Food & Drinks slips time). */
    alsoMoved?: BeoPart[];
  },
): Promise<string[]> {
  const fields = changedFieldsOf(input.part, input.before, input.after);
  if (fields.length === 0) return fields;
  const also = (input.alsoMoved ?? []).filter((part) => part !== input.part);
  await recordBeoActivity(ex, {
    type: "beo_part_saved",
    party: input.party,
    userId: input.userId,
    summary: `${BEO_PART_WORDS[input.part]} saved (${fieldWords(fields)})`,
    part: input.part,
    ...(also.length > 0 ? { parts: [input.part, ...also] } : {}),
    partVersions: input.partVersions,
    fields,
    extra: movedOf(guestsAndTimesOf(input.part, input.before), guestsAndTimesOf(input.part, input.after)),
  });
  return fields;
}

/** Every part as stored now (the BEO's four `read*Part`), one after another (a transaction's one connection takes one query at a time). */
export async function readBeoParts(ex: DbExecutor, eventId: string): Promise<Record<BeoPart, unknown>> {
  const parts: Partial<Record<BeoPart, unknown>> = {};
  for (const part of BEO_PARTS) parts[part] = await READERS[part](ex, eventId);
  return parts as Record<BeoPart, unknown>;
}

/** The database's own clock now, as the activity rows' `created_at` keeps it (no zone). */
export async function beoClockNow(ex: DbExecutor): Promise<string> {
  const result = await ex.execute(sql`select (now()::timestamp)::text as at`);
  const rows = (Array.isArray(result) ? result : (result as { rows?: unknown[] }).rows ?? []) as { at: string }[];
  return rows[0]!.at;
}

/**
 * The editor's Save (`PUT /api/events/:eventId/beo`, the side-sheet editor and later the new
 * party's final Save): one `beo_part_saved` row with `part: "beo"`, naming the parts this Save
 * moved (`parts`, of those its body named) and their fields, after its writes and the
 * additional-bill sync, under the BEO's write lock. That Save is not one transaction and checks
 * no version, so a part another writer saved after it began, and which that writer's own row
 * already names at the version it has now, is not claimed for this Save.
 */
export async function recordEditorSave(
  input: { eventId: string; userId: string; named: BeoPart[]; before: Record<BeoPart, unknown>; startedAt: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.eventId}))`);
    const [party] = await tx.select({ id: coreEvents.id, tenantId: coreEvents.tenantId, branchId: coreEvents.branchId, title: coreEvents.title }).from(coreEvents).where(eq(coreEvents.id, input.eventId));
    if (!party) return;
    const after = await readBeoParts(tx, input.eventId);
    const partVersions = Object.fromEntries(BEO_PARTS.map((part) => [part, versionOfPart(part, after[part])])) as BeoPartVersions;
    const moved = input.named.filter((part) => versionOfPart(part, input.before[part]) !== partVersions[part]);
    if (moved.length === 0) return;
    const since = await tx
      .select({ metadataJson: activityLog.metadataJson })
      .from(activityLog)
      .where(and(
        eq(activityLog.tenantId, party.tenantId),
        inArray(activityLog.activityType, [...BEO_PART_ROW_TYPES]),
        like(activityLog.metadataJson, `%"eventId":"${input.eventId}"%`),
        sql`${activityLog.createdAt} >= ${input.startedAt}::timestamp`,
      ));
    const claimedElsewhere = (part: BeoPart) =>
      since.some((row) => {
        try {
          const meta = recordOf(JSON.parse(row.metadataJson ?? "{}"));
          return rowSavedPart(meta, part) && recordOf(meta.partVersions)[part] === partVersions[part];
        } catch {
          return false;
        }
      });
    const parts = moved.filter((part) => !claimedElsewhere(part));
    if (parts.length === 0) return;
    const fieldsOf = Object.fromEntries(parts.map((part) => [part, changedFieldsOf(part, input.before[part], after[part])])) as Record<BeoPart, string[]>;
    const before: Record<string, unknown> = {};
    const afterTimes: Record<string, unknown> = {};
    for (const part of parts) {
      const times = movedOf(guestsAndTimesOf(part, input.before[part]), guestsAndTimesOf(part, after[part]));
      Object.assign(before, times.before ?? {});
      Object.assign(afterTimes, times.after ?? {});
    }
    await recordBeoActivity(tx, {
      type: "beo_part_saved",
      party,
      userId: input.userId,
      summary: `saved in the editor (${parts.map((part) => `${BEO_PART_WORDS[part]}: ${fieldWords(fieldsOf[part])}`).join("; ")})`,
      part: "beo",
      parts,
      partVersions: Object.fromEntries(BEO_PARTS.map((part) => [part, partVersions[part]])) as BeoPartVersions,
      fields: parts.flatMap((part) => fieldsOf[part]),
      extra: Object.keys(before).length > 0 ? { before, after: afterTimes } : {},
    });
  });
}

/** The words a timeline row's hide or show leaves in the logbook. */
export const timelineRowWords = {
  hidden: (label: string) => `"${label.slice(0, 200)}" hidden from the timeline`,
  shown: (count: number) => `${count} hidden timeline ${count === 1 ? "row" : "rows"} shown again`,
};
