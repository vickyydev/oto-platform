import { describe, expect, it } from 'vitest';
import { tillDiscountReachesEatAndPlay } from '@/lib/eatAndPlayDiscount';

/**
 * SCRUM-1205 — on the box lane the ticket till holds Pay while a discount it
 * holds would come off an Eat & Play pass (one added after the discount), so a
 * sale the platform refuses (`EAT_AND_PLAY_NO_DISCOUNT`) is never queued.
 */
const PASS = new Set(['line-pass']);

describe('tillDiscountReachesEatAndPlay', () => {
  it('is false with no Eat & Play pass on the order, whatever the discount', () => {
    expect(
      tillDiscountReachesEatAndPlay({
        eatAndPlayLineIds: new Set(),
        manualDiscounts: [{ scope: 'order' }],
        promoCodes: [{ type: 'percent' }],
      }),
    ).toBe(false);
  });

  it('is false with a pass and no discount', () => {
    expect(tillDiscountReachesEatAndPlay({ eatAndPlayLineIds: PASS, manualDiscounts: [], promoCodes: [] })).toBe(false);
  });

  it('is true for a whole-order manual discount, or one on the pass', () => {
    expect(tillDiscountReachesEatAndPlay({ eatAndPlayLineIds: PASS, manualDiscounts: [{ scope: 'order' }], promoCodes: [] })).toBe(true);
    expect(
      tillDiscountReachesEatAndPlay({
        eatAndPlayLineIds: PASS,
        manualDiscounts: [{ scope: 'line', targetLineId: 'line-pass' }],
        promoCodes: [],
      }),
    ).toBe(true);
  });

  it('is false for a manual discount on another line', () => {
    expect(
      tillDiscountReachesEatAndPlay({
        eatAndPlayLineIds: PASS,
        manualDiscounts: [{ scope: 'line', targetLineId: 'line-regular' }],
        promoCodes: [],
      }),
    ).toBe(false);
  });

  it('is true for a money-off code and false for a free-item code', () => {
    expect(tillDiscountReachesEatAndPlay({ eatAndPlayLineIds: PASS, manualDiscounts: [], promoCodes: [{ type: 'fixed' }] })).toBe(true);
    expect(tillDiscountReachesEatAndPlay({ eatAndPlayLineIds: PASS, manualDiscounts: [], promoCodes: [{ type: 'free_item' }] })).toBe(false);
  });
});
