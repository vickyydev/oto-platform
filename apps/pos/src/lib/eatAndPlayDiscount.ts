import type { Discount, ManualDiscount } from '@/types';

/**
 * SCRUM-1205 — whether a discount the ticket till holds would come off one of
 * the order's Eat & Play passes, read as the till reads it when a discount is
 * added (`Till.tsx`): a manual discount on the whole order or on a pass, or a
 * code that is not a free item. The platform refuses such a sale
 * (`EAT_AND_PLAY_NO_DISCOUNT`), but a pass added AFTER the discount slips past
 * the check made when the discount was added. Online the platform's quote
 * says so; on the box lane nothing would until the queued sale replays, so the
 * till holds Pay and says why (`EAT_AND_PLAY_DISCOUNT_OFFLINE`).
 */
export function tillDiscountReachesEatAndPlay(input: {
  eatAndPlayLineIds: ReadonlySet<string>;
  manualDiscounts: readonly Pick<ManualDiscount, 'scope' | 'targetLineId'>[];
  promoCodes: readonly Pick<Discount, 'type'>[];
}): boolean {
  if (input.eatAndPlayLineIds.size === 0) return false;
  const reaches = (md: Pick<ManualDiscount, 'scope' | 'targetLineId'>) =>
    md.scope !== 'line' || !md.targetLineId || input.eatAndPlayLineIds.has(md.targetLineId);
  return input.manualDiscounts.some(reaches) || input.promoCodes.some((code) => code.type !== 'free_item');
}

/** What the ticket till says beside a held Pay on the box lane. */
export const EAT_AND_PLAY_DISCOUNT_OFFLINE =
  'Eat & Play passes take no discount. Remove the discount, or put it on another line of this order, to take payment.';
