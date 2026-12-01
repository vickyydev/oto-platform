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
} from "@shared/schema";
import { getLocalTimeString } from "../timezone-utils";
import type { DbExecutor } from "./packageSnapshot";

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
 * timeline row (a tick is not an edit of the programme).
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

/** A part's version: the hash of its stored rows as read (`read*Part`). */
export function partVersionOf(part: unknown): string {
  return createHash("sha256").update(JSON.stringify(stable(part) ?? null)).digest("hex");
}

const byId = <T extends { id: string }>(rows: T[]): T[] => [...rows].sort((a, b) => a.id.localeCompare(b.id));
const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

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
  return {
    event: fields,
    partyHost: partyHost
      ? {
          assignmentMode: partyHost.assignmentMode,
          assignedEmployeeId: partyHost.assignedEmployeeId,
          assignedUserId: partyHost.assignedUserId,
          assignedRoleId: partyHost.assignedRoleId,
          backupEmployeeId: partyHost.backupEmployeeId,
          backupUserId: partyHost.backupUserId,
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

const READERS: Record<BeoPart, (ex: DbExecutor, eventId: string) => Promise<unknown>> = {
  event: readEventPart,
  food: readFoodPart,
  notes: readNotesPart,
  programme: readProgrammePart,
};

/** One part's version as stored now (read through the caller's transaction when it holds one). */
export async function readPartVersion(ex: DbExecutor, eventId: string, part: BeoPart): Promise<string> {
  return partVersionOf(await READERS[part](ex, eventId));
}

/** Every part's version as stored now: what `GET /api/events/:eventId/beo` answers as `partVersions`. */
export async function partVersionsOf(ex: DbExecutor, eventId: string): Promise<BeoPartVersions> {
  const versions = await Promise.all(BEO_PARTS.map((part) => readPartVersion(ex, eventId, part)));
  return Object.fromEntries(BEO_PARTS.map((part, at) => [part, versions[at]!])) as BeoPartVersions;
}

/**
 * The words of a refused Save (BUILD_PLAN.md 2.1): "Changed by ZZ TEST Host A at 15:40", from
 * the newest activity row of the party that says it left this part at the version it has now
 * (its `metadataJson.partVersions[part]`, as the BEO's activity rows record it, section 2.8),
 * the time in the park's own clock; else "Changed elsewhere": a writer that keeps no such row
 * (the Day-of view, the parent's set-menu answer) is never given another person's name.
 */
export async function partChangedWords(
  ex: DbExecutor,
  party: { id: string; tenantId: string; branchId: string | null },
  part: BeoPart,
  current: string,
): Promise<{ words: string; by: string | null; at: Date | null }> {
  const rows = await ex
    .select({ createdAt: activityLog.createdAt, metadataJson: activityLog.metadataJson, name: users.fullName })
    .from(activityLog)
    .leftJoin(users, eq(users.id, activityLog.createdBy))
    .where(and(eq(activityLog.tenantId, party.tenantId), like(activityLog.metadataJson, `%"eventId":"${party.id}"%`)))
    .orderBy(desc(activityLog.createdAt))
    .limit(25);
  const row = rows.find((r) => {
    try {
      return recordOf(recordOf(JSON.parse(r.metadataJson ?? "{}")).partVersions)[part] === current;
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
