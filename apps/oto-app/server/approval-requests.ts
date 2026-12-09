import type { Express } from "express";
import { pool } from "./db";
import { requireAuth } from "./auth";
import { requireManager } from "./auth-middleware";
import {
  decideApprovalRequest,
  decisionBodySchema,
  isApprovalManager,
  pendingApprovalRequestsFor,
  type Decider,
} from "./lib/approvalRequestDecisions";

/**
 * SCRUM-1200 — the routes a manager decides the POS's approval requests with
 * (contract `docs/progress/plans/birthday-pos-booking/CONTRACT.md` 4.3):
 *
 *   GET  /api/approval-requests/pending        the pending requests at my branches, newest first
 *   POST /api/approval-requests/:id/decision   approve or refuse, with an optional note
 *
 * What they do is `lib/approvalRequestDecisions.ts`; the bell rows and the
 * popup that bring a manager here are `client/src/components/notification-bell.tsx`
 * and `approval-request-popup.tsx`.
 */
export function registerApprovalRequests(app: Express) {
  app.get("/api/approval-requests/pending", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.userWithAccess as Decider | undefined;
      if (!isApprovalManager(user)) return res.status(403).json({ message: "Only a manager can see approval requests." });
      res.json({ requests: await pendingApprovalRequestsFor(pool, user) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/approval-requests/:id/decision", requireAuth, requireManager, async (req, res, next) => {
    try {
      const parsed = decisionBodySchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Choose Approve or Refuse; a note is at most 1000 characters." });
      const outcome = await decideApprovalRequest(pool, req.userWithAccess as Decider, req.params.id, parsed.data);
      if (outcome.ok) return res.json({ request: outcome.request, changed: outcome.changed });
      return res.status(outcome.status).json({ message: outcome.message, ...(outcome.request ? { request: outcome.request } : {}) });
    } catch (error) {
      next(error);
    }
  });
}
