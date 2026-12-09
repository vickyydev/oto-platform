// SCRUM-1200 — a manager's approval asked from the till (contract
// docs/progress/plans/birthday-pos-booking/CONTRACT.md 4.4). The request lives
// in the OTO App, where every manager who can reach the branch is told in the
// bell and decides in a popup; the till asks through the platform and reads
// back what came of it:
//
//   POST /approval-requests      ask, with a required reason
//   GET  /approval-requests/:id  pending, approved or refused, and the note
//
// The request's id is minted once per request and sent again on every retry,
// so a press that went through twice asks the managers once.

import type { ApprovalRequest, ApprovalRequestBody, ApprovalRequestCreateAnswer, ApprovalRequestReadAnswer } from '@oto/shared';
import { api, ApiError, NetworkError } from './client';

export const approvalsApi = {
  create: (body: ApprovalRequestBody) => api.post<ApprovalRequestCreateAnswer>('/approval-requests', body),
  read: (branchId: string, id: string) =>
    api.get<ApprovalRequestReadAnswer>(`/approval-requests/${encodeURIComponent(id)}?branchId=${encodeURIComponent(branchId)}`),
};

export type ApprovalOutcome =
  | { ok: true; request: ApprovalRequest }
  | {
      ok: false;
      message: string;
      /** True when the same request may be sent again under the same id (nothing answered, or the app was down). */
      retry: boolean;
      code?: string;
    };

function failureOf(err: unknown): Extract<ApprovalOutcome, { ok: false }> {
  if (err instanceof NetworkError) return { ok: false, message: err.message, retry: true };
  if (err instanceof ApiError) {
    return { ok: false, message: err.message, retry: err.status >= 500 || err.status === 429, code: err.code };
  }
  return { ok: false, message: 'The request could not be sent. Try again.', retry: true };
}

export async function sendApprovalRequest(body: ApprovalRequestBody): Promise<ApprovalOutcome> {
  try {
    const answer = await approvalsApi.create(body);
    return { ok: true, request: answer.request };
  } catch (err) {
    return failureOf(err);
  }
}

export async function readApprovalRequest(branchId: string, id: string): Promise<ApprovalOutcome> {
  try {
    const answer = await approvalsApi.read(branchId, id);
    return { ok: true, request: answer.request };
  } catch (err) {
    return failureOf(err);
  }
}
