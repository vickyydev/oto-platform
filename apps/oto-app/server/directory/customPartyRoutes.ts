import { Router, type NextFunction, type Request, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { directoryClientOf, requireDirectoryClient } from "./clientAuth";
import {
  changeCustomPartyLines,
  customPartyChangeBodySchema,
  listEntertainmentOptions,
  readCustomPartyLines,
  type Outcome,
} from "./customPartyLines";

/**
 * SCRUM-1200 (Custom Party at the POS; CUSTOM_PARTY_CONTRACT.md 7.3 to 7.5):
 * the directory API the platform api calls for a Custom Party's lines.
 *
 *   GET /api/directory/party-bookings/:id/custom-lines   the party's lines as its rows hold them
 *   PUT /api/directory/party-bookings/:id/custom-lines   the party's lines after a change at the till
 *   GET /api/directory/entertainment-options             the programmes a till may add
 *
 * All three authenticate a tenant-bound directory key with the `events:write`
 * scope (`clientAuth.ts`), the key the api already holds for the party writes;
 * the tenant is the key's, so another park group's party is not found.
 */

const eventIdParams = z.object({ id: z.string().uuid() });

function send<T>(res: Response, outcome: Outcome<T>) {
  if (outcome.ok) return res.status(outcome.status).json(outcome.body);
  const { status, error, message, details } = outcome;
  return res.status(status).json(details === undefined ? { error, message } : { error, message, details });
}

const invalid = (res: Response, error: z.ZodError) =>
  res.status(400).json({ error: "Validation error", message: "The request is not valid", details: error.flatten() });

export function directoryCustomPartyRouter(pool: Pool): Router {
  const router = Router();
  const auth = requireDirectoryClient(pool, "events:write");

  router.get("/api/directory/party-bookings/:id/custom-lines", auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = eventIdParams.safeParse(req.params);
      if (!params.success) return res.status(404).json({ error: "event_not_found", message: "Event not found" });
      return send(res, await readCustomPartyLines(pool, directoryClientOf(res).tenantId, params.data.id));
    } catch (error) {
      next(error);
    }
  });

  router.put("/api/directory/party-bookings/:id/custom-lines", auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const params = eventIdParams.safeParse(req.params);
      if (!params.success) return res.status(404).json({ error: "event_not_found", message: "Event not found" });
      const parsed = customPartyChangeBodySchema.safeParse(req.body);
      if (!parsed.success) return invalid(res, parsed.error);
      return send(res, await changeCustomPartyLines(pool, directoryClientOf(res).tenantId, params.data.id, parsed.data));
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/directory/entertainment-options", auth, async (_req: Request, res: Response, next: NextFunction) => {
    try {
      return send(res, await listEntertainmentOptions(pool, directoryClientOf(res).tenantId));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
