// @vitest-environment jsdom
//
// SCRUM-1200 — the Custom Party inside the till's booking, in a DOM
// (CUSTOM_PARTY_CONTRACT §2): the fourth package, "Build the party" with the
// guest rate, the kids' ticket and counts, a programme at an agreed price, a
// decoration free as agreed, the running Total in the right-hand panel, the
// counts changed on the panel's Guests row on Host and guests, and Save carrying
// the lines. SCRUM-1218: the lines are changed in the order review on the right.
// Every name and figure here is invented test data.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PartyBookingBody, PartyBookingPackagesAnswer } from '@oto/shared';

const TODAY = '2099-12-10';
const BRANCH = '0193f9a0-0000-7000-8000-000000000002';
const TICKET = '0193f9a0-0000-7000-8000-0000000000f1';

const book = vi.fn(async (_body: PartyBookingBody) => ({ eventId: '0193f9a0-0000-7000-8000-0000000000e1', bookingNumber: 'B-9102', totalSatang: 0 }));
const packagesAnswer = {
  date: '2099-12-12',
  rateMode: 'weekend',
  packages: [
    { templateId: 'gold', name: 'ZZ TEST Gold', description: null, priceSatang: 1_200_000, kidsIncluded: 10, adultsIncluded: 10, hours: 3, includedSummary: null, extraChildSatang: null, extraAdultSatang: null },
    {
      templateId: 'custom', name: 'ZZ TEST Custom Party', description: null, priceSatang: 0, kidsIncluded: 0, adultsIncluded: 0, hours: 3, includedSummary: null,
      extraChildSatang: null, extraAdultSatang: null, pricingMode: 'custom',
      addOns: [{ templateLineId: 'decor-1', label: 'ZZ TEST Decoration', category: 'decoration', unitSatang: 400_000, priceIsFrom: false }],
    },
  ],
} as unknown as PartyBookingPackagesAnswer;

vi.mock('@/branch/BranchContext', () => ({ useBranch: () => ({ branch: { id: 'hkt-central', timezone: 'Asia/Bangkok' } }) }));
vi.mock('@/auth/OperatorContext', () => ({ useOperator: () => ({ can: () => true }) }));
vi.mock('@/api/catalogBridge', () => ({ apiBranchIdForSlug: () => BRANCH }));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: 'station-1' } }) }));
vi.mock('@/api/events', () => ({
  eventsToday: () => TODAY,
  useEventCalendar: () => ({ days: [{ date: '2099-12-12', rateMode: 'weekend' }], events: [], loaded: true, error: null }),
}));
vi.mock('@/components/parties/booking/bookingApi', () => ({
  partyBookingApi: { packages: vi.fn(async () => packagesAnswer), book },
}));
vi.mock('@/components/parties/booking/BookingConfirmationCard', () => ({
  BookingConfirmationCard: () => React.createElement('button', { 'data-testid': 'booking-confirmation' }, 'Send confirmation'),
}));
vi.mock('@/components/parties/booking/custom/customPartyApi', () => ({
  customPartyApi: {
    programmes: vi.fn(async () => ({
      programmes: [
        { templateId: 'show-1', name: 'ZZ TEST Magic', category: 'show', unitSatang: 300_000, unit: 'session', priceIsFrom: false, durationMinutes: 45, maxKids: 20, extraChildSatang: null },
      ],
    })),
  },
}));
vi.mock('@/store/CatalogStoreContext', () => ({
  useCatalogStore: () => ({
    tiers: [
      { id: 'tourist', name: 'Tourist', isDefault: true, requiresVerification: false, sortOrder: 0 },
      { id: 'expat', name: 'Expat', isDefault: false, requiresVerification: true, sortOrder: 1 },
      { id: 'thai', name: 'Thai', isDefault: false, requiresVerification: true, sortOrder: 2 },
    ],
    ticketTypes: [
      {
        id: TICKET, name: 'ZZ TEST Full Day', durationLabel: 'Full Day', hours: 8,
        prices: { tourist: { weekday: 720, weekend: 820 }, expat: { weekday: 650, weekend: 750 }, thai: { weekday: 550, weekend: 650 } },
        adultRules: {
          tourist: { kind: 'set_price', price: { weekday: 350, weekend: 500 } },
          expat: { kind: 'set_price', price: { weekday: 350, weekend: 500 } },
          thai: { kind: 'free_adults', freeAdults: 1, overflow: 'set_price', price: { weekday: 350, weekend: 500 } },
        },
      },
    ],
    menuItems: [],
    menuCategories: [],
    merchItems: [],
    addOns: [],
  }),
}));

const { BirthdaySaleFlow } = await import('@/components/parties/booking/BirthdaySaleFlow');
const { birthdaySale } = await import('@/components/parties/booking/birthdaySaleStore');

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
  book.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  birthdaySale.close();
});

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
const setValue = async (input: HTMLInputElement | null, value: string) => {
  expect(input).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input!.dispatchEvent(new Event('input', { bubbles: true }));
  });
  draw();
};
const buttonWith = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) ?? null;
const lineNamed = (name: string) => [...document.querySelectorAll('[data-testid="custom-line"]')].find((l) => l.textContent?.includes(name)) ?? null;
// SCRUM-1218 — the party's lines are in the order review on the right; a press opens a line's controls there.
const panelLineNamed = (name: string) => [...document.querySelectorAll('[data-testid="birthday-panel-line"]')].find((l) => l.textContent?.includes(name)) ?? null;
const panelTotal = () => byTestId('birthday-panel-total')!.textContent;

describe('the Custom Party in the booking', () => {
  it('is the fourth choice and opens "Build the party"; a fixed package goes on to Host and guests as before', async () => {
    draw();
    await press(byTestId('calendar-day-2099-12-12'));
    await press(byTestId('birthday-time-16:00'));
    await press(byTestId('birthday-next'));
    await settle();
    draw();
    // The fixed package: no Build step in the bar, Next goes to Host and guests.
    await press(buttonWith('ZZ TEST Gold'));
    expect(byTestId('birthday-steps')!.textContent).not.toContain('Build the party');
    // The Custom Party: the step bar gains "Build the party", Next opens it.
    await press(buttonWith('ZZ TEST Custom Party'));
    // SCRUM-1236 — the step chips carry their number in a circle (a tick once done), the label beside it.
    expect(byTestId('birthday-steps')!.textContent).toContain('3Build the party');
    await press(byTestId('birthday-next'));
    await settle();
    draw();
    expect(byTestId('birthday-build')).not.toBeNull();
    expect(byTestId('custom-categories')!.textContent).toContain('Food & Drinks');
    // Nothing chosen yet: Next is held with the reason.
    await press(byTestId('birthday-next'));
    // SCRUM-1218: no ticket is needed; an empty party is held until it has a first line.
    expect(byTestId('birthday-build')!.textContent).toContain('Add the party’s first line');
  });

  it('takes the chosen kids\u2019 ticket off again: the ticket pressed a second time, or Kids brought down to 0 (SCRUM-1237)', async () => {
    draw();
    await press(byTestId('calendar-day-2099-12-12'));
    await press(byTestId('birthday-time-16:00'));
    await press(byTestId('birthday-next'));
    await settle();
    draw();
    await press(buttonWith('ZZ TEST Custom Party'));
    await press(byTestId('birthday-next'));
    await settle();
    draw();

    await press(byTestId('custom-ticket'));
    expect(byTestId('custom-ticket')!.getAttribute('aria-pressed')).toBe('true');
    expect(panelLineNamed('Adult entry')).not.toBeNull();
    // Staff are told how the ticket comes off.
    expect(byTestId('custom-ticket-remove-hint')!.textContent).toContain('press the chosen ticket again');

    // The chosen ticket pressed again: the kids' ticket and its adults' entry both leave the party.
    await press(byTestId('custom-ticket'));
    expect(byTestId('custom-ticket')!.getAttribute('aria-pressed')).toBe('false');
    expect(panelLineNamed('Adult entry')).toBeNull();
    expect(document.querySelector('[aria-label="Add one kid"]')).toBeNull();
    expect(byTestId('custom-ticket-remove-hint')).toBeNull();

    // Chosen once more, then Kids down from 1: off again, the minus is not held at 1.
    await press(byTestId('custom-ticket'));
    const minus = document.querySelector<HTMLButtonElement>('[aria-label="Remove one kid"]');
    expect(minus!.disabled).toBe(false);
    await press(minus);
    expect(byTestId('custom-ticket')!.getAttribute('aria-pressed')).toBe('false');
    expect(panelLineNamed('Adult entry')).toBeNull();
  });

  it('builds a Thai party: free adults, an agreed price, a free decoration, Total in the panel, Save with the lines', async () => {
    draw();
    await press(byTestId('calendar-day-2099-12-12'));
    await press(byTestId('birthday-time-16:00'));
    await press(byTestId('birthday-next'));
    await settle();
    draw();
    await press(buttonWith('ZZ TEST Custom Party'));
    await press(byTestId('birthday-next'));
    await settle();
    draw();

    // The guest rate first, then the kids' ticket and the counts.
    await press(byTestId('custom-rate-thai'));
    await press(byTestId('custom-ticket'));
    await press(host.querySelector('[aria-label="Add one kid"]'));
    await press(host.querySelector('[aria-label="Add one kid"]'));
    for (let i = 0; i < 4; i += 1) await press(host.querySelector('[aria-label="Add one adult"]'));
    // 3 kids at ฿650 (weekend, Thai), 4 adults of whom 3 free, 1 at ฿500.
    expect(panelTotal()).toBe('฿2450');
    expect(panelLineNamed('Adult entry')!.textContent).toContain('3 free with the kids');
    // SCRUM-1218 — no column of lines beside the catalogue: the order review holds them.
    expect(byTestId('birthday-build')!.querySelector('[data-testid="custom-lines"]')).toBeNull();
    expect(lineNamed('Adult entry')).toBeNull();
    await press(panelLineNamed('Adult entry'));
    expect(lineNamed('Adult entry')!.textContent).toContain('3 free with the kids');
    // An admission line is never removed while admission is required.
    // SCRUM-1218: admission is optional, so its lines can be taken off.
    expect(lineNamed('Adult entry')!.querySelector('[data-testid="custom-line-remove"]')).not.toBeNull();

    // A programme at an agreed price.
    await press(byTestId('custom-category-programme'));
    await settle();
    draw();
    await press(buttonWith('ZZ TEST Magic'));
    await press(panelLineNamed('ZZ TEST Magic'));
    await press(lineNamed('ZZ TEST Magic')!.querySelector('[data-testid="custom-line-agreed"]'));
    await setValue(lineNamed('ZZ TEST Magic')!.querySelector<HTMLInputElement>('[data-testid="custom-line-agreed-price"]'), '2500');
    expect(lineNamed('ZZ TEST Magic')!.querySelector('[data-testid="custom-line-total"]')!.textContent).toBe('฿2500');
    expect(panelTotal()).toBe('฿4950');

    // A decoration free as agreed.
    await press(byTestId('custom-category-decoration'));
    await press(buttonWith('ZZ TEST Decoration'));
    expect(panelTotal()).toBe('฿8950');
    await press(panelLineNamed('ZZ TEST Decoration'));
    // One line open at a time: the programme closed as the decoration opened.
    expect(lineNamed('ZZ TEST Magic')).toBeNull();
    await press(lineNamed('ZZ TEST Decoration')!.querySelector('[data-testid="custom-line-free"]'));
    expect(panelTotal()).toBe('฿4950');
    expect(byTestId('custom-credit-note')!.textContent).toContain('Food credit is not applied yet');

    // A typed line above the unit ceiling, or below 0, is refused in words and the total stays.
    await press(byTestId('custom-category-other'));
    await setValue(document.getElementById('custom-typed-name') as HTMLInputElement, 'ZZ TEST Banner');
    await setValue(document.getElementById('custom-typed-price') as HTMLInputElement, '99999999');
    expect((byTestId('custom-typed-add') as HTMLButtonElement).disabled).toBe(true);
    expect(byTestId('custom-typed-price-problem')!.textContent).toBe('A price can be at most ฿2,000,000 a unit. Check the price.');
    await setValue(document.getElementById('custom-typed-price') as HTMLInputElement, '-50');
    expect((byTestId('custom-typed-add') as HTMLButtonElement).disabled).toBe(true);
    expect(byTestId('custom-typed-price-problem')!.textContent).toBe('A price cannot be below ฿0.');
    await setValue(document.getElementById('custom-typed-price') as HTMLInputElement, '');
    expect(byTestId('custom-typed-price-problem')).toBeNull();
    expect(panelTotal()).toBe('฿4950');

    // Host and guests (SCRUM-1218): no guests box in the form; the order review's Guests row opens the
    // kids and adults, which change the admission lines; the panel's lines read only on this step.
    await press(byTestId('birthday-next'));
    expect(byTestId('booking-custom-guests')).toBeNull();
    expect(document.getElementById('booking-kids')).toBeNull();
    expect(byTestId('birthday-panel-guests')!.textContent).toContain('3 kids · 4 adults');
    expect(panelLineNamed('ZZ TEST Magic')!.tagName).toBe('DIV');
    await press(byTestId('birthday-panel-guests-toggle'));
    await press(byTestId('birthday-panel-guests')!.querySelector('[aria-label="Add one kid"]'));
    expect(byTestId('birthday-panel-guests')!.textContent).toContain('4 kids · 4 adults');
    expect(birthdaySale.get()!.custom!.lines.find((l) => l.audience === 'kids')!.quantity).toBe(4);
    await press(byTestId('birthday-panel-guests')!.querySelector('[aria-label="Remove one kid"]'));
    expect(byTestId('birthday-panel-guests')!.textContent).toContain('3 kids · 4 adults');
    await setValue(document.getElementById('booking-phone') as HTMLInputElement, '081 234 5678');
    expect(buttonWith('Each guest pays their own order')).toBeNull();
    await press(byTestId('birthday-next'));
    expect(host.textContent).toContain('Balance');
    expect(host.textContent).toContain('ZZ TEST Magic × 1');
    await press(byTestId('birthday-save'));
    await settle();
    draw();
    expect(book).toHaveBeenCalledTimes(1);
    const body = book.mock.calls[0]![0];
    expect(body.packageTemplateId).toBe('custom');
    expect(body.guestOrdersPaidBy).toBe('host_pays');
    expect(body.kids).toBeUndefined();
    expect(body.custom!.guestRate).toBe('thai');
    expect(body.custom!.lines.map((l) => [l.category, l.quantity, l.unitSatang, l.priceBasis])).toEqual([
      ['admission', 3, 65_000, 'catalogue'],
      ['admission', 4, 50_000, 'catalogue'],
      ['programme', 1, 250_000, 'agreed'],
      ['decoration', 1, 0, 'free'],
    ]);
    expect(byTestId('booking-number')!.textContent).toBe('B-9102');
  });
});
