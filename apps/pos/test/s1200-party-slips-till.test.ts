import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PartyBookingBody } from '@oto/shared';
import { bookingKeyOf, withStation } from '@/components/parties/booking/bookingApi';

/**
 * SCRUM-1200 — a party's kitchen and bar slips go through the till that made
 * the booking, and "Print party slips now" through the till it is pressed at:
 * the till's half. The booking carries the till it is made at; the party page's
 * press carries the till it is open at.
 */

const TILL = '0190a0a0-0000-7000-8000-00000000c001';
const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const body = (): PartyBookingBody => ({
  id: '0190a0a0-0000-7000-8000-0000000e0e05',
  branchId: '0190a0a0-0000-7000-8000-00000000b001',
  eventDate: '2099-12-21',
  startTime: '14:00',
  packageTemplateId: '0190a0a0-0000-7000-8000-0000000000a1',
  contactPhone: '080 000 0001',
  guestOrdersPaidBy: 'guests_pay',
});

describe('the booking carries the till it is made at', () => {
  it('adds the till when this device works one, and leaves the body alone otherwise', () => {
    expect(withStation(body(), TILL)).toEqual({ ...body(), stationId: TILL });
    expect(withStation(body(), null)).toEqual(body());
    expect(withStation(body(), undefined)).toEqual(body());
    expect(withStation(body(), 'station-1')).toEqual(body());
  });

  it('the till never changes the key Save is replayed under', () => {
    expect(bookingKeyOf(withStation(body(), TILL))).toBe(bookingKeyOf(body()));
  });

  it("the birthday sale's Save sends this till's station; the party page's press sends it too", () => {
    const flow = read('../src/components/parties/booking/BirthdaySaleFlow.tsx');
    expect(flow).toContain('const { station } = useStation();');
    expect(flow).toMatch(/partyBookingApi\.book\(\s*bookingBodyOf\([^;]*\),\s*station\?\.stationId,\s*\)/);
    const page = read('../src/components/parties/PartyDetail.tsx');
    expect(page).toContain('stationId={station?.stationId ?? null}');
    const card = read('../src/components/parties/PartySlipsCard.tsx');
    expect(card).toContain('printPartySlipsOnPlatform({ party, actionId, stationId })');
    // No setting is asked for any more.
    expect(card).not.toContain('Console');
  });
});
