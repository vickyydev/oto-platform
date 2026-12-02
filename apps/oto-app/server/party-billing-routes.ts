import type { Express, NextFunction, Request, Response } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { branches, coreEvents } from "@shared/schema";
import {
  NOT_SETTLED_AT_THE_TILL,
  TILL_BATCH_MAX,
  isTillPartyEventType,
  type PosMoneyParty,
  type PosMoneyReading,
  type TillBillingReading,
} from "@shared/tillBilling";
import { requireAuth } from "./auth";
import { canUserAccessBranch } from "./auth-middleware";
import { db } from "./db";
import { log } from "./lib/logger";
import { generatePartyQuotePdf, partyQuoteContent } from "./lib/partyQuote";
import { suiteProvisionConfig } from "./lib/suiteSignIn";
import { readTillBilling, readTillBillingBatch, tillBatchesOf } from "./lib/tillBilling";

/**
 * A PARTY'S MONEY IN THE BEO, FROM THE TILL (SCRUM-822).
 *
 *   GET /api/events/:eventId/beo/till-billing   the till's figures, or why there are none
 *   GET /api/events/:eventId/beo/quote.pdf      the Quote PDF of those figures
 *
 * The BEO's Billing section ("From the till"), its Party Details box, its
 * Day-of view and its view-only page read the first, and the BEO PDF the same
 * figures (`readingFor`); the Billing section's "Quote PDF" opens the second.
 * Both ask the platform with this app's provisioning key
 * (server/lib/tillBilling.ts) and work no figure out themselves: the till's
 * payments are the party's one ledger (the owner's ruling, 10 November).
 *
 * Guarded as the BEO's own read and its PDF are (`GET /api/events/:eventId/beo`,
 * `/beo/pdf`): signed in, the event in the caller's park group at a park they
 * may open. The figures answer 200 with a status the screens read — "ok" with
 * the till's answer, else why not (the platform not answering, the park not
 * linked to the till, this deployment without the key) — so a screen shows
 * "Till not reachable" and never a number of its own. An event the till never
 * settles (a camp, a workshop: not a birthday, private event or school group)
 * answers "not_a_party" without asking the platform, and the screens say "Not
 * settled at the till".
 *
 *   GET /api/till-billing/parties?eventIds=…   SCRUM-1100 (H5, R5): several parties' figures, for the Events page
 *
 * The Events page's cards, the calendar's month totals and its preview read
 * the POS's figures in ONE read (the platform's `GET /otoapp/parties/billing`),
 * never one read per party: each party's deposit, still to pay and total, or
 * why there are none. Only the parties the person may see are answered (the
 * caller's park group, a park they may open); the others are left out, never
 * named. At most `TILL_BATCH_MAX` parties a request; the platform is asked
 * in reads of at most `TILL_BATCH_DAYS` days each.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const TILL_PARK_NOT_LINKED = "This party's park is not linked to the till yet, so the till cannot be asked for its money.";
export const TILL_UNCONFIGURED =
  "This deployment cannot ask the till yet: PLATFORM_API_URL and OTOAPP_PROVISION_KEY are not both set.";
export const TILL_NOT_A_PARTY = "The till settles birthdays, private events and school groups, so it holds no money for this event.";

type EventRow = { id: string; tenantId: string; branchId: string | null; eventType: string; title: string; eventDate: string };

/** The event as the BEO's own routes read it: the caller's park group, a park they may open; null otherwise. */
async function eventFor(req: Request): Promise<EventRow | null> {
  const tenantId = (req.user as { tenantId?: string } | undefined)?.tenantId;
  const eventId = req.params.eventId ?? "";
  if (!tenantId || !UUID.test(eventId)) return null;
  const [event] = await db
    .select({
      id: coreEvents.id,
      tenantId: coreEvents.tenantId,
      branchId: coreEvents.branchId,
      eventType: coreEvents.eventType,
      title: coreEvents.title,
      eventDate: coreEvents.eventDate,
    })
    .from(coreEvents)
    .where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, tenantId)));
  if (!event || !req.userWithAccess || !canUserAccessBranch(req.userWithAccess, event.branchId)) return null;
  return event as EventRow;
}

/** The party's park: its link to the till, and its header for the Quote PDF. */
async function parkOf(event: Pick<EventRow, "tenantId" | "branchId">) {
  if (!event.branchId) return null;
  const [park] = await db
    .select({ name: branches.name, address: branches.address, logoUrl: branches.logoUrl, coreBranchId: branches.coreBranchId })
    .from(branches)
    .where(and(eq(branches.id, event.branchId), eq(branches.tenantId, event.tenantId)));
  return park ?? null;
}

/**
 * The till's figures for the event, or why there are none. The BEO PDF reads
 * them here too (beo-routes.ts, `/beo/pdf`), so the printed BEO says what the
 * screens say. The caller has already checked the event is the user's to see.
 * An event the till never settles is said so, and the platform is not asked.
 */
export async function readingFor(
  event: Pick<EventRow, "id" | "tenantId" | "branchId" | "eventType">,
  requestId?: string,
): Promise<TillBillingReading> {
  if (!isTillPartyEventType(event.eventType)) return { status: "not_a_party", message: TILL_NOT_A_PARTY };
  const park = await parkOf(event);
  const linked = park?.coreBranchId?.trim().toLowerCase() ?? "";
  if (!UUID.test(linked)) return { status: "not_linked", message: TILL_PARK_NOT_LINKED };
  const config = suiteProvisionConfig();
  if (!config) return { status: "unconfigured", message: TILL_UNCONFIGURED };
  const read = await readTillBilling(config, event.id, requestId);
  if (!read.ok) return { status: "not_reachable", message: read.message };
  return { status: "ok", billing: read.billing, readAt: new Date().toISOString() };
}

type BatchEvent = { id: string; branchId: string | null; eventType: string; eventDate: string };

/**
 * ONE PLATFORM READ AT A TIME (SCRUM-1100, H5; seen on staging 3 Dec 2026). The platform prices
 * each party as the till's Settle preview, about a second each; two Events pages read at once (a
 * person's first park, then the park they chose) made both platform reads pass this app's 30 s
 * wait, and every card said "POS not reachable". The Events page's reads of this process take turns,
 * read by read, so each platform read answers in its own few seconds. A read that fails lets the
 * next one go.
 */
let platformTurn: Promise<unknown> = Promise.resolve();
function inTurn<T>(read: () => Promise<T>): Promise<T> {
  const mine = platformTurn.then(read, read);
  platformTurn = mine.catch(() => undefined);
  return mine;
}

/** Each party's figures, or why there are none: asked of the platform for the linked parties only. */
async function posMoneyOf(tenantId: string, events: readonly BatchEvent[], requestId?: string): Promise<PosMoneyReading> {
  const parties: Record<string, PosMoneyParty> = {};
  const branchIds = [...new Set(events.map((e) => e.branchId).filter((b): b is string => !!b))];
  const parks = branchIds.length
    ? await db.select({ id: branches.id, coreBranchId: branches.coreBranchId }).from(branches).where(and(inArray(branches.id, branchIds), eq(branches.tenantId, tenantId)))
    : [];
  const linked = new Set(parks.filter((p) => UUID.test(p.coreBranchId?.trim() ?? "")).map((p) => p.id));
  const config = suiteProvisionConfig();
  const ask: BatchEvent[] = [];
  for (const e of events) {
    if (!isTillPartyEventType(e.eventType)) parties[e.id] = { status: "not_a_party", message: TILL_NOT_A_PARTY };
    else if (!e.branchId || !linked.has(e.branchId)) parties[e.id] = { status: "not_linked", message: TILL_PARK_NOT_LINKED };
    else if (!config) parties[e.id] = { status: "unconfigured", message: TILL_UNCONFIGURED };
    else ask.push(e);
  }
  if (config) {
    for (const batch of tillBatchesOf(ask)) {
      const read = await inTurn(() => readTillBillingBatch(config, batch.map((e) => e.id), requestId));
      if (!read.ok) {
        for (const e of batch) parties[e.id] = { status: "not_reachable", message: read.message };
        continue;
      }
      const byId = new Map(read.answer.parties.map((p) => [p.eventId.toLowerCase(), p]));
      const missing = new Set(read.answer.notFound.map((id) => id.toLowerCase()));
      for (const e of batch) {
        const p = byId.get(e.id.toLowerCase());
        if (p && p.state !== "no_quote" && p.depositSatang !== null && p.stillToPaySatang !== null && p.totalSatang !== null) {
          parties[e.id] = { status: "ok", state: p.state, depositSatang: p.depositSatang, stillToPaySatang: p.stillToPaySatang, totalSatang: p.totalSatang };
        } else if (p) {
          parties[e.id] = { status: "no_quote", message: p.noQuote?.message ?? "The POS cannot price this party yet." };
        } else {
          parties[e.id] = missing.has(e.id.toLowerCase())
            ? { status: "not_found", message: "The POS does not know this party." }
            : { status: "not_reachable", message: "The POS's answer did not name this party." };
        }
      }
    }
  }
  return { readAt: new Date().toISOString(), parties };
}

export function registerPartyBillingRoutes(app: Express): void {
  app.get("/api/till-billing/parties", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tenantId = (req.user as { tenantId?: string } | undefined)?.tenantId;
      if (!tenantId || !req.userWithAccess) return res.status(403).json({ message: "Event access denied" });
      const raw = typeof req.query.eventIds === "string" ? req.query.eventIds : "";
      const ids = [...new Set(raw.split(",").map((id) => id.trim().toLowerCase()).filter(Boolean))];
      if (ids.length === 0 || ids.some((id) => !UUID.test(id))) {
        return res.status(400).json({ message: "Name the parties as eventIds: their ids, comma-separated." });
      }
      if (ids.length > TILL_BATCH_MAX) {
        return res.status(400).json({ message: `Ask for at most ${TILL_BATCH_MAX} parties at a time.` });
      }
      const rows = await db
        .select({ id: coreEvents.id, branchId: coreEvents.branchId, eventType: coreEvents.eventType, eventDate: coreEvents.eventDate })
        .from(coreEvents)
        .where(and(inArray(coreEvents.id, ids), eq(coreEvents.tenantId, tenantId)));
      const visible = rows.filter((r) => canUserAccessBranch(req.userWithAccess!, r.branchId)) as BatchEvent[];
      res.setHeader("Cache-Control", "private, no-store");
      res.json(await posMoneyOf(tenantId, visible, req.requestId));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/events/:eventId/beo/till-billing", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const event = await eventFor(req);
      if (!event) return res.status(404).json({ message: "Event not found" });
      res.setHeader("Cache-Control", "private, no-store");
      res.json(await readingFor(event, req.requestId));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/events/:eventId/beo/quote.pdf", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const event = await eventFor(req);
      if (!event) return res.status(404).json({ message: "Event not found" });
      const reading = await readingFor(event, req.requestId);
      if (reading.status === "not_a_party") {
        return res.status(409).json({ code: "NOT_A_PARTY", message: `${NOT_SETTLED_AT_THE_TILL}: ${reading.message} No quote was made.` });
      }
      if (reading.status !== "ok") {
        return res.status(502).json({ code: "TILL_NOT_REACHABLE", message: `Till not reachable: ${reading.message} No quote was made.` });
      }
      if (reading.billing.state === "sale") {
        return res.status(409).json({ code: "PARTY_SETTLED", message: "This party is settled at the till: its receipt is the record, not a quote." });
      }
      const content = partyQuoteContent(reading.billing, new Date());
      if (!content) {
        return res.status(409).json({
          code: reading.billing.noQuote?.code ?? "NO_QUOTE",
          message: reading.billing.noQuote?.message ?? "The till cannot price this party yet.",
        });
      }
      const park = await parkOf(event);
      const header = {
        name: park?.name?.trim() || `${reading.billing.park.name}, ${reading.billing.park.branchName}`,
        address: park?.address?.trim() || reading.billing.park.address || "",
        ...(park?.logoUrl ? { logoUrl: park.logoUrl } : {}),
      };
      const pdf = await generatePartyQuotePdf(content, header);
      const filename = `Quote_${event.title.replace(/[^a-zA-Z0-9]/g, "_")}_${event.eventDate}.pdf`;
      log().info({ eventId: event.id, userId: req.user?.id, totalSatang: reading.billing.quote?.totalSatang }, "a party quote PDF was made from the till's figures");
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
      res.setHeader("Content-Length", pdf.length);
      res.setHeader("Cache-Control", "private, no-store");
      res.send(pdf);
    } catch (error) {
      next(error);
    }
  });
}
