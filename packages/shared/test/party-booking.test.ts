import { describe, expect, it } from 'vitest';
import {
  PARTY_BOOKING_LABEL_WORDS,
  PARTY_DEPOSIT_RULE_WORDS,
  PartyBookingBodySchema,
  ROLE_BUNDLES,
  partyBookingLabelOf,
} from '../src';

/** SCRUM-1200 — the derived "Pending deposit" / "Confirmed" label (CONTRACT §6) and the booking's shape. */
describe('partyBookingLabelOf', () => {
  const birthday = (appStatus: string, depositSatang: number | null) =>
    partyBookingLabelOf({ appEventType: 'birthday', appStatus, depositSatang });

  it('reads Pending deposit for an upcoming birthday with nothing paid', () => {
    expect(birthday('upcoming', 0)).toBe('pending_deposit');
    expect(birthday('upcoming', null)).toBe('pending_deposit');
    expect(PARTY_BOOKING_LABEL_WORDS.pending_deposit).toBe('Pending deposit');
  });

  it('reads Confirmed once any deposit is paid', () => {
    expect(birthday('upcoming', 1)).toBe('confirmed');
    expect(birthday('upcoming', 500_000)).toBe('confirmed');
    expect(PARTY_BOOKING_LABEL_WORDS.confirmed).toBe('Confirmed');
  });

  it('labels any other stored status the app uses, such as the inbox tentative one', () => {
    expect(birthday('tentative', 0)).toBe('pending_deposit');
    expect(birthday('tentative', 100)).toBe('confirmed');
    expect(birthday('some_custom_status', 0)).toBe('pending_deposit');
  });

  it('gives no label to a cancelled, completed or in-progress party', () => {
    for (const status of ['cancelled', 'completed', 'in_progress', ' Cancelled ']) {
      expect(birthday(status, 0)).toBeNull();
      expect(birthday(status, 100_000)).toBeNull();
    }
  });

  it('gives no label to anything that is not a birthday', () => {
    for (const appEventType of ['private_event', 'school_group', 'camp', 'workshop', '', null]) {
      expect(partyBookingLabelOf({ appEventType, appStatus: 'upcoming', depositSatang: 0 })).toBeNull();
    }
  });
});

describe('PartyBookingBodySchema', () => {
  const ok = {
    id: '0193f9a0-0000-7000-8000-000000000001',
    branchId: '0193f9a0-0000-7000-8000-000000000002',
    eventDate: '2099-12-20',
    startTime: '14:00',
    packageTemplateId: '0193f9a0-0000-7000-8000-000000000003',
    contactPhone: '081 234 5678',
    guestOrdersPaidBy: 'host_pays',
  };

  it('takes the required fields alone', () => {
    expect(PartyBookingBodySchema.safeParse(ok).success).toBe(true);
  });

  it('requires the host answer, one of the two, with no third', () => {
    const { guestOrdersPaidBy: _omit, ...missing } = ok;
    expect(PartyBookingBodySchema.safeParse(missing).success).toBe(false);
    expect(PartyBookingBodySchema.safeParse({ ...ok, guestOrdersPaidBy: 'no' }).success).toBe(false);
    expect(Object.keys(PARTY_DEPOSIT_RULE_WORDS)).toEqual(['guests_pay', 'host_pays']);
  });

  it('requires a phone and a real start time, and takes nothing it does not know', () => {
    expect(PartyBookingBodySchema.safeParse({ ...ok, contactPhone: '' }).success).toBe(false);
    expect(PartyBookingBodySchema.safeParse({ ...ok, startTime: '25:00' }).success).toBe(false);
    expect(PartyBookingBodySchema.safeParse({ ...ok, depositSatang: 100 }).success).toBe(false);
    expect(PartyBookingBodySchema.safeParse({ ...ok, kids: -1 }).success).toBe(false);
  });
});

describe('who may book', () => {
  it('gives pos:party:book and pos:approval:request to reception and branch managers', () => {
    for (const role of ['reception', 'branch_manager'] as const) {
      expect(ROLE_BUNDLES[role]).toContain('pos:party:book');
      expect(ROLE_BUNDLES[role]).toContain('pos:approval:request');
    }
  });
});
