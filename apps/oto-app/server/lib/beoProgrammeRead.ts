import { asc, eq } from "drizzle-orm";
import {
  beoBarPlans,
  beoEntertainmentItems,
  beoEntertainmentSelections,
  beoKitchenPlans,
  beoSetupPlans,
  beoTimelineItems,
  beoTimelineStepWords,
  coreEvents,
} from "@shared/schema";
import { activityPersonWords } from "@shared/beoActivityPeople";
import { buildBeoProgramme, type BeoProgramme, type BeoProgrammeSource } from "@shared/beoProgramme";
import { db } from "../db";
import { activityPeopleOf } from "./beoTimelineRead";
import type { DbExecutor } from "./packageSnapshot";

/**
 * SCRUM-1096 (BEO redesign story D1): the party's programme, the one list (shared/beoProgramme.ts),
 * read from its stored BEO: the party's times and hidden rows, the setup, kitchen and bar plans,
 * the activities with their "Outside company" mark, note and people, the stored timeline rows (the
 * older typed rows, and the ticks of the rows the BEO makes), the words added to those rows, and
 * the shows on the POS bill. Read through the caller's transaction when it holds one (the
 * Programme Save checks its new activities against the list as its own writes left it); the
 * people's names are read only when asked, outside a transaction (`activityPeopleOf`).
 */
export async function programmeSourceOf(
  ex: DbExecutor,
  eventId: string,
  want: { people?: boolean; tenantId?: string } = {},
): Promise<BeoProgrammeSource> {
  const [event] = await ex
    .select({ startTime: coreEvents.startTime, endTime: coreEvents.endTime, hidden: coreEvents.suppressedTimelineSources, tenantId: coreEvents.tenantId })
    .from(coreEvents)
    .where(eq(coreEvents.id, eventId));
  const [setupPlan] = await ex.select().from(beoSetupPlans).where(eq(beoSetupPlans.eventId, eventId));
  const [kitchenPlan] = await ex.select().from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));
  const [barPlan] = await ex.select().from(beoBarPlans).where(eq(beoBarPlans.eventId, eventId));
  const acts = await ex.select().from(beoEntertainmentItems).where(eq(beoEntertainmentItems.eventId, eventId)).orderBy(asc(beoEntertainmentItems.sortOrder), asc(beoEntertainmentItems.createdAt));
  const rows = await ex.select().from(beoTimelineItems).where(eq(beoTimelineItems.eventId, eventId)).orderBy(asc(beoTimelineItems.sortOrder));
  const stepWords = await ex.select({ sourceKey: beoTimelineStepWords.sourceKey, words: beoTimelineStepWords.words }).from(beoTimelineStepWords).where(eq(beoTimelineStepWords.eventId, eventId));
  const shows = await ex
    .select({ id: beoEntertainmentSelections.id, name: beoEntertainmentSelections.name, billable: beoEntertainmentSelections.billable })
    .from(beoEntertainmentSelections)
    .where(eq(beoEntertainmentSelections.eventId, eventId))
    .orderBy(asc(beoEntertainmentSelections.sortOrder));
  const people = want.people && event ? await activityPeopleOf(want.tenantId ?? event.tenantId, acts) : null;
  return {
    startTime: event?.startTime ?? null,
    endTime: event?.endTime ?? null,
    suppressedSources: event?.hidden ?? [],
    setupPlan: setupPlan ?? null,
    kitchenPlan: kitchenPlan ?? null,
    barPlan: barPlan ?? null,
    activities: acts.map((a) => {
      const entries = people?.get(a.id) ?? [];
      const said = entries.map(activityPersonWords);
      return {
        id: a.id,
        customName: a.customName,
        startTime: a.startTime,
        person: said.length ? said.join(", ") : null,
        people: said,
        notes: a.notes,
        outsideCompany: a.outsideCompany,
        peopleEntries: entries,
      };
    }),
    rows: rows.map((r) => ({
      id: r.id,
      label: r.label,
      offsetFromStartMinutes: r.offsetFromStartMinutes,
      isSystemGenerated: r.isSystemGenerated,
      sourceKey: r.sourceKey,
      isCompleted: r.isCompleted,
      assignedToType: r.assignedToType,
      sortOrder: r.sortOrder,
    })),
    stepWords,
    billedShows: shows,
  };
}

/** The party's programme as every reader shows it (GET /api/events/:eventId/beo/programme). */
export async function readBeoProgramme(eventId: string, tenantId: string): Promise<BeoProgramme> {
  return buildBeoProgramme(await programmeSourceOf(db, eventId, { people: true, tenantId }));
}
