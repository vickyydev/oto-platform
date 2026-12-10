import { describe, expect, it } from 'vitest';
import {
  isEatAndPlayCreditRule,
  oneDiscountHeldWords,
  oneDiscountRefusalWords,
  orderDiscountsOf,
  voucherEffectIsDiscount,
} from '../src/one-discount';

describe('SCRUM-1205 — what counts as an order’s discount', () => {
  it('counts a manual discount, a promo code, a staff benefit and a money-off voucher', () => {
    const found = orderDiscountsOf({
      manualDiscounts: [{ reason: 'Birthday' }],
      promoCodes: ['kids23'],
      voucher: { effectType: 'amount_off' },
      benefit: true,
    });
    expect(found.map((d) => d.kind)).toEqual(['manual', 'benefit', 'voucher', 'promo']);
    expect(found[3]!.name).toBe('the promo code KIDS23');
  });

  it('a manual row named Staff benefit is the staff benefit', () => {
    expect(orderDiscountsOf({ manualDiscounts: [{ reason: 'Staff benefit' }] })).toEqual([
      { kind: 'benefit', name: 'the staff benefit' },
    ]);
  });

  it('a Golden Ticket, a hand-over prize and a credit voucher are not discounts', () => {
    for (const effectType of ['gift_ticket', 'hand_over', 'wallet_credit', null, undefined]) {
      expect(voucherEffectIsDiscount(effectType)).toBe(false);
      expect(orderDiscountsOf({ voucher: { effectType } })).toEqual([]);
    }
    for (const effectType of ['amount_off', 'percent_off', 'free_item', 'free_kids_ticket']) {
      expect(voucherEffectIsDiscount(effectType)).toBe(true);
    }
  });

  it('an empty cart holds none and the till says nothing', () => {
    expect(orderDiscountsOf({})).toEqual([]);
    expect(oneDiscountHeldWords([])).toBeNull();
  });

  it('says in plain words which discount the order has, and what two carry', () => {
    const one = orderDiscountsOf({ promoCodes: ['KIDS23'] });
    expect(oneDiscountHeldWords(one)).toBe(
      'An order takes one discount, and this one has the promo code KIDS23. Remove it to use another.',
    );
    const two = orderDiscountsOf({ manualDiscounts: [{ reason: 'Birthday' }], promoCodes: ['KIDS23'] });
    expect(oneDiscountRefusalWords(two)).toBe(
      'An order takes one discount. This one carries a manual discount and the promo code KIDS23: remove all but one and try again. Nothing was saved.',
    );
  });
});

describe('SCRUM-1205 — an Eat & Play pass', () => {
  it('is a ticket whose children earn food credit', () => {
    expect(isEatAndPlayCreditRule({ appliesTo: 'both', basis: 'full_price' })).toBe(true);
    expect(isEatAndPlayCreditRule({ appliesTo: 'kids', basis: 'fixed', value: 100 })).toBe(true);
  });

  it('a regular ticket giving credit to adults only, and a ticket with none, are not', () => {
    expect(isEatAndPlayCreditRule({ appliesTo: 'adults', basis: 'full_price' })).toBe(false);
    expect(isEatAndPlayCreditRule({ appliesTo: 'none', basis: 'full_price' })).toBe(false);
    expect(isEatAndPlayCreditRule(null)).toBe(false);
  });
});
