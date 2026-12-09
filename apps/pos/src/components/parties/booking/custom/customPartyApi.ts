import type { ApiResponse } from '@oto/api-types';
import type { CustomPartyLinesChangeBody } from '@oto/shared';
import { api } from '@/api/client';

/**
 * SCRUM-1200 — the till's calls for a Custom Party (CUSTOM_PARTY_CONTRACT §7.3
 * to §7.5). A change carries its own id, which is the idempotency key, so
 * Save again after a lost answer is the same change, never a second one.
 */
export const customPartyApi = {
  programmes: (branchId: string) =>
    api.get<ApiResponse<'/parties/booking/programmes', 'get'>>(`/parties/booking/programmes?branchId=${encodeURIComponent(branchId)}`),
  lines: (eventId: string, branchId: string) =>
    api.get<ApiResponse<'/parties/{id}/custom-lines', 'get'>>(`/parties/${encodeURIComponent(eventId)}/custom-lines?branchId=${encodeURIComponent(branchId)}`),
  change: (eventId: string, body: CustomPartyLinesChangeBody) =>
    api.put<ApiResponse<'/parties/{id}/custom-lines', 'put'>>(`/parties/${encodeURIComponent(eventId)}/custom-lines`, body, {
      idempotencyKey: `party-custom-lines:${body.changeId}`,
    }),
};
