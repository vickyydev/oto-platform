// @vitest-environment jsdom
//
// SCRUM-1200 — the birthday booking inside the till, in a DOM: the calendar,
// the steps, Save, the Booked step with the deposit inside it, and the
// question before a booking with something entered is discarded. Every name
// and figure here is invented test data.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventCalendarItem, PartyBookingPackagesAnswer } from '@oto/shared';

const TODAY = '2099-12-10';
const BRANCH = '0193f9a0-0000-7000-8000-000000000002';

const party = (o: Partial<EventCalendarItem>): EventCalendarItem => ({
  id: 'p1', date: '2099-12-12', type: 'party', appEventType: 'birthday', status: 'upcoming', title: 'ZZ TEST party',
  startTime: '11:00', endTime: '13:00', packageName: 'ZZ TEST Gold', kids: 12, adults: 10, label: 'pending_deposit',
  bookingNumber: 'B-9001', ...o,
});

const book = vi.fn(async () => ({ eventId: '0193f9a0-0000-7000-8000-0000000000e1', bookingNumber: 'B-9002' }));
const packagesAnswer: PartyBookingPackagesAnswer = {
  branchId: BRANCH,
  date: '2099-12-12',
  rateMode: 'weekend',
  packages: [{ templateId: 'gold', name: 'ZZ TEST Gold', description: null, priceSatang: 1_200_000, kidsIncluded: 10, adultsIncluded: 10, hours: 3, includedSummary: null }],
} as unknown as PartyBookingPackagesAnswer;

vi.mock('@/branch/BranchContext', () => ({ useBranch: () => ({ branch: { id: 'hkt-central', timezone: 'Asia/Bangkok' } }) }));
vi.mock('@/auth/OperatorContext', () => ({ useOperator: () => ({ can: () => true }) }));
vi.mock('@/api/catalogBridge', () => ({ apiBranchIdForSlug: () => BRANCH }));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: 'station-1' } }) }));
vi.mock('@/api/events', () => ({
  eventsToday: () => TODAY,
  useEventCalendar: () => ({
    days: [{ date: '2099-12-12', rateMode: 'weekend' }],
    events: [
      party({}),
      party({ id: 'p2', startTime: '11:30', endTime: '13:30', label: 'confirmed', bookingNumber: 'B-9003' }),
      party({ id: 'p3', startTime: '12:00', endTime: '14:00' }),
      party({ id: 'gone', status: 'cancelled', startTime: '15:00', bookingNumber: 'B-9004' }),
    ],
    loaded: true,
    error: null,
  }),
}));
vi.mock('@/components/parties/booking/bookingApi', () => ({
  partyBookingApi: { packages: vi.fn(async () => packagesAnswer), book },
}));
vi.mock('@/components/parties/booking/BookingConfirmationCard', () => ({
  BookingConfirmationCard: () => React.createElement('button', { 'data-testid': 'booking-confirmation' }, 'Send confirmation'),
}));

const { BirthdaySaleFlow } = await import('@/components/parties/booking/BirthdaySaleFlow');
const { birthdaySale } = await import('@/components/parties/booking/birthdaySaleStore');

// The screens are compiled with the classic JSX runtime, as the unit runner has no React plugin.
Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  birthdaySale.close();
  birthdaySale.open(TODAY, 'account-1');
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  birthdaySale.close();
});

// As the till draws it: the flow while a booking is being made, nothing once it ended.
const draw = () => {
  const sale = birthdaySale.get();
  act(() => root.render(sale ? React.createElement(BirthdaySaleFlow, { sale }) : null));
};
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = async (el: Element | null) => {
  expect(el).not.toBeNull();
  await act(async () => (el as HTMLElement).click());
  draw();
};
const type = async (id: string, value: string) => {
  const input = document.getElementById(id) as HTMLInputElement;
  expect(input).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  draw();
};
const buttonNamed = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) ?? null;

describe('the booking inside the till', () => {
  it("shows the calendar, a day's parties in full, and marks a time where three already overlap", async () => {
    draw();
    expect(byTestId('birthday-sale-flow')).not.toBeNull();
    expect(byTestId('birthday-order-panel')).not.toBeNull();
    // A day's cell: the count and a short line; a cancelled party is never shown.
    const cell = byTestId('calendar-day-2099-12-12')!;
    // SCRUM-1236 — a day draws a dot per party; its count and lines are its name, read out.
    expect(cell.getAttribute('aria-label')).toContain('3 parties');
    expect(cell.getAttribute('aria-label')).toContain('11:00 · ZZ TEST Gold · 12k 10a · Pending deposit');
    expect(cell.getAttribute('aria-label')).not.toContain('15:00');
    // A past day cannot be chosen.
    expect((byTestId('calendar-day-2099-12-08') as HTMLButtonElement).disabled).toBe(true);
    await press(cell);
    const day = byTestId('birthday-day-panel')!;
    expect(day.querySelectorAll('[data-testid="birthday-day-party"]').length).toBe(3);
    expect(day.textContent).toContain('B-9003');
    // SCRUM-1236 — the day's price is said in the booking pane's Date row and the start time's card.
    expect(byTestId('birthday-panel-date')!.textContent).toContain('Weekend price');
    // 12:00 overlaps all three: a fourth needs a manager.
    expect(byTestId('birthday-time-12:00')!.getAttribute('title')).toContain('A manager must approve a fourth');
    expect(byTestId('birthday-time-16:00')!.getAttribute('title')).toBeNull();
  });

  it('goes through the steps to Save, then takes the deposit inside the Booked step', async () => {
    draw();
    await press(byTestId('calendar-day-2099-12-12'));
    await press(byTestId('birthday-time-16:00'));
    await press(byTestId('birthday-next'));
    await settle();
    draw();
    expect(host.textContent).toContain('ZZ TEST Gold');
    await press([...document.querySelectorAll('button')].find((b) => b.textContent?.includes('ZZ TEST Gold')) ?? null);
    expect(byTestId('birthday-order-panel')!.textContent).toContain('฿12000');
    await press(byTestId('birthday-next'));
    // Host and guests: steppers and the phone (SCRUM-1218: who pays for guests is not asked).
    await type('booking-host', 'ZZ TEST Host');
    await press(host.querySelector('[aria-label="Add one kid"]'));
    expect(document.getElementById('booking-kids')!.textContent).toBe('1');
    expect(buttonNamed('Each guest pays their own order')).toBeNull();
    await press(byTestId('birthday-next'));
    expect(host.textContent).toContain("Type the host's phone number");
    await type('booking-phone', '081 234 5678');
    await press(byTestId('birthday-next'));
    expect(host.textContent).toContain('Balance');
    await press(byTestId('birthday-save'));
    await settle();
    draw();
    expect(book).toHaveBeenCalledTimes(1);
    expect((book.mock.calls[0] as unknown[])[0]).toMatchObject({ guestOrdersPaidBy: 'host_pays' });
    expect(byTestId('booking-number')!.textContent).toBe('B-9002');
    expect(byTestId('booking-label')!.textContent).toBe('Pending deposit');
    expect(byTestId('booking-confirmation')).not.toBeNull();
    await press(byTestId('birthday-take-deposit'));
    expect(byTestId('birthday-deposit-step')).not.toBeNull();
    // A deposit typed and its way to pay chosen: "Take ฿100 by Cash" is the
    // press meant, so Done is shut until it is taken or "Not now" closes it.
    await type('birthday-deposit-amount', '100');
    await press(buttonNamed('Cash'));
    expect(byTestId('birthday-deposit-take')!.textContent).toBe('Take ฿100 by Cash');
    expect((byTestId('birthday-done') as HTMLButtonElement).disabled).toBe(true);
    await press(buttonNamed('Not now'));
    expect(byTestId('birthday-deposit-step')).toBeNull();
    // Done ends the booking.
    await press(byTestId('birthday-done'));
    expect(birthdaySale.get()).toBeNull();
  });

  it('asks "Discard this booking?" before leaving one with something entered', async () => {
    draw();
    await press(byTestId('birthday-time-16:00'));
    await press(byTestId('birthday-leave'));
    expect(document.body.textContent).toContain('Discard this booking?');
    expect(birthdaySale.get()).not.toBeNull();
    await press(byTestId('birthday-discard'));
    expect(birthdaySale.get()).toBeNull();
  });
});

describe("the till's side of the customer display", () => {
  it('hands the display the booking, asks the host form on the Host step, and takes what the family enters', async () => {
    const { useBirthdayDisplay } = await import('@/components/parties/booking/useBirthdayDisplay');
    const held: Array<import('@/lib/displaySession').StationDisplayState> = [];
    const released = vi.fn();
    const handover = (state: import('@/lib/displaySession').StationDisplayState) => {
      held.push(state);
      return released;
    };
    function Probe() {
      useBirthdayDisplay(handover, birthdaySale.get());
      return null;
    }
    const drawProbe = () => act(() => root.render(React.createElement(Probe)));
    birthdaySale.update((s) => ({ ...s, step: 'host', draft: { ...s.draft, note: 'ZZ TEST staff only' } }));
    drawProbe();
    const shown = held.at(-1)!;
    expect(shown.key.startsWith(`birthday:${birthdaySale.get()!.draft.id}:host:`)).toBe(true);
    const presentation = shown.presentation('request-1');
    expect(presentation).toMatchObject({ stage: 'input', step: null, member: null, totals: null, payment: null,
      prompt: { kind: 'birthday_form', requestId: 'request-1' } });
    expect(JSON.stringify(presentation)).not.toContain('staff only');
    // What the family typed is laid over the draft; the next publication shows it.
    await act(async () => {
      await shown.onAnswer!({ type: 'birthday_form', actionId: 'a1',
        payload: { requestId: 'request-1', entries: { hostName: 'ZZ TEST Family', phone: '0812345678', guestOrdersPaidBy: 'host_pays' } } });
    });
    expect(birthdaySale.get()!.draft).toMatchObject({ hostName: 'ZZ TEST Family', phone: '0812345678', guestOrdersPaidBy: 'host_pays' });
    drawProbe();
    expect((held.at(-1)!.presentation('r2').cart as { form: { hostName: string } }).form.hostName).toBe('ZZ TEST Family');
    // The booking ended: the display is given back.
    birthdaySale.close();
    drawProbe();
    expect(released).toHaveBeenCalled();
  });
});

describe("the till reads the family's form from the station's snapshot", () => {
  it('only for the open birthday form, on its request', async () => {
    const { readDisplayAnswer } = await import('@/lib/displaySession');
    const answer = { type: 'birthday_form', actionId: 'a1', payload: { requestId: 'r1', entries: { childName: 'ZZ TEST Child' } } };
    const doc = (o: Record<string, unknown>) => ({ stage: 'input', step: null, prompt: { kind: 'birthday_form', requestId: 'r1', answer }, ...o }) as never;
    expect(readDisplayAnswer(doc({}), 'r1')).toEqual(answer);
    expect(readDisplayAnswer(doc({}), 'r2')).toBeNull();
    expect(readDisplayAnswer(doc({ stage: 'order' }), 'r1')).toBeNull();
    expect(readDisplayAnswer(doc({ prompt: { kind: 'birthday_form', requestId: 'r1', answer: { ...answer, payload: { requestId: 'r1', entries: { note: 'x' } } } } }), 'r1')).toBeNull();
  });
});
