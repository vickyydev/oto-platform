// @vitest-environment jsdom
//
// SCRUM-1218 — the Custom Party's catalogue after the first counter test: a
// search box over Programs, Decoration, Food & Drinks, Reservations and Shop
// that finds an item by name across every tab of its section (cleared, the
// chosen tab is back); Food & Drinks keeps its Party, Food, Drinks and Special
// tabs (or, at a branch with none of them, what it has); the Shop has
// Merchandise, Workshop and Tickets & passes, the menu's own categories of those
// names among them (a menu item picked there is a shop line since the owner's
// answer of 11 Dec); Admission lists Full
// Day Pass and Eat & Play only (every ticket when none is named so), nothing
// chosen for staff. Every name and figure here is invented test data.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customPartyLinesProblemOf } from '@oto/shared';

const BRANCH = '0193f9a0-0000-7000-8000-000000000002';
const uuid = (n: number) => `0193f9a0-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`;

const catalog = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('@/components/parties/booking/custom/customPartyApi', () => ({
  customPartyApi: {
    programmes: vi.fn(async () => ({
      programmes: [
        { templateId: 'show-1', name: 'ZZ TEST Magic Show', category: 'show', unitSatang: 300_000, unit: 'session', priceIsFrom: false, durationMinutes: 45, maxKids: null, extraChildSatang: null },
        { templateId: 'show-2', name: 'ZZ TEST Bubble Show', category: 'show', unitSatang: 250_000, unit: 'session', priceIsFrom: false, durationMinutes: 45, maxKids: null, extraChildSatang: null },
      ],
    })),
  },
}));
vi.mock('@/api/stock', () => ({ useSellableStockVersion: () => 0, withPlatformStock: (m: unknown) => m, inventoryFor: () => undefined }));
vi.mock('@/store/CatalogStoreContext', () => ({ useCatalogStore: () => catalog.value }));

const { CustomPartyBuilder } = await import('@/components/parties/booking/custom/CustomPartyBuilder');
const {
  admissionTicketsOf, customMenuTabsOf, matchesSearch, newCustomPartyDraft, shopTabOfMenu, ticketShapeOf, withKidTicket,
} = await import('@/components/parties/booking/custom/customPartyDraft');
type CustomPartyDraft = import('@/components/parties/booking/custom/customPartyDraft').CustomPartyDraft;

Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const top = (id: string, name: string, sortOrder: number) => ({ id, name, sortOrder });
const sub = (id: string, name: string, parentId: string) => ({ id, name, parentId, sortOrder: 9 });
const dish = (n: number, name: string, category: string, baht: number) => ({ id: uuid(n), code: `C${n}`, name, category, price: { weekday: baht, weekend: baht } });
const ticket = (id: string, name: string) => ({ id, name, durationLabel: name, hours: 2, prices: { tourist: { weekday: 500, weekend: 600 } } });

const FULL_DAY = '0193f9a0-0000-7000-8000-0000000000f1';
const EAT_PLAY = '0193f9a0-0000-7000-8000-0000000000f2';
const ONE_HOUR = '0193f9a0-0000-7000-8000-0000000000f3';

/** A branch's catalogue: a menu with the four food tabs, two others, and the Shop's three menu categories. */
function parkCatalog() {
  return {
    tiers: [{ id: 'tourist', name: 'Tourist', isDefault: true, requiresVerification: false, sortOrder: 0 }],
    ticketTypes: [ticket(ONE_HOUR, 'ZZ TEST 1 Hour Play'), ticket(FULL_DAY, 'ZZ TEST Full Day Pass'), ticket(EAT_PLAY, 'ZZ TEST Eat and Play Kids')],
    menuCategories: [
      top('cat-coffee', 'Coffee', 0),
      top('cat-special', 'SPECIAL', 1),
      top('cat-drinks', 'Drinks', 2),
      top('cat-food', 'Food', 3),
      top('cat-party', 'party', 4),
      top('cat-merch', 'Merchandise', 5),
      top('cat-work', 'Workshops', 6),
      top('cat-pass', 'Tickets and Passes', 7),
      top('cat-kids', 'Kids Menu', 8),
      sub('cat-pasta', 'Pasta', 'cat-food'),
    ],
    menuItems: [
      dish(1, 'ZZ TEST Penne', 'cat-pasta', 230),
      dish(2, 'ZZ TEST Party Pizza', 'cat-party', 390),
      dish(3, 'ZZ TEST Lemonade', 'cat-drinks', 90),
      dish(4, 'ZZ TEST Latte', 'cat-coffee', 110),
      dish(5, 'ZZ TEST Logo Cup', 'cat-merch', 150),
      dish(6, 'ZZ TEST Slime Workshop', 'cat-work', 450),
      dish(7, 'ZZ TEST Ten Visit Pass', 'cat-pass', 5000),
      dish(8, 'ZZ TEST Pizza Slice', 'cat-special', 120),
    ],
    addOns: [{ id: uuid(20), name: 'ZZ TEST Grip Socks', price: { weekday: 60, weekend: 60 } }],
    merchItems: [{ id: uuid(21), name: 'ZZ TEST Plush Bear', active: true, price: { weekday: 300, weekend: 300 } }],
  };
}

let host: HTMLDivElement;
let root: Root;
let draft: CustomPartyDraft;
const onChange = vi.fn((d: CustomPartyDraft) => {
  draft = d;
});
beforeEach(() => {
  catalog.value = parkCatalog();
  draft = withKidTicket(newCustomPartyDraft('tourist'), { id: FULL_DAY, name: 'ZZ TEST Full Day Pass', shape: ticketShapeOf(ticket(FULL_DAY, 'x')), kidsCredit: false }, 'weekday');
  onChange.mockClear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = () =>
  act(() => root.render(React.createElement(CustomPartyBuilder, { draft, onChange, rateMode: 'weekday', pkg: null, branchId: BRANCH, showLines: false })));
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = async (el: Element | null) => {
  expect(el).not.toBeNull();
  await act(async () => (el as HTMLElement).click());
};
const search = async (value: string) => {
  const input = byTestId('custom-search') as HTMLInputElement;
  expect(input).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const items = () => [...host.querySelectorAll('[data-testid="custom-item"]')].map((b) => b.querySelector('span')!.textContent);
const tabs = () => [...host.querySelectorAll('[data-testid="custom-tab"]')].map((b) => b.textContent);
const tabNamed = (name: string) => [...host.querySelectorAll('[data-testid="custom-tab"]')].find((b) => b.textContent === name) ?? null;

describe('SCRUM-1218: what the catalogue lists, by name', () => {
  it('Food & Drinks keeps Party, Food, Drinks and Special, in that order, matched in any case', () => {
    const tops = parkCatalog().menuCategories.filter((c) => !('parentId' in c));
    const { food, shop } = customMenuTabsOf(tops);
    expect(food.map((c) => c.name)).toEqual(['party', 'Food', 'Drinks', 'SPECIAL']);
    expect(shop.Merchandise.map((c) => c.name)).toEqual(['Merchandise']);
    expect(shop.Workshop.map((c) => c.name)).toEqual(['Workshops']);
    expect(shop['Tickets & passes'].map((c) => c.name)).toEqual(['Tickets and Passes']);
  });

  it('a branch with none of the four food tabs shows what it has (the Shop\'s categories left to the Shop)', () => {
    const { food } = customMenuTabsOf([top('a', 'Coffee', 0), top('b', 'Kids Menu', 1), top('c', 'Merchandise', 2)]);
    expect(food.map((c) => c.name)).toEqual(['Coffee', 'Kids Menu']);
  });

  it('reads the Shop tabs\' names with "&" or "and", in any case', () => {
    expect(shopTabOfMenu('Tickets & passes')).toBe('Tickets & passes');
    expect(shopTabOfMenu('TICKETS AND PASSES')).toBe('Tickets & passes');
    expect(shopTabOfMenu('Workshop')).toBe('Workshop');
    expect(shopTabOfMenu('merchandise')).toBe('Merchandise');
    expect(shopTabOfMenu('Food')).toBeNull();
  });

  it('the search matches any part of a name, in any case, "&" read as "and"', () => {
    expect(matchesSearch('ZZ TEST Eat & Play', 'eat and')).toBe(true);
    expect(matchesSearch('ZZ TEST Penne', 'PEN')).toBe(true);
    expect(matchesSearch('ZZ TEST Penne', 'pizza')).toBe(false);
    expect(matchesSearch('ZZ TEST Penne', '   ')).toBe(true);
  });

  it('Admission lists Full Day Pass and Eat & Play only; every ticket when none is named so; the chosen ticket stays', () => {
    const all = parkCatalog().ticketTypes;
    expect(admissionTicketsOf(all).map((t) => t.id)).toEqual([FULL_DAY, EAT_PLAY]);
    expect(admissionTicketsOf(all, ONE_HOUR).map((t) => t.id)).toEqual([FULL_DAY, EAT_PLAY, ONE_HOUR]);
    const none = [ticket(ONE_HOUR, 'ZZ TEST 1 Hour Play'), ticket('t2', 'ZZ TEST 2 Hours Play')];
    expect(admissionTicketsOf(none).map((t) => t.id)).toEqual([ONE_HOUR, 't2']);
  });
});

describe('SCRUM-1218: the builder in the booking', () => {
  it('lists the two admission tickets with none chosen for staff', async () => {
    draft = newCustomPartyDraft('tourist');
    draw();
    const cards = [...host.querySelectorAll('[data-testid="custom-ticket"]')];
    expect(cards.map((c) => c.querySelector('.font-bold')!.textContent)).toEqual(['ZZ TEST Full Day Pass', 'ZZ TEST Eat and Play Kids']);
    expect(cards.some((c) => c.className.includes('border-primary'))).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    // No search box under Admission or Other.
    expect(byTestId('custom-search')).toBeNull();
  });

  it('Food & Drinks: four tabs; a search finds across all four, and clearing it returns to the chosen tab', async () => {
    draw();
    await press(byTestId('custom-category-food'));
    expect(tabs()).toEqual(['party', 'Food', 'Drinks', 'SPECIAL']);
    // Opens on the first tab with something in it (Party), as before.
    expect(items()).toEqual(['ZZ TEST Party Pizza']);
    await press(tabNamed('Drinks'));
    expect(items()).toEqual(['ZZ TEST Lemonade']);
    await search('pizza');
    expect(items()).toEqual(['ZZ TEST Party Pizza', 'ZZ TEST Pizza Slice']);
    // Coffee and the Kids Menu are not Food & Drinks tabs now, so the search does not reach them.
    await search('latte');
    expect(items()).toEqual([]);
    expect(byTestId('custom-items-none')!.textContent).toContain('Nothing in Food & Drinks is called “latte”');
    await press(byTestId('custom-search-clear'));
    expect((byTestId('custom-search') as HTMLInputElement).value).toBe('');
    expect(items()).toEqual(['ZZ TEST Lemonade']);
  });

  it('Shop: Merchandise holds today\'s shop items and the menu\'s Merchandise; Workshop and Tickets & passes hold theirs', async () => {
    draw();
    await press(byTestId('custom-category-shop'));
    expect(tabs()).toEqual(['Merchandise', 'Workshop', 'Tickets & passes']);
    expect(items()).toEqual(['ZZ TEST Grip Socks', 'ZZ TEST Plush Bear', 'ZZ TEST Logo Cup']);
    await press(tabNamed('Workshop'));
    expect(items()).toEqual(['ZZ TEST Slime Workshop']);
    await press(tabNamed('Tickets & passes'));
    expect(items()).toEqual(['ZZ TEST Ten Visit Pass']);
    // A search across the three tabs.
    await search('zz test');
    expect(items()).toEqual(['ZZ TEST Grip Socks', 'ZZ TEST Plush Bear', 'ZZ TEST Logo Cup', 'ZZ TEST Slime Workshop', 'ZZ TEST Ten Visit Pass']);
    await search('');
    expect(items()).toEqual(['ZZ TEST Ten Visit Pass']);
    // Food & Drinks no longer shows the Shop's menu categories.
    await press(byTestId('custom-category-food'));
    expect(tabs()).not.toContain('Merchandise');
  });

  it('a menu item picked under the Shop is a shop line: off the kitchen plan, changeable after booking, counted under Shop (SCRUM-1218)', async () => {
    draw();
    await press(byTestId('custom-category-shop'));
    await press([...host.querySelectorAll('[data-testid="custom-item"]')].find((b) => b.textContent?.includes('ZZ TEST Logo Cup')) ?? null);
    const line = draft.lines.at(-1)!;
    expect(line).toMatchObject({ category: 'shop', source: { kind: 'shop_product', ref: uuid(5) }, name: 'ZZ TEST Logo Cup', unitSatang: 15_000, priceBasis: 'catalogue' });
    // Not a food line, so the kitchen plan never takes it, and a change after booking (no food) keeps it.
    expect(draft.lines.some((l) => l.category === 'food')).toBe(false);
    expect(customPartyLinesProblemOf(draft.lines, { withFood: false })).toBeNull();
    draw();
    // A shop product stays a shop product.
    await press([...host.querySelectorAll('[data-testid="custom-item"]')].find((b) => b.textContent?.includes('ZZ TEST Plush Bear')) ?? null);
    expect(draft.lines.at(-1)).toMatchObject({ category: 'shop', source: { kind: 'shop_product', ref: uuid(21) } });
    draw();
    expect(byTestId('custom-category-shop')!.textContent).toBe('Shop2');
    expect(byTestId('custom-category-food')!.textContent).toBe('Food & Drinks');
  });

  it('Programs: the search narrows the list by name; changing section clears it', async () => {
    draw();
    await press(byTestId('custom-category-programme'));
    await settle();
    expect(items()).toEqual(['ZZ TEST Magic Show', 'ZZ TEST Bubble Show']);
    await search('bubble');
    expect(items()).toEqual(['ZZ TEST Bubble Show']);
    await press(byTestId('custom-category-decoration'));
    expect((byTestId('custom-search') as HTMLInputElement).value).toBe('');
  });

  it('draws no column of lines in the booking, and keeps it on the party page (Change lines)', async () => {
    draw();
    expect(byTestId('custom-lines')).toBeNull();
    act(() => root.render(React.createElement(CustomPartyBuilder, { draft, onChange, rateMode: 'weekday', pkg: null, branchId: BRANCH, withFood: false })));
    expect(byTestId('custom-lines')).not.toBeNull();
  });
});
