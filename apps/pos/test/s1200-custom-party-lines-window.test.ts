// @vitest-environment jsdom
//
// SCRUM-1200 — "Change lines" on a Custom Party's page (CUSTOM_PARTY_CONTRACT §5.3), in a DOM:
// the party's lines read, a line removed and a count changed, Save sends the whole set of
// non-food lines under one change id; a settled party offers no Save. Every name and figure here
// is invented test data.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomPartyLine, CustomPartyLinesAnswer, CustomPartyLinesChangeBody } from '@oto/shared';

const BRANCH = '0193f9a0-0000-7000-8000-000000000002';
const EVENT = '0193f9a0-0000-7000-8000-0000000000e9';
const TICKET = '0193f9a0-0000-7000-8000-0000000000f1';
const id = (n: number) => `0193f9a0-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`;

const line = (o: Partial<CustomPartyLine> & Pick<CustomPartyLine, 'id' | 'category' | 'name'>): CustomPartyLine => ({
  source: { kind: 'typed', ref: null }, quantity: 1, unitSatang: 0, priceBasis: 'catalogue', catalogueUnitSatang: null, totalSatang: 0, ...o,
});

const stored = (settled: boolean): CustomPartyLinesAnswer => ({
  eventId: EVENT,
  guestRate: 'thai',
  rateMode: 'weekend',
  adultsIncluded: 3,
  settled,
  totalSatang: 0,
  creditPreview: { adultsSatang: 50_000, reservationsSatang: 0, eatAndPlaySatang: 0 },
  lines: [
    line({ id: id(1), category: 'admission', audience: 'kids', source: { kind: 'ticket_package', ref: TICKET }, name: 'ZZ TEST Full Day', quantity: 3, unitSatang: 65_000, catalogueUnitSatang: 65_000 }),
    line({ id: id(2), category: 'admission', audience: 'adults', source: { kind: 'adult_entry', ref: TICKET }, name: 'Adult entry', quantity: 4, unitSatang: 50_000, catalogueUnitSatang: 50_000 }),
    line({ id: id(3), category: 'decoration', source: { kind: 'package_line_template', ref: 'decor-1' }, name: 'ZZ TEST Decoration', unitSatang: 0, priceBasis: 'free', catalogueUnitSatang: 400_000, priceSetByName: 'ZZ TEST Staff' }),
    line({ id: id(4), category: 'food', source: { kind: 'menu_product', ref: 'p-1' }, name: 'ZZ TEST Pizza', quantity: 2, unitSatang: 30_000, priceBasis: 'agreed' }),
  ],
});

let answer = stored(false);
const change = vi.fn(async (_eventId: string, body: CustomPartyLinesChangeBody) => ({ ...answer, lines: body.lines }));

vi.mock('@/components/parties/booking/custom/customPartyApi', () => ({
  customPartyApi: {
    lines: vi.fn(async () => answer),
    change: (eventId: string, body: CustomPartyLinesChangeBody) => change(eventId, body),
    programmes: vi.fn(async () => ({ programmes: [] })),
  },
}));
vi.mock('@/components/parties/booking/bookingApi', () => ({
  partyBookingApi: { packages: vi.fn(async () => ({ date: '2099-12-12', rateMode: 'weekend', packages: [] })), book: vi.fn() },
}));
vi.mock('@/store/CatalogStoreContext', () => ({
  useCatalogStore: () => ({
    tiers: [
      { id: 'tourist', name: 'Tourist', isDefault: true, requiresVerification: false, sortOrder: 0 },
      { id: 'thai', name: 'Thai', isDefault: false, requiresVerification: true, sortOrder: 2 },
    ],
    ticketTypes: [
      {
        id: TICKET, name: 'ZZ TEST Full Day', durationLabel: 'Full Day', hours: 8,
        prices: { tourist: { weekday: 720, weekend: 820 }, thai: { weekday: 550, weekend: 650 } },
        adultRules: { thai: { kind: 'free_adults', freeAdults: 1, overflow: 'set_price', price: { weekday: 350, weekend: 500 } } },
      },
    ],
    menuItems: [], menuCategories: [], merchItems: [], addOns: [],
  }),
}));

const { CustomPartyLinesSummary, CustomPartyLinesWindow } = await import('@/components/parties/CustomPartyLinesWindow');

Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let host: HTMLDivElement;
let root: Root;
const closed = vi.fn();
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  change.mockClear();
  closed.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = () =>
  act(() =>
    root.render(
      React.createElement(CustomPartyLinesWindow, { open: true, onOpenChange: closed, eventId: EVENT, branchId: BRANCH, date: '2099-12-12' }),
    ),
  );
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const byTestId = (tid: string) => document.querySelector<HTMLElement>(`[data-testid="${tid}"]`);
const press = async (el: Element | null) => {
  expect(el).not.toBeNull();
  await act(async () => (el as HTMLElement).click());
};
const lineNamed = (name: string) => [...document.querySelectorAll('[data-testid="custom-line"]')].find((l) => l.textContent?.includes(name)) ?? null;

describe('Change lines on a Custom Party', () => {
  it('reads the lines, removes one and changes a count, and saves the non-food lines', async () => {
    answer = stored(false);
    draw();
    await settle();
    // 3 kids at ฿650, 4 adults of whom 3 free, 1 at ฿500, the free decoration, the food at ฿300 × 2.
    expect(byTestId('custom-lines-total')!.textContent).toBe('฿3050');
    expect(lineNamed('ZZ TEST Decoration')!.textContent).toContain('set by ZZ TEST Staff');
    // Food is shown, not changed here.
    expect(lineNamed('ZZ TEST Pizza')!.querySelector('[data-testid="custom-line-remove"]')).toBeNull();
    await press(lineNamed('ZZ TEST Decoration')!.querySelector('[data-testid="custom-line-remove"]'));
    await press(document.querySelector('[aria-label="Add one adult"]'));
    expect(byTestId('custom-lines-total')!.textContent).toBe('฿3550');
    await press(byTestId('custom-lines-save'));
    await settle();
    expect(change).toHaveBeenCalledTimes(1);
    const [eventId, body] = change.mock.calls[0]!;
    expect(eventId).toBe(EVENT);
    expect(body.branchId).toBe(BRANCH);
    expect(body.guestRate).toBe('thai');
    expect(body.lines.map((l) => l.name)).toEqual(['ZZ TEST Full Day', 'Adult entry']);
    expect(body.lines[1]!.quantity).toBe(5);
    expect(closed).toHaveBeenCalledWith(false);
  });

  it('D1.3: opens on the booked prices after the price list moved, and sends them back unchanged', async () => {
    // Booked when the Thai weekend kid price was 600 baht; the price list now says 650.
    const booked = stored(false);
    booked.lines[0] = { ...booked.lines[0]!, unitSatang: 60_000, catalogueUnitSatang: 60_000 };
    booked.version = 'zz-test-version-1';
    answer = booked;
    draw();
    await settle();
    // 3 kids at ฿600 as booked, 1 adult at ฿500, the free decoration, the food at ฿300 × 2: nothing re-priced on opening.
    expect(byTestId('custom-lines-total')!.textContent).toBe('฿2900');
    await press(document.querySelector('[aria-label="Add one adult"]'));
    await press(byTestId('custom-lines-save'));
    await settle();
    const [, body] = change.mock.calls[0]!;
    expect(body.lines[0]).toMatchObject({ unitSatang: 60_000, catalogueUnitSatang: 60_000, priceBasis: 'catalogue' });
    // The save names the lines as this window read them, so a change made elsewhere since is refused.
    expect(body.expectedVersion).toBe('zz-test-version-1');
  });

  it('a settled party says so and offers no Save', async () => {
    answer = stored(true);
    draw();
    await settle();
    expect(document.body.textContent).toContain("This party's bill is settled. Add anything more on an additional bill.");
    expect(byTestId('custom-lines-save')).toBeNull();
  });
});

describe("a Custom Party's lines on its page", () => {
  it('lists each line with its price basis, the Total and the food credit not applied yet', async () => {
    answer = { ...stored(false), totalSatang: 305_000, lines: stored(false).lines.map((l) => ({ ...l, totalSatang: l.quantity * l.unitSatang })) };
    act(() => root.render(React.createElement(CustomPartyLinesSummary, { eventId: EVENT, branchId: BRANCH })));
    await settle();
    const box = byTestId('party-custom-lines')!;
    expect(box.textContent).toContain('ZZ TEST Decoration × 1 · Free as agreed');
    expect(box.textContent).toContain('ZZ TEST Pizza × 2 · Agreed price');
    expect(box.textContent).toContain('Total฿3050');
    expect(box.textContent).toContain('Food credit is not applied yet');
  });
});
