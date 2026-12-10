// @vitest-environment jsdom
//
// SCRUM-1200 — a Custom Party's programme charges its extra children, shown from the start: in
// "Build the party", a line of its own under the programme ("<programme>: extra child" × the kids
// above its limit, at its extra-child price) that follows the kids, may be agreed or free, and is
// in the right-hand panel's Total and the Summary. A programme with a limit and no extra-child
// price adds no line and says its limit. Every name and figure here is invented test data.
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
        { templateId: 'show-2', name: 'ZZ TEST Clown', category: 'show', unitSatang: 300_000, unit: 'session', priceIsFrom: false, durationMinutes: 45, maxKids: 2, extraChildSatang: 15_000 },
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
const buttonWith = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) ?? null;
const lineNamed = (name: string) => [...document.querySelectorAll('[data-testid="custom-line"]')].find((l) => l.textContent?.includes(name)) ?? null;
// SCRUM-1218 — the party's lines are in the order review on the right; a press opens a line's controls there.
const panelLines = () => [...document.querySelectorAll('[data-testid="birthday-panel-line"]')];
const panelLineNamed = (name: string) => panelLines().find((l) => l.textContent?.includes(name)) ?? null;
const panelTotal = () => byTestId('birthday-panel-total')!.textContent;

describe("a Custom Party programme's extra children", () => {
  it('shows "<programme>: extra child" under the programme, in the Total, following the kids; agreed or free like any line', async () => {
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
    await press(byTestId('custom-rate-thai'));
    await press(byTestId('custom-ticket'));
    await press(host.querySelector('[aria-label="Add one kid"]'));
    await press(host.querySelector('[aria-label="Add one kid"]'));
    for (let i = 0; i < 3; i += 1) await press(host.querySelector('[aria-label="Add one adult"]'));
    // 3 kids at ฿650 (weekend, Thai), 3 adults free with them.
    expect(panelTotal()).toBe('฿1950');

    await press(byTestId('custom-category-programme'));
    await settle();
    draw();
    // A show for up to 20 with no extra-child price: no line, its limit said.
    await press(buttonWith('ZZ TEST Magic'));
    expect(panelLineNamed('ZZ TEST Magic: extra child')).toBeNull();
    // A show for up to 2 at ฿150 an extra child: 1 extra child, under the show, in the Total.
    await press(buttonWith('ZZ TEST Clown'));
    const names = panelLines().map((l) => l.textContent);
    expect(names.slice(-2)).toEqual(['ZZ TEST Clown × 1฿3000', 'ZZ TEST Clown: extra child × 1฿150']);
    // Opened in the order review: the show says its limit.
    await press(panelLineNamed('ZZ TEST Clown ×'));
    expect(lineNamed('ZZ TEST Clown')!.textContent).toContain('For up to 2 children');
    await press(panelLineNamed('ZZ TEST Clown: extra child'));
    const extra = () => lineNamed('ZZ TEST Clown: extra child')!;
    expect(extra().querySelector('[data-testid="custom-line-total"]')!.textContent).toBe('฿150');
    expect(extra().querySelector('[data-testid="custom-line-remove"]')).toBeNull();
    expect(extra().textContent).toContain('Worked out from the kids booked until the day of the party');
    expect(panelTotal()).toBe('฿8100');

    // One more kid (฿650): 2 extra children.
    await press(byTestId('custom-category-admission'));
    await press(host.querySelector('[aria-label="Add one kid"]'));
    expect(extra().querySelector('[data-testid="custom-line-total"]')!.textContent).toBe('฿300');
    expect(panelTotal()).toBe('฿8900');

    // Free as agreed: it stays, at ฿0, and still follows the kids.
    await press(extra().querySelector('[data-testid="custom-line-free"]'));
    expect(extra().querySelector('[data-testid="custom-line-total"]')!.textContent).toBe('฿0');
    expect(panelTotal()).toBe('฿8600');

    // Back to 2 kids: within the show's limit, the line goes.
    await press(host.querySelector('[aria-label="Remove one kid"]'));
    await press(host.querySelector('[aria-label="Remove one kid"]'));
    expect(lineNamed('ZZ TEST Clown: extra child')).toBeNull();
    expect(panelLineNamed('ZZ TEST Clown: extra child')).toBeNull();
  });
});
