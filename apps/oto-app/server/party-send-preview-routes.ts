import type { Express, NextFunction, Request, Response } from "express";
import { z } from "zod";
import { NO_CONVERSATION_WORDS, depositAmountOf, depositRequestProblem, satangOfWholeBaht } from "@shared/partyDeposit";
import { PARTY_SEND_CHANGED_CODE, PARTY_SEND_CHANGED_WORDS, PreviewFingerprintSchema, type PartySendPreview } from "@shared/partySendPreview";
import { requireAuth } from "./auth";
import { requireManager } from "./auth-middleware";
import { cannotAsk, eventFor, menuLinkForParty, platformFor, type EventRow } from "./party-deposit-routes";
import { log } from "./lib/logger";
import type { PlatformRefusal } from "./lib/partyDepositRequest";
import {
  previewPartyDepositAction,
  previewPartyDepositRequest,
  previewPartyMenuLink,
  type PartySendPreviewResult,
} from "./lib/partySendPreview";
import type { SuiteProvisionConfig } from "./lib/suiteSignIn";

/**
 * SCRUM-1116 — NOTHING REACHES A FAMILY ON ONE CLICK: the previews of the BEO's
 * sends, and the check that a press still sends what was shown.
 *
 *   GET /api/events/:eventId/beo/menu-link/preview                              "Send the menu link"
 *   GET /api/events/:eventId/beo/deposit-request/preview?amount=3000            "Ask for the deposit by link"
 *   GET /api/events/:eventId/beo/deposit-request/:requestId/resend/preview      "Resend"
 *   GET /api/events/:eventId/beo/deposit-request/:requestId/cancel/preview      "Cancel request"
 *
 * Each answers who receives it and the exact words, as the platform's preview
 * beside its send answers them (server/lib/partySendPreview.ts), guarded as
 * the send is: signed in, a manager, the event in the caller's park group at a
 * park they may open (`eventFor`, which SCRUM-1115's branch rule keeps), the
 * park linked to the till, the party's chat, the menu link. A refusal is the
 * send's own refusal in the send's own words. A preview writes nothing: no
 * link, no token, no row, no message.
 *
 * THE PRESS CARRIES THE PREVIEW'S FINGERPRINT (`previewFingerprint` beside the
 * press id). Registered BEFORE the send routes on the same paths, the guards
 * here take it off the body, ask the platform for the preview again with the
 * press's own inputs, and refuse with `PARTY_SEND_CHANGED` and the new
 * preview when it no longer matches; otherwise the send route runs exactly as
 * before. A press with no fingerprint (a page opened before this) goes
 * straight through, and so does one whose preview cannot be asked (the send
 * then answers in its own words: a replayed press is answered as made).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const refused = (res: Response, r: PlatformRefusal) => res.status(r.status).json({ code: r.code, message: r.message });

type Asked = { event: EventRow; config: SuiteProvisionConfig };

/** The send's own fences, in the send's own words, for a preview: the party, the till, the chat. */
async function askable(req: Request, res: Response): Promise<Asked | null> {
  const event = await eventFor(req);
  if (!event) {
    res.status(404).json({ message: "Event not found" });
    return null;
  }
  const platform = await platformFor(event);
  if (!platform.ok) {
    cannotAsk(res, platform.reading);
    return null;
  }
  return { event, config: platform.config };
}

const answer = (res: Response, got: PartySendPreviewResult) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!got.ok) return refused(res, got);
  return res.json(got.preview satisfies PartySendPreview);
};

const AmountQuery = z.object({ amount: z.string().max(20) }).strict();

/** The preview a press would be checked against: the same inputs the send carries, asked of the platform. */
type PreviewOfPress = (req: Request, a: Asked) => Promise<PartySendPreviewResult | null>;

const previewOfMenuLink: PreviewOfPress = async (req, a) => {
  if (!a.event.inboxConversationId) return null;
  const menu = await menuLinkForParty(req, a.event.id);
  if (!menu.ok) return null;
  return previewPartyMenuLink(a.config, a.event.id, menu.link, req.requestId);
};

const previewOfDepositRequest: PreviewOfPress = async (req, a) => {
  const amount = (req.body as { amount?: unknown }).amount;
  if (typeof amount !== "number" || depositRequestProblem(amount) || !a.event.inboxConversationId) return null;
  return previewPartyDepositRequest(a.config, a.event.id, { amountSatang: satangOfWholeBaht(amount), conversationId: a.event.inboxConversationId }, req.requestId);
};

const previewOfDepositAction =
  (action: "resend" | "cancel"): PreviewOfPress =>
  async (req, a) => {
    const requestId = req.params.requestId ?? "";
    if (!UUID.test(requestId)) return null;
    return previewPartyDepositAction(a.config, a.event.id, requestId, action, req.requestId);
  };

/**
 * The guard before a send: the fingerprint taken off the body; when it was
 * there, the preview asked again with the press's inputs and compared.
 */
function fingerprintGuard(previewOf: PreviewOfPress) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : null;
      if (!body || !("previewFingerprint" in body)) return next();
      const { previewFingerprint, ...rest } = body;
      req.body = rest;
      const sent = PreviewFingerprintSchema.safeParse(previewFingerprint);
      if (!sent.success) return res.status(400).json({ message: "The press is not in the shape this form sends. Open the BEO again and press again." });
      const event = await eventFor(req);
      if (!event) return next();
      const platform = await platformFor(event);
      if (!platform.ok) return next();
      const now = await previewOf(req, { event, config: platform.config });
      // Not asked, or not answered: the send says why in its own words (or answers a replayed press as made).
      if (!now || !now.ok) return next();
      if (now.preview.fingerprint !== sent.data) {
        log().info({ eventId: event.id, action: now.preview.action }, "a press to a family was refused: what it would send changed since it was shown");
        return res.status(409).json({ code: PARTY_SEND_CHANGED_CODE, message: PARTY_SEND_CHANGED_WORDS, preview: now.preview });
      }
      return next();
    } catch (error) {
      next(error);
    }
  };
}

/** The guards, registered BEFORE `registerPartyDepositRoutes` so they run first on the same paths. */
export function registerPartySendGuards(app: Express): void {
  app.post("/api/events/:eventId/beo/menu-link", requireAuth, requireManager, fingerprintGuard(previewOfMenuLink));
  app.post("/api/events/:eventId/beo/deposit-request", requireAuth, requireManager, fingerprintGuard(previewOfDepositRequest));
  for (const action of ["resend", "cancel"] as const) {
    app.post(`/api/events/:eventId/beo/deposit-request/:requestId/${action}`, requireAuth, requireManager, fingerprintGuard(previewOfDepositAction(action)));
  }
}

/** The four previews, each with its send's fences and words. */
export function registerPartySendPreviewRoutes(app: Express): void {
  app.get("/api/events/:eventId/beo/menu-link/preview", requireAuth, requireManager, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const a = await askable(req, res);
      if (!a) return;
      if (!a.event.inboxConversationId) return res.status(409).json({ code: "PARTY_NO_CONVERSATION", message: NO_CONVERSATION_WORDS });
      const menu = await menuLinkForParty(req, a.event.id);
      if (!menu.ok) return res.status(409).json({ code: menu.code, message: menu.message });
      return answer(res, await previewPartyMenuLink(a.config, a.event.id, menu.link, req.requestId));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/events/:eventId/beo/deposit-request/preview", requireAuth, requireManager, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = AmountQuery.safeParse(req.query ?? {});
      const baht = parsed.success ? depositAmountOf(parsed.data.amount) : null;
      const problem = depositRequestProblem(baht);
      if (problem || baht === null) return res.status(400).json({ message: problem ?? "Type the deposit to ask for, in baht." });
      const a = await askable(req, res);
      if (!a) return;
      if (!a.event.inboxConversationId) return res.status(409).json({ code: "PARTY_NO_CONVERSATION", message: NO_CONVERSATION_WORDS });
      return answer(
        res,
        await previewPartyDepositRequest(a.config, a.event.id, { amountSatang: satangOfWholeBaht(baht), conversationId: a.event.inboxConversationId }, req.requestId),
      );
    } catch (error) {
      next(error);
    }
  });

  for (const action of ["resend", "cancel"] as const) {
    app.get(`/api/events/:eventId/beo/deposit-request/:requestId/${action}/preview`, requireAuth, requireManager, async (req: Request, res: Response, next: NextFunction) => {
      try {
        const requestId = req.params.requestId ?? "";
        if (!UUID.test(requestId)) return res.status(404).json({ message: "Event not found" });
        const a = await askable(req, res);
        if (!a) return;
        return answer(res, await previewPartyDepositAction(a.config, a.event.id, requestId, action, req.requestId));
      } catch (error) {
        next(error);
      }
    });
  }
}
