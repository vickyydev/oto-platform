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
  /** SCRUM-1200 — with the till it is booked at, so the party's kitchen and bar slips go through it. */
  book: (body: PartyBookingBody, stationId?: string | null) =>
    api.post<PartyBookingAnswer>('/parties/bookings', withStation(body, stationId), { idempotencyKey: bookingKeyOf(body) }),
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The body with the till it is booked at, when this device works one. */
export function withStation(body: PartyBookingBody, stationId: string | null | undefined): PartyBookingBody {
  return stationId && UUID.test(stationId) ? { ...body, stationId } : body;
}

/**
 * SCRUM-1200 — the key for Save. A fixed package's is its id, as before. A
 * Custom Party's also names its lines: after CUSTOM_PARTY_PRICE_CHANGED the api
 * booked nothing (it prices before it asks the app), so Save again with the new
 * figure is a new request, not the refused one replayed; the same lines again
 * are the same key, and the app still books one party per id.
 */
export function bookingKeyOf(body: PartyBookingBody): string {
  if (!body.custom) return `party-booking:${body.id}`;
  const text = JSON.stringify(body.custom);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `party-booking:${body.id}:${h.toString(16).padStart(8, '0')}`;
}
