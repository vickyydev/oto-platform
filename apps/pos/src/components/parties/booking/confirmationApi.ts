import type { PartyConfirmationPreview, PartyConfirmationSendAnswer } from '@oto/shared';
import { api } from '@/api/client';

/**
 * SCRUM-1200 — the booking confirmation on WhatsApp: the preview (who and
 * what, nothing sent) and Send (those exact words, by the preview's
 * fingerprint). One idempotency key per press of Send.
 */
export const partyConfirmationApi = {
  preview: (eventId: string, branchId: string) =>
    api.get<PartyConfirmationPreview>(
      `/parties/${encodeURIComponent(eventId)}/booking-confirmation?branchId=${encodeURIComponent(branchId)}`,
    ),
  send: (eventId: string, branchId: string, fingerprint: string, pressId: string) =>
    api.post<PartyConfirmationSendAnswer>(
      `/parties/${encodeURIComponent(eventId)}/booking-confirmation`,
      { branchId, fingerprint },
      { idempotencyKey: `party-confirmation:${pressId}` },
    ),
};
