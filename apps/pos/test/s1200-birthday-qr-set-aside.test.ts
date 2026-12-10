import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { birthdaySale } from '@/components/parties/booking/birthdaySaleStore';

/**
 * SCRUM-1200 — A WAITING QR DEPOSIT NEVER HOLDS THE WHOLE TILL.
 *
 * A QR deposit was open on the Booked step when the counter lost its
 * connection: Cancel QR needs the connection, Back and Done were disabled,
 * Cancel booking is not on the Booked step, and the till draws the booking in
 * place of its ticket steps, so no admission could be sold until the
 * connection came back. Now "Leave the QR for now" sets the booking aside:
 * the till sells tickets, the QR's ids stay with the booking, and Birthday
 * Sale brings it back to the same QR, so its money is recorded once.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const ACCOUNT = '0193f9a0-0000-7000-8000-0000000000aa';
const qrIds = { id: '0193f9a0-0000-7000-8000-0000000000q1', actionId: '0193f9a0-0000-7000-8000-0000000000q2' };

describe('a birthday booking whose QR deposit waits', () => {
  it('is set aside whole, and Birthday Sale brings back the same QR', () => {
    birthdaySale.close();
    birthdaySale.open('2099-12-15', ACCOUNT);
    birthdaySale.update((s) => ({
      ...s,
      step: 'booked',
      saved: { eventId: '0193f9a0-0000-7000-8000-0000000000e1', bookingNumber: 'B-ZZ1' },
      depositOpen: true,
      deposit: { ...s.deposit, stage: 'collect', method: 'qr', qrIds },
    }));
    birthdaySale.setAside();
    const aside = birthdaySale.get()!;
    expect(aside.setAside).toBe(true);
    expect(aside.deposit.qrIds).toEqual(qrIds);
    expect(aside.deposit.stage).toBe('collect');
    // The door opens the same booking, on the same QR.
    birthdaySale.open('2099-12-20', ACCOUNT);
    const back = birthdaySale.get()!;
    expect(back.setAside).toBe(false);
    expect(back.step).toBe('booked');
    expect(back.deposit.qrIds).toEqual(qrIds);
    birthdaySale.close();
  });

  it('the till sells tickets while it is set aside, and the Booked step offers the way out', () => {
    const till = read('../src/pages/Till.tsx');
    expect(till).toContain('const birthday = birthdayKept && !birthdayKept.setAside ? birthdayKept : null;');
    expect(till).toContain('<BirthdaySaleFlow sale={birthday} />');
    // The booking is still an open sale: the app does not reload under its QR.
    expect(till).toContain('const birthdayOpen = birthdayKept !== null;');
    const flow = read('../src/components/parties/booking/BirthdaySaleFlow.tsx');
    // SCRUM-1236 — the button stands in the booking pane, shown on the same condition.
    expect(flow).toContain("const leaveQrShown = sale.deposit.stage === 'collect' && !!sale.deposit.qrIds;");
    expect(flow).toContain('{leaveQrShown && (');
    expect(flow).toContain('onClick={() => birthdaySale.setAside()} data-testid="birthday-leave-qr"');
    expect(flow).toContain('Leave the QR for now');
  });
});
