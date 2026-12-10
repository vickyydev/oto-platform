import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PartyBookingPackage } from '@oto/shared';
import {
  BOOKING_GUEST_ORDERS_PAID_BY,
  bookingBodyOf,
  bookingDraftProblems,
  bookingEndTimeOf,
  bookingSummaryOf,
  needsManagerApproval,
  newBookingDraft,
  overlappingPartiesOf,
  partySpanOf,
  type BookingDraft,
} from '@/components/parties/booking/bookingDraft';

/**
 * SCRUM-1200 — the till's birthday booking: what stops Save, the body it
 * sends, the summary, and the fourth-party warning (CONTRACT §3.7).
 */

const TODAY = '2099-12-10';
const ID = '0193f9a0-0000-7000-8000-000000000001';
const BRANCH = '0193f9a0-0000-7000-8000-000000000002';
const PACKAGE = '0193f9a0-0000-7000-8000-000000000003';

const complete = (o: Partial<BookingDraft> = {}): BookingDraft => ({
  ...newBookingDraft(ID, '2099-12-20'),
  startTime: '14:00',
  packageTemplateId: PACKAGE,
  phone: '081 234 5678',
  guestOrdersPaidBy: 'guests_pay',
  ...o,
});
const fields = (d: BookingDraft) => bookingDraftProblems(d, TODAY).map((p) => p.field);

describe('what stops Save', () => {
  it('a complete booking has no problem', () => {
    expect(bookingDraftProblems(complete(), TODAY)).toEqual([]);
  });

  it('a new booking asks for the time, the package and the phone', () => {
    const fresh = newBookingDraft(ID, TODAY);
    expect(fresh.guestOrdersPaidBy).toBeNull();
    expect(fields(fresh)).toEqual(['startTime', 'package', 'phone']);
  });

  it('requires one phone number, readable as a phone', () => {
    expect(fields(complete({ phone: '   ' }))).toEqual(['phone']);
    expect(fields(complete({ phone: '12' }))).toEqual(['phone']);
    expect(fields(complete({ phone: '+44 7700 900123' }))).toEqual([]);
    expect(fields(complete({ phone: '0812345678' }))).toEqual([]);
  });

  it('SCRUM-1218: never asks who pays for what guests order; every booking is stored as the host paying', () => {
    expect(bookingDraftProblems(complete({ guestOrdersPaidBy: null }), TODAY)).toEqual([]);
    expect(BOOKING_GUEST_ORDERS_PAID_BY).toBe('host_pays');
    expect(bookingBodyOf(complete({ guestOrdersPaidBy: null }), BRANCH).guestOrdersPaidBy).toBe('host_pays');
    // An answer an older customer screen still sends changes nothing that is stored.
    expect(bookingBodyOf(complete({ guestOrdersPaidBy: 'guests_pay' }), BRANCH).guestOrdersPaidBy).toBe('host_pays');
  });

  it('refuses a past date and a counts that are not whole numbers', () => {
    expect(fields(complete({ date: '2099-12-09' }))).toEqual(['date']);
    expect(fields(complete({ kidsText: '3.5', adultsText: 'many' }))).toEqual(['kids', 'adults']);
    expect(fields(complete({ kidsText: '', adultsText: '0' }))).toEqual([]);
  });
});

describe('the body Save sends', () => {
  it('sends what was given, the phone as typed, and leaves out what was not', () => {
    const body = bookingBodyOf(complete({ hostName: ' ZZ TEST Host ', kidsText: '12', note: '  ' }), BRANCH);
    expect(body).toEqual({
      id: ID,
      branchId: BRANCH,
      eventDate: '2099-12-20',
      startTime: '14:00',
      packageTemplateId: PACKAGE,
      contactPhone: '081 234 5678',
      guestOrdersPaidBy: 'host_pays',
      hostName: 'ZZ TEST Host',
      kids: 12,
    });
  });

  it('carries a manager approval under the same id', () => {
    const approval = '0193f9a0-0000-7000-8000-0000000000aa';
    expect(bookingBodyOf(complete(), BRANCH, approval)).toMatchObject({ id: ID, approvalRequestId: approval });
  });
});

describe('the summary', () => {
  const pkg: PartyBookingPackage = {
    templateId: PACKAGE,
    name: 'ZZ TEST Birthday Package',
    description: null,
    includedSummary: null,
    kidsIncluded: 10,
    adultsIncluded: 10,
    hours: 2,
    priceSatang: 1_690_000,
    extraChildSatang: null,
    extraAdultSatang: null,
  };

  it('is the package at the date price, nothing paid, the balance the total', () => {
    expect(bookingSummaryOf(pkg)).toEqual({
      lines: [{ label: 'ZZ TEST Birthday Package', amountSatang: 1_690_000 }],
      totalSatang: 1_690_000,
      paidSatang: 0,
      balanceSatang: 1_690_000,
    });
    expect(bookingSummaryOf(null).totalSatang).toBe(0);
  });
});

describe('parties at the same time', () => {
  const day = [
    { id: 'a', startTime: '13:00', endTime: '15:00', status: 'upcoming' },
    { id: 'b', startTime: '14:30', endTime: '', status: 'upcoming' },
    { id: 'c', startTime: '15:00', endTime: '17:00', status: 'upcoming' },
    { id: 'd', startTime: '14:00', endTime: '16:00', status: 'cancelled' },
    { id: 'e', startTime: '16:00', endTime: '18:00', status: 'upcoming' },
  ];

  it('runs a party with no end time for two hours', () => {
    expect(partySpanOf('14:30', '')).toEqual([870, 990]);
    expect(bookingEndTimeOf('14:00', null)).toBe('16:00');
    expect(bookingEndTimeOf('14:00', 3)).toBe('17:00');
  });

  it('counts the overlapping parties, never a cancelled one, and ends meeting is not overlapping', () => {
    const overlap = overlappingPartiesOf(day, '14:00', '16:00').map((p) => p.id);
    expect(overlap).toEqual(['a', 'b', 'c']);
    expect(needsManagerApproval(overlap.length)).toBe(true);
    const later = overlappingPartiesOf(day, '17:00', '19:00').map((p) => p.id);
    expect(later).toEqual(['e']);
    expect(needsManagerApproval(later.length)).toBe(false);
  });
});

describe('where the flow opens', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

  it('has the Birthday Sale door beside Redeem Booking, and New booking on the Events tab', () => {
    const identify = read('../src/components/till/StepIdentify.tsx');
    expect(identify.indexOf('Redeem Booking')).toBeLessThan(identify.indexOf('<BirthdaySaleDoor />'));
    expect(read('../src/components/parties/booking/BirthdaySaleDoor.tsx')).toContain('Birthday Sale');
    const events = read('../src/pages/Events.tsx');
    expect(events).toContain('New booking');
    // SCRUM-1200 (in the till) — New booking opens the booking inside the till, on the day chosen.
    expect(events).toContain('birthdaySale.open(');
    expect(read('../src/pages/Till.tsx')).toContain('<BirthdaySaleFlow sale={birthday} />');
  });

  it('asks no question of who pays for guests (SCRUM-1218) and asks a manager for a fourth party', () => {
    const flow = read('../src/components/parties/booking/BirthdaySaleFlow.tsx');
    expect(flow).not.toContain('PARTY_DEPOSIT_RULE_QUESTION');
    expect(flow).not.toContain('PARTY_DEPOSIT_RULES');
    expect(flow).toContain('askManagerApproval');
    expect(flow).toContain('Take deposit now');
    // The approval dialog opens over the flow; approved, the booking is saved again with the request's id.
    expect(flow).toContain('<ApprovalRequestDialog');
    expect(flow).toContain('requestType="party_fourth_at_time"');
    expect(flow).toContain('onApproved={approvalGiven}');
    expect(flow).toContain('void saveBooking(requestId)');
    // Refused, the manager's note is shown and staff go back to choose another time.
    expect(flow).toContain('onRefused={approvalRefused}');
    expect(flow).toContain('Choose another time.');
  });

  it('SCRUM-1200: Kids and Adults are counted with the ticket steppers, never typed; the note says what belongs there', () => {
    // SCRUM-1200 (in the till) — the booking inside the till keeps the steppers and the note's hint.
    const flow = read('../src/components/parties/booking/BirthdaySaleFlow.tsx');
    expect(flow).toContain("import { QuantityStepper } from '@/components/shared/QuantityStepper'");
    expect(flow).toContain('<QuantityStepper value={countShown(draft.kidsText)}');
    expect(flow).toContain('<QuantityStepper value={countShown(draft.adultsText)}');
    expect(flow).not.toContain('<Input id="booking-kids"');
    expect(flow).not.toContain('<Input id="booking-adults"');
    expect(flow).toContain('placeholder={BOOKING_NOTE_HINT}');
    // QR first in the Booked step, through the deposit window's own QR: recorded only once the gateway confirms, never on a press.
    const step = read('../src/components/parties/booking/BirthdayDepositStep.tsx');
    expect(step).toContain('partyDepositTenderOrder(getEnabledPaymentMethods())');
    expect(step).toContain('usePartyDepositQr(');
    // A stepper's count is always a whole number: Save is never stopped by the counts.
    for (const n of [0, 1, 7, 25]) {
      expect(fields(complete({ kidsText: n > 0 ? String(n) : '', adultsText: n > 0 ? String(n) : '' }))).toEqual([]);
    }
  });
});
