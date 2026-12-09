import type { BandDiscardAnswer } from '@oto/shared';
import { api } from './client';

/**
 * SCRUM-1200 — discard a band issued by mistake (`POST /bands/:id/discard`).
 * The action id is minted when the window opens and kept for that press's
 * retries, so a retry through a dropped connection answers the same discard.
 */
export const bandDiscardApi = {
  discard: (bandId: string, body: { reason?: string; actionId: string }) =>
    api.post<BandDiscardAnswer>(`/bands/${encodeURIComponent(bandId)}/discard`, body, {
      idempotencyKey: `band-discard:${body.actionId}`,
      headers: { 'x-oto-action-id': body.actionId },
    }),
};
