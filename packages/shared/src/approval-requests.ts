import { z } from 'zod';

/**
 * SCRUM-1200 — a manager's approval asked from the POS (contract
 * `docs/progress/plans/birthday-pos-booking/CONTRACT.md` 4.4). The request
 * lives in the OTO App, where managers decide it from the bell and its popup;
 * the POS asks through the platform and reads back what came of it.
 *
 *   POST /approval-requests      ask, with a required reason
 *   GET  /approval-requests/:id  what came of it
 *
 * The id is minted by the till when its dialog opens and kept for every retry
 * of that one request, so a press that went through twice asks once.
 */

/** The kinds of request a till may send. A new kind is a code change here and in the OTO App's routes. */
export const APPROVAL_REQUEST_TYPES = ['party_fourth_at_time', 'party_cancel_deposit'] as const;
export type ApprovalRequestType = (typeof APPROVAL_REQUEST_TYPES)[number];

export const APPROVAL_REQUEST_STATUSES = ['pending', 'approved', 'refused'] as const;
export type ApprovalRequestStatus = (typeof APPROVAL_REQUEST_STATUSES)[number];

export const ApprovalRequestSubjectSchema = z
  .object({
    // SCRUM-1200 — `party`: a booking being cancelled, whose deposit a manager decides on.
    type: z.enum(['party_slot', 'party']),
    id: z.string().trim().min(1).max(64).nullable().optional(),
    label: z.string().trim().min(1).max(300),
  })
  .strict();

export const ApprovalRequestBodySchema = z
  .object({
    id: z.string().uuid(),
    branchId: z.string().uuid(),
    requestType: z.enum(APPROVAL_REQUEST_TYPES),
    reason: z.string().trim().min(1, 'Type the reason for the manager').max(1000),
    subject: ApprovalRequestSubjectSchema,
    payload: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();
export type ApprovalRequestBody = z.infer<typeof ApprovalRequestBodySchema>;

export const ApprovalRequestSchema = z.object({
  id: z.string().uuid(),
  /** The platform branch; null only for an OTO App branch no longer mapped. */
  coreBranchId: z.string().uuid().nullable(),
  requestType: z.string(),
  reason: z.string(),
  subject: z.object({ type: z.string(), id: z.string().nullable(), label: z.string() }),
  payload: z.record(z.string(), z.unknown()),
  status: z.enum(APPROVAL_REQUEST_STATUSES),
  requestedByName: z.string(),
  decidedByName: z.string().nullable(),
  decisionNote: z.string().nullable(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;

export const ApprovalRequestCreateAnswerSchema = z.object({
  request: ApprovalRequestSchema,
  replayed: z.boolean(),
});
export type ApprovalRequestCreateAnswer = z.infer<typeof ApprovalRequestCreateAnswerSchema>;

export const ApprovalRequestReadAnswerSchema = z.object({ request: ApprovalRequestSchema });
export type ApprovalRequestReadAnswer = z.infer<typeof ApprovalRequestReadAnswerSchema>;

export const ApprovalRequestQuerySchema = z.object({ branchId: z.string().uuid() });

/** What staff are told when a request cannot be sent or read, in words. */
export const APPROVAL_REQUEST_MESSAGES = {
  unavailable: 'The OTO App did not answer, so no manager was asked yet. Try again.',
  branchNotMapped: 'This park has no branch in the OTO App yet, so no manager can be asked.',
  noManager: 'No manager in the OTO App has access to this branch, so nobody can approve it. Call a manager.',
  idInUse: 'This request id is already used for another request. Close the dialog and ask again.',
  notFound: 'That approval request was not found.',
} as const;
