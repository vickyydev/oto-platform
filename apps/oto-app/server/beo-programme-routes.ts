import type { Express, NextFunction, Request, Response } from "express";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  beoAssignmentTargets,
  beoBarPlans,
  beoEntertainmentItems,
  beoKitchenPlans,
  beoSetupPlans,
  beoTimelineItems,
  beoTimelineStepWords,
  coreEvents,
} from "@shared/schema";
import { activityPeopleOfBody, type ActivityPersonEntry } from "@shared/beoActivityPeople";
import { beoClockOf } from "@shared/beoClock";
import { foldStepWords, legacyServingKeyOf } from "@shared/beoTimeline";
import { lineServingOf } from "@shared/beoServingTimes";
import {
  buildBeoProgramme,
  isServingKey,
  programmeAllRows,
  programmeHideKeys,
  programmeKeyHead,
  programmeKeyLabel,
  programmeMomentRows,
  programmeTimeFromOfKey,
  programmeWordKeys,
  PROGRAMME_ROW_WORDS,
  type BeoProgramme,
} from "@shared/beoProgramme";
import { momentOfKey, sameMomentOf } from "@shared/beoSameMoment";
import { requireAuth } from "./auth";
import { canUserAccessBranch, requireManager } from "./auth-middleware";
import { db } from "./db";
import { generateTimelineFromBeo, lockKitchenPlanMutation } from "./beo-routes";
import {
  BEO_PART_CHANGED,
  changedFieldsOf,
  partChangedWords,
  partVersionsOf,
  readFoodPart,
  readPartVersion,
  readProgrammePart,
  type BeoPart,
} from "./lib/beoPartVersions";
import { fieldWords, guestsAndTimesOf, recordBeoActivity, timelineRowWords, type BeoActivityParty } from "./lib/beoActivity";
import { writeActivityPeopleIn } from "./lib/beoActivityPeopleWrite";
import { programmeSourceOf, readBeoProgramme } from "./lib/beoProgrammeRead";
import {
  hideRowBodySchema,
  programmeBodyRefusal,
  programmeBodySchema,
  type ProgrammeActivityBody,
  type ProgrammeBody,
} from "./lib/beoProgrammeBody";

/**
 * SCRUM-1096 (BEO redesign story D, its server part D1 to D3; BUILD_PLAN.md 2.2, 2.8, 2.9; D22 to
 * D26, D28): THE PROGRAMME, ONE LIST, AND ITS ONE SAVE.
 *
 *   GET    /api/events/:eventId/beo/programme              the one list (shared/beoProgramme.ts)
 *   PUT    /api/events/:eventId/beo/programme              the Programme window's one Save
 *   POST   /api/events/:eventId/beo/timeline/hidden        hide one row (the Day-of view's too)
 *   DELETE /api/events/:eventId/beo/timeline/hidden/:key   show one row again
 *
 * The Save keeps the part routes' rules (server/beo-part-routes.ts, PART_ROUTES.md 2 and 3): a
 * checked body, the Programme part's version, one transaction under the BEO's write lock and the
 * party's row lock, the record of who changed what (`beo_programme_changed`) in that transaction.
 * Its own rules:
 *   - every new activity carries an id minted on the device, so a double press, a retry or Enter
 *     and a click store it once: an activity already stored is changed, never added again; a Save
 *     sent again whose activities and words are already stored changes nothing and is answered
 *     as saved (its version has moved, by the Save itself), with nothing written and no record;
 *   - a new activity named like a row the BEO makes at the same minute ("Birthday cake" at the
 *     cake's 16:00; shared/beoSameMoment.ts) is refused `409 BEO_PROGRAMME_SAME_MOMENT` unless it
 *     says `keepAsActivity`; one named like another activity at its minute is refused
 *     `409 BEO_PROGRAMME_ALREADY_IN_PLAN`;
 *   - a new time for a row the BEO makes is a new time of its field (D23): Food & Drinks' bar,
 *     menus, cake, setup ready-by and a dish's own time; the party's start and end stay in Event.
 * Who may: the managers who edit a BEO (`requireManager`, R10) on a party of their own park group
 * and park (404 otherwise). Reads: anyone signed in who may see the party, as the timeline.
 *
 * The contract: docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md section 13.
 */

type Party = typeof coreEvents.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const BEO_PROGRAMME_SAME_MOMENT = "BEO_PROGRAMME_SAME_MOMENT";
export const BEO_PROGRAMME_ALREADY_IN_PLAN = "BEO_PROGRAMME_ALREADY_IN_PLAN";
const LEAD = "The Programme was not saved";

/** A Save refused inside its transaction: nothing of it is written. */
class ProgrammeRefusal extends Error {
  constructor(readonly status: number, readonly body: Record<string, unknown>) {
    super(typeof body.error === "string" ? body.error : "refused");
  }
}
const refuse = (status: number, error: string, extra: Record<string, unknown> = {}): never => {
  throw new ProgrammeRefusal(status, { error, ...extra });
};
/** A sentence of another rule, carried after a lead: its first letter lowered. */
const asTail = (reason: string) => reason.charAt(0).toLowerCase() + reason.slice(1);

/** The party, when it is of the caller's park group and park; else null (404). */
async function partyOf(req: Request, eventId: string): Promise<Party | null> {
  const user = req.userWithAccess;
  if (!user?.tenantId) return null;
  const [party] = await db.select().from(coreEvents).where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, user.tenantId)));
  return party && canUserAccessBranch(user, party.branchId) ? party : null;
}

/** The BEO's write lock and the party's row lock, the ones every BEO writer and the deposit writers hold. */
async function holdParty(tx: Tx, eventId: string): Promise<void> {
  await lockKitchenPlanMutation(tx, eventId);
  await tx.select({ id: coreEvents.id }).from(coreEvents).where(eq(coreEvents.id, eventId)).for("update");
}

const whoOf = (party: Party): BeoActivityParty => ({ id: party.id, tenantId: party.tenantId, branchId: party.branchId, title: party.title });
const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const linesIn = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(recordOf) : []);
const clockOf = (value: string | null | undefined): string | null => beoClockOf(value)?.time ?? null;

/** The refusal of a part that moved since the window read it (PART_ROUTES.md 3), naming who moved it when the record says. */
async function refuseChanged(tx: Tx, party: Party, part: BeoPart, current: string): Promise<never> {
  const changed = await partChangedWords(tx, party, part, current);
  return refuse(409, changed.words, { code: BEO_PART_CHANGED, part, version: current, changedBy: changed.by, changedAt: changed.at?.toISOString() ?? null });
}

// ─── Times: a new time of a row the BEO makes is a new time of its field (D23) ─────

/**
 * The new times written into Food & Drinks' fields: the setup's ready-by, the kids' and the adults'
 * food times, the bar's, the cake's; a dish's or a drink's own serving time moves every dish of its
 * list served at that row's minute (the row is the minute: a group keeps its group). A time
 * cleared takes the row off the timeline (the field has no time). Answers how many rows moved.
 */
async function moveRowTimes(tx: Tx, eventId: string, times: Map<string, string | null>, list: BeoProgramme): Promise<number> {
  const rows = programmeAllRows(list).filter((row) => row.origin === "beo");
  const [kitchen] = await tx.select().from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));
  const [bar] = await tx.select().from(beoBarPlans).where(eq(beoBarPlans.eventId, eventId));
  const [setup] = await tx.select().from(beoSetupPlans).where(eq(beoSetupPlans.eventId, eventId));
  let menus = recordOf(kitchen?.menus);
  const older = recordOf(kitchen?.simplifiedMenus);
  let cakeTime = kitchen?.cakeTime ?? null;
  let barTime = bar?.serviceTime ?? null;
  let barItems = linesIn(bar?.items);
  let readyBy: string | null = null;
  const touched = { kitchen: false, bar: false, setup: false };

  const retimed = (lines: Record<string, unknown>[], minute: number | null, time: string | null) =>
    lines.map((line) => {
      if (minute === null || lineServingOf(line)?.minute !== minute) return line;
      if (time) return { ...line, serviceTime: time };
      const { serviceTime: _time, serviceGroup: _group, ...rest } = line;
      return rest;
    });

  for (const [key, sent] of times) {
    const row = rows.find((r) => r.keys.includes(key));
    if (!row) refuse(400, `${LEAD}: "${key}" is not a row the BEO makes on this party.`);
    const from = programmeTimeFromOfKey(key);
    if (from === "event") refuse(400, `${LEAD}: "${row!.label}" takes its time from the party's ${key === "guests_arrive" ? "start" : "end"}, which is changed in Event.`);
    if (from !== "food") refuse(400, `${LEAD}: "${row!.label}" is not given a new time in the Programme.`);
    const time = clockOf(sent);
    if (key === "setup_ready") {
      readyBy = time ?? "";
      touched.setup = true;
    } else if (key === "kids_food" || key === "adults_food") {
      menus = { ...menus, [key === "kids_food" ? "kidsFoodTime" : "adultsFoodTime"]: time ?? "" };
      touched.kitchen = true;
    } else if (key === "bar_service") {
      barTime = time;
      touched.bar = true;
    } else if (key === "cake") {
      cakeTime = time;
      touched.kitchen = true;
    } else if (isServingKey(key)) {
      const head = programmeKeyHead(key);
      if (head === "bar_service") {
        barItems = retimed(barItems, row!.minuteOfDay, time);
        touched.bar = true;
      } else {
        const list = head === "kids_food" ? "kids" : "adults";
        const held = Array.isArray(menus[list]) ? linesIn(menus[list]) : linesIn(older[list]);
        menus = { ...menus, [list]: retimed(held, row!.minuteOfDay, time) };
        touched.kitchen = true;
      }
    }
  }

  const now = new Date();
  if (touched.kitchen && kitchen) await tx.update(beoKitchenPlans).set({ menus, cakeTime, updatedAt: now }).where(eq(beoKitchenPlans.eventId, eventId));
  if (touched.bar && bar) await tx.update(beoBarPlans).set({ serviceTime: barTime, items: barItems, updatedAt: now }).where(eq(beoBarPlans.eventId, eventId));
  if (touched.setup && setup) {
    // As the Food & Drinks window writes the setup plan (its tasks kept, older array form included).
    const stored = setup.setupTasks;
    const was = recordOf(stored);
    const tasks = Array.isArray(stored) ? stored : linesIn(was.simplifiedTasks);
    await tx.update(beoSetupPlans)
      .set({ setupRequired: tasks.length > 0 || !!readyBy, setupTasks: { ...(Array.isArray(stored) ? {} : was), readyBy: readyBy ?? "", simplifiedTasks: tasks }, updatedAt: now })
      .where(eq(beoSetupPlans.eventId, eventId));
  }
  return times.size;
}

// ─── Activities ─────────────────────────────────────────────────────────────────

const TARGET_TYPE_NAMES = { EMPLOYEE: "employee", USER: "user", ROLE: "role", DEPARTMENT: "department" } as const;

/** Whether the people sent are the activity's people as stored (so nothing is rewritten and no version moves). */
async function samePeople(tx: Tx, itemId: string, keptTargetId: string | null, entries: readonly ActivityPersonEntry[]): Promise<boolean> {
  const targets = await tx.select().from(beoAssignmentTargets)
    .where(eq(beoAssignmentTargets.entertainmentItemId, itemId))
    .orderBy(asc(beoAssignmentTargets.sortOrder), asc(beoAssignmentTargets.createdAt));
  const stored = targets
    .filter((t) => t.id !== keptTargetId)
    .map((t) => {
      const id = t.targetType === "USER" ? t.userId : t.targetType === "ROLE" ? t.roleId : t.targetType === "DEPARTMENT" ? t.departmentId : t.employeeId;
      return `${TARGET_TYPE_NAMES[t.targetType]}:${id}:${t.targetType === "ROLE" ? t.headCount ?? "" : ""}`;
    });
  const kept = entries.filter((e) => e.type === "kept").map((e) => e.id);
  const named = entries.filter((e) => e.type !== "kept").map((e) => `${e.type}:${e.id}:${e.type === "role" ? (e as { count?: number | null }).count ?? "" : ""}`);
  const keptSame = keptTargetId ? kept.length === 1 && kept[0] === keptTargetId : kept.length === 0;
  return keptSame && named.length === stored.length && named.every((n, i) => n === stored[i]);
}

/** The counts a Save's record keeps (never a name, a note or a word). */
interface ProgrammeCounts {
  activitiesAdded: number;
  activitiesChanged: number;
  activitiesRemoved: number;
  wordsSet: number;
  wordsCleared: number;
  rowsRemoved: number;
  rowsHidden: number;
  rowsShown: number;
  timesMoved: number;
}

async function saveProgramme(req: Request, party: Party, body: ProgrammeBody): Promise<Record<string, unknown>> {
  // One entry per activity: the same id sent twice in one body is one activity (a double press).
  const activities = new Map<string, ProgrammeActivityBody>();
  for (const a of body.activities ?? []) activities.set(a.id, { ...activities.get(a.id), ...a });
  const removing = new Set(body.removeActivities ?? []);
  const words = new Map((body.words ?? []).map((w) => [w.key, w.words] as const));
  const times = new Map((body.times ?? []).map((t) => [t.key, t.time] as const));
  const hide = new Set(body.hide ?? []);
  const show = new Set(body.show ?? []);

  // The rules that need nothing stored, in words, before anything is written.
  const people = new Map<string, ActivityPersonEntry[]>();
  let at = 0;
  for (const a of activities.values()) {
    at += 1;
    if (removing.has(a.id)) refuse(400, `${LEAD}: activity ${at} is both changed and removed.`);
    if (a.people === undefined) continue;
    const asked = activityPeopleOfBody({ people: a.people });
    if (!asked.ok) refuse(400, `${LEAD}: activity ${at}: ${asTail(asked.reason)}`);
    else people.set(a.id, asked.people);
  }
  for (const key of hide) if (show.has(key)) refuse(400, `${LEAD}: "${key}" is both hidden and shown again.`);

  const userId = req.user!.id;
  const scope = { tenantId: party.tenantId, operatorId: req.userWithAccess?.operatorId ?? null };
  const saved = await db.transaction(async (tx) => {
    await holdParty(tx, party.id);
    const current = await readPartVersion(tx, party.id, "programme");
    const foodCurrent = times.size > 0 ? await readPartVersion(tx, party.id, "food") : null;
    const before = await readProgrammePart(tx, party.id);
    const foodBefore = times.size > 0 ? await readFoodPart(tx, party.id) : null;
    const list = buildBeoProgramme(await programmeSourceOf(tx, party.id));
    const count: ProgrammeCounts = { activitiesAdded: 0, activitiesChanged: 0, activitiesRemoved: 0, wordsSet: 0, wordsCleared: 0, rowsRemoved: 0, rowsHidden: 0, rowsShown: 0, timesMoved: 0 };

    // A new time of a row the BEO makes: its field's (D23).
    if (times.size > 0) count.timesMoved = await moveRowTimes(tx, party.id, times, list);

    // The activities, each by its own id: stored once, changed after.
    const stored = new Map(before.activities.map((a) => [a.id, a] as const));
    if (activities.size > 0) {
      const elsewhere = await tx.select({ id: beoEntertainmentItems.id, eventId: beoEntertainmentItems.eventId }).from(beoEntertainmentItems).where(inArray(beoEntertainmentItems.id, [...activities.keys()]));
      if (elsewhere.some((row) => row.eventId !== party.id)) refuse(400, `${LEAD}: an activity of this Save is not one of this party's.`);
    }
    let nextSort = before.activities.reduce((most, a) => Math.max(most, a.sortOrder + 1), 0);
    const added: string[] = [];
    at = 0;
    for (const a of activities.values()) {
      at += 1;
      const was = stored.get(a.id);
      let changed = false;
      if (!was) {
        if (!a.name) refuse(400, `${LEAD}: activity ${at}: a new activity needs its name.`);
        if (!clockOf(a.time)) refuse(400, `${LEAD}: activity ${at}: a new activity needs its time, for example 15:00.`);
        await tx.insert(beoEntertainmentItems).values({
          id: a.id,
          eventId: party.id,
          tenantId: party.tenantId,
          customName: a.name!,
          startTime: clockOf(a.time),
          notes: a.note ?? null,
          outsideCompany: a.outsideCompany ?? false,
          sortOrder: nextSort++,
        });
        added.push(a.id);
        count.activitiesAdded += 1;
      } else {
        const change: Partial<typeof beoEntertainmentItems.$inferInsert> = {};
        if (a.name !== undefined && a.name !== was.customName) change.customName = a.name;
        if (a.time !== undefined && clockOf(a.time) !== clockOf(was.startTime)) change.startTime = clockOf(a.time);
        if (a.note !== undefined && (a.note ?? null) !== (was.notes ?? null)) change.notes = a.note ?? null;
        if (a.outsideCompany !== undefined && a.outsideCompany !== was.outsideCompany) change.outsideCompany = a.outsideCompany;
        if (Object.keys(change).length > 0) {
          await tx.update(beoEntertainmentItems).set({ ...change, updatedAt: new Date() }).where(eq(beoEntertainmentItems.id, a.id));
          changed = true;
        }
      }
      const asked = people.get(a.id);
      if (asked && !(await samePeople(tx, a.id, was?.assignmentTargetId ?? null, asked))) {
        const written = await writeActivityPeopleIn(tx, scope, party.id, a.id, asked);
        if (!written.ok) refuse(written.status, `${LEAD}: activity ${at}: ${asTail(written.reason)}`);
        changed = true;
      }
      if (was && changed) count.activitiesChanged += 1;
    }
    if (removing.size > 0) {
      const gone = await tx.delete(beoEntertainmentItems)
        .where(and(eq(beoEntertainmentItems.eventId, party.id), inArray(beoEntertainmentItems.id, [...removing])))
        .returning({ id: beoEntertainmentItems.id });
      count.activitiesRemoved = gone.length;
    }

    // Words on the rows the BEO makes (D23), by key; empty clears.
    if (words.size > 0) {
      const keys = programmeWordKeys(list);
      for (const [key, said] of words) {
        if (!keys.has(key)) refuse(400, `${LEAD}: "${key}" is not a row the BEO makes on this party.`);
        const [held] = await tx.select().from(beoTimelineStepWords).where(and(eq(beoTimelineStepWords.eventId, party.id), eq(beoTimelineStepWords.sourceKey, key)));
        const next = said?.trim() ?? "";
        if (!next) {
          if (held) {
            await tx.delete(beoTimelineStepWords).where(eq(beoTimelineStepWords.id, held.id));
            count.wordsCleared += 1;
          }
        } else if (held?.words !== next) {
          await tx.insert(beoTimelineStepWords)
            .values({ eventId: party.id, sourceKey: key, words: next, updatedByUserId: userId })
            .onConflictDoUpdate({ target: [beoTimelineStepWords.eventId, beoTimelineStepWords.sourceKey], set: { words: next, updatedByUserId: userId, updatedAt: new Date() } });
          count.wordsSet += 1;
        }
      }
    }

    // Older rows typed by hand, removed (D24: a person removes a repeat; no new typed rows, D22).
    if (body.removeRows && body.removeRows.length > 0) {
      const rows = await tx.select({ id: beoTimelineItems.id, isSystemGenerated: beoTimelineItems.isSystemGenerated }).from(beoTimelineItems)
        .where(and(eq(beoTimelineItems.eventId, party.id), inArray(beoTimelineItems.id, body.removeRows)));
      if (rows.some((row) => row.isSystemGenerated)) refuse(400, `${LEAD}: a row the BEO makes is hidden, not removed.`);
      if (rows.length > 0) {
        await tx.delete(beoTimelineItems).where(inArray(beoTimelineItems.id, rows.map((row) => row.id)));
        count.rowsRemoved = rows.length;
      }
    }

    // Rows hidden from the timeline, or shown again (D23: hiding a row whose time is used asks first, in the window).
    if (hide.size > 0 || show.size > 0) {
      const hideable = programmeHideKeys(list);
      for (const key of hide) if (!hideable.has(key)) refuse(400, `${LEAD}: "${key}" is not a row of this party's programme to hide.`);
      const [event] = await tx.select({ hidden: coreEvents.suppressedTimelineSources }).from(coreEvents).where(eq(coreEvents.id, party.id));
      let hidden = [...(event?.hidden ?? [])];
      const hiddenNow = new Set(list.hidden.flatMap((row) => row.keys));
      for (const key of hide) {
        if (hiddenNow.has(key) || hidden.includes(key)) continue;
        hidden.push(key);
        count.rowsHidden += 1;
      }
      for (const key of show) {
        const row = list.hidden.find((r) => r.keys.includes(key));
        const drop = new Set([key]);
        if (row?.time && isServingKey(key)) drop.add(legacyServingKeyOf(programmeKeyHead(key), row.time));
        const kept = hidden.filter((k) => !drop.has(k));
        if (kept.length !== hidden.length) count.rowsShown += 1;
        hidden = kept;
      }
      if (count.rowsHidden + count.rowsShown > 0) {
        await tx.update(coreEvents).set({ suppressedTimelineSources: hidden, updatedAt: new Date() }).where(eq(coreEvents.id, party.id));
      }
    }

    const after = await readProgrammePart(tx, party.id);
    const foodAfter = foodBefore ? await readFoodPart(tx, party.id) : null;
    const fields = changedFieldsOf("programme", before, after);
    const foodFields = foodBefore ? changedFieldsOf("food", foodBefore, foodAfter) : [];
    if (fields.length + foodFields.length === 0) {
      // Nothing to write: a Save sent again whose rows are stored already (its own first send moved the version).
      return { partVersions: await partVersionsOf(tx, party.id), changed: [] as string[], foodMoved: false };
    }
    // The window's part moved since it opened: refused, naming who moved it; nothing of this Save is kept.
    if (current !== body.version) await refuseChanged(tx, party, "programme", current);
    if (foodFields.length > 0 && foodCurrent !== body.foodVersion) await refuseChanged(tx, party, "food", foodCurrent!);

    // One moment, entered once (D3): a new activity that is a row the BEO makes, or another activity, at the same minute.
    if (added.length > 0) {
      const now = buildBeoProgramme(await programmeSourceOf(tx, party.id));
      const moments = programmeMomentRows(now);
      const acts = programmeAllRows(now).filter((row) => row.activity);
      for (const id of added) {
        const a = activities.get(id)!;
        const minute = beoClockOf(a.time)!.minute;
        const twin = acts.find((row) => row.activity!.id !== id && row.minuteOfDay === minute && foldStepWords(row.activity!.name) === foldStepWords(a.name));
        if (twin) {
          refuse(409, `Already in the plan: ${twin.time} ${twin.activity!.name}. Nothing was added.`, { code: BEO_PROGRAMME_ALREADY_IN_PLAN, activityId: id, existingId: twin.activity!.id, time: twin.time });
        }
        if (a.keepAsActivity) continue;
        const same = sameMomentOf(a.name, minute, moments);
        if (same) {
          const moment = momentOfKey(same.key);
          const label = same.row.keys.length > 1 && moment ? PROGRAMME_ROW_WORDS[moment] ?? same.row.label : same.row.label;
          refuse(409, `This is already "${label}" at ${same.row.time}.`, {
            code: BEO_PROGRAMME_SAME_MOMENT,
            activityId: id,
            key: same.key,
            rowKey: same.row.key,
            label,
            time: same.row.time,
            words: a.name,
          });
        }
      }
    }

    // The record of who changed what, in the Save's own transaction (BUILD_PLAN 2.8): counts and field names only.
    const partVersions = await partVersionsOf(tx, party.id);
    const allFields = [...fields, ...foodFields.filter((field) => !fields.includes(field))];
    const timesBefore = foodBefore ? guestsAndTimesOf("food", foodBefore) : {};
    const timesAfter = foodAfter ? guestsAndTimesOf("food", foodAfter) : {};
    const movedTimes = Object.keys(timesAfter).filter((key) => (timesBefore[key] ?? null) !== (timesAfter[key] ?? null));
    await recordBeoActivity(tx, {
      type: "beo_programme_changed",
      party: whoOf(party),
      userId,
      summary: `Programme saved (${fieldWords(allFields)})`,
      part: "programme",
      ...(foodFields.length > 0 ? { parts: ["programme", "food"] as BeoPart[] } : {}),
      partVersions,
      fields: allFields,
      extra: {
        ...count,
        ...(movedTimes.length > 0
          ? { before: Object.fromEntries(movedTimes.map((key) => [key, timesBefore[key] ?? null])), after: Object.fromEntries(movedTimes.map((key) => [key, timesAfter[key] ?? null])) }
          : {}),
      },
    });
    return { partVersions, changed: allFields, foodMoved: foodFields.length > 0 };
  });

  await generateTimelineFromBeo(party.id);
  return {
    part: "programme",
    version: saved.partVersions.programme,
    partVersions: saved.partVersions,
    changed: saved.changed,
    additionalBilling: null,
    paidLinesKept: [],
    programme: await readBeoProgramme(party.id, party.tenantId),
    ...(saved.foodMoved ? { food: await readFoodPart(db, party.id) } : {}),
  };
}

// ─── Hide and show one row ──────────────────────────────────────────────────────

async function hideRow(req: Request, party: Party, key: string): Promise<Record<string, unknown>> {
  const userId = req.user!.id;
  const saved = await db.transaction(async (tx) => {
    await holdParty(tx, party.id);
    const list = buildBeoProgramme(await programmeSourceOf(tx, party.id));
    if (!programmeHideKeys(list).has(key)) refuse(400, `The row was not hidden: "${key}" is not a row of this party's programme.`);
    if (list.hidden.some((row) => row.keys.includes(key))) return { hidden: false, partVersions: await partVersionsOf(tx, party.id) };
    const [event] = await tx.select({ hidden: coreEvents.suppressedTimelineSources }).from(coreEvents).where(eq(coreEvents.id, party.id));
    await tx.update(coreEvents).set({ suppressedTimelineSources: [...(event?.hidden ?? []), key], updatedAt: new Date() }).where(eq(coreEvents.id, party.id));
    // The stored row (and its tick) is kept: shown again, it comes back as it was. The record names the
    // key's own row ("Drinks"), not the joined row it is shown in ("Food and drinks: kids' menu, bar").
    const label = programmeKeyLabel(list, key) ?? key;
    const partVersions = await partVersionsOf(tx, party.id);
    await recordBeoActivity(tx, {
      type: "beo_timeline_row_hidden", party: whoOf(party), userId, summary: timelineRowWords.hidden(label),
      part: "programme", partVersions, fields: ["hiddenRows"], extra: { sourceKey: key },
    });
    return { hidden: true, partVersions };
  });
  return { key, hidden: saved.hidden, version: saved.partVersions.programme, partVersions: saved.partVersions, programme: await readBeoProgramme(party.id, party.tenantId) };
}

async function showRow(req: Request, party: Party, key: string): Promise<Record<string, unknown>> {
  const userId = req.user!.id;
  const saved = await db.transaction(async (tx) => {
    await holdParty(tx, party.id);
    const list = buildBeoProgramme(await programmeSourceOf(tx, party.id));
    const row = list.hidden.find((r) => r.keys.includes(key));
    // The key, and for one release a serving time's key of before that hides the same row.
    const drop = new Set([key]);
    if (row?.time && isServingKey(key)) drop.add(legacyServingKeyOf(programmeKeyHead(key), row.time));
    const [event] = await tx.select({ hidden: coreEvents.suppressedTimelineSources }).from(coreEvents).where(eq(coreEvents.id, party.id));
    const hidden = event?.hidden ?? [];
    const shown = hidden.filter((k) => drop.has(k));
    if (shown.length === 0) return { shown: false, partVersions: await partVersionsOf(tx, party.id) };
    await tx.update(coreEvents).set({ suppressedTimelineSources: hidden.filter((k) => !drop.has(k)), updatedAt: new Date() }).where(eq(coreEvents.id, party.id));
    const partVersions = await partVersionsOf(tx, party.id);
    await recordBeoActivity(tx, {
      type: "beo_timeline_row_shown", party: whoOf(party), userId, summary: timelineRowWords.shown(1),
      part: "programme", partVersions, fields: ["hiddenRows"], extra: { sourceKeys: shown },
    });
    return { shown: true, partVersions };
  });
  if (saved.shown) await generateTimelineFromBeo(party.id);
  return { key, shown: saved.shown, version: saved.partVersions.programme, partVersions: saved.partVersions, programme: await readBeoProgramme(party.id, party.tenantId) };
}

// ─── Routes ─────────────────────────────────────────────────────────────────────

/** One handler shape: find the party (404), run, answer; a refusal answered in words. */
function handler(run: (req: Request, party: Party) => Promise<Record<string, unknown>>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const party = await partyOf(req, req.params.eventId!);
      if (!party) return res.status(404).json({ error: "Event not found" });
      res.json(await run(req, party));
    } catch (error) {
      if (error instanceof ProgrammeRefusal) return res.status(error.status).json(error.body);
      next(error);
    }
  };
}

export function registerBeoProgrammeRoutes(app: Express) {
  // The one list, with the Programme part's version read first (PART_ROUTES.md 1: a version read
  // before its rows, so a change landing meanwhile refuses the Save instead of being written over).
  app.get("/api/events/:eventId/beo/programme", requireAuth, handler(async (_req, party) => {
    const partVersions = await partVersionsOf(db, party.id);
    return { version: partVersions.programme, partVersions, programme: await readBeoProgramme(party.id, party.tenantId) };
  }));

  app.put("/api/events/:eventId/beo/programme", requireAuth, requireManager, async (req, res, next) => {
    // The body is checked first, in words; nothing is read or written for a body refused.
    const checked = programmeBodySchema.safeParse(req.body ?? {});
    if (!checked.success) return res.status(400).json({ error: programmeBodyRefusal(checked.error) });
    return handler((r, party) => saveProgramme(r, party, checked.data))(req, res, next);
  });

  app.post("/api/events/:eventId/beo/timeline/hidden", requireAuth, requireManager, async (req, res, next) => {
    const checked = hideRowBodySchema.safeParse(req.body ?? {});
    if (!checked.success) return res.status(400).json({ error: programmeBodyRefusal(checked.error, "The row was not hidden") });
    return handler((r, party) => hideRow(r, party, checked.data.key))(req, res, next);
  });

  app.delete("/api/events/:eventId/beo/timeline/hidden/:key", requireAuth, requireManager, handler((req, party) => showRow(req, party, req.params.key ?? "")));
}
