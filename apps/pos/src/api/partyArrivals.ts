import type { PartyArrivalAnswer, PartyArrivalBody, PartyArrivalsAnswer } from '@oto/shared';
import { api } from './client';

/**
 * SCRUM-1200 (wave 2, arrivals) — one band per arriving party guest, counted
 * (`apps/api/src/services/party-arrivals.ts`). The arrival id is minted when
 * the button is pressed and kept for that press's retries, so a retry through
 * a dropped connection answers the same band and never prints a second one.
 */
export const partyArrivalsApi = {
  get: (branchId: string, partyId: string) =>
    api.get<PartyArrivalsAnswer>(`/parties/${encodeURIComponent(partyId)}/arrivals?branchId=${branchId}`),
  issue: (partyId: string, body: PartyArrivalBody & { actionId: string }) =>
    api.post<PartyArrivalAnswer>(`/parties/${encodeURIComponent(partyId)}/arrivals`, body, {
      idempotencyKey: `party-arrival:${body.arrivalId}`,
      headers: { 'x-oto-action-id': body.actionId },
    }),
};
