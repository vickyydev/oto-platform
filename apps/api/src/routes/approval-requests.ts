import { z } from 'zod';
import {
  ApprovalRequestBodySchema,
  ApprovalRequestCreateAnswerSchema,
  ApprovalRequestQuerySchema,
  ApprovalRequestReadAnswerSchema,
} from '@oto/shared';
import type { App } from '../app';
import { createApprovalRequest, readApprovalRequest } from '../services/approval-requests';
import { REPLAY_HEADER, wasReplay } from '../services/client-id';
import { opCtx } from '../services/tx';

/**
 * SCRUM-1200 — A MANAGER'S APPROVAL, ASKED FROM THE POS (contract
 * `docs/progress/plans/birthday-pos-booking/CONTRACT.md` 4.4):
 *
 *   POST /approval-requests      ask the managers of the till's branch, with a reason
 *   GET  /approval-requests/:id  what came of it (pending, approved or refused, and the note)
 *
 * The request lives in the OTO App, where every manager who can reach the
 * branch is told in the bell and decides in its popup. Both routes need
 * `pos:approval:request` at the branch named; the till mints the request's id
 * when its dialog opens, so the same press again is a replay (under
 * `x-oto-replay`) and asks nobody twice.
 */

const ApprovalRequestParams = z.object({ id: z.string().uuid() });

export async function approvalRequestRoutes(app: App): Promise<void> {
  const deps = (req: { log: App['log'] }) => ({ db: app.db, directory: app.otoAppDirectory, log: req.log });

  app.post(
    '/',
    {
      config: { permission: 'pos:approval:request', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          "Ask a manager for approval from the till (first kind: `party_fourth_at_time`, a fourth party overlapping " +
          'three others at the branch). The reason is required. The OTO App keeps the request and tells every manager ' +
          'and admin who can reach the branch, in the bell and in a popup with Approve and Refuse. The same id again ' +
          'answers the request as it stands, under x-oto-replay, and asks nobody twice. Refused in words with nothing ' +
          'asked: 409 APPROVAL_BRANCH_NOT_MAPPED (the park has no branch in the OTO App), APPROVAL_NO_MANAGER (nobody ' +
          'there can decide it), APPROVAL_ID_IN_USE (the id names another request); 503 APPROVAL_UNAVAILABLE (the OTO ' +
          'App did not answer: send the same request again). Needs pos:approval:request at the branch.',
        body: ApprovalRequestBodySchema,
        response: { 200: ApprovalRequestCreateAnswerSchema, 201: ApprovalRequestCreateAnswerSchema },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      const answer = await createApprovalRequest(
        deps(req),
        { accountId: auth.accountId, operatorId: auth.operatorId, requestId: req.id },
        opCtx(req),
        req.body,
      );
      if (wasReplay(answer)) {
        reply.header(REPLAY_HEADER, 'true');
        return answer;
      }
      return reply.code(201).send(answer);
    },
  );

  app.get(
    '/:id',
    {
      config: { permission: 'pos:approval:request', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          'One approval request asked from a till at this branch, as it stands: pending, approved or refused, who ' +
          "decided it and the manager's note. Another branch's request is the same 404 APPROVAL_REQUEST_NOT_FOUND as " +
          'none. The till asks every few seconds while its dialog waits. Needs pos:approval:request at the branch.',
        params: ApprovalRequestParams,
        querystring: ApprovalRequestQuerySchema,
        response: { 200: ApprovalRequestReadAnswerSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return readApprovalRequest(
        deps(req),
        { accountId: auth.accountId, operatorId: auth.operatorId, requestId: req.id },
        req.query.branchId,
        req.params.id,
      );
    },
  );
}
