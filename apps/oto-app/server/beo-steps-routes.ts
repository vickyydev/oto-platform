import type { Express, NextFunction, Request, Response } from "express";
import { and, eq, inArray, like } from "drizzle-orm";
import { z } from "zod";
import { activityLog, beoKitchenPlans, coreEvents } from "@shared/schema";
import { adultsModeOf, isAdultsMode, type AdultsMode } from "@shared/kitchenAdults";
import { STEPS_SAVED_ROW_TYPES, stepsSavedPartsOf } from "@shared/beoSteps";
import { requireAuth } from "./auth";
import { canUserAccessBranch, requireManager } from "./auth-middleware";
import { db } from "./db";
import { lockKitchenPlanMutation } from "./beo-routes";
import { partVersionsOf } from "./lib/beoPartVersions";
import { recordBeoActivity } from "./lib/beoActivity";
import { bodyRefusal } from "./lib/beoPartBodies";

/**
 * SCRUM-1101 (BEO redesign story I, I2; BUILD_PLAN.md 4.7, R2; PART_ROUTES.md 7, 9 and 23): THE
 * NEW PARTY'S STEPS, on the server.
 *
 *   GET  /api/events/:eventId/beo/steps         where a new party's steps stand: still open (its
 *                                               `beo_steps_done_at` empty) and which parts a Save
 *                                               has stored since it was made (so a person who left
 *                                               half way, on this device or another, comes back at
 *                                               the first step not yet done)
 *   POST /api/events/:eventId/beo/steps/finish  Finish on Review: the kitchen plan's adults' mode
 *                                               stored as it reads now (a menu never chosen stays
 *                                               "not chosen", never Same as kids), then the party
 *                                               stamped done, in one transaction with its
 *                                               `beo_steps_finished` record
 *
 * Each step saves its own part through that part's route as the person goes (the record's
 * windows: server/beo-part-routes.ts, server/beo-programme-routes.ts); nothing here writes a
 * part's fields. Who may: the managers who edit a BEO (`requireManager`), on a party of their own
 * park group and a park they may open (404 otherwise), as the part routes.
 */

type Party = typeof coreEvents.$inferSelect;

/** The party, when it is of the caller's park group and park; else null (404). */
async function partyOf(req: Request, eventId: string): Promise<Party | null> {
  const user = req.userWithAccess;
  if (!user?.tenantId) return null;
  const [party] = await db.select().from(coreEvents).where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, user.tenantId)));
  return party && canUserAccessBranch(user, party.branchId) ? party : null;
}

const finishBodySchema = z.object({}).strict();

const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const doneAtOf = (value: Date | string | null | undefined): string | null =>
  value instanceof Date ? value.toISOString() : typeof value === "string" ? value : null;

export function registerBeoStepsRoutes(app: Express) {
  app.get("/api/events/:eventId/beo/steps", requireAuth, requireManager, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const party = await partyOf(req, req.params.eventId!);
      if (!party) return res.status(404).json({ error: "Event not found" });
      const doneAt = doneAtOf(party.beoStepsDoneAt);
      if (doneAt) return res.json({ open: false, beoStepsDoneAt: doneAt, saved: [] });
      // The Saves recorded for this party (counts and field names only: PART_ROUTES.md 9), read for the parts they stored.
      const rows = await db
        .select({ metadataJson: activityLog.metadataJson })
        .from(activityLog)
        .where(and(
          eq(activityLog.tenantId, party.tenantId),
          inArray(activityLog.activityType, [...STEPS_SAVED_ROW_TYPES]),
          like(activityLog.metadataJson, `%"eventId":"${party.id}"%`),
        ));
      const metas = rows.map((row) => {
        try {
          return recordOf(JSON.parse(row.metadataJson ?? "{}"));
        } catch {
          return {};
        }
      });
      res.json({ open: true, beoStepsDoneAt: null, saved: stepsSavedPartsOf(metas, party.id) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/events/:eventId/beo/steps/finish", requireAuth, requireManager, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const checked = finishBodySchema.safeParse(req.body ?? {});
      if (!checked.success) return res.status(400).json({ error: bodyRefusal("The steps were not finished", checked.error) });
      const party = await partyOf(req, req.params.eventId!);
      if (!party) return res.status(404).json({ error: "Event not found" });
      const answer = await db.transaction(async (tx) => {
        // The BEO's write lock and the party's row lock, as every part's Save takes them.
        await lockKitchenPlanMutation(tx, party.id);
        const [held] = await tx.select({ beoStepsDoneAt: coreEvents.beoStepsDoneAt }).from(coreEvents).where(eq(coreEvents.id, party.id)).for("update");
        const already = doneAtOf(held?.beoStepsDoneAt);
        if (already) {
          // Finished before (a second press, another person's Finish): nothing is written, no second record.
          return { finished: false, beoStepsDoneAt: already, partVersions: await partVersionsOf(tx, party.id), adultsModeStored: null };
        }
        // PART_ROUTES.md 7: a plan with no mode would read Same as kids once the party is stamped. The mode it
        // reads now is stored first ("not chosen" for a menu nobody chose, Own for a list of the adults' own),
        // and nothing else of the plan: the switch the POS reads (`adultsDiffer`) is left exactly as it is.
        let adultsModeStored: AdultsMode | null = null;
        const [plan] = await tx.select({ id: beoKitchenPlans.id, menus: beoKitchenPlans.menus }).from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, party.id));
        if (plan) {
          const menus = recordOf(plan.menus);
          if (!isAdultsMode(menus.adultsMode)) {
            adultsModeStored = adultsModeOf(menus, { beoStepsDoneAt: null });
            await tx.update(beoKitchenPlans).set({ menus: { ...menus, adultsMode: adultsModeStored } }).where(eq(beoKitchenPlans.id, plan.id));
          }
        }
        const [stamped] = await tx.update(coreEvents).set({ beoStepsDoneAt: new Date() }).where(eq(coreEvents.id, party.id)).returning({ beoStepsDoneAt: coreEvents.beoStepsDoneAt });
        const partVersions = await partVersionsOf(tx, party.id);
        // The Finish's record (PART_ROUTES.md 9): `part: "beo"`; it names Food & Drinks only when it stored the
        // mode there, so a later Food & Drinks Save refused over it names who finished, never anyone else.
        await recordBeoActivity(tx, {
          type: "beo_steps_finished",
          party: { id: party.id, tenantId: party.tenantId, branchId: party.branchId, title: party.title },
          userId: req.user?.id ?? null,
          summary: adultsModeStored ? "the new party's steps finished (the adults' food stored as chosen so far)" : "the new party's steps finished",
          part: "beo",
          ...(adultsModeStored ? { parts: ["food" as const] } : {}),
          partVersions,
          fields: adultsModeStored ? ["kitchenPlan"] : [],
          ...(adultsModeStored ? { extra: { adultsModeStored } } : {}),
        });
        return { finished: true, beoStepsDoneAt: doneAtOf(stamped?.beoStepsDoneAt), partVersions, adultsModeStored };
      });
      res.json(answer);
    } catch (error) {
      next(error);
    }
  });
}
