import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bridgeCartOf, groupAdultRules, priceCartLine, type PricingContext, type TicketCartLine } from '@oto/shared';
import { offlineLedgerLines, priceOfflineSale, readOfflineCatalogue } from '../src/offline-pricing';

/**
 * SCRUM-1203 — A CAMPAIGN TICKET PRICES OFFLINE EXACTLY AS ONLINE.
 *
 * The box's copy of the catalogue dropped each ticket's campaign, so an
 * offline counter priced a campaign line as a regular ticket:
 *   - a School or International group's accompanying adults cost the child
 *     price, and the sale was refused with "refresh the catalogue", which never
 *     helps; a group's bands took the group ticket's own gate access, not the
 *     regular same-length ticket's the platform gives them;
 *   - a fixed-rate campaign (Thai Kid Voucher, thai rate) was priced at the
 *     walk-in's rate, so its adults followed the wrong rate's rule;
 *   - a Golden Ticket Child + Drop-Off charged its drop-off, which the
 *     platform includes at ฿0.
 * Each case below is the till's own figure for the line, priced with the
 * campaign as the till and the platform price it. Invented test data only.
 */

const GROUP = '018f0000-0000-7000-8000-0000000e0001';
const THAI = '018f0000-0000-7000-8000-0000000e0002';
const REGULAR_FULL = '018f0000-0000-7000-8000-0000000e0003';
const GOLDEN_DROP = '018f0000-0000-7000-8000-0000000e0004';
const LINE = '018f0000-0000-7000-8000-0000000e0010';
const SALE = '018f0000-0000-7000-8000-0000000e0020';
const NOON = new Date('2026-11-04T05:00:00.000Z'); // a Wednesday at the branch

const campaignOf = (over: Record<string, unknown>) => ({
  name: 'ZZ TEST Campaign', mode: 'standard', voucherRequired: false, fixedTier: null, goldenOption: null,
  validFrom: null, validUntil: null, ...over,
});
const groupPrices = { tourist: { weekday: 40_000, weekend: 40_000 }, thai: { weekday: 40_000, weekend: 40_000 } };
const thaiPrices = { tourist: { weekday: 90_000, weekend: 90_000 }, thai: { weekday: 20_000, weekend: 20_000 } };
// The regular 2-hour ticket's adult rule the Thai Kid Voucher copies: one free adult at the thai rate only.
const thaiAdultRules = {
  tourist: { kind: 'set_price', price: { weekday: 35_000, weekend: 35_000 } },
  thai: { kind: 'free_adults', freeAdults: 1, overflow: 'same_as_kid' },
};

const copy = readOfflineCatalogue({
  items: [
    {
      version: 'cat-zz-campaigns',
      packages: [
        {
          id: GROUP, name: 'ZZ TEST School Admission Ticket', prices: groupPrices, adultRules: null, freebies: null,
          active: true, archivedAt: null, gateAccess: false, hours: 8, durationLabel: 'Full Day',
          campaign: campaignOf({ name: 'ZZ TEST School Admission Ticket', mode: 'group' }),
        },
        {
          id: REGULAR_FULL, name: 'ZZ TEST Full Day', prices: groupPrices, adultRules: null, freebies: null,
          active: true, archivedAt: null, gateAccess: true, hours: 8, durationLabel: 'Full Day', campaign: null,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: THAI, name: 'ZZ TEST Thai Kid Voucher 2 Hours', prices: thaiPrices, adultRules: thaiAdultRules, freebies: null,
          active: true, archivedAt: null, gateAccess: true, hours: 2, durationLabel: '2 Hours',
          campaign: campaignOf({ name: 'ZZ TEST Thai Kid Voucher', voucherRequired: true, fixedTier: 'thai' }),
        },
        {
          id: GOLDEN_DROP, name: 'ZZ TEST Golden Ticket Child + Drop-Off', prices: { tourist: { weekday: 0, weekend: 0 }, thai: { weekday: 0, weekend: 0 } },
          adultRules: null, freebies: null, active: true, archivedAt: null, gateAccess: true, hours: 8, durationLabel: 'Full Day',
          campaign: campaignOf({ name: 'ZZ TEST Golden Ticket Entry', voucherRequired: true, goldenOption: 'child_dropoff' }),
        },
      ],
      categories: [], products: [], modifierGroups: [], modifierOptions: [], modifierLinks: [],
      tiers: [{ code: 'tourist', isDefault: true, archivedAt: null }, { code: 'thai', isDefault: false, archivedAt: null }],
      holidays: [],
      taxConfig: {
        config: {
          rates: [{ id: 'vat', name: 'VAT', percent: 7 }],
          categoryRules: [
            { category: 'tickets', taxRateId: 'vat', taxMode: 'inclusive' },
            { category: 'drop_off', taxRateId: 'vat', taxMode: 'inclusive' },
          ],
          discountPlacement: 'before_tax',
        },
      },
    },
  ],
})!;

const weekday: PricingContext = { mode: 'weekday', socks: { addOnId: 'x', price: 0, label: 'Socks' } };
const context = { now: NOON, timezone: 'Asia/Bangkok', businessDayStart: '00:00:00', memberTier: null };

/** The till's figure for a line, priced by the shared engine with the campaign applied as the till applies it. */
const tillFigure = (line: Partial<TicketCartLine> & Pick<TicketCartLine, 'package' | 'tier' | 'kids' | 'adults'>) =>
  priceCartLine({ id: LINE, packageId: 'x', socks: 0, addOns: [], lineTotal: 0, ...line } as TicketCartLine, weekday);

test('a school group with 20 children and 2 accompanying adults sells offline at 20 children’s price', () => {
  const figure = tillFigure({ package: { prices: groupPrices, adultRules: groupAdultRules(['tourist', 'thai']) }, tier: 'tourist', kids: 20, adults: 2 });
  assert.equal(figure, 20 * 40_000);
  const priced = priceOfflineSale(
    copy,
    bridgeCartOf({ tier: 'tourist', lines: [{ id: LINE, packageId: GROUP, kids: 20, adults: 2, lineTotalSatang: figure }] }),
    context,
  );
  assert.equal(priced.totals.subtotal, 20 * 40_000);
  // Its bands take the regular same-length ticket's gate access, as online.
  const ledger = offlineLedgerLines(SALE, copy, priced, null);
  assert.ok(ledger.length > 0);
  for (const row of ledger) assert.equal(row.gateAccess, true, row.kind);
});

test('a Thai Kid Voucher line is priced at its fixed thai rate for a walk-in, its adult by the thai rule', () => {
  const figure = tillFigure({ package: { prices: thaiPrices, adultRules: thaiAdultRules as never }, tier: 'thai', kids: 1, adults: 1 });
  assert.equal(figure, 20_000);
  const priced = priceOfflineSale(
    copy,
    bridgeCartOf({ tier: 'tourist', lines: [{ id: LINE, packageId: THAI, kids: 1, adults: 1, lineTotalSatang: figure }] }),
    context,
  );
  assert.equal(priced.totals.subtotal, 20_000);
  assert.equal(priced.cartLines[0]!.tier, 'thai');
});

test('a Golden Ticket Child + Drop-Off includes its drop-off at ฿0 offline, as online', () => {
  const priced = priceOfflineSale(
    copy,
    bridgeCartOf({
      tier: 'tourist',
      lines: [{ id: LINE, packageId: GOLDEN_DROP, kids: 1, adults: 0, serviceFee: { label: 'Drop-off service', amountSatang: 30_000 }, lineTotalSatang: 0 }],
    }),
    context,
  );
  assert.equal(priced.totals.subtotal, 0);
});
