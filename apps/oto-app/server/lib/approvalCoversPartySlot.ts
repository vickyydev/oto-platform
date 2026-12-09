import type { PoolClient } from "pg";

/**
 * SCRUM-1200 (birthday booking at the POS): whether a manager's approval lets
 * a party take a time three others already overlap (CONTRACT.md 3.1).
 *
 * WAVE 1 STUB: it answers false for every request, so a fourth party at the
 * same time is always refused `party_slot_needs_approval`. The joining step
 * wires it to the approval requests (CONTRACT.md 4.1): approved, the same
 * tenant and branch, `request_type = 'party_fourth_at_time'`, the payload's
 * eventDate and startTime equal, not yet used; and it then marks the request
 * used by this event, inside the booking's own transaction.
 *
 * The booking service takes it as a parameter (`createPartyBooking`'s
 * `covers` option), so a check can stand a stub in for it and drive both
 * branches.
 */
export interface PartySlotApprovalQuery {
  tenantId: string;
  /** The app branch (`branches.id`). */
  branchId: string;
  approvalRequestId: string;
  eventDate: string;
  startTime: string;
  /** The event the booking makes, so the approval can be marked used by it. */
  eventId: string;
}

export type ApprovalCoversPartySlot = (tx: PoolClient, query: PartySlotApprovalQuery) => Promise<boolean>;

export async function approvalCoversPartySlot(_tx: PoolClient, _query: PartySlotApprovalQuery): Promise<boolean> {
  return false;
}
