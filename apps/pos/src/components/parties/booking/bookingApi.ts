import type { PartyBookingAnswer, PartyBookingBody, PartyBookingPackagesAnswer } from '@oto/shared';
import { api } from '@/api/client';

/**
 * SCRUM-1200 — the till's two calls for a birthday booking (CONTRACT §3.3).
 * The booking's own id is the idempotency key, so pressing Save again after a
 * lost answer is a replay, never a second party.
 */
export const partyBookingApi = {
  packages: (branchId: string, date: string) =>
    api.get<PartyBookingPackagesAnswer>(
      `/parties/booking/packages?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`,
    ),
  book: (body: PartyBookingBody) =>
    api.post<PartyBookingAnswer>('/parties/bookings', body, { idempotencyKey: `party-booking:${body.id}` }),
};
