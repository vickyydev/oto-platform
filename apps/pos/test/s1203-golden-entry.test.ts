import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TicketCampaign } from '@oto/shared';
import { OrderSummary } from '@/components/till/OrderSummary';
import { buildGoldenLine } from '@/lib/campaigns';
import { computeLineTotal, lineExtrasCharge, lineFreeNotes } from '@/lib/pricing';
import type { CartLine, TicketType } from '@/types';

/**
 * SCRUM-1203 — GOLDEN TICKET ENTRY ON THE ORDER PANEL: the line is one child
 * with one adult, or one child, so its people have no + or -; the free pair of
 * child socks the ticket gives is on the line, shown the panel's way for a
 * ticket's free items, and more paid socks stay possible. Invented test data.
 */

// The screens are compiled with the classic JSX runtime, as the unit runner has no React plugin.
Object.assign(globalThis, { React });

const markup = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

const campaign = (goldenOption: 'child_adult' | 'child_dropoff'): TicketCampaign => ({
  name: 'ZZ TEST Golden Ticket Entry', mode: 'standard', validFrom: null, validUntil: null,
  voucherRequired: true, fixedTier: null, goldenOption,
});
// The ticket's free items as the set-up script writes them: one pair of the
// counter's socks, every rate.
const freeSocks = [{ id: 'campaign-golden-socks', kind: 'addon' as const, addOnId: 'a-socks', quantity: 1, tiers: [] }];
const golden = (id: string, option: 'child_adult' | 'child_dropoff', freebies: TicketType['freebies'] | null = freeSocks): TicketType => ({
  id, name: `ZZ TEST Golden ${option}`, durationLabel: 'Full Day', hours: 8,
  prices: { tourist: { weekday: 0, weekend: 0 }, thai: { weekday: 0, weekend: 0 } },
  adultRules: { tourist: { kind: 'free_adults', freeAdults: 1, overflow: 'same_as_kid' } },
  campaign: campaign(option), freebies: freebies ?? undefined,
} as TicketType);
const regular: TicketType = {
  id: 't-zz-regular', name: 'ZZ TEST 2 Hours', durationLabel: '2 Hours', hours: 2,
  prices: { tourist: { weekday: 500, weekend: 500 } },
} as TicketType;

function panel(lines: CartLine[]): string {
  const props = {
    tier: 'tourist', lines, discounts: [], manualDiscounts: [], onUpdateLine: () => {}, onRemoveLine: () => {},
    onRemoveDiscount: () => {}, onAddManualDiscount: () => {}, onRemoveManualDiscount: () => {}, onPay: () => {},
    onCancel: () => {}, canPay: true,
  } as Parameters<typeof OrderSummary>[0];
  return markup(createElement(OrderSummary, props));
}

describe('SCRUM-1203 — the Golden Ticket line on the order panel', () => {
  it('Child + Adult: one kid and one adult, "included", no + or - on either', () => {
    const line = buildGoldenLine(golden('t-zz-ga', 'child_adult'), 'tourist', 'zz-ga');
    const html = panel([line]);
    expect(html).toContain('data-testid="qty-fixed-Kids"');
    expect(html).toContain('data-testid="qty-fixed-Adults"');
    expect(html).not.toContain('aria-label="Add one Kids"');
    expect(html).not.toContain('aria-label="Remove one Kids"');
    expect(html).not.toContain('aria-label="Add one Adults"');
    // Socks stay a counter: more pairs can be paid for.
    expect(html).toContain('aria-label="Add one Regular Socks"');
  });

  it('a child left with us: one kid, no Adults row', () => {
    const line = buildGoldenLine(golden('t-zz-gd', 'child_dropoff'), 'tourist', 'zz-gd');
    const html = panel([line]);
    expect(html).toContain('data-testid="qty-fixed-Kids"');
    expect(html).not.toContain('data-testid="qty-fixed-Adults"');
    expect(html).not.toContain('aria-label="Add one Adults"');
  });

  it('a regular ticket keeps its + and -, as before', () => {
    const priced = { ticketType: regular, tier: 'tourist', kids: 1, adults: 1, socks: 0, addOns: [] };
    const html = panel([{ id: 'zz-reg', ...priced, lineTotal: computeLineTotal(priced) }]);
    expect(html).not.toContain('qty-fixed-');
    expect(html).toContain('aria-label="Add one Kids"');
    expect(html).toContain('aria-label="Add one Adults"');
  });
});

describe('SCRUM-1203 — the Golden Ticket\'s free child socks', () => {
  it('the line carries the free pair at ฿0, shown as "1 free"', () => {
    for (const option of ['child_adult', 'child_dropoff'] as const) {
      const line = buildGoldenLine(golden(`t-zz-${option}`, option), 'tourist', `zz-${option}`);
      expect(line.socks).toBe(1);
      expect(line.lineTotal).toBe(0);
      expect(lineFreeNotes(line).socks).toBe('1 free');
      expect(lineExtrasCharge(line, 60).socks.amount).toBe(0);
      expect(panel([line])).toContain('1 free');
    }
  });

  it('a second pair is paid for; a ticket with no free socks set carries none, as before', () => {
    const line = buildGoldenLine(golden('t-zz-two', 'child_adult'), 'tourist', 'zz-two');
    const two = { ...line, socks: 2 };
    expect(lineExtrasCharge(two, 60).socks.amount).toBe(60);
    const bare = buildGoldenLine(golden('t-zz-bare', 'child_adult', null), 'tourist', 'zz-bare');
    expect(bare.socks).toBe(0);
    expect(bare.lineTotal).toBe(0);
  });
});

describe('SCRUM-1203 — sell and enter now: the Golden Ticket rung up on its own entry line', () => {
  const giftItem = { id: '018f0000-0000-7000-8000-00000000a01d', name: 'ZZ TEST Golden Gift', active: true, price: { weekday: 1500, weekend: 1500 } };

  it('the line carries the Golden Ticket as an add-on at its price, says it is sold now, and asks for no ticket collected', () => {
    const line = buildGoldenLine(golden('t-now', 'child_adult'), 'tourist', 'l-now', { item: giftItem, unitTHB: 1500 });
    expect(line.goldenSoldNow).toBe(true);
    expect(line.voucherCollected).toBeUndefined();
    expect(line.addOns).toEqual([{ id: giftItem.id, name: 'ZZ TEST Golden Gift', price: 1500, quantity: 1 }]);
    expect(line.kids).toBe(1);
    expect(line.adults).toBe(1);
    // The entry and its free socks are ฿0: the line costs the Golden Ticket's price, once.
    expect(line.lineTotal).toBe(1500);
    expect(computeLineTotal(line)).toBe(1500);
    expect(panel([line])).toContain('ZZ TEST Golden Gift');
  });

  it('a child left with us: one child, no adult, the same price once', () => {
    const line = buildGoldenLine(golden('t-now-drop', 'child_dropoff'), 'tourist', 'l-now-drop', { item: giftItem, unitTHB: 1500 });
    expect(line.adults).toBe(0);
    expect(line.lineTotal).toBe(1500);
    expect(line.goldenSoldNow).toBe(true);
  });

  it('redeeming is unchanged: no add-on, the ticket collected, ฿0', () => {
    const line = buildGoldenLine(golden('t-redeem', 'child_adult'), 'tourist', 'l-redeem');
    expect(line.goldenSoldNow).toBeUndefined();
    expect(line.voucherCollected).toBe(true);
    expect(line.addOns).toEqual([]);
    expect(line.lineTotal).toBe(0);
  });
});
