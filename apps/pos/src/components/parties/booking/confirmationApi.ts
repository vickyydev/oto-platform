import type { PartyConfirmationPreview, PartyConfirmationSendAnswer, PartySmsPreview, PartySmsSendAnswer } from '@oto/shared';
import { api } from '@/api/client';

/**
 * SCRUM-1200 — the booking confirmation on WhatsApp: the preview (who and
 * what, nothing sent) and Send (those exact words, by the preview's
 * fingerprint). One idempotency key per press of Send.
 *
 * SCRUM-1207 — the same by SMS: prepare (issues the booking's short link,
 * sends nothing) and Send.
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
  prepareSms: (eventId: string, branchId: string, openId: string) =>
    api.post<PartySmsPreview>(
      `/parties/${encodeURIComponent(eventId)}/booking-confirmation/sms/prepare`,
      { branchId },
      { idempotencyKey: `party-confirmation-sms-prepare:${openId}` },
    ),
  sendSms: (eventId: string, branchId: string, fingerprint: string, pressId: string) =>
    api.post<PartySmsSendAnswer>(
      `/parties/${encodeURIComponent(eventId)}/booking-confirmation/sms`,
      { branchId, fingerprint },
      { idempotencyKey: `party-confirmation-sms:${pressId}` },
    ),
};
