import { and, eq } from "drizzle-orm";
import {
  beoBarPlans,
  beoEntertainmentItems,
  beoKitchenPlans,
  beoSetupPlans,
  beoTimelineItems,
  beoTimelineStepWords,
  coreEvents,
} from "@shared/schema";
import { beoClockOf, clockAtMinute } from "@shared/beoClock";
import type { DbExecutor } from "./packageSnapshot";

/**
 * SCRUM-1095 (BEO redesign story C, C1; BUILD_PLAN.md 2.1 and 4.4, D25): MOVE THE WHOLE PLAN WITH
 * THE START.
 *
 * When the Event window's start moves ("The start moved from 14:00 to 15:00. Move the whole plan
 * by +60 min?") and the person chooses **Move all**, every other time of the party's plan moves by
 * the same minutes, in the Event window's own Save (one transaction with the new start): the
 * setup's ready-by, the kids' and the adults' food times, each dish's and each drink's own serving
 * time (SCRUM-1033), an old service block's time, the bar's time, the cake's time and each
 * activity's time. The end is the Event window's own field (the window moves it in its draft, so
 * the person sees it and can still change it). **Only the start** moves nothing here.
 *
 * Not moved, on purpose: the kitchen and bar slips' print time (the package's, a time of the
 * morning that is not a moment of the party; the boards list "setup, both menus, the bar, the
 * cake, the shows and the end"), and every time kept as minutes from the start (a typed timeline
 * row, a setup task's deadline, an older setup plan's offset): they follow the start by
 * themselves.
 *
 * A move that would carry a time past midnight is refused, naming the first such time, and
 * nothing is written (BUILD_PLAN.md 2.1: "refuses a move that would cross midnight").
 *
 * The keys a dish's serving time was stored under before SCRUM-1096 ("kids_food::13:00", still the
 * key of a dish with neither a group nor an id) name a time: the hidden rows, the words on a row
 * and the stored rows the Day-of view ticks under such a key move with it, so nothing hidden comes
 * back and no tick or word is lost.
 *
 * The pure half (`movedPlanOf`) works on the rows as stored, so tests/beo-move-plan.check.ts holds
 * every rule without a database; `movePlanIn` reads and writes them in the caller's transaction.
 */

const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** The most a plan moves either way: a day less a minute. */
export const MOVE_PLAN_MAX_MINUTES = 23 * 60 + 59;

/** A time a move carried past midnight: what it is and where it was. */
export interface MovePastMidnight {
  what: string;
  time: string;
}

/** A clock time moved by some minutes, as the stored form is kept ("14:00" → "15:00"); an empty or unreadable time is kept as it was. */
type Shift = { ok: true; value: unknown; moved: boolean } | { ok: false };
function shiftTime(value: unknown, minutes: number): Shift {
  const clock = beoClockOf(value);
  if (!clock) return { ok: true, value, moved: false };
  const minute = clock.minute + minutes;
  if (minute < 0 || minute >= 24 * 60) return { ok: false };
  return { ok: true, value: clockAtMinute(minute), moved: true };
}

/** A serving time's key of before SCRUM-1096 names a time: "kids_food::13:00". */
const TIME_KEY = /^(kids_food|adults_food|bar_service)::(\d{1,2}:\d{2})$/;

/** A key of before moved with its time; any other key as it is. Null when its time would pass midnight. */
export function movedKeyOf(key: string, minutes: number): string | null {
  const m = TIME_KEY.exec(key);
  if (!m) return key;
  const moved = shiftTime(m[2], minutes);
  return moved.ok ? `${m[1]}::${String(moved.value)}` : null;
}

/**
 * The order a move rewrites rows under keys of before in: the latest time first when the plan moves
 * later, the earliest first when it moves earlier. The words' key is unique per party and each row is
 * moved on its own, so "kids_food::13:00" may take "kids_food::14:00" only once that one has moved on
 * (the review of the lane: in the order read, the Save failed on the database's rule).
 */
export function moveOrderOf<T extends { sourceKey: string | null }>(rows: readonly T[], minutes: number): T[] {
  const at = (key: string | null): number => {
    const m = key ? TIME_KEY.exec(key) : null;
    return m ? beoClockOf(m[2])?.minute ?? -1 : -1;
  };
  return [...rows].sort((a, b) => (minutes > 0 ? at(b.sourceKey) - at(a.sourceKey) : at(a.sourceKey) - at(b.sourceKey)));
}

/** The rows of a plan as stored, as far as the move reads them. */
export interface StoredPlan {
  kitchenPlan: { menus?: unknown; simplifiedMenus?: unknown; cakeTime?: string | null; serviceSchedule?: unknown } | null;
  barPlan: { serviceTime?: string | null; items?: unknown } | null;
  setupPlan: { setupTasks?: unknown } | null;
  activities: ReadonlyArray<{ id: string; startTime?: string | null; customName?: string | null }>;
  hiddenKeys: readonly string[];
}

export interface MovedPlan {
  /** What to write; a part left null did not change. */
  kitchenPlan: { menus: unknown; simplifiedMenus: unknown; cakeTime: string | null; serviceSchedule: unknown } | null;
  barPlan: { serviceTime: string | null; items: unknown } | null;
  setupPlan: { setupTasks: unknown } | null;
  /** Each activity whose time moved, with its new time. */
  activities: Array<{ id: string; startTime: string }>;
  /** The hidden rows' keys after the move (the keys of before follow their time); null when none moved. */
  hiddenKeys: string[] | null;
  /** How many times moved, for the record (counts only: never a dish's or an activity's name). */
  counts: { menuTimes: number; dishTimes: number; barTimes: number; drinkTimes: number; cakeTimes: number; setupTimes: number; serviceBlocks: number; activities: number };
  /** The first time that would pass midnight; nothing is written when there is one. */
  pastMidnight: MovePastMidnight | null;
}

/**
 * Every time of a stored plan moved by `minutes` (D25). Pure: answers what to write and how many
 * times moved, or the first time that would pass midnight (then nothing is to be written).
 */
export function movedPlanOf(plan: StoredPlan, minutes: number): MovedPlan {
  const counts = { menuTimes: 0, dishTimes: 0, barTimes: 0, drinkTimes: 0, cakeTimes: 0, setupTimes: 0, serviceBlocks: 0, activities: 0 };
  let pastMidnight: MovePastMidnight | null = null;
  const shift = (value: unknown, what: string, count: keyof typeof counts): unknown => {
    const moved = shiftTime(value, minutes);
    if (!moved.ok) {
      pastMidnight ??= { what, time: beoClockOf(value)!.time };
      return value;
    }
    if (moved.moved) counts[count] += 1;
    return moved.value;
  };
  const shiftLines = (lines: unknown, what: (line: Record<string, unknown>) => string, count: keyof typeof counts): unknown =>
    Array.isArray(lines)
      ? lines.map((raw) => {
          const line = recordOf(raw);
          if (!raw || typeof raw !== "object" || !("serviceTime" in line)) return raw;
          const next = shift(line.serviceTime, what(line), count);
          return next === line.serviceTime ? raw : { ...line, serviceTime: next };
        })
      : lines;
  const dishName = (line: Record<string, unknown>) => (typeof line.itemName === "string" && line.itemName.trim() ? line.itemName.trim() : "A dish");

  let kitchenPlan: MovedPlan["kitchenPlan"] = null;
  if (plan.kitchenPlan) {
    const k = plan.kitchenPlan;
    const menus = recordOf(k.menus);
    const older = recordOf(k.simplifiedMenus);
    const movedMenus: Record<string, unknown> = { ...menus };
    if ("kidsFoodTime" in menus) movedMenus.kidsFoodTime = shift(menus.kidsFoodTime, "The kids' menu", "menuTimes");
    if ("adultsFoodTime" in menus) movedMenus.adultsFoodTime = shift(menus.adultsFoodTime, "The adults' menu", "menuTimes");
    const movedOlder: Record<string, unknown> = { ...older };
    for (const list of ["kids", "adults"] as const) {
      // A list the plan's `menus` holds is the one every reader reads; an older plan's list lives in its older copy.
      if (Array.isArray(menus[list])) movedMenus[list] = shiftLines(menus[list], dishName, "dishTimes");
      else if (Array.isArray(older[list])) movedOlder[list] = shiftLines(older[list], dishName, "dishTimes");
    }
    const schedule = Array.isArray(k.serviceSchedule)
      ? k.serviceSchedule.map((raw) => {
          const block = recordOf(raw);
          if (!raw || typeof raw !== "object" || !("time" in block)) return raw;
          const next = shift(block.time, typeof block.label === "string" && block.label.trim() ? block.label.trim() : "A food service", "serviceBlocks");
          return next === block.time ? raw : { ...block, time: next };
        })
      : k.serviceSchedule;
    const cakeTime = shift(k.cakeTime ?? null, "The cake", "cakeTimes") as string | null;
    kitchenPlan = {
      menus: k.menus === null || k.menus === undefined ? k.menus : movedMenus,
      simplifiedMenus: k.simplifiedMenus === null || k.simplifiedMenus === undefined ? k.simplifiedMenus : movedOlder,
      cakeTime,
      serviceSchedule: schedule,
    };
  }

  let barPlan: MovedPlan["barPlan"] = null;
  if (plan.barPlan) {
    barPlan = {
      serviceTime: shift(plan.barPlan.serviceTime ?? null, "The drinks", "barTimes") as string | null,
      items: shiftLines(plan.barPlan.items, (line) => (typeof line.itemName === "string" && line.itemName.trim() ? line.itemName.trim() : "A drink"), "drinkTimes"),
    };
  }

  let setupPlan: MovedPlan["setupPlan"] = null;
  const tasks = plan.setupPlan?.setupTasks;
  if (tasks && typeof tasks === "object" && !Array.isArray(tasks) && "readyBy" in recordOf(tasks)) {
    const held = recordOf(tasks);
    setupPlan = { setupTasks: { ...held, readyBy: shift(held.readyBy, "Setup ready", "setupTimes") } };
  }

  const activities: MovedPlan["activities"] = [];
  for (const a of plan.activities) {
    const moved = shift(a.startTime ?? null, typeof a.customName === "string" && a.customName.trim() ? a.customName.trim() : "An activity", "activities");
    if (typeof moved === "string" && moved !== a.startTime) activities.push({ id: a.id, startTime: moved });
  }

  let hiddenKeys: string[] | null = null;
  if (plan.hiddenKeys.some((key) => TIME_KEY.test(key))) {
    hiddenKeys = plan.hiddenKeys.map((key) => movedKeyOf(key, minutes) ?? key);
  }

  const none = { kitchenPlan: null, barPlan: null, setupPlan: null, activities: [], hiddenKeys: null };
  return pastMidnight ? { ...none, counts, pastMidnight } : { kitchenPlan, barPlan, setupPlan, activities, hiddenKeys, counts, pastMidnight: null };
}

/** The total of times a move carried (the record's `timesMoved`). */
export const timesMovedOf = (counts: MovedPlan["counts"]): number => Object.values(counts).reduce((sum, n) => sum + n, 0);

/**
 * The party's plan moved by `minutes`, in the caller's transaction (which holds the BEO's write
 * lock): the rows of Food & Drinks and the Programme as `movedPlanOf` answers. Answers what moved,
 * or the time that would pass midnight with nothing written.
 */
export async function movePlanIn(ex: DbExecutor, eventId: string, minutes: number): Promise<{ moved: MovedPlan; foodMoved: boolean; programmeMoved: boolean }> {
  const [kitchen] = await ex.select().from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));
  const [bar] = await ex.select().from(beoBarPlans).where(eq(beoBarPlans.eventId, eventId));
  const [setup] = await ex.select().from(beoSetupPlans).where(eq(beoSetupPlans.eventId, eventId));
  const activities = await ex.select({ id: beoEntertainmentItems.id, startTime: beoEntertainmentItems.startTime, customName: beoEntertainmentItems.customName })
    .from(beoEntertainmentItems).where(eq(beoEntertainmentItems.eventId, eventId));
  const [event] = await ex.select({ hidden: coreEvents.suppressedTimelineSources }).from(coreEvents).where(eq(coreEvents.id, eventId));
  const moved = movedPlanOf({
    kitchenPlan: kitchen ?? null,
    barPlan: bar ?? null,
    setupPlan: setup ?? null,
    activities,
    hiddenKeys: event?.hidden ?? [],
  }, minutes);
  if (moved.pastMidnight) return { moved, foodMoved: false, programmeMoved: false };

  const now = new Date();
  const c = moved.counts;
  let foodMoved = false;
  let programmeMoved = false;
  if (moved.kitchenPlan && kitchen && c.menuTimes + c.dishTimes + c.cakeTimes + c.serviceBlocks > 0) {
    await ex.update(beoKitchenPlans).set({ ...moved.kitchenPlan, updatedAt: now } as Partial<typeof beoKitchenPlans.$inferInsert>).where(eq(beoKitchenPlans.eventId, eventId));
    foodMoved = true;
  }
  if (moved.barPlan && bar && c.barTimes + c.drinkTimes > 0) {
    await ex.update(beoBarPlans).set({ serviceTime: moved.barPlan.serviceTime, items: moved.barPlan.items, updatedAt: now }).where(eq(beoBarPlans.eventId, eventId));
    foodMoved = true;
  }
  if (moved.setupPlan && setup && c.setupTimes > 0) {
    await ex.update(beoSetupPlans).set({ setupTasks: moved.setupPlan.setupTasks, updatedAt: now }).where(eq(beoSetupPlans.eventId, eventId));
    foodMoved = true;
  }
  for (const a of moved.activities) {
    await ex.update(beoEntertainmentItems).set({ startTime: a.startTime, updatedAt: now }).where(and(eq(beoEntertainmentItems.id, a.id), eq(beoEntertainmentItems.eventId, eventId)));
    programmeMoved = true;
  }
  if (moved.hiddenKeys) {
    await ex.update(coreEvents).set({ suppressedTimelineSources: moved.hiddenKeys }).where(eq(coreEvents.id, eventId));
    programmeMoved = true;
  }
  // The words on a row, and the stored rows the Day-of view ticks, under a key of before that names a time.
  const words = await ex.select({ id: beoTimelineStepWords.id, sourceKey: beoTimelineStepWords.sourceKey }).from(beoTimelineStepWords).where(eq(beoTimelineStepWords.eventId, eventId));
  for (const w of moveOrderOf(words, minutes)) {
    const key = movedKeyOf(w.sourceKey, minutes);
    if (key && key !== w.sourceKey) {
      await ex.update(beoTimelineStepWords).set({ sourceKey: key, updatedAt: now }).where(eq(beoTimelineStepWords.id, w.id));
      programmeMoved = true;
    }
  }
  const rows = await ex.select({ id: beoTimelineItems.id, sourceKey: beoTimelineItems.sourceKey }).from(beoTimelineItems)
    .where(and(eq(beoTimelineItems.eventId, eventId), eq(beoTimelineItems.isSystemGenerated, true)));
  for (const r of moveOrderOf(rows, minutes)) {
    const key = r.sourceKey ? movedKeyOf(r.sourceKey, minutes) : null;
    if (key && key !== r.sourceKey) await ex.update(beoTimelineItems).set({ sourceKey: key }).where(eq(beoTimelineItems.id, r.id));
  }
  return { moved, foodMoved, programmeMoved };
}
