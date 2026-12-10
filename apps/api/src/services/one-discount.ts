import { and, eq, gt, inArray, notInArray } from 'drizzle-orm';
import { sale, saleAddition, saleDiscount, voucher, voucherDefinition, voucherRedemption } from '@oto/db';
import {
  cartUnits,
  discountReachesEatAndPlay,
  EAT_AND_PLAY_DISCOUNT_REFUSAL,
  EAT_AND_PLAY_NO_DISCOUNT_WORDS,
  isEatAndPlayCreditRule,
  type CartPromo,
  type ManualDiscount,
  type PricingContext,
  type TicketCartLine,
  ONE_DISCOUNT_REFUSAL,
  oneDiscountOnOrderWords,
  oneDiscountRefusalWords,
  orderDiscountsOf,
  type OrderDiscount,
} from '@oto/shared';
import { errors } from '../lib/errors';
import type { Exec } from './tx';

/**
 * SCRUM-1205 — ONE DISCOUNT PER ORDER, ENFORCED BY THE PLATFORM.
 *
 * `priceCart` calls these for every quote, every sale and every replayed
 * offline sale, before anything is written. A cart that breaks the rule is
 * refused in plain words and never repriced: the till's total and the
 * platform's stay the same arithmetic (`computeTicketCartTotals`, untouched)
 * for every cart with no discount or one. What counts as a discount is
 * `@oto/shared` `orderDiscountsOf`, which the till reads too.
 */

/** The discounts this cart carries; refused when there is more than one. */
export function assertOneDiscount(input: {
  manualDiscounts: readonly { reason?: string | null }[];
  benefit: boolean;
  voucherEffectType: string | null;
  promoCodes: readonly string[];
}): OrderDiscount[] {
  const discounts = orderDiscountsOf({
    manualDiscounts: input.manualDiscounts,
    benefit: input.benefit,
    voucher: input.voucherEffectType ? { effectType: input.voucherEffectType } : null,
    promoCodes: input.promoCodes,
  });
  if (discounts.length > 1) {
    throw errors.conflict(ONE_DISCOUNT_REFUSAL, oneDiscountRefusalWords(discounts), {
      discounts: discounts.map((d) => d.kind),
    });
  }
  return discounts;
}

/**
 * EAT & PLAY TAKES NO DISCOUNT ("its own price for every category; no campaign
 * discounts"). A discount aimed at the order's other lines — a line discount
 * on another ticket, a food or shop code — leaves the pass alone and stands.
 * One that would take money off an Eat & Play pass — a whole-order discount, a
 * ticket code, a line discount on the pass — is refused, and so is any
 * discount on an order holding nothing but Eat & Play: the engine has no way
 * to take a whole-order discount off every line but one, and making it one
 * would change the pricing the till and the platform share.
 */
export function assertEatAndPlayUndiscounted(
  discounts: readonly OrderDiscount[],
  cart: {
    lines: readonly TicketCartLine[];
    ctx: PricingContext;
    packages: ReadonlyMap<string, { creditRule: unknown }>;
    manualDiscounts: readonly ManualDiscount[];
    /** The promos that are the order's discount: a Golden Ticket's or a hand-over prize's is not. */
    promos: readonly CartPromo[];
  },
): void {
  if (discounts.length === 0) return;
  const eatAndPlayLineIds = new Set(
    cart.lines
      .filter(
        (line) =>
          // A pass sells people: an extra food credit line rides on the package but admits nobody.
          !line.promoItem && line.kids + line.adults > 0 && isEatAndPlayCreditRule(cart.packages.get(line.packageId)?.creditRule),
      )
      .map((line) => line.id),
  );
  if (eatAndPlayLineIds.size === 0) return;
  const reached = discountReachesEatAndPlay({
    units: cartUnits(cart.lines, cart.ctx),
    eatAndPlayLineIds,
    manualDiscounts: cart.manualDiscounts,
    promos: cart.promos,
    socksAddOnId: cart.ctx.socks.addOnId,
  });
  if (reached) {
    throw errors.conflict(EAT_AND_PLAY_DISCOUNT_REFUSAL, EAT_AND_PLAY_NO_DISCOUNT_WORDS, {
      cartLineIds: [...eatAndPlayLineIds],
    });
  }
}

/**
 * An EDIT ORDER ADDITION (SCRUM-1204) is part of the order it is added to, so
 * it may carry a discount only when that order carries none: the original sale
 * and every paid sale already added to it. A sale cancelled or refunded in
 * full gave its discount back with its money, so it no longer counts; a Golden
 * Ticket's entry and a code that took nothing are not discounts.
 */
export async function assertOrderTakesDiscount(
  db: Exec,
  operatorId: string,
  addToSaleId: string | null | undefined,
  discounts: readonly OrderDiscount[],
): Promise<void> {
  if (!addToSaleId || discounts.length === 0) return;
  const [parent] = await db
    .select({ sourceSaleId: saleAddition.sourceSaleId })
    .from(saleAddition)
    .where(and(eq(saleAddition.operatorId, operatorId), eq(saleAddition.addedSaleId, addToSaleId)))
    .limit(1);
  const originalId = parent?.sourceSaleId ?? addToSaleId;
  const [original] = await db
    .select({ id: sale.id, receiptNumber: sale.receiptNumber })
    .from(sale)
    .where(and(eq(sale.id, originalId), eq(sale.operatorId, operatorId)))
    .limit(1);
  if (!original) return;
  const added = await db
    .select({ id: saleAddition.addedSaleId })
    .from(saleAddition)
    .where(and(eq(saleAddition.operatorId, operatorId), eq(saleAddition.sourceSaleId, original.id)));
  const saleIds = [original.id, ...added.map((row) => row.id)];
  const rows = await db
    .select({ saleId: saleDiscount.saleId, kind: saleDiscount.kind, code: saleDiscount.code })
    .from(saleDiscount)
    .innerJoin(sale, eq(sale.id, saleDiscount.saleId))
    .where(
      and(
        inArray(saleDiscount.saleId, saleIds),
        gt(saleDiscount.amountSatang, 0),
        notInArray(sale.status, ['voided', 'refunded']),
      ),
    );
  if (rows.length === 0) return;
  const gifts = await db
    .select({ saleId: voucherRedemption.saleId, code: voucher.code })
    .from(voucherRedemption)
    .innerJoin(voucher, eq(voucher.id, voucherRedemption.voucherId))
    .innerJoin(voucherDefinition, eq(voucherDefinition.id, voucher.voucherDefinitionId))
    .where(
      and(
        inArray(voucherRedemption.saleId, saleIds),
        eq(voucherRedemption.operatorId, operatorId),
        eq(voucherRedemption.kind, 'applied'),
        eq(voucherDefinition.kind, 'free_ticket'),
        eq(voucherDefinition.ticketOffer, 'gift_day'),
      ),
    );
  const giftCodes = new Set(gifts.map((g) => `${g.saleId}:${g.code}`));
  const held = rows.filter((row) => !(row.kind === 'promo' && giftCodes.has(`${row.saleId}:${row.code}`)));
  if (held.length > 0) {
    throw errors.conflict(ONE_DISCOUNT_REFUSAL, oneDiscountOnOrderWords(original.receiptNumber), {
      sourceSaleId: original.id,
    });
  }
}
