import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { TicketCampaign } from '@oto/shared';
import { OrderSummary } from '@/components/till/OrderSummary';
import { buildGoldenLine, FREE_SOCKS_NONE_IN_STOCK, freeSocksNoneInStock } from '@/lib/campaigns';
import { cartStockShortfalls } from '@/lib/stockPrecheck';
import { getAddOns } from '@/store/catalogStore';
import type { CartLine, TicketType } from '@/types';

// The order panel reads the shelf through `socksInStock`; here the shelf is empty.
vi.mock('@/lib/stockPrecheck', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/stockPrecheck')>()),
  socksInStock: () => 0,
}));

/**
 * FREE SOCKS OUT OF STOCK NEVER BLOCK A GOLDEN TICKET. The ticket's free pair
 * goes on the line only as far as the shelf holds it: with none on the shelf
 * the line carries no socks (nothing taken from stock, nothing for the stock
 * guard to refuse), the panel says plainly that none are given, and the
 * socks counter stays there for staff. Invented test data.
 */

Object.assign(globalThis, { React });

const markup = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

const campaign = (goldenOption: 'child_adult' | 'child_dropoff'): TicketCampaign => ({
  name: 'ZZ TEST Golden Ticket Entry', mode: 'standard', validFrom: null, validUntil: null,
  voucherRequired: true, fixedTier: null, goldenOption,
});
const freeSocks = [{ id: 'campaign-golden-socks', kind: 'addon' as const, addOnId: 'a-socks', quantity: 1, tiers: [] }];
const golden = (id: string, option: 'child_adult' | 'child_dropoff', freebies: TicketType['freebies'] | null = freeSocks): TicketType => ({
  id, name: `ZZ TEST Golden ${option}`, durationLabel: 'Full Day', hours: 8,
  prices: { tourist: { weekday: 0, weekend: 0 }, thai: { weekday: 0, weekend: 0 } },
  adultRules: { tourist: { kind: 'free_adults', freeAdults: 1, overflow: 'same_as_kid' } },
  campaign: campaign(option), freebies: freebies ?? undefined,
} as TicketType);

function panel(lines: CartLine[]): string {
  const props = {
    tier: 'tourist', lines, discounts: [], manualDiscounts: [], onUpdateLine: () => {}, onRemoveLine: () => {},
    onRemoveDiscount: () => {}, onAddManualDiscount: () => {}, onRemoveManualDiscount: () => {}, onPay: () => {},
    onCancel: () => {}, canPay: true,
  } as Parameters<typeof OrderSummary>[0];
  return markup(createElement(OrderSummary, props));
}

const giftItem = { id: '018f0000-0000-7000-8000-00000000a01d', name: 'ZZ TEST Golden Gift', active: true, price: { weekday: 1500, weekend: 1500 } };

describe('W3 — free socks out of stock', () => {
  it('an empty shelf: the Golden line carries no socks, costs the same, and nothing is short', () => {
    for (const option of ['child_adult', 'child_dropoff'] as const) {
      const redeemed = buildGoldenLine(golden(`t-zz-${option}`, option), 'tourist', `zz-${option}`, null, 0);
      expect(redeemed.socks).toBe(0);
      expect(redeemed.lineTotal).toBe(0);
      const soldNow = buildGoldenLine(golden(`t-zz-now-${option}`, option), 'tourist', `zz-now-${option}`, { item: giftItem, unitTHB: 1500 }, 0);
      expect(soldNow.socks).toBe(0);
      expect(soldNow.lineTotal).toBe(1500);
      expect(cartStockShortfalls([redeemed, soldNow], getAddOns())).toEqual([]);
    }
  });

  it('the panel says plainly that none are given, and keeps the socks counter', () => {
    const line = buildGoldenLine(golden('t-zz-say', 'child_adult'), 'tourist', 'zz-say', null, 0);
    expect(freeSocksNoneInStock(line, 0)).toBe(true);
    const html = panel([line]);
    expect(html).toContain(FREE_SOCKS_NONE_IN_STOCK);
    expect(html).toContain('Regular Socks');
  });

  it('a shelf with socks: the free pair is on the line as before, and nothing is said', () => {
    const line = buildGoldenLine(golden('t-zz-stock', 'child_adult'), 'tourist', 'zz-stock', null, 5);
    expect(line.socks).toBe(1);
    expect(freeSocksNoneInStock(line, 5)).toBe(false);
    // Unknown stock (the default) is not an empty shelf.
    expect(buildGoldenLine(golden('t-zz-unknown', 'child_adult'), 'tourist', 'zz-unknown').socks).toBe(1);
  });

  it('a ticket with no free socks says nothing about socks', () => {
    const bare = buildGoldenLine(golden('t-zz-bare', 'child_adult', []), 'tourist', 'zz-bare', null, 0);
    expect(freeSocksNoneInStock(bare, 0)).toBe(false);
    expect(panel([bare])).not.toContain(FREE_SOCKS_NONE_IN_STOCK);
  });
});
