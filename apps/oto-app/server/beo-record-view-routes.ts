import type { Express, NextFunction, Request, Response } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { branches } from "@shared/schema";
import {
  BEO_RECORD_VIEW_KEY,
  RECORD_VIEW_PARK_NOT_FOUND,
  recordViewParksOf,
  recordViewValueWith,
  type BeoRecordViewAnswer,
} from "@shared/beoRecordView";
import { requireAuth } from "./auth";
import { canUserAccessBranch, requireAdmin } from "./auth-middleware";
import { db } from "./db";
import { storage } from "./storage";

/**
 * SCRUM-1094 (BEO redesign story B, B7; BUILD_PLAN.md 4.1, R9): the switch
 * that opens a park's parties in the BEO record instead of today's side sheet
 * (shared/beoRecordView.ts says what is stored and how it reads).
 *
 *   GET /api/beo/record-view   every signed-in person of a park group: the parks
 *                              of their own park group whose switch is on.
 *   PUT /api/beo/record-view   administrators (global admin, operator admin,
 *                              admin), for a park of their own park group they
 *                              may see: { branchId, on }.
 *
 * Off by default: no row means off everywhere. The row is the park group's
 * own (`settings`, one row per key per park group); it is never read from
 * another park group's row, and a park id that is not one of the reader's own
 * parks is never answered, so a list written before a park moved or closed
 * cannot switch a stranger's park on. The row is read and written through the
 * storage helper's own-row methods (`getOwnSettingValue`, `changeOwnSetting`),
 * the one place the settings table is touched (the park group review, S2-17b
 * round 4a), never `getSetting`, which falls back to the default park group.
 */

const RecordViewBody = z
  .object({
    branchId: z.string().trim().min(1).max(64),
    on: z.boolean(),
  })
  .strict();

/** The park group's stored value for the key: its own row only. */
const storedValueOf = (tenantId: string): Promise<string | null> => storage.getOwnSettingValue(BEO_RECORD_VIEW_KEY, tenantId);

/** The parks named by a stored value that are parks of this park group, in the order stored. */
async function ownParksOf(executor: Pick<typeof db, "select">, tenantId: string, stored: string | null): Promise<string[]> {
  const named = recordViewParksOf(stored);
  if (named.length === 0) return [];
  const own = await executor
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.tenantId, tenantId), inArray(branches.id, named)));
  const ownIds = new Set(own.map((row) => row.id));
  return named.filter((park) => ownIds.has(park));
}

export function registerBeoRecordViewRoutes(app: Express) {
  app.get("/api/beo/record-view", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tenantId = req.userWithAccess?.tenantId ?? null;
      if (!tenantId) {
        const none: BeoRecordViewAnswer = { parks: [] };
        return res.json(none);
      }
      const answer: BeoRecordViewAnswer = { parks: await ownParksOf(db, tenantId, await storedValueOf(tenantId)) };
      res.json(answer);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/beo/record-view", requireAuth, requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = RecordViewBody.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "The BEO record switch was not saved: send the park and whether it is on." });
      }
      const { branchId, on } = parsed.data;
      const tenantId = req.userWithAccess?.tenantId ?? null;
      if (!tenantId || !req.userWithAccess) return res.status(404).json({ error: RECORD_VIEW_PARK_NOT_FOUND });
      const [park] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantId)))
        .limit(1);
      if (!park || !canUserAccessBranch(req.userWithAccess, park.id)) {
        return res.status(404).json({ error: RECORD_VIEW_PARK_NOT_FOUND });
      }

      // One switch at a time per park group: two administrators switching two parks at
      // once must both be kept, so the read and the write of the one row are one step.
      const value = await storage.changeOwnSetting(BEO_RECORD_VIEW_KEY, tenantId, (stored) => recordViewValueWith(stored, branchId, on));
      const parks = await ownParksOf(db, tenantId, value);
      const answer: BeoRecordViewAnswer = { parks };
      res.json(answer);
    } catch (error) {
      next(error);
    }
  });
}
