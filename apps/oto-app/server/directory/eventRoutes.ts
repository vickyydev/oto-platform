import { Router, type NextFunction, type Request, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { directoryClientOf, requireDirectoryClient } from "./clientAuth";
import {
  createEventAttendee,
  createInboxBirthdayEvent,
  editPartyEvent,
  findTenantEvent,
  recordAttendeeCheckin,
  type WriteOutcome,
} from "./eventWrites";

/**
 * The directory API's event writes — the POS's way back into this app
 * (events-kiosk PLAN s8, round 0):
 *
 *   POST /api/directory/events/:id/attendees
 *   POST /api/directory/events/:id/attendees/:attendeeId/checkins
 *   POST /api/directory/events/:id/edits     (a party's own fields, S2-20 E4; the settlement sale, SCRUM-803)
 *   POST /api/directory/events               (a tentative birthday booked from the inbox, SCRUM-775)
 *
 * All four authenticate a tenant-bound directory key with the `events:write` scope
 * (`clientAuth.ts`), never the shared HR key, and both take the id the caller
 * minted, so a retry is a replay (`eventWrites.ts`). The POS reads the result
 * back through the `otoapp_v` views (migration 0004).
 *
 * The pool is passed in rather than imported so the routes can be mounted on a
 * bare server in a test without the app's boot-time configuration.
 */

const isRealDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected yyyy-MM-dd")
  .refine(isRealDate, "Not a calendar date");

const optionalText = (max: number) => z.string().max(max).nullish();

export const attendeeBodySchema = z
  .object({
    id: z.string().uuid(),
    childFullName: z.string().trim().min(1).max(200),
    dateOfBirth: isoDate.nullish(),
    ageYears: z.number().int().min(0).max(30).nullish(),
    primaryLanguage: optionalText(100),
    allergies: optionalText(2000),
    foodRestrictions: optionalText(2000),
    parentName: optionalText(200),
    parentPhone: optionalText(50),
    parentAttending: z.boolean().default(false),
    attendanceDays: z.array(isoDate).max(366).default([]),
    notes: optionalText(2000),
    bookingId: z.string().uuid().nullish(),
    source: z.enum(["pos", "booking", "kiosk"]).default("pos"),
    createdBy: optionalText(255),
  })
  .strict();

export const checkinBodySchema = z
  .object({
    id: z.string().uuid(),
    date: isoDate,
    checkedInAt: z.string().datetime({ offset: true }).nullish(),
    checkedInBy: optionalText(255),
  })
  .strict();

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:mm");
const wholeBaht = z.number().int().min(0).max(100_000_000).nullable();

/**
 * A party's own fields as a till edited them (events-kiosk PLAN s3,
 * `updateParty`). Only these: identity, the branch and the POS's ledgers are
 * not fields of this body, and nothing else is accepted.
 */
export const editBodySchema = z
  .object({
    id: z.string().uuid(),
    /** When the edit was made at the till: the app's own later changes win over it. */
    editedAt: z.string().datetime({ offset: true }),
    /**
     * SCRUM-825 — the edit reports a FACT the platform settled, not a till's
     * change: a deposit the family paid through the gateway. Named only by the
     * platform's own write-back, and taken whatever this app changed since.
     * SCRUM-1100 (H1): `pos_deposit`, a deposit taken at the POS in cash or
     * by bank transfer, is the same kind of fact and never lowers the deposit.
     */
    fact: z.enum(["gateway_deposit", "pos_deposit"]).optional(),
    /**
     * SCRUM-1100 (H2): the till's edit of the base price, the deposit or its
     * date was made by a manager or an administrator (`pos:party:deposit_update`
     * on the platform). Without it such an edit is refused.
     */
    depositUpdate: z.literal(true).optional(),
    fields: z
      .object({
        title: z.string().trim().min(1).max(500),
        status: z.string().trim().min(1).max(50),
        eventDate: isoDate,
        startTime: clockTime,
        endTime: clockTime.nullable(),
        location: optionalText(500),
        numChildren: z.number().int().min(0).max(100_000).nullable(),
        numAdults: z.number().int().min(0).max(100_000).nullable(),
        childName: optionalText(200),
        kidTurningAge: z.number().int().min(0).max(30).nullable(),
        parentName: optionalText(200),
        whatsappPhone: optionalText(50),
        decoration: optionalText(2000),
        activities: optionalText(2000),
        totalValueThb: wholeBaht,
        prepaymentAmountThb: wholeBaht,
        prepaymentDate: isoDate.nullable(),
        /** The till's sale that settled the party (SCRUM-803), kept in `beo_event_billing.pos_order_ref`. */
        posSaleId: z.string().trim().min(1).max(200).nullable(),
      })
      .partial()
      .strict()
      .refine((fields) => Object.values(fields).some((value) => value !== undefined), "The edit names no field"),
  })
  .strict();

/**
 * A birthday booked from the inbox's Book Date (SCRUM-775): what a person
 * confirmed from the chat, under the inbox's own id for the event. The branch
 * is the PLATFORM's; the app's branch is the one mapped to it.
 */
export const inboxEventBodySchema = z
  .object({
    id: z.string().uuid(),
    coreBranchId: z.string().uuid(),
    inboxConversationId: z.string().uuid(),
    title: z.string().trim().min(1).max(500),
    eventDate: isoDate,
    startTime: clockTime,
    numChildren: z.number().int().min(0).max(100_000).nullish(),
    numAdults: z.number().int().min(0).max(100_000).nullish(),
    childName: optionalText(200),
    kidTurningAge: z.number().int().min(0).max(30).nullish(),
    bookingName: optionalText(200),
    parentName: optionalText(200),
    whatsappPhone: optionalText(50),
    verifiedDeposit: z.object({ draftId: z.string().uuid(), attemptId: z.string().uuid(), amountSatang: z.number().int().positive().max(100_000_000).multipleOf(100), paidDate: isoDate, provider: z.enum(['2c2p', 'simulator']) }).strict().optional(),
  })
  .strict();

function send<T>(res: Response, outcome: WriteOutcome<T>) {
  if (outcome.ok) return res.status(outcome.status).json(outcome.body);
  const { status, error, message, details } = outcome;
  return res.status(status).json(details === undefined ? { error, message } : { error, message, details });
}

const invalid = (res: Response, error: z.ZodError) =>
  res.status(400).json({ error: "Validation error", message: "The request body is not valid", details: error.flatten() });

const eventNotFound = (res: Response) =>
  res.status(404).json({ error: "event_not_found", message: "Event not found" });

export function directoryEventRouter(pool: Pool): Router {
  const router = Router();
  const auth = requireDirectoryClient(pool, "events:write");

  router.post("/api/directory/events", auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = inboxEventBodySchema.safeParse(req.body);
      if (!parsed.success) return invalid(res, parsed.error);
      const client = directoryClientOf(res);
      return send(res, await createInboxBirthdayEvent(pool, client.tenantId, parsed.data));
    } catch (error) {
      next(error);
    }
  });

  router.post(
    "/api/directory/events/:id/attendees",
    auth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = attendeeBodySchema.safeParse(req.body);
        if (!parsed.success) return invalid(res, parsed.error);
        const client = directoryClientOf(res);
        const event = await findTenantEvent(pool, client.tenantId, req.params.id);
        if (!event) return eventNotFound(res);
        return send(res, await createEventAttendee(pool, event, parsed.data));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/api/directory/events/:id/attendees/:attendeeId/checkins",
    auth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = checkinBodySchema.safeParse(req.body);
        if (!parsed.success) return invalid(res, parsed.error);
        const client = directoryClientOf(res);
        const event = await findTenantEvent(pool, client.tenantId, req.params.id);
        if (!event) return eventNotFound(res);
        return send(res, await recordAttendeeCheckin(pool, event, req.params.attendeeId, parsed.data));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/api/directory/events/:id/edits",
    auth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const parsed = editBodySchema.safeParse(req.body);
        if (!parsed.success) return invalid(res, parsed.error);
        const client = directoryClientOf(res);
        const event = await findTenantEvent(pool, client.tenantId, req.params.id);
        if (!event) return eventNotFound(res);
        return send(res, await editPartyEvent(pool, event, parsed.data));
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
