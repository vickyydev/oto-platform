import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, like } from "drizzle-orm";
import {
  activityLog,
  beoAssignmentTargets,
  beoBarPlans,
  beoEntertainmentItems,
  beoEventBilling,
  beoKitchenPlans,
  beoPackageSnapshotItems,
  beoPackageSnapshots,
  beoPartyHostAssignments,
  beoSetupPlans,
  beoTimelineItems,
  beoTimelineStepWords,
  branches,
  coreEvents,
  users,
  type ActivityType,
} from "@shared/schema";
import { getLocalTimeString } from "../timezone-utils";
import type { DbExecutor } from "./packageSnapshot";
import { partyExtrasOf } from "@shared/beoPartyExtras";

/**
 * SCRUM-1093 (BEO redesign story A, BUILD_PLAN.md 2.1): THE BEO'S PARTS AND
 * THEIR VERSIONS.
 *
 * The record shows a party in parts, and each part is edited in a window of
 * its own with one Save. A part's version is a hash of that part's stored
 * rows, as `beoReviewState` hashes the whole BEO for the AI approval: it moves
 * whoever changed the rows (a part's Save, the editor's Save, the POS's kitchen
 * edit, the Day-of view, the parent's set-menu answer, an AI approval), with no
 * version column for any writer to raise. A window sends back the version it
 * opened with; a Save over a part that moved since is refused
 * (`BEO_PART_CHANGED`) and nothing of it is written.
 *
 * What is NOT in a version: the time a row was last written and who wrote it
 * (a Save that changes nothing changes no version), the till's billing marks
 * on a line (`billingSync`, written after a Save by the additional-bill sync),
 * the kitchen's sign-off (its own route) and the Day-of view's ticks on a
 * timeline row (a tick is not an edit of the programme); nor the kitchen plan's
 * older copy of its food lists where `menus` holds them (`kitchenPlanAsRead`,
 * below), which that sync rewrites too.
 */

export const BEO_PARTS = ["event", "food", "notes", "programme"] as const;
export type BeoPart = (typeof BEO_PARTS)[number];
export type BeoPartVersions = Record<BeoPart, string>;

/** The refusal's code, for the window to show the words and offer to reload. */
export const BEO_PART_CHANGED = "BEO_PART_CHANGED";

/** The party's own columns the Event window writes (the rest of the part: hosts and the package). */
export const EVENT_PART_COLUMNS = [
  "title",
  "eventDate",
  "startTime",
  "endTime",
  "locationText",
  "childName",
  "kidTurningAge",
  "numChildren",
  "numAdults",
  "expectedExtraKids",
  "expectedExtraAdults",
  "socksArrangement",
  "socksNote",
  "bookingName",
  "whatsappPhoneRaw",
  "color",
] as const;
export type EventPartColumn = (typeof EVENT_PART_COLUMNS)[number];

/** Keys left out of every version, at any depth. */
const NOT_VERSIONED = new Set([
  "updatedAt",
  "updatedByUserId",
  "billingSync",
  "kitchenResolvedUserId",
  "kitchenResolvedAt",
  "isCompleted",
  "completedAt",
  "completedByUserId",
]);

/** Stable across JSONB key order; a Date as its instant. */
function stable(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !NOT_VERSIONED.has(key))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, held]) => [key, stable(held)]),
    );
  }
  return value;
}

/** A hash of any value as stored (the keys of NOT_VERSIONED left out at any depth). */
export function partVersionOf(part: unknown): string {
  return createHash("sha256").update(JSON.stringify(stable(part) ?? null)).digest("hex");
}

const byId = <T extends { id: string }>(rows: T[]): T[] => [...rows].sort((a, b) => a.id.localeCompare(b.id));
const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/**
 * The kitchen plan as its readers read it. `simplifiedMenus` is the older copy of the two food
 * lists of `menus`; every reader reads it only for a list `menus` does not hold (server/pdf.ts,
 * client beo-view-only.tsx and beo-event-editor.tsx, shared/beoTimeline.ts), so only such a list
 * is in the version. The additional-bill sync copies `menus`' lists into it after a Save
 * (server/lib/beoAdditionalBilling.ts): that copy is not an edit and moves no version.
 */
function kitchenPlanAsRead(plan: unknown): unknown {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return plan ?? null;
  const { simplifiedMenus, ...rest } = plan as Record<string, unknown>;
  const menus = recordOf(rest.menus);
  const older = recordOf(simplifiedMenus);
  const read = (["kids", "adults"] as const).filter((list) => !Array.isArray(menus[list]) && older[list] !== undefined);
  return read.length > 0 ? { ...rest, simplifiedMenus: Object.fromEntries(read.map((list) => [list, older[list]])) } : rest;
}

/** A part as stored (`read*Part`), as far as its version reads it. */
export function versionedPart(part: BeoPart, stored: unknown): unknown {
  if (part !== "food" || !stored || typeof stored !== "object") return stored;
  const food = stored as Record<string, unknown>;
  return { ...food, kitchenPlan: kitchenPlanAsRead(food.kitchenPlan) };
}

/** A part's version: the hash of its stored rows (`read*Part`) as its readers read them. */
export function versionOfPart(part: BeoPart, stored: unknown): string {
  return partVersionOf(versionedPart(part, stored));
}

/** The keys of two records whose values differ. */
const keysChanged = (before: Record<string, unknown>, after: Record<string, unknown>): string[] =>
  Object.keys({ ...before, ...after }).filter((key) => partVersionOf(before[key]) !== partVersionOf(after[key]));

/**
 * The fields of a part a Save changed, by the part's own keys (the activity record's "fields
 * changed", BUILD_PLAN.md 2.8): the Event part's by the party's own fields, then `partyHost` and
 * `package`; every other part's by the keys of its `read*Part`.
 */
export function changedFieldsOf(part: BeoPart, before: unknown, after: unknown): string[] {
  const was = recordOf(versionedPart(part, before));
  const now = recordOf(versionedPart(part, after));
  if (part !== "event") return keysChanged(was, now);
  return [
    ...keysChanged(recordOf(was.event), recordOf(now.event)),
    ...keysChanged({ partyHost: was.partyHost, package: was.packageSnapshot, extras: was.extras }, { partyHost: now.partyHost, package: now.packageSnapshot, extras: now.extras }),
  ];
}

/** The Event part as stored: the party's own fields of the window, its hosts, its package and add-ons (the slips time is Food & Drinks'). */
export async function readEventPart(ex: DbExecutor, eventId: string) {
  const [event] = await ex.select().from(coreEvents).where(eq(coreEvents.id, eventId));
  const fields = Object.fromEntries(EVENT_PART_COLUMNS.map((key) => [key, event ? event[key] ?? null : null])) as {
    [K in EventPartColumn]: (typeof coreEvents.$inferSelect)[K] | null;
  };
  const [partyHost] = await ex.select().from(beoPartyHostAssignments).where(eq(beoPartyHostAssignments.eventId, eventId));
  const [snapshot] = await ex.select().from(beoPackageSnapshots).where(eq(beoPackageSnapshots.eventId, eventId));
  const items = snapshot
    ? await ex.select().from(beoPackageSnapshotItems).where(eq(beoPackageSnapshotItems.snapshotId, snapshot.id)).orderBy(asc(beoPackageSnapshotItems.sortOrder), asc(beoPackageSnapshotItems.id))
    : [];
  const packageSnapshot = snapshot ? (({ slipsTime: _slips, ...rest }) => ({ ...rest, items }))(snapshot) : null;
  // SCRUM-1170: the party's own extras (shared/beoPartyExtras.ts), in the part only when it holds
  // some, so a party with none reads, and is versioned, exactly as before.
  const [billing] = await ex.select({ addOns: beoEventBilling.addOns }).from(beoEventBilling).where(eq(beoEventBilling.eventId, eventId));
  const extras = partyExtrasOf(billing?.addOns);
  // SCRUM-1218: who pays for what guests order (a party booked at the POS holds an answer), in the
  // part only when the party holds one, so a party with none reads, and is versioned, as before.
  const guestOrdersPaidBy = event?.guestOrdersPaidBy ?? null;
  return {
    ...(extras.length > 0 ? { extras } : {}),
    event: guestOrdersPaidBy ? { ...fields, guestOrdersPaidBy } : fields,
    partyHost: partyHost
      ? {
          assignmentMode: partyHost.assignmentMode,
          assignedEmployeeId: partyHost.assignedEmployeeId,
          assignedUserId: partyHost.assignedUserId,
          assignedRoleId: partyHost.assignedRoleId,
          backupEmployeeId: partyHost.backupEmployeeId,
          backupUserId: partyHost.backupUserId,
          ...(partyHost.supportingHosts ? { supportingHosts: partyHost.supportingHosts } : {}),
        }
      : null,
    packageSnapshot,
  };
}

/** The Food & Drinks part as stored: allergies, decoration, the kitchen, bar and setup plans, and the slips time. */
export async function readFoodPart(ex: DbExecutor, eventId: string) {
  const [event] = await ex.select({ allergiesNotes: coreEvents.allergiesNotes, decoration: coreEvents.decoration }).from(coreEvents).where(eq(coreEvents.id, eventId));
  const [kitchenPlan] = await ex.select().from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));
  const [barPlan] = await ex.select().from(beoBarPlans).where(eq(beoBarPlans.eventId, eventId));
  const [setupPlan] = await ex.select().from(beoSetupPlans).where(eq(beoSetupPlans.eventId, eventId));
  const [snapshot] = await ex.select({ slipsTime: beoPackageSnapshots.slipsTime }).from(beoPackageSnapshots).where(eq(beoPackageSnapshots.eventId, eventId));
  return {
    allergiesNotes: event?.allergiesNotes ?? null,
    decoration: event?.decoration ?? null,
    kitchenPlan: kitchenPlan ?? null,
    barPlan: barPlan ?? null,
    setupPlan: setupPlan ?? null,
    hasPackage: !!snapshot,
    slipsTime: snapshot?.slipsTime ?? null,
  };
}

/** The Notes part as stored: requests and notes for the team, the final message, the reminders (not billed), the older POS notes. */
export async function readNotesPart(ex: DbExecutor, eventId: string) {
  const [event] = await ex.select({ specialRequests: coreEvents.specialRequests, internalStaffNotes: coreEvents.internalStaffNotes }).from(coreEvents).where(eq(coreEvents.id, eventId));
  const [billing] = await ex.select({ addOns: beoEventBilling.addOns }).from(beoEventBilling).where(eq(beoEventBilling.eventId, eventId));
  const details = recordOf(recordOf(billing?.addOns).partyDetails);
  return {
    requests: event?.specialRequests ?? null,
    finalMessage: event?.internalStaffNotes ?? null,
    reminders: Array.isArray(details.items) ? (details.items as unknown[]) : [],
    posNotes: typeof details.notes === "string" && details.notes.trim() ? details.notes : null,
  };
}

/** The Programme part as stored: the activities and their people, the words on the BEO's own rows, the older typed rows and the rows hidden. */
export async function readProgrammePart(ex: DbExecutor, eventId: string) {
  const activities = byId(await ex.select().from(beoEntertainmentItems).where(eq(beoEntertainmentItems.eventId, eventId)));
  const people = activities.length
    ? byId(await ex.select().from(beoAssignmentTargets).where(inArray(beoAssignmentTargets.entertainmentItemId, activities.map((a) => a.id))))
    : [];
  const stepWords = (await ex.select({ sourceKey: beoTimelineStepWords.sourceKey, words: beoTimelineStepWords.words }).from(beoTimelineStepWords).where(eq(beoTimelineStepWords.eventId, eventId)))
    .sort((a, b) => a.sourceKey.localeCompare(b.sourceKey));
  const typedRows = byId(await ex.select().from(beoTimelineItems).where(and(eq(beoTimelineItems.eventId, eventId), eq(beoTimelineItems.isSystemGenerated, false))));
  const [event] = await ex.select({ suppressed: coreEvents.suppressedTimelineSources }).from(coreEvents).where(eq(coreEvents.id, eventId));
  return {
    activities: activities.map((a) => ({ ...a, people: people.filter((p) => p.entertainmentItemId === a.id) })),
    stepWords,
    typedRows,
    hiddenRows: [...(event?.suppressed ?? [])].sort(),
  };
}

export const READERS: Record<BeoPart, (ex: DbExecutor, eventId: string) => Promise<unknown>> = {
  event: readEventPart,
  food: readFoodPart,
  notes: readNotesPart,
  programme: readProgrammePart,
};

/** One part's version as stored now (read through the caller's transaction when it holds one). */
export async function readPartVersion(ex: DbExecutor, eventId: string, part: BeoPart): Promise<string> {
  return versionOfPart(part, await READERS[part](ex, eventId));
}

/**
 * Every part's version as stored now: what `GET /api/events/:eventId/beo` answers as `partVersions`.
 * The parts are read one after another: inside a transaction the reads share one connection,
 * which takes one query at a time.
 */
export async function partVersionsOf(ex: DbExecutor, eventId: string): Promise<BeoPartVersions> {
  const versions: Partial<BeoPartVersions> = {};
  for (const part of BEO_PARTS) versions[part] = await readPartVersion(ex, eventId, part);
  return versions as BeoPartVersions;
}

/**
 * The BEO's activity rows that say which part versions they left (BUILD_PLAN.md 2.8,
 * server/lib/beoActivity.ts): `metadataJson` `{ eventId, part, parts?, partVersions, fields }`.
 */
export const BEO_PART_ROW_TYPES = [
  "beo_part_saved",
  "beo_plan_moved",
  "beo_programme_changed",
  "beo_timeline_row_hidden",
  "beo_timeline_row_shown",
  "beo_steps_finished",
] as const satisfies readonly ActivityType[];

/** Whether a row's metadata says it saved this part (its `part`, or one of its `parts`). */
export function rowSavedPart(meta: Record<string, unknown>, part: BeoPart): boolean {
  return meta.part === part || (Array.isArray(meta.parts) && meta.parts.includes(part));
}

/**
 * The words of a refused Save (BUILD_PLAN.md 2.1): "Changed by ZZ TEST Host A at 15:40", from
 * the newest BEO activity row of the party that saved this part and left it at the version it
 * has now (its `metadataJson.part`, and `partVersions[part]`, as the BEO's activity rows record
 * them, section 2.8), the time in the park's own clock; else "Changed elsewhere": a writer that
 * keeps no such row (the Day-of view's notes, the parent's set-menu answer, the POS's kitchen
 * edit) is never given another person's name, nor is a row that saved another part.
 */
export async function partChangedWords(
  ex: DbExecutor,
  party: { id: string; tenantId: string; branchId: string | null },
  part: BeoPart,
  current: string,
): Promise<{ words: string; by: string | null; at: Date | null }> {
  // Both are the app's own: a uuid and a sha256 in hex hold no LIKE wildcard.
  const rows = await ex
    .select({ createdAt: activityLog.createdAt, metadataJson: activityLog.metadataJson, name: users.fullName })
    .from(activityLog)
    .leftJoin(users, eq(users.id, activityLog.createdBy))
    .where(and(
      eq(activityLog.tenantId, party.tenantId),
      inArray(activityLog.activityType, [...BEO_PART_ROW_TYPES]),
      like(activityLog.metadataJson, `%"eventId":"${party.id}"%`),
      like(activityLog.metadataJson, `%"${current}"%`),
    ))
    .orderBy(desc(activityLog.createdAt))
    .limit(25);
  const row = rows.find((r) => {
    try {
      const meta = recordOf(JSON.parse(r.metadataJson ?? "{}"));
      return rowSavedPart(meta, part) && recordOf(meta.partVersions)[part] === current;
    } catch {
      return false;
    }
  });
  if (!row) return { words: "Changed elsewhere", by: null, at: null };
  const [branch] = party.branchId ? await ex.select({ timezone: branches.timezone }).from(branches).where(eq(branches.id, party.branchId)) : [];
  const at = getLocalTimeString(row.createdAt, branch?.timezone || "Asia/Bangkok").slice(0, 5);
  const by = typeof row.name === "string" && row.name.trim() ? row.name.trim() : null;
  return { words: by ? `Changed by ${by} at ${at}` : `Changed elsewhere at ${at}`, by, at: row.createdAt };
}
