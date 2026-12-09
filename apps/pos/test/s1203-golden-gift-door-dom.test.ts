// @vitest-environment jsdom
//
// SCRUM-1203 — THE GOLDEN TICKET GIFT SALE UNDER CAMPAIGNS: the Golden Ticket
// card's two choices, the gift sale handed to the Shop, the Shop's grid
// leaving out an item sold from Campaigns, and a branch without the gift.
// Every name and figure here is invented test data.
import * as React from 'react';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GOLDEN_TICKET_DEFINITION_CODE, type TicketCampaign } from '@oto/shared';
import { CampaignsDoor, type GoldenGift } from '@/components/till/campaigns/CampaignsDoor';
import { mapMenu, type ApiProduct } from '@/api/menu';
import {
  GOLDEN_GIFT_MAX,
  goldenGiftItem,
  groupCampaigns,
  setCampaignShopSale,
  shopListedItems,
  takeCampaignShopSale,
} from '@/lib/campaigns';
import type { MerchItem, TicketType } from '@/types';

Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const campaign = (over: Partial<TicketCampaign> & { name: string }): TicketCampaign => ({
  mode: 'standard', validFrom: null, validUntil: null, voucherRequired: false, fixedTier: null, goldenOption: null, ...over,
});
const ticket = (id: string, name: string, priceTHB: number, c: TicketCampaign): TicketType => ({
  id, name, durationLabel: name, hours: 2,
  prices: { tourist: { weekday: priceTHB, weekend: priceTHB }, thai: { weekday: priceTHB, weekend: priceTHB } },
  campaign: c,
});
const school = ticket('t-school', 'ZZ TEST School Admission', 250, campaign({ name: 'ZZ TEST School', mode: 'group' }));
const goldenAdult = ticket('t-golden-adult', 'ZZ TEST Golden Child + Adult', 0,
  campaign({ name: 'ZZ TEST Golden', voucherRequired: true, goldenOption: 'child_adult' }));
const goldenDrop = ticket('t-golden-drop', 'ZZ TEST Golden Child + Drop-Off', 0,
  campaign({ name: 'ZZ TEST Golden', voucherRequired: true, goldenOption: 'child_dropoff' }));
const withGolden = groupCampaigns([school, goldenAdult, goldenDrop], '2026-12-09');
const withoutGolden = groupCampaigns([school], '2026-12-09');

const merch = (over: Partial<MerchItem> & { id: string; name: string }): MerchItem => ({
  active: true, price: { weekday: 1500, weekend: 1500 }, ...over,
});
// Named so that no name rule could find it: the link is the voucher it mints.
const giftItem = merch({ id: 'p-gift', name: 'ZZ TEST Gift Voucher', soldVoucherCode: GOLDEN_TICKET_DEFINITION_CODE, campaignOnly: true });
const plush = merch({ id: 'p-plush', name: 'ZZ TEST Plush', price: { weekday: 350, weekend: 350 } });
const gift: GoldenGift = { item: giftItem, unitTHB: 1500 };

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
  takeCampaignShopSale();
});

const render = (el: React.ReactElement) => act(() => root.render(el));
const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = (el: Element | null) => {
  expect(el).not.toBeNull();
  act(() => (el as HTMLElement).click());
};
const cardNamed = (name: string) =>
  [...host.querySelectorAll('[data-testid="campaign-card"]')].find((c) => c.textContent?.includes(name)) ?? null;

function door(over: Partial<React.ComponentProps<typeof CampaignsDoor>> = {}) {
  const props = {
    campaigns: withGolden,
    onBack: vi.fn(),
    onStandard: vi.fn(),
    onGroupSale: vi.fn(),
    onGolden: vi.fn(),
    requirementForAge: () => 'none',
    goldenGift: gift,
    onGoldenGiftSale: vi.fn(),
    ...over,
  };
  render(React.createElement(CampaignsDoor, props));
  return props;
}

describe('the Golden Ticket card, when the branch sells the gift', () => {
  it('says so on the card and opens three choices: sell and enter now and sell for later at the item’s price, redeem with nothing to pay', () => {
    door();
    expect(byTestId('campaign-golden-gift-note')?.textContent).toBe('Sell or redeem · ฿1,500');
    press(cardNamed('ZZ TEST Golden'));
    expect(byTestId('campaign-golden-choice')).not.toBeNull();
    expect(byTestId('golden-choice-sell-now')?.textContent).toContain('Sell and enter now');
    expect(byTestId('golden-choice-sell-now')?.textContent).toContain('฿1,500');
    expect(byTestId('golden-choice-sell')?.textContent).toContain('Sell for later');
    expect(byTestId('golden-choice-sell')?.textContent).toContain('another day or by someone else');
    expect(byTestId('golden-choice-sell')?.textContent).toContain('฿1,500');
    expect(byTestId('golden-choice-entry')?.textContent).toContain('Redeem a Golden Ticket');
    // Nothing to pay: the ticket was paid for when it was bought.
    expect(byTestId('golden-choice-entry')?.textContent).toContain('Nothing to pay');
  });

  it('Sell and enter now: the same two options and age, no ticket to collect, the price on the button, the gift handed on with the entry', () => {
    const props = door({ requirementForAge: () => 'nanny' });
    press(cardNamed('ZZ TEST Golden'));
    press(byTestId('golden-choice-sell-now'));
    expect(byTestId('campaign-golden')).not.toBeNull();
    expect(byTestId('voucher-collected-tick')).toBeNull();
    press(byTestId('golden-option-child_adult'));
    expect(byTestId('golden-confirm')?.textContent).toBe('Ring up the Golden Ticket ฿1,500');
    press(byTestId('golden-confirm'));
    expect(props.onGolden).toHaveBeenCalledWith(withGolden.find((g) => g.golden), goldenAdult, null, gift);
    expect(props.onGoldenGiftSale).not.toHaveBeenCalled();
  });

  it('Sell and enter now, a child left with us on the Nanny: the Nanny included, then the Drop-Off form', () => {
    const props = door({ requirementForAge: () => 'nanny' });
    press(cardNamed('ZZ TEST Golden'));
    press(byTestId('golden-choice-sell-now'));
    press(byTestId('golden-option-child_dropoff'));
    const select = host.querySelector<HTMLSelectElement>('select')!;
    act(() => {
      select.value = '2';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(byTestId('golden-nanny-notice')?.textContent).toContain('included');
    expect(byTestId('golden-confirm')?.textContent).toBe('Ring up and open the Drop-Off form');
    press(byTestId('golden-confirm'));
    expect(props.onGolden).toHaveBeenCalledWith(withGolden.find((g) => g.golden), goldenDrop, 2, gift);
  });

  it('Redeem still asks for the ticket collected and hands on no gift', () => {
    const props = door();
    press(cardNamed('ZZ TEST Golden'));
    press(byTestId('golden-choice-entry'));
    press(byTestId('golden-option-child_adult'));
    expect((byTestId('golden-confirm') as HTMLButtonElement).disabled).toBe(true);
    // SCRUM-1203 — the Redeem screen asks first which ticket this is; a paper ticket keeps the tick.
    press(byTestId('golden-kind-paper'));
    press(byTestId('voucher-collected-tick'));
    press(byTestId('golden-confirm'));
    expect(props.onGolden).toHaveBeenCalledWith(withGolden.find((g) => g.golden), goldenAdult, null);
  });

  it('Golden Ticket Entry is the existing entry with its two options; Back returns to the two choices', () => {
    const props = door();
    press(cardNamed('ZZ TEST Golden'));
    press(byTestId('golden-choice-entry'));
    expect(byTestId('campaign-golden')).not.toBeNull();
    expect(byTestId('golden-option-child_adult')).not.toBeNull();
    expect(byTestId('golden-option-child_dropoff')).not.toBeNull();
    press(byTestId('campaign-back'));
    expect(byTestId('campaign-golden-choice')).not.toBeNull();
    expect(props.onGoldenGiftSale).not.toHaveBeenCalled();
  });

  it('Sell a Golden Ticket: how many, the total at the item’s price, then the gift item handed on — no phone, no child form', () => {
    const props = door();
    press(cardNamed('ZZ TEST Golden'));
    press(byTestId('golden-choice-sell'));
    expect(byTestId('campaign-golden-gift')).not.toBeNull();
    expect(host.querySelector('input[type="tel"]')).toBeNull();
    expect(byTestId('golden-gift-total')?.textContent).toBe('฿1,500');
    press(host.querySelector('[aria-label="Add one Number of Golden Tickets"]'));
    press(host.querySelector('[aria-label="Add one Number of Golden Tickets"]'));
    expect(byTestId('golden-gift-total')?.textContent).toBe('฿4,500');
    press(byTestId('golden-gift-confirm'));
    expect(props.onGoldenGiftSale).toHaveBeenCalledWith(giftItem, 3);
    expect(props.onGolden).not.toHaveBeenCalled();
    expect(props.onGroupSale).not.toHaveBeenCalled();
  });

  it('a branch selling the gift with no Golden Ticket Entry on sale today still sells it from its own card', () => {
    const props = door({ campaigns: withoutGolden });
    press(cardNamed('ZZ TEST Gift Voucher'));
    expect(byTestId('campaign-golden-gift')).not.toBeNull();
    press(byTestId('golden-gift-confirm'));
    expect(props.onGoldenGiftSale).toHaveBeenCalledWith(giftItem, 1);
  });
});

describe('a branch without the gift item', () => {
  it('the Golden Ticket opens the entry straight away, as before, with no sale offered', () => {
    door({ goldenGift: null });
    expect(byTestId('campaign-golden-gift-note')).toBeNull();
    press(cardNamed('ZZ TEST Golden'));
    expect(byTestId('campaign-golden-choice')).toBeNull();
    expect(byTestId('campaign-golden')).not.toBeNull();
  });

  it('and no gift card is added to a list without the Golden Ticket', () => {
    door({ campaigns: withoutGolden, goldenGift: null });
    expect(host.querySelectorAll('[data-testid="campaign-card"]')).toHaveLength(1);
  });
});

describe('finding the gift item, and the Shop’s grid', () => {
  it('the gift is found by the voucher its sale mints, never by its name; a retired one is not offered', () => {
    expect(goldenGiftItem([plush, giftItem])).toBe(giftItem);
    expect(goldenGiftItem([plush, merch({ id: 'p-named', name: 'Golden Ticket' })])).toBeNull();
    expect(goldenGiftItem([{ ...giftItem, active: false }])).toBeNull();
    expect(goldenGiftItem([merch({ id: 'p-other', name: 'ZZ TEST Other', soldVoucherCode: 'zz-other' })])).toBeNull();
  });

  it('the Shop’s grid leaves out an item sold from Campaigns, and only that one', () => {
    expect(shopListedItems([plush, giftItem])).toEqual([plush]);
    expect(shopListedItems([plush, { ...giftItem, campaignOnly: false }])).toHaveLength(2);
  });

  it('the menu read’s flags reach the till’s shop item; an ordinary item carries neither', () => {
    const product = (over: Partial<ApiProduct>): ApiProduct => ({
      id: 'p', kind: 'merch', code: null, categoryId: null, name: 'ZZ TEST', description: null, priceSatang: 150_000,
      priceWeekendSatang: null, costSatang: null, prepStationOverride: null, taxCategoryOverride: null, translations: null,
      sku: null, stockItemId: null, sortOrder: 0, active: true, archivedAt: null, linkedModifierGroupIds: [], ...over,
    });
    const mapped = mapMenu({
      categories: [], modifierGroups: [], products: [
        product({ id: 'p-gift', campaignOnly: true, soldVoucherCode: GOLDEN_TICKET_DEFINITION_CODE }),
        product({ id: 'p-plush', priceSatang: 35_000, campaignOnly: false, soldVoucherCode: null }),
      ],
    });
    const byId = new Map(mapped.merchItems.map((m) => [m.id, m]));
    expect(byId.get('p-gift')).toMatchObject({ campaignOnly: true, soldVoucherCode: GOLDEN_TICKET_DEFINITION_CODE, price: { weekday: 1500 } });
    expect(byId.get('p-plush')?.campaignOnly).toBeUndefined();
    expect(byId.get('p-plush')?.soldVoucherCode).toBeUndefined();
    mapMenu({ categories: [], modifierGroups: [], products: [] });
  });

  it('the hand-over to the Shop is taken once, its count kept within one to the most a sale takes', () => {
    setCampaignShopSale({ branchId: 'b-1', item: giftItem, quantity: 2 });
    expect(takeCampaignShopSale()).toEqual({ branchId: 'b-1', item: giftItem, quantity: 2 });
    expect(takeCampaignShopSale()).toBeNull();
    setCampaignShopSale({ item: giftItem, quantity: 0 });
    expect(takeCampaignShopSale()?.quantity).toBe(1);
    setCampaignShopSale({ item: giftItem, quantity: 999 });
    expect(takeCampaignShopSale()?.quantity).toBe(GOLDEN_GIFT_MAX);
  });
});

/**
 * The pages need the whole till to drive; what is pinned here is the wiring
 * that makes the door's sale the Shop's own sale.
 */
describe('the wiring: the door hands the Shop its sale, and the Shop sells it as its own', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const source = (path: string) => readFileSync(join(here, '..', 'src', path), 'utf8');
  const till = source('pages/Till.tsx');
  const shop = source('pages/MerchStation.tsx');

  it('the till finds the gift by its link, prices it as the Shop does, and opens the Shop with it', () => {
    expect(till).toContain('const giftItem = goldenGiftItem(getActiveMerchItems());');
    expect(till).toContain('unitTHB: merchLineTotal(giftItem, 1)');
    expect(till).toContain("setCampaignShopSale({ branchId: apiBranchIdForSlug(branch.id) ?? undefined, item, quantity });");
    expect(till).toContain("navigate('/merch-station');");
  });

  it('the Shop takes it once onto a guest sale at its own line price, and its grid and scanner list only what it lists', () => {
    expect(shop).toContain('const handoff = takeCampaignShopSale();');
    expect(shop).toContain('loadBand(null);');
    expect(shop).toContain('setCart([{ id: `mline-${lineCounter++}`, merchItem: item, qty, lineTotal: merchLineTotal(item, qty) }]);');
    expect(shop).toContain('<MerchGrid items={shopGridItems}');
    expect(shop).toContain('const item = shopGridItems.find((m) => m.id === scan.line.productId);');
  });
});
