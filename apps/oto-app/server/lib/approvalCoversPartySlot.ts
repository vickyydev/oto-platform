import type { PoolClient } from "pg";
import { takeApprovalForPartySlot } from "./approvalRequestDecisions";

/**
 * SCRUM-1200 (birthday booking at the POS): whether a manager's approval lets
 * a party take a time three others already overlap (CONTRACT.md 3.1, 4.1).
 *
 * It reads `approval_requests`: the request must be approved, of the same
 * tenant and app branch, `request_type = 'party_fourth_at_time'`, with the
 * payload's eventDate and startTime the booking's, and not yet used by another
 * booking. When it covers, it marks the request used by this event inside the
 * booking's own transaction, so one approval covers one booking; the same
 * booking again (a replay of its create) is still covered.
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

export async function approvalCoversPartySlot(tx: PoolClient, query: PartySlotApprovalQuery): Promise<boolean> {
  return takeApprovalForPartySlot(tx, query);
}
