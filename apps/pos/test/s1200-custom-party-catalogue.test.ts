// @vitest-environment jsdom
//
// SCRUM-1200 — the Custom Party's catalogue details (walk of 10 December, X13): Food & Drinks
// opens on the first top category that has something in it, not on an empty "Party" tab; the
// Shop category lists what the Shop lists (an item sold from Campaigns only, the Golden Ticket,
// is left out) and marks an item the shelf holds none of; a line whose agreed price is back at
// its list price no longer says "Agreed price, set by". Every name and figure here is invented.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomPartyLine, CustomPartyLinesAnswer } from '@oto/shared';

const BRANCH = '0193f9a0-0000-7000-8000-000000000002';
const TICKET = '0193f9a0-0000-7000-8000-0000000000f1';
const uuid = (n: number) => `0193f9a0-0000-7000-8000-0000000004${String(n).padStart(2, '0')}`;

vi.mock('@/components/parties/booking/custom/customPartyApi', () => ({
  customPartyApi: { programmes: vi.fn(async () => ({ programmes: [] })), lines: vi.fn(async () => linesAnswer) },
}));
vi.mock('@/api/stock', () => ({
  useSellableStockVersion: () => 0,
  withPlatformStock: (m: unknown) => m,
  // The locker's inventory: none on the shelf; the glow band's: some.
  inventoryFor: (id: string | undefined) =>
    id === 'inv-locker' ? { variants: [{ id: 'v1', stock: 0 }] } : id === 'inv-glow' ? { variants: [{ id: 'v2', stock: 4 }] } : undefined,
}));
vi.mock('@/store/CatalogStoreContext', () => ({
  useCatalogStore: () => ({
    tiers: [{ id: 'tourist', name: 'Tourist', isDefault: true, requiresVerification: false, sortOrder: 0 }],
    ticketTypes: [{ id: TICKET, name: 'ZZ TEST Full Day', durationLabel: 'Full Day', hours: 8, prices: { tourist: { weekday: 720, weekend: 820 } } }],
    menuCategories: [
      { id: 'cat-party', name: 'Party', parentId: null, sortOrder: 0 },
      { id: 'cat-food', name: 'Food', parentId: null, sortOrder: 1 },
      { id: 'cat-pasta', name: 'Pasta', parentId: 'cat-food', sortOrder: 2 },
    ],
    menuItems: [{ id: uuid(1), code: 'P1', name: 'ZZ TEST Penne', category: 'cat-pasta', price: { weekday: 230, weekend: 230 } }],
    addOns: [
      { id: uuid(2), name: 'ZZ TEST Locker Rental', price: { weekday: 50, weekend: 50 }, inventoryItemId: 'inv-locker' },
      { id: uuid(3), name: 'ZZ TEST Glow Band', price: { weekday: 80, weekend: 80 }, inventoryItemId: 'inv-glow' },
    ],
    merchItems: [
      { id: uuid(4), name: 'ZZ TEST Golden Ticket', active: true, campaignOnly: true, price: { weekday: 1500, weekend: 1500 } },
      { id: uuid(5), name: 'ZZ TEST Drink Cup', active: true, stock: 0, price: { weekday: 120, weekend: 120 } },
      { id: uuid(6), name: 'ZZ TEST Bracelet', active: true, price: { weekday: 100, weekend: 100 } },
    ],
  }),
}));

const line = (o: Partial<CustomPartyLine> & Pick<CustomPartyLine, 'id' | 'category' | 'name'>): CustomPartyLine => ({
  source: { kind: 'typed', ref: null }, quantity: 1, unitSatang: 0, priceBasis: 'catalogue', catalogueUnitSatang: null, totalSatang: 0, ...o,
});
let linesAnswer: CustomPartyLinesAnswer;

const { CustomPartyBuilder } = await import('@/components/parties/booking/custom/CustomPartyBuilder');
const { CustomPartyLinesSummary } = await import('@/components/parties/CustomPartyLinesWindow');
const { newCustomPartyDraft, withKidTicket, ticketShapeOf } = await import('@/components/parties/booking/custom/customPartyDraft');

Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const press = async (el: Element | null) => {
  expect(el).not.toBeNull();
  await act(async () => (el as HTMLElement).click());
};
const draft = () =>
  withKidTicket(newCustomPartyDraft('tourist'), { id: TICKET, name: 'ZZ TEST Full Day', shape: ticketShapeOf({ prices: { tourist: { weekday: 720, weekend: 820 } } }), kidsCredit: false }, 'weekday');
const items = () => [...host.querySelectorAll('[data-testid="custom-item"]')].map((b) => b.textContent ?? '');

describe('the Custom Party catalogue', () => {
  it('Food & Drinks opens on the first top category with something in it', async () => {
    act(() => root.render(React.createElement(CustomPartyBuilder, { draft: draft(), onChange: vi.fn(), rateMode: 'weekday', pkg: null, branchId: BRANCH })));
    await press(host.querySelector('[data-testid="custom-category-food"]'));
    expect(items().some((t) => t.includes('ZZ TEST Penne'))).toBe(true);
    expect(host.textContent).not.toContain('Nothing is set up here yet');
    // The empty Party tab is still there to choose.
    expect([...host.querySelectorAll('button')].some((b) => b.textContent === 'Party')).toBe(true);
  });

  it('Shop leaves out the item sold from Campaigns only and marks what the shelf holds none of', async () => {
    act(() => root.render(React.createElement(CustomPartyBuilder, { draft: draft(), onChange: vi.fn(), rateMode: 'weekday', pkg: null, branchId: BRANCH })));
    await press(host.querySelector('[data-testid="custom-category-shop"]'));
    const shown = items();
    expect(shown.some((t) => t.includes('ZZ TEST Golden Ticket'))).toBe(false);
    const card = (name: string) => shown.find((t) => t.includes(name)) ?? '';
    expect(card('ZZ TEST Locker Rental')).toContain('Out of stock now');
    expect(card('ZZ TEST Drink Cup')).toContain('Out of stock now');
    expect(card('ZZ TEST Glow Band')).not.toContain('Out of stock now');
    expect(card('ZZ TEST Bracelet')).not.toContain('Out of stock now');
  });
});

describe("a Custom Party's lines on its page", () => {
  it('an agreed price back at its list price says no "Agreed price, set by"; one below it still does', async () => {
    linesAnswer = {
      eventId: 'e1', guestRate: 'tourist', rateMode: 'weekday', adultsIncluded: 0, settled: false, totalSatang: 700_000,
      creditPreview: { adultsSatang: 0, reservationsSatang: 0, eatAndPlaySatang: 0 },
      lines: [
        line({ id: uuid(7), category: 'decoration', name: 'ZZ TEST Decoration Classic', unitSatang: 400_000, catalogueUnitSatang: 400_000, priceBasis: 'agreed', priceSetByName: 'ZZ TEST Staff', totalSatang: 400_000 }),
        line({ id: uuid(8), category: 'reservation', name: 'ZZ TEST Table', unitSatang: 250_000, catalogueUnitSatang: 300_000, priceBasis: 'agreed', priceSetByName: 'ZZ TEST Staff', totalSatang: 250_000 }),
      ],
    } as unknown as CustomPartyLinesAnswer;
    act(() => root.render(React.createElement(CustomPartyLinesSummary, { eventId: 'e1', branchId: BRANCH })));
    await settle();
    const rows = [...host.querySelectorAll('[data-testid="party-custom-lines"] > div')].map((d) => d.textContent ?? '');
    expect(rows.find((t) => t.includes('ZZ TEST Decoration Classic'))).not.toContain('Agreed price');
    expect(rows.find((t) => t.includes('ZZ TEST Table'))).toContain('Agreed price, set by ZZ TEST Staff');
  });
});
