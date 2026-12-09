import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addOnUnitPrice, bridgeCartOf } from '@oto/shared';
import { priceOfflineSale, readOfflineCatalogue } from '../src/offline-pricing';

/**
 * SCRUM-1203 — A TICKET'S ADD-ON ON THE BOX IS PRICED BY THE DAY RULE.
 *
 * The till rings a catalogue add-on at today's weekday or weekend price; the
 * box priced it at the weekday price only, so on a Saturday or a holiday an
 * offline sale with an add-on whose two prices differ was refused as "priced
 * differently". The box now resolves the pair through the same shared
 * function as the platform (`addOnUnitPrice`). Invented test data only.
 */

const PACKAGE = '018f0000-0000-7000-8000-0000000b0001';
const ADD_ON = '018f0000-0000-7000-8000-0000000b0002';
const LINE = '018f0000-0000-7000-8000-0000000b0003';
const prices = { tourist: { weekday: 40_000, weekend: 50_000 } };
const addOnRow = { priceSatang: 10_000, priceWeekendSatang: 15_000 };

const copy = readOfflineCatalogue({
  items: [
    {
      version: 'cat-zz-addon',
      packages: [
        { id: PACKAGE, name: 'ZZ TEST 2 Hours', prices, adultRules: null, freebies: null, active: true, archivedAt: null, gateAccess: true },
      ],
      categories: [],
      products: [
        { id: ADD_ON, kind: 'addon', name: 'ZZ TEST Locker', code: null, ...addOnRow, categoryId: null, taxCategoryOverride: null, prepStationOverride: null, variants: [], active: true, archivedAt: null },
      ],
      modifierGroups: [],
      modifierOptions: [],
      modifierLinks: [],
      tiers: [{ code: 'tourist', isDefault: true, archivedAt: null }],
      holidays: [{ name: 'ZZ TEST Holiday', startsOn: '2026-11-05', endsOn: '2026-11-05' }],
      taxConfig: {
        config: {
          rates: [{ id: 'vat', name: 'VAT', percent: 7 }],
          categoryRules: [
            { category: 'tickets', taxRateId: 'vat', taxMode: 'inclusive' },
            { category: 'addons', taxRateId: 'vat', taxMode: 'inclusive' },
          ],
          discountPlacement: 'before_tax',
        },
      },
    },
  ],
})!;

/** The till's figure: the ticket at the day's rate plus the add-on's day price, as `setAddOnQty` rings it. */
const tillLineTotal = (mode: 'weekday' | 'weekend') =>
  prices.tourist[mode] + (mode === 'weekend' ? addOnRow.priceWeekendSatang : addOnRow.priceSatang);

const priceOn = (isoNoonUtc: string, mode: 'weekday' | 'weekend') =>
  priceOfflineSale(
    copy,
    bridgeCartOf({
      tier: 'tourist',
      lines: [{ id: LINE, packageId: PACKAGE, kids: 1, adults: 0, addOns: [{ id: ADD_ON, quantity: 1 }], lineTotalSatang: tillLineTotal(mode) }],
    }),
    { now: new Date(isoNoonUtc), timezone: 'Asia/Bangkok', businessDayStart: '00:00:00', memberTier: null },
  );

test('on a Wednesday the box prices the add-on at its weekday price, as the till does', () => {
  const quote = priceOn('2026-11-04T05:00:00.000Z', 'weekday');
  assert.equal(quote.totals.subtotal, 40_000 + 10_000);
  assert.equal(addOnUnitPrice(addOnRow, 'weekday'), 10_000);
});

test('on a Saturday the box prices the add-on at its weekend price, as the till does', () => {
  const quote = priceOn('2026-11-07T05:00:00.000Z', 'weekend');
  assert.equal(quote.totals.subtotal, 50_000 + 15_000);
});

test('on a weekday inside a holiday range the box prices the add-on at its weekend price', () => {
  const quote = priceOn('2026-11-05T05:00:00.000Z', 'weekend');
  assert.equal(quote.totals.subtotal, 50_000 + 15_000);
});
