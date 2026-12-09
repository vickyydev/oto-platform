import { describe, expect, it } from 'vitest';
import type { PartyBookingBody } from '@oto/shared';
import { bookingKeyOf } from '@/components/parties/booking/bookingApi';

/** SCRUM-1200 — Save again after CUSTOM_PARTY_PRICE_CHANGED is a new request; a fixed package's key is unchanged. */
describe('the booking key', () => {
  const id = '0193a1b2-0000-7000-8000-000000000001';
  const fixed = { id, branchId: 'b', eventDate: '2026-12-12', startTime: '10:00', packageTemplateId: 't', phone: '0800000000', guestOrdersPaidBy: 'host' } as unknown as PartyBookingBody;
  const line = (unitSatang: number) => ({ id: '0193a1b2-0000-7000-8000-000000000002', unitSatang });
  const custom = (unitSatang: number) => ({ ...fixed, custom: { guestRate: 'thai', lines: [line(unitSatang)] } }) as unknown as PartyBookingBody;

  it('is the id alone for a fixed package', () => {
    expect(bookingKeyOf(fixed)).toBe(`party-booking:${id}`);
  });

  it('is the same for the same lines and new when a price moved', () => {
    expect(bookingKeyOf(custom(72000))).toBe(bookingKeyOf(custom(72000)));
    expect(bookingKeyOf(custom(80000))).not.toBe(bookingKeyOf(custom(72000)));
    expect(bookingKeyOf(custom(72000)).startsWith(`party-booking:${id}:`)).toBe(true);
    expect(bookingKeyOf(custom(72000)).length).toBeLessThanOrEqual(200);
  });
});
