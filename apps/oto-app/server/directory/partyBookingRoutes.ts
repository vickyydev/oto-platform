import { Router, type NextFunction, type Request, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { GUEST_ORDERS_PAID_BY_VALUES } from "@shared/partyBookingLabel";
import { directoryClientOf, requireDirectoryClient } from "./clientAuth";
import { createPartyBooking, listBirthdayPackages, type BookingOutcome } from "./partyBookings";
import { customPartyBuildSchema } from "./customPartyLines";
import type { BeoSaveWriters } from "../lib/tillKitchenEdit";

/**
 * SCRUM-1200 (birthday booking at the POS, wave 1; CONTRACT.md 3.1, 3.2): the
 * directory API's party bookings, called by the platform api for a till.
 *
 *   POST /api/directory/party-bookings     a birthday party booked at the till
 *   GET  /api/directory/birthday-packages  the packages a till offers at a park
 *
 * Both authenticate a tenant-bound directory key with the `events:write`
 * scope (`clientAuth.ts`), the key the api already holds for the party
 * writes, so no key changes on any environment. The tenant is the key's.
 */

const isRealDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected yyyy-MM-dd")
  .refine(isRealDate, "Not a calendar date");

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:mm");
const optionalText = (max: number) => z.string().max(max).nullish();
const count = z.number().int().min(0).max(100_000).nullish();

export const partyBookingBodySchema = z
  .object({
    id: z.string().uuid(),
    coreBranchId: z.string().uuid(),
    eventDate: isoDate,
    startTime: clockTime,
    packageTemplateId: z.string().uuid(),
    /** Checked by the service (E.164), so a missing or bad one answers 422 phone_required. */
    contactPhone: z.string().max(50).nullish(),
    hostName: optionalText(200),
    childName: optionalText(200),
    kids: count,
    adults: count,
    note: optionalText(2000),
    guestOrdersPaidBy: z.enum(GUEST_ORDERS_PAID_BY_VALUES),
    createdByName: z.string().trim().min(1).max(255),
    approvalRequestId: z.string().uuid().nullish(),
    /** SCRUM-1200 (CUSTOM_PARTY_CONTRACT.md 7.2): a Custom Party's priced lines. */
    custom: customPartyBuildSchema.nullish(),
  })
  .strict();

export const birthdayPackagesQuerySchema = z.object({ coreBranchId: z.string().uuid() });

function send<T>(res: Response, outcome: BookingOutcome<T>) {
  if (outcome.ok) return res.status(outcome.status).json(outcome.body);
  const { status, error, message, details } = outcome;
  return res.status(status).json(details === undefined ? { error, message } : { error, message, details });
}

const invalid = (res: Response, error: z.ZodError) =>
  res.status(400).json({ error: "Validation error", message: "The request is not valid", details: error.flatten() });

/**
 * `writers`: the BEO Save's kitchen-plan writers (beo-routes.ts), which a Custom Party's food
 * and drinks are written through (CUSTOM_PARTY_CONTRACT.md D6.4); a fixed package needs none.
 */
export function directoryPartyBookingRouter(pool: Pool, deps: { writers?: BeoSaveWriters } = {}): Router {
  const router = Router();
  const auth = requireDirectoryClient(pool, "events:write");

  router.post("/api/directory/party-bookings", auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = partyBookingBodySchema.safeParse(req.body);
      if (!parsed.success) return invalid(res, parsed.error);
      const client = directoryClientOf(res);
      return send(res, await createPartyBooking(pool, client.tenantId, parsed.data, { writers: deps.writers }));
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/directory/birthday-packages", auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = birthdayPackagesQuerySchema.safeParse(req.query);
      if (!parsed.success) return invalid(res, parsed.error);
      const client = directoryClientOf(res);
      return send(res, await listBirthdayPackages(pool, client.tenantId, parsed.data.coreBranchId));
    } catch (error) {
      next(error);
    }
  });

  return router;
}
