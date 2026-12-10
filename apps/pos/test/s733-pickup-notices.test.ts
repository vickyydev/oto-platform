import { readFileSync } from 'node:fs';
import path from 'node:path';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import {
  PICKUP_PHONE_SOURCE_LABEL,
  messageKindLabel,
  pickupNoticeLine,
  posMessagesApi,
  type PickupNoticeStatus,
} from '@/api/posMessages';
import { FamilyCheckInCard } from '@/components/dropoff/FamilyCheckInCard';
import { offersPickupNotice } from '@/components/dropoff/PickupNoticeLine';
import { MobileChildDetail } from '@/components/mobile/dropoff/MobileChildDetail';
import type { CheckIn } from '@/types';

/**
 * SCRUM-733 — "SEND PICKUP NOTICE" ON THE CHECK-IN BOARD: on a child in
 * Drop-Off or Nanny care now, the prototype's two texts, sent only from the
 * Messages tab's check-and-send window; the card then says it was sent (or
 * not, with the reason); the Messages list names the notice and the child's
 * first name.
 */
// The cards are compiled with the classic JSX runtime, as the unit runner has no React plugin.
Object.assign(globalThis, { React });

const src = (rel: string) => readFileSync(path.resolve(import.meta.dirname, '..', 'src', rel), 'utf8');
const markup = (el: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

afterEach(() => vi.restoreAllMocks());

const clock = () => '14:05';
const status = (over: Partial<PickupNoticeStatus>): PickupNoticeStatus => ({
  checkinId: 'c-733',
  notice: 'please_collect',
  createdAt: '2026-12-10T07:05:00.000Z',
  state: 'sent',
  reason: null,
  ...over,
});

describe('SCRUM-733 — what the card and the list say', () => {
  it('the card says the notice was sent, delivered or not sent with the reason; never "sent" for a refusal', () => {
    expect(pickupNoticeLine(status({}), clock)).toBe('Pickup notice sent 14:05 · Please collect');
    expect(pickupNoticeLine(status({ state: 'delivered', notice: 'time_almost_up' }), clock)).toBe('Pickup notice delivered 14:05 · Time almost up');
    expect(pickupNoticeLine(status({ state: 'not_sent', reason: 'The sender name is not registered for Thailand yet.' }), clock)).toBe(
      'Pickup notice not sent 14:05 · Please collect: The sender name is not registered for Thailand yet.',
    );
    expect(pickupNoticeLine(status({ state: 'no_report' }), clock)).toBe('Pickup notice sent 14:05 · Please collect · no delivery report');
  });

  it('the list names a pickup notice and the first name; every other message keeps its kind', () => {
    expect(messageKindLabel({ kind: 'till', pickupNotice: { notice: 'please_collect', childName: 'Mia' } })).toBe('Pickup notice: Please collect · Mia');
    expect(messageKindLabel({ kind: 'till', pickupNotice: { notice: 'time_almost_up', childName: null } })).toBe('Pickup notice: Time almost up');
    expect(messageKindLabel({ kind: 'till', pickupNotice: null })).toBe('Message');
    expect(messageKindLabel({ kind: 'dropoff', pickupNotice: null })).toBe('Drop-Off');
    const page = src('pages/Messages.tsx');
    expect(page).toContain('{messageKindLabel(guest.last)} · {guest.last.body');
    expect(page).toContain('{messageKindLabel(m)}</p>');
  });

  it('the window says which number it is', () => {
    expect(PICKUP_PHONE_SOURCE_LABEL).toEqual({
      confirmed_on_form: 'The number confirmed on the Drop-Off form',
      registered_member: "No number confirmed on the form: the guardian's registered number",
    });
  });
});

describe('SCRUM-733 — the calls', () => {
  it('reads the board notices and one stay, and sends the number and the words shown with an idempotency key', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ notices: [] });
    await posMessagesApi.pickupNotices();
    await posMessagesApi.pickupNotice('0192f000-0000-7000-8000-0000000007c1');
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      '/pos-messages/pickup-notices',
      '/pos-messages/pickup-notices/0192f000-0000-7000-8000-0000000007c1',
    ]);
    const post = vi.spyOn(api, 'post').mockResolvedValue({ message: {} });
    const words = 'Hi ZZ TEST Guardian, Mia is ready for pickup at reception.';
    await posMessagesApi.sendPickupNotice(
      { checkinId: 'c-733', notice: 'please_collect', expectedPhone: '+66800000741', expectedBody: words },
      'key-733',
    );
    expect(post).toHaveBeenCalledWith(
      '/pos-messages/pickup-notices',
      { checkinId: 'c-733', notice: 'please_collect', expectedPhone: '+66800000741', expectedBody: words },
      { idempotencyKey: 'key-733' },
    );
  });
});

const base = {
  registrationId: 'zz-test-733',
  parentName: 'ZZ TEST Guardian',
  contactMethod: 'whatsapp' as const,
  phone: '+66800000741',
  mayOrderFood: false,
  confirmationsAccepted: true,
  registeredAt: '2026-12-10T02:00:00.000Z',
  waConnection: { status: 'confirmed' as const },
};
const kid = (over: Partial<CheckIn>): CheckIn => ({
  ...base,
  id: 'c-733',
  childName: 'Mia ZZTEST',
  childAge: 5,
  serviceType: 'drop_off',
  status: 'in_park',
  checkedInAt: '2026-12-10T06:00:00.000Z',
  ...over,
});
const noop = () => undefined;
const handlers = {
  onMessage: noop, onAssignNanny: noop, onCheckIn: noop, onCheckOut: noop, onCheckInBooked: noop,
  onRedeemBooking: noop, onEdit: noop, onResend: noop, onSimulateConfirm: noop, onMarkFailed: noop,
  onSaveAndResend: noop, onManagePickups: noop,
};

describe('SCRUM-733 — the Check-in board', () => {
  it('offers a notice only for a child in Drop-Off or Nanny care now', () => {
    expect(offersPickupNotice(kid({}))).toBe(true);
    expect(offersPickupNotice(kid({ serviceType: 'nanny' }))).toBe(true);
    expect(offersPickupNotice(kid({ status: 'out', checkedOutAt: '2026-12-10T08:00:00.000Z' }))).toBe(false);
    expect(offersPickupNotice(kid({ status: 'registered', checkedInAt: undefined }))).toBe(false);
    expect(offersPickupNotice(kid({ serviceType: 'none' }))).toBe(false);
  });

  it("a child's card offers the action and says what was sent; a released child has neither; no permission, no button", () => {
    const sent = new Map([['c-733', status({})]]);
    const inCare = markup(createElement(FamilyCheckInCard, { family: [kid({})], ...handlers, pickupNotices: sent, onPickupNotice: noop }));
    expect(inCare).toContain('Send pickup notice');
    expect(inCare).toContain('Pickup notice sent');
    const gone = markup(
      createElement(FamilyCheckInCard, {
        family: [kid({ status: 'out', checkedOutAt: '2026-12-10T08:00:00.000Z' })],
        ...handlers,
        pickupNotices: sent,
        onPickupNotice: noop,
      }),
    );
    expect(gone).not.toContain('Send pickup notice');
    expect(gone).not.toContain('Pickup notice sent');
    const readOnly = markup(createElement(FamilyCheckInCard, { family: [kid({})], ...handlers, pickupNotices: sent }));
    expect(readOnly).not.toContain('Send pickup notice');
    expect(readOnly).toContain('Pickup notice sent');
    // A card without notices is the card it was.
    expect(markup(createElement(FamilyCheckInCard, { family: [kid({})], ...handlers }))).not.toContain('Pickup notice');
  });

  it('the phone board offers the same action in its child section, and the same line', () => {
    const sent = new Map([['c-733', status({ state: 'not_sent', reason: 'This number cannot receive text messages.' })]]);
    const phone = markup(
      createElement(MobileChildDetail, { family: [kid({})], onBack: noop, onMarkArrived: noop, ...handlers, pickupNotices: sent, onPickupNotice: noop }),
    );
    expect(phone).toContain('Send pickup notice');
    expect(phone).toContain('Pickup notice not sent');
    expect(phone).toContain('This number cannot receive text messages.');
    const gone = markup(
      createElement(MobileChildDetail, {
        family: [kid({ status: 'out', checkedOutAt: '2026-12-10T08:00:00.000Z' })],
        onBack: noop,
        onMarkArrived: noop,
        ...handlers,
        pickupNotices: sent,
        onPickupNotice: noop,
      }),
    );
    expect(gone).not.toContain('Send pickup notice');
    const phoneBoard = src('components/mobile/dropoff/MobileDropOffBoard.tsx');
    expect(phoneBoard).toContain('onPickupNotice={maySendPickup ? setPickupFor : undefined}');
    expect(phoneBoard).toContain('<PickupNoticeDialog checkIn={pickupFor}');
  });

  it('sends only from the check-and-send window: never on one press, by itself or on a timer', () => {
    const dialog = src('components/dropoff/PickupNoticeDialog.tsx');
    expect(dialog.match(/posMessagesApi\.sendPickupNotice\(/g)).toHaveLength(1);
    const window = dialog.slice(dialog.indexOf('<CheckAndSend'));
    expect(window).toContain('sendWith={(key) =>');
    expect(window).toContain('posMessagesApi.sendPickupNotice(');
    expect(dialog).not.toMatch(/setTimeout|setInterval/);
    // The window shows who, the number and which it is.
    expect(window).toContain('numberNote={');
    const card = src('components/dropoff/FamilyCheckInCard.tsx');
    expect(card).toContain('onClick={() => onPickupNotice(child)}');
    expect(card).not.toContain('posMessagesApi');
    const board = src('pages/DropOff.tsx');
    expect(board).toContain("const maySendPickup = can('pos:member:update');");
    expect(board).toContain('onPickupNotice={maySendPickup ? setPickupFor : undefined}');
    // The Messages tab's own window, its send unchanged when no pickup send is handed in.
    const page = src('pages/Messages.tsx');
    expect(page).toContain('export function CheckAndSend(');
    expect(page).toContain(': await posMessagesApi.send(recipient.memberId, text, recipient.phone, key.current)');
  });
});
