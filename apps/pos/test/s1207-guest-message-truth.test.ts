import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NOT_SWITCHED_ON, connectionCheckToast } from '@/lib/guestMessage';
import { waNotSent } from '@/lib/waConnection';
import type { CheckIn } from '@/types';

/**
 * SCRUM-1207 — the till says a guest message was sent only when the text
 * provider accepted it. With guest texts not switched on nothing leaves the
 * system, and every screen that used to say "Message resent" says so plainly.
 */

const src = (file: string) => readFileSync(fileURLToPath(new URL(`../src/${file}`, import.meta.url)), 'utf8');
const who = { parentName: 'ZZ TEST Parent', phone: '+66810000000' };

describe('the connection check toast', () => {
  it('says sent only when the provider accepted the text', () => {
    expect(connectionCheckToast({ delivery: 'sent' }, who)).toEqual({
      title: 'Message resent',
      description: 'Connection check sent to ZZ TEST Parent (+66810000000).',
    });
  });

  it('says plainly that nothing was sent when texts are not switched on, or the platform did not say', () => {
    for (const contact of [{ delivery: 'not_switched_on' as const }, {}, null, undefined]) {
      const toast = connectionCheckToast(contact, who);
      expect(toast.title).toBe('Message not sent');
      expect(toast.description).toBe(NOT_SWITCHED_ON);
      expect(toast.variant).toBe('destructive');
    }
    expect(NOT_SWITCHED_ON).toBe('Not sent: text messages are not switched on.');
  });

  it('Save & re-send keeps the platform warnings after its own words', () => {
    const toast = connectionCheckToast(
      { delivery: 'not_switched_on' },
      who,
      { sent: 'Number updated & re-sent', notSent: 'Number updated, message not sent' },
      ['The family’s confirmation was withdrawn.'],
    );
    expect(toast.title).toBe('Number updated, message not sent');
    expect(toast.description).toBe(`${NOT_SWITCHED_ON} The family’s confirmation was withdrawn.`);
  });
});

describe('the chip and the panel', () => {
  const base = { phone: '+66810000000' } as unknown as CheckIn;
  it('a pending check whose text never left is "not sent"; one the provider took is not', () => {
    expect(waNotSent({ ...base, waConnection: { status: 'pending', delivery: 'not_switched_on' } })).toBe(true);
    expect(waNotSent({ ...base, waConnection: { status: 'pending' } })).toBe(true);
    expect(waNotSent({ ...base, waConnection: { status: 'pending', delivery: 'sent' } })).toBe(false);
    expect(waNotSent({ ...base, waConnection: { status: 'confirmed', delivery: 'not_switched_on' } })).toBe(false);
  });

  it('no screen claims a resend that did not happen', () => {
    for (const file of ['pages/DropOff.tsx', 'components/mobile/dropoff/MobileDropOffBoard.tsx']) {
      const page = src(file);
      expect(page, file).not.toContain("title: 'Message resent'");
      expect(page, file).not.toContain('Confirmation resent to');
      expect(page, file).toContain('connectionCheckToast(');
    }
    const panel = src('components/dropoff/WaActionPanel.tsx');
    expect(panel).not.toContain('is mocked');
    expect(panel).toContain('NOT_SWITCHED_ON');
    expect(src('components/dropoff/WaChip.tsx')).toContain('Not sent: texts are off');
  });

  it('the confirmation window offers SMS beside WhatsApp and says sent only when the provider took it', () => {
    const win = src('components/parties/booking/BookingConfirmationWindow.tsx');
    expect(win).toContain('booking-confirmation-channel-sms');
    expect(win).toContain('booking-confirmation-channel-whatsapp');
    expect(win).toContain('answer.record.accepted');
    expect(win).toContain('Not sent: the text message provider refused it');
  });
});
