import type { Express, NextFunction, Request, Response } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { branches } from "@shared/schema";
import {
  BEO_POS_DEPOSITS_KEY,
  POS_DEPOSITS_PARK_NOT_FOUND,
  POS_DEPOSITS_SWITCH_LABEL,
  posDepositsParksOf,
  posDepositsValueWith,
  posTakesDepositsIn,
  type BeoPosDepositsAnswer,
} from "@shared/beoPosDeposits";
import { requireAuth } from "./auth";
import { canUserAccessBranch, requireAdmin } from "./auth-middleware";
import { db } from "./db";
import { storage } from "./storage";

/**
 * SCRUM-1137: the per-park setting "The POS takes deposits here"
 * (shared/beoPosDeposits.ts says what is stored, how it reads and what each
 * state means). Stored, read and changed exactly as the BEO record switch is
 * (server/beo-record-view-routes.ts):
 *
 *   GET /api/beo/pos-deposits   every signed-in person of a park group: the
 *                               parks of their own park group where it is on.
 *   PUT /api/beo/pos-deposits   administrators (global admin, operator admin,
 *                               admin), for a park of their own park group
 *                               they may see: { branchId, on }. A change is
 *                               recorded in the Activity Logbook in the same
 *                               transaction (`beo_pos_deposits_switched`); a
 *                               PUT that changes nothing records nothing.
 *
 * Off by default: no row means off everywhere, so a release changes nothing
 * for a park until someone turns it on. The row is the park group's own
 * (`settings`), read and written only through the storage helper's own-row
 * methods, never `getSetting`.
 *
 * The doors (`posTakesDepositsAt`): the BEO's Save, its Billing section's
 * write, the Events page's Save and New Event read the setting of the party's
 * own park on the server, so a page cannot type a deposit by sending the
 * request itself where the park is on, and a park that is off is not refused.
 */

const PosDepositsBody = z
  .object({
    branchId: z.string().trim().min(1).max(64),
    on: z.boolean(),
  })
  .strict();

/** The park group's stored value for the key: its own row only. */
const storedValueOf = (tenantId: string): Promise<string | null> => storage.getOwnSettingValue(BEO_POS_DEPOSITS_KEY, tenantId);

/** The parks named by a stored value that are parks of this park group, in the order stored. */
async function ownParksOf(executor: Pick<typeof db, "select">, tenantId: string, stored: string | null): Promise<string[]> {
  const named = posDepositsParksOf(stored);
  if (named.length === 0) return [];
  const own = await executor
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.tenantId, tenantId), inArray(branches.id, named)));
  const ownIds = new Set(own.map((row) => row.id));
  return named.filter((park) => ownIds.has(park));
}

/**
 * Whether the POS takes the deposits of this party's park, read on the server for a door: the
 * party's own park group's row, the party's own park. No park group or no park: off.
 */
export async function posTakesDepositsAt(party: { tenantId?: string | null; branchId?: string | null }): Promise<boolean> {
  if (!party.tenantId || !party.branchId) return false;
  return posTakesDepositsIn(posDepositsParksOf(await storedValueOf(party.tenantId)), party.branchId);
}

export function registerBeoPosDepositsRoutes(app: Express) {
  app.get("/api/beo/pos-deposits", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tenantId = req.userWithAccess?.tenantId ?? null;
      if (!tenantId) {
        const none: BeoPosDepositsAnswer = { parks: [] };
        return res.json(none);
      }
      const answer: BeoPosDepositsAnswer = { parks: await ownParksOf(db, tenantId, await storedValueOf(tenantId)) };
      res.json(answer);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/beo/pos-deposits", requireAuth, requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = PosDepositsBody.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "The setting was not saved: send the park and whether the POS takes its deposits." });
      }
      const { branchId, on } = parsed.data;
      const tenantId = req.userWithAccess?.tenantId ?? null;
      if (!tenantId || !req.userWithAccess) return res.status(404).json({ error: POS_DEPOSITS_PARK_NOT_FOUND });
      const [park] = await db
        .select({ id: branches.id, name: branches.name })
        .from(branches)
        .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantId)))
        .limit(1);
      if (!park || !canUserAccessBranch(req.userWithAccess, park.id)) {
        return res.status(404).json({ error: POS_DEPOSITS_PARK_NOT_FOUND });
      }

      // One change at a time per park group (the row's lock), and the Activity Logbook's row in the
      // same transaction: a park's switch that moved is always recorded, one that did not never is.
      const userId = req.user?.id ?? null;
      const value = await storage.changeOwnSetting(
        BEO_POS_DEPOSITS_KEY,
        tenantId,
        (stored) => posDepositsValueWith(stored, branchId, on),
        async (tx, stored) => {
          const was = posTakesDepositsIn(posDepositsParksOf(stored), branchId);
          if (was === on) return;
          await storage.createActivityLog({
            branchId: park.id,
            activityType: "beo_pos_deposits_switched",
            summaryText: `${POS_DEPOSITS_SWITCH_LABEL}: turned ${on ? "on" : "off"} at ${park.name}`,
            metadataJson: JSON.stringify({ setting: BEO_POS_DEPOSITS_KEY, branchId: park.id, on, was }),
            createdBy: userId,
            tenantId,
          }, tx);
        },
      );
      const answer: BeoPosDepositsAnswer = { parks: await ownParksOf(db, tenantId, value) };
      res.json(answer);
    } catch (error) {
      next(error);
    }
  });
}
