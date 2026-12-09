import { describe, expect, it } from 'vitest';
import { addOnUnitPrice } from '@oto/shared';
import { apiProductToAddOn } from '@/api/menu';
import { setAddOnQty } from '@/lib/pricing';

/**
 * SCRUM-1203 — THE TILL AND THE PLATFORM PRICE A TICKET'S ADD-ON ALIKE.
 *
 * The till rings a catalogue add-on at the day's rate (`setAddOnQty` resolves
 * the product's weekday/weekend pair at the mode the branch's pricing resolver
 * gives: weekend on a Saturday, a Sunday or a holiday). The platform and the box
 * price the same product through `addOnUnitPrice`. This holds the two to one
 * figure on each kind of day; `apps/api/test/s1203-addon-day-price.test.ts`
 * proves the platform takes the till's figure on a Wednesday, a Saturday and a
 * holiday. Invented test data only.
 */

const row = {
  id: '018f0000-0000-7000-8000-0000000c0001',
  name: 'ZZ TEST Locker',
  priceSatang: 10_000,
  priceWeekendSatang: 15_000,
};

describe('a ticket add-on with a weekend price', () => {
  for (const mode of ['weekday', 'weekend'] as const) {
    it(`is the same figure on the till and the platform at ${mode} rates`, () => {
      const addOn = apiProductToAddOn(row as never);
      const [rung] = setAddOnQty([], [addOn], row.id, 1, undefined, mode);
      expect(Math.round(rung!.price * 100)).toBe(addOnUnitPrice(row, mode));
    });
  }

  it('without a weekend price costs its weekday price at the weekend on both', () => {
    const plain = { ...row, priceWeekendSatang: null };
    const [rung] = setAddOnQty([], [apiProductToAddOn(plain as never)], row.id, 1, undefined, 'weekend');
    expect(Math.round(rung!.price * 100)).toBe(addOnUnitPrice(plain, 'weekend'));
    expect(addOnUnitPrice(plain, 'weekend')).toBe(10_000);
  });
});
