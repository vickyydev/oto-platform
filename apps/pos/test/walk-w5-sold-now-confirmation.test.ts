import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TicketCampaign } from '@oto/shared';
import type { ApiIssuedVoucher } from '@/api/history';
import { SoldVoucherCodes } from '@/components/till/SoldVoucherCodes';
import { buildGoldenLine } from '@/lib/campaigns';
import { buildCreditGrants } from '@/lib/sale';
import type { TicketType } from '@/types';

/**
 * SELL AND ENTER NOW: the Golden Ticket bought on this sale is used by this
 * same sale, so the confirmation never asks staff to hand its code over and
 * never lists it as an item to collect; it says the ticket was bought and used
 * on this sale. A Golden Ticket sold for later is unchanged. Invented test data.
 */

Object.assign(globalThis, { React });

const markup = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

const voucher = (over: Partial<ApiIssuedVoucher>): ApiIssuedVoucher => ({
  id: '018f0000-0000-7000-8000-0000000000a1',
  code: 'TVZZTEST0001',
  definitionCode: 'GOLDEN_TICKET',
  nameEn: 'Golden Ticket',
  productId: null,
  status: 'issued',
  issuedAt: '2026-12-09T10:00:00.000Z',
  expiresAt: null,
  ...over,
});

const campaign: TicketCampaign = {
  name: 'ZZ TEST Golden Ticket Entry', mode: 'standard', validFrom: null, validUntil: null,
  voucherRequired: true, fixedTier: null, goldenOption: 'child_adult',
};
const golden = {
  id: 't-zz-w5', name: 'ZZ TEST Golden child_adult', durationLabel: 'Full Day', hours: 8,
  prices: { tourist: { weekday: 0, weekend: 0 } },
  adultRules: { tourist: { kind: 'free_adults', freeAdults: 1, overflow: 'same_as_kid' } },
  campaign,
  freebies: [{ id: 'campaign-golden-socks', kind: 'addon' as const, addOnId: 'a-socks', quantity: 1, tiers: [] }],
} as TicketType;
const giftItem = { id: '018f0000-0000-7000-8000-00000000a01d', name: 'ZZ TEST Golden Gift', active: true, price: { weekday: 1500, weekend: 1500 } };

describe('W5 — the confirmation after sell and enter now', () => {
  it('a ticket used on its own sale: "bought and used on this sale", no code to hand over', () => {
    const html = markup(createElement(SoldVoucherCodes, { vouchers: [voucher({ status: 'redeemed', usedOnIssuingSale: true })] }));
    expect(html).toContain('bought and used on this sale');
    expect(html).not.toContain('Give this code');
    expect(html).not.toContain('TVZZTEST0001');
  });

  it('a ticket sold for later still gives its code to the family', () => {
    const html = markup(createElement(SoldVoucherCodes, { vouchers: [voucher({ usedOnIssuingSale: false })] }));
    expect(html).toContain('TVZZTEST0001');
    expect(html).toContain('Give this code to the family');
    expect(html).not.toContain('bought and used on this sale');
  });

  it('the Golden Ticket on the entry line is not an item to collect; other items still are', () => {
    const line = buildGoldenLine(golden, 'tourist', 'zz-w5', { item: giftItem, unitTHB: 1500 });
    const withGlow = { ...line, addOns: [...line.addOns, { id: 'zz-glow', name: 'ZZ TEST Glow Band', price: 60, quantity: 1 }] };
    const labels = buildCreditGrants([withGlow]).filter((g) => g.type === 'item').map((g) => g.label);
    expect(labels).not.toContain('ZZ TEST Golden Gift');
    expect(labels).toContain('ZZ TEST Glow Band');
    expect(labels).toContain('Regular Socks');
    // Sold for later through the Shop, the gift item is the sale's item, as before.
    const shopLine = { ...withGlow, goldenSoldNow: undefined };
    expect(buildCreditGrants([shopLine]).map((g) => g.label)).toContain('ZZ TEST Golden Gift');
  });
});
