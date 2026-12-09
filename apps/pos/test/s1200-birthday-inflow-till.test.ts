import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DisplayBirthdayCartSchema, readDisplayBirthdayCart, type EventCalendarItem, type PartyBookingPackage } from '@oto/shared';
import { calendarGridOf, calendarLineOf, itemsByDate, weekdayIndexOf } from '@/components/parties/calendar/partyCalendarDays';
import { birthdayDisplayCartOf, birthdayDisplayStepOf } from '@/components/parties/booking/birthdayDisplayCart';
import {
  applyDisplayEntries,
  birthdaySale,
  birthdaySaleHasEntries,
  newBirthdaySale,
  type BirthdaySaleState,
} from '@/components/parties/booking/birthdaySaleStore';

/**
 * SCRUM-1200 — the birthday booking inside the till: the 30-day calendar's
 * days and lines, the booking kept across a lock, the cart the customer
 * display is given, and the last entry winning between the two screens.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const ACCOUNT = '0193f9a0-0000-7000-8000-0000000000aa';
const PACKAGE: PartyBookingPackage = {
  templateId: 'gold',
  name: 'ZZ TEST Gold party',
  description: null,
  priceSatang: 1_200_000,
  kidsIncluded: 10,
  adultsIncluded: 10,
  hours: 3,
  includedSummary: null,
} as unknown as PartyBookingPackage;

const item = (o: Partial<EventCalendarItem>): EventCalendarItem => ({
  id: 'p1',
  date: '2099-12-15',
  type: 'party',
  appEventType: 'birthday',
  status: 'upcoming',
  title: 'ZZ TEST party',
  startTime: '11:00',
  endTime: '13:00',
  packageName: 'ZZ TEST Gold party',
  kids: 12,
  adults: 10,
  label: 'pending_deposit',
  bookingNumber: 'B-1001',
  ...o,
});

describe('the 30-day calendar', () => {
  it('shows 30 days in week rows from Monday, at most 42 days in all', () => {
    const grid = calendarGridOf('2099-12-10'); // a Thursday
    expect(weekdayIndexOf('2099-12-10')).toBe(3);
    expect(grid.first).toBe('2099-12-10');
    expect(grid.last).toBe('2100-01-08');
    expect(weekdayIndexOf(grid.from)).toBe(0);
    expect(weekdayIndexOf(grid.to)).toBe(6);
    expect(grid.weeks.every((w) => w.length === 7)).toBe(true);
    expect(grid.weeks.flat().length).toBeLessThanOrEqual(42);
    expect(grid.weeks.flat()).toContain('2099-12-31');
  });

  it("groups a day's parties and never shows a cancelled one", () => {
    const rows = [item({ id: 'a' }), item({ id: 'b', status: 'cancelled' }), item({ id: 'c', date: '2099-12-16' })];
    const byDate = itemsByDate(rows);
    expect(byDate.get('2099-12-15')?.map((r) => r.id)).toEqual(['a']);
    expect(byDate.get('2099-12-16')?.map((r) => r.id)).toEqual(['c']);
  });

  it('gives each party one short line: start time, package, kids and adults, the label', () => {
    expect(calendarLineOf(item({}))).toBe('11:00 · ZZ TEST Gold party · 12k 10a · Pending deposit');
    expect(calendarLineOf(item({ label: 'confirmed', kids: null, adults: null, packageName: null }))).toBe('11:00 · ZZ TEST party · Confirmed');
  });
});

describe('the booking kept outside the screen', () => {
  it('survives the screen going away, and a new one opens only when nothing was entered', () => {
    birthdaySale.close();
    birthdaySale.open('2099-12-15', ACCOUNT);
    const first = birthdaySale.get()!;
    expect(first.draft.date).toBe('2099-12-15');
    expect(birthdaySaleHasEntries(first)).toBe(false);
    // Nothing entered: opening on another day starts there.
    birthdaySale.open('2099-12-20', ACCOUNT);
    expect(birthdaySale.get()!.draft.date).toBe('2099-12-20');
    // Something entered: the same booking comes back, whatever day is asked.
    birthdaySale.update((s) => ({ ...s, draft: { ...s.draft, hostName: 'ZZ TEST Host' } }));
    const id = birthdaySale.get()!.draft.id;
    birthdaySale.open('2099-12-25', ACCOUNT);
    expect(birthdaySale.get()!.draft.id).toBe(id);
    expect(birthdaySaleHasEntries(birthdaySale.get()!)).toBe(true);
    // Another account signing in never sees it.
    birthdaySale.forAccount('0193f9a0-0000-7000-8000-0000000000bb');
    expect(birthdaySale.get()).toBeNull();
  });

  it('ends when the staff session on this browser signs out', async () => {
    const { takeTicketDisplayLeaseForSignOut } = await import('@/lib/displaySession');
    birthdaySale.open('2099-12-15', ACCOUNT);
    birthdaySale.update((s) => ({ ...s, draft: { ...s.draft, phone: '0812345678' } }));
    await takeTicketDisplayLeaseForSignOut();
    expect(birthdaySale.get()).toBeNull();
  });
});

describe('the last entry wins between the display and the till', () => {
  const base = (): BirthdaySaleState => newBirthdaySale(ACCOUNT, '2099-12-15');

  it("takes the customer's value for a field that changed on the display", () => {
    const s = applyDisplayEntries(base(), { hostName: 'ZZ TEST Host', guestOrdersPaidBy: 'host_pays' });
    expect(s.draft.hostName).toBe('ZZ TEST Host');
    expect(s.draft.guestOrdersPaidBy).toBe('host_pays');
  });

  it('never overwrites what staff typed since with a value the display keeps sending unchanged', () => {
    let s = applyDisplayEntries(base(), { phone: '0812' });
    s = { ...s, draft: { ...s.draft, phone: '0812345678' } }; // staff finish it
    const again = applyDisplayEntries(s, { phone: '0812' });
    expect(again).toBe(s);
    expect(again.draft.phone).toBe('0812345678');
    // A new value from the display wins again.
    expect(applyDisplayEntries(s, { phone: '08123' }).draft.phone).toBe('08123');
  });
});

describe('what the customer display is given', () => {
  const booked = (o: Partial<BirthdaySaleState> = {}): BirthdaySaleState => {
    const s = newBirthdaySale(ACCOUNT, '2099-12-15');
    return {
      ...s,
      draft: { ...s.draft, startTime: '11:00', packageTemplateId: 'gold', hostName: 'ZZ TEST Host', note: 'ZZ TEST staff only', kidsText: '12', adultsText: 'x' },
      ...o,
    };
  };

  it('is the booking only, never the staff note, and passes the display own check at each step', () => {
    for (const step of ['when', 'package', 'host', 'summary'] as const) {
      const pub = birthdayDisplayCartOf(booked({ step }), PACKAGE, 'weekend')!;
      expect(pub).not.toBeNull();
      expect(DisplayBirthdayCartSchema.safeParse(pub.cart).success).toBe(true);
      expect(readDisplayBirthdayCart(pub.cart, pub.stage)).not.toBeNull();
      expect(JSON.stringify(pub.cart)).not.toContain('staff only');
    }
    const host = birthdayDisplayCartOf(booked({ step: 'host' }), PACKAGE, 'weekend')!;
    expect(host.stage).toBe('input');
    expect(host.cart).toMatchObject({ startTime: '11:00', endTime: '14:00', kids: 12, adults: null, rateMode: 'weekend' });
  });

  it('shows the deposit while staff take it, then the booking number', () => {
    const saved = { eventId: 'e1', bookingNumber: 'B-1001' };
    expect(birthdayDisplayStepOf({ step: 'booked', depositOpen: true })).toBe('deposit');
    const deposit = birthdayDisplayCartOf(booked({ step: 'booked', saved, depositOpen: true }), PACKAGE, 'weekday')!;
    expect(deposit.stage).toBe('payment');
    expect(deposit.cart.deposit?.status).toBe('choosing');
    const after = booked({ step: 'booked', saved, depositOpen: false });
    const done = birthdayDisplayCartOf({ ...after, deposit: { ...after.deposit, recordedBaht: 3000 } }, PACKAGE, 'weekday')!;
    expect(done.stage).toBe('thankyou');
    expect(done.cart.booked).toEqual({ bookingNumber: 'B-1001', label: 'confirmed' });
    expect(done.cart.summary).toMatchObject({ totalSatang: 1_200_000, paidSatang: 300_000, balanceSatang: 900_000 });
  });

  it('carries the deposit QR only on the deposit step while it waits, and drops it afterwards', () => {
    const saved = { eventId: 'e1', bookingNumber: 'B-1001' };
    const qr = { saleId: null, amountSatang: 200_000, qrPayload: 'ZZTESTQR', qrImageUrl: null, expiresAt: null, status: 'pending' as const, offline: false, online: true };
    const frozen = { amount: 2000, method: 'promptpay' as const, deposit: 0, reference: '' };
    const base = booked({ step: 'booked', saved, depositOpen: true });
    // Waiting: the payment rides with the deposit step, and the cart says collecting.
    const waiting = birthdayDisplayCartOf({ ...base, deposit: { ...base.deposit, stage: 'collect', frozen, qrPayment: qr } }, PACKAGE, 'weekday')!;
    expect(waiting.stage).toBe('payment');
    expect(waiting.payment).toMatchObject({ amountSatang: 200_000, qrPayload: 'ZZTESTQR', status: 'pending' });
    expect(waiting.cart.deposit).toMatchObject({ amountSatang: 200_000, methodKind: 'qr', status: 'collecting' });
    // Cancelled or expired (no QR on screen): no payment, back to the deposit choice.
    const idle = birthdayDisplayCartOf({ ...base, deposit: { ...base.deposit, stage: 'collect', frozen, qrPayment: null } }, PACKAGE, 'weekday')!;
    expect(idle.payment).toBeNull();
    expect(idle.cart.deposit?.status).toBe('choosing');
    // Paid: no payment; once recorded the cart says received.
    expect(birthdayDisplayCartOf({ ...base, deposit: { ...base.deposit, stage: 'collect', frozen, qrPayment: { ...qr, status: 'paid' } } }, PACKAGE, 'weekday')!.payment).toBeNull();
    const received = birthdayDisplayCartOf({ ...base, deposit: { ...base.deposit, stage: 'done', frozen: null, qrPayment: null, lastBaht: 2000, recordedBaht: 2000 } }, PACKAGE, 'weekday')!;
    expect(received.payment).toBeNull();
    expect(received.cart.deposit?.status).toBe('received');
    // Never on another step, and never for a cash deposit.
    expect(birthdayDisplayCartOf({ ...base, depositOpen: false, deposit: { ...base.deposit, stage: 'collect', frozen, qrPayment: qr } }, PACKAGE, 'weekday')!.payment).toBeNull();
    const cash = { ...frozen, method: 'cash' as const };
    expect(birthdayDisplayCartOf({ ...base, deposit: { ...base.deposit, stage: 'collect', frozen: cash, qrPayment: qr } }, PACKAGE, 'weekday')!.payment).toBeNull();
  });
});

describe('the flow inside the till', () => {
  it('is drawn in the till, not in a window, and asks before discarding', () => {
    const flow = read('../src/components/parties/booking/BirthdaySaleFlow.tsx');
    expect(flow).not.toContain('<Dialog ');
    expect(flow).toContain('Discard this booking?');
    expect(flow).toContain('<PartyCalendar');
    expect(flow).toContain('<BirthdayDepositStep');
    expect(flow).toContain('<BookingConfirmationCard');
    // The deposit's own methods and call, as the deposit window takes it.
    const deposit = read('../src/components/parties/booking/BirthdayDepositStep.tsx');
    // QR first, as in the deposit window, and the window's own QR: recorded only once the gateway confirms.
    expect(deposit).toContain('partyDepositTenderOrder(getEnabledPaymentMethods())');
    expect(deposit).toContain('usePartyDepositQr(');
    expect(deposit).not.toContain("m.kind !== 'qr'");
    expect(deposit).toContain('takePartyDepositOnPlatform');
    // The window takes its QR through the same piece: shared, not copied.
    const window = read('../src/components/parties/PartyDepositModal.tsx');
    expect(window).toContain('usePartyDepositQr(');
    expect(window).not.toContain('usePartyTender(');
    // The hand-over is held above the till's lock.
    const till = read('../src/pages/Till.tsx');
    expect(till.indexOf('useBirthdayDisplay(linkedDisplay.handover, birthday);')).toBeLessThan(till.indexOf('if (locked) return null;'));
  });
});
