import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { branch, type Db } from '@oto/db';
import {
  APPROVAL_REQUEST_MESSAGES,
  type ApprovalRequest,
  type ApprovalRequestBody,
  type ApprovalRequestCreateAnswer,
  type ApprovalRequestReadAnswer,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { markReplay } from './client-id';
import { staffNameOf } from './event-writes';
import {
  DIRECTORY_NOT_CONFIGURED,
  type DirectoryApprovalRequest,
  type DirectoryOutcome,
  type OtoAppDirectory,
} from './otoapp-directory';
import { withTx, type OpContext } from './tx';

/**
 * SCRUM-1200 — a manager's approval asked from the POS (contract
 * `docs/progress/plans/birthday-pos-booking/CONTRACT.md` 4.4).
 *
 * The request is the OTO App's: it keeps the row, tells every manager who can
 * reach the branch in their bell, and opens the popup they decide it in. This
 * side asks for the till and reads back what came of it:
 *
 *   - ASK: the branch is loaded inside the caller's operator, the till's own
 *     id names the request (a retry is the app's replay, written once), and
 *     the asking account is named by what the park calls them. One audit row,
 *     `approval_request.create`, when the app made it; a replay records nothing.
 *   - READ: the request at the branch the till names; another branch's, or
 *     another park group's, is the same 404 as none.
 *
 * Refusals in words, nothing asked: no app branch for the park (409
 * APPROVAL_BRANCH_NOT_MAPPED), no manager who could decide it (409
 * APPROVAL_NO_MANAGER), the id taken by another request (409
 * APPROVAL_ID_IN_USE), the app not answering or not configured (503
 * APPROVAL_UNAVAILABLE, safe to send again under the same id).
 */

export interface ApprovalRequestDeps {
  db: Db;
  directory: OtoAppDirectory;
  log?: FastifyBaseLogger;
}

export interface ApprovalRequestViewer {
  accountId: string;
  operatorId: string;
  requestId?: string;
}

const NOT_CONFIGURED = {
  ok: false as const,
  status: null,
  code: DIRECTORY_NOT_CONFIGURED,
  message: 'This deployment has no OTO App directory configured',
  retryable: true,
};

function viewOf(request: DirectoryApprovalRequest): ApprovalRequest {
  return {
    id: request.id.toLowerCase(),
    coreBranchId: request.coreBranchId ? request.coreBranchId.toLowerCase() : null,
    requestType: request.requestType,
    reason: request.reason,
    subject: { type: request.subject.type, id: request.subject.id ?? null, label: request.subject.label },
    payload: request.payload ?? {},
    status: request.status,
    requestedByName: request.requestedByName,
    decidedByName: request.decidedByName ?? null,
    decisionNote: request.decisionNote ?? null,
    decidedAt: request.decidedAt ?? null,
    createdAt: request.createdAt,
  };
}

function refusalOf(outcome: Extract<DirectoryOutcome<unknown>, { ok: false }>): AppError {
  switch (outcome.code) {
    case 'OTOAPP_BRANCH_NOT_MAPPED':
      return errors.conflict('APPROVAL_BRANCH_NOT_MAPPED', APPROVAL_REQUEST_MESSAGES.branchNotMapped);
    case 'OTOAPP_NO_MANAGER':
      return errors.conflict('APPROVAL_NO_MANAGER', APPROVAL_REQUEST_MESSAGES.noManager);
    case 'OTOAPP_ID_IN_USE':
      return errors.conflict('APPROVAL_ID_IN_USE', APPROVAL_REQUEST_MESSAGES.idInUse);
    case 'OTOAPP_APPROVAL_REQUEST_NOT_FOUND':
      return new AppError(404, 'APPROVAL_REQUEST_NOT_FOUND', APPROVAL_REQUEST_MESSAGES.notFound);
    default:
      if (outcome.retryable || outcome.code === DIRECTORY_NOT_CONFIGURED) {
        return new AppError(503, 'APPROVAL_UNAVAILABLE', APPROVAL_REQUEST_MESSAGES.unavailable);
      }
      return new AppError(502, 'APPROVAL_REFUSED', `The OTO App did not take the request: ${outcome.message}`, {
        code: outcome.code,
      });
  }
}

async function branchOf(db: Db, operatorId: string, branchId: string): Promise<{ id: string }> {
  const [park] = await db
    .select({ id: branch.id })
    .from(branch)
    .where(and(eq(branch.id, branchId), eq(branch.operatorId, operatorId), isNull(branch.archivedAt)))
    .limit(1);
  if (!park) throw errors.notFound('Branch not found');
  return park;
}

/** Ask the managers of the till's branch. The answer is the route's whole body. */
export async function createApprovalRequest(
  deps: ApprovalRequestDeps,
  viewer: ApprovalRequestViewer,
  op: OpContext,
  body: ApprovalRequestBody,
): Promise<ApprovalRequestCreateAnswer> {
  const park = await branchOf(deps.db, viewer.operatorId, body.branchId);
  const id = body.id.toLowerCase();
  const requestedByName = await staffNameOf(deps.db, viewer.accountId);
  const outcome = deps.directory.createApprovalRequest
    ? await deps.directory.createApprovalRequest({
        id,
        coreBranchId: park.id,
        requestType: body.requestType,
        reason: body.reason,
        subject: { type: body.subject.type, id: body.subject.id ?? null, label: body.subject.label },
        payload: body.payload ?? {},
        requestedByName,
        requestedByAccountId: viewer.accountId,
      })
    : NOT_CONFIGURED;
  if (!outcome.ok) {
    deps.log?.warn({ approvalRequestId: id, code: outcome.code, status: outcome.status }, 'approval request refused by the OTO App');
    throw refusalOf(outcome);
  }
  const answer: ApprovalRequestCreateAnswer = { request: viewOf(outcome.body.request), replayed: outcome.body.replayed };
  if (answer.replayed) return markReplay(answer);
  return withTx(deps.db, { ...op, branchId: park.id }, 'approval_request.create', async (tx) => {
    await audit.record(tx, {
      actorAccountId: viewer.accountId,
      operatorId: viewer.operatorId,
      branchId: park.id,
      action: 'approval_request.create',
      entityType: 'approval_request',
      entityId: id,
      after: {
        requestType: body.requestType,
        reason: body.reason,
        subject: answer.request.subject,
        payload: body.payload ?? {},
        status: answer.request.status,
        requestedByName,
      },
      requestId: viewer.requestId,
    });
    return answer;
  });
}

/** What came of a request, at the branch the till names. */
export async function readApprovalRequest(
  deps: ApprovalRequestDeps,
  viewer: ApprovalRequestViewer,
  branchId: string,
  id: string,
): Promise<ApprovalRequestReadAnswer> {
  const park = await branchOf(deps.db, viewer.operatorId, branchId);
  const outcome = deps.directory.readApprovalRequest ? await deps.directory.readApprovalRequest(id.toLowerCase()) : NOT_CONFIGURED;
  if (!outcome.ok) throw refusalOf(outcome);
  const request = viewOf(outcome.body.request);
  if (request.coreBranchId !== park.id.toLowerCase()) {
    throw new AppError(404, 'APPROVAL_REQUEST_NOT_FOUND', APPROVAL_REQUEST_MESSAGES.notFound);
  }
  return { request };
}
