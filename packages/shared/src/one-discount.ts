import { isStaffBenefitReason } from './benefit-checkout';
import type { CartPromo, CartUnit } from './cart-totals';
import type { ManualDiscount } from './discount';
import { rowMatchesTarget } from './discount';
import { walletCreditRuleOf } from './wallet';

/**
 * SCRUM-1205 — ONE DISCOUNT PER ORDER (the park's document of 8 December 2026:
 * "One discount per order, no stacking (the three rates are prices, not
 * discounts)"; of Eat & Play: "its own price for every category; no campaign
 * discounts").
 *
 * A DISCOUNT is anything that takes money off the listed price at the till: a
 * manual discount, a promo code, a staff benefit, a voucher that gives money
 * off (an amount or a percent off, a free item, a free kid's ticket).
 *
 * NOT DISCOUNTS, and so never counted here: the three rates (Thai, Expat,
 * Tourist), a campaign ticket's own price (the Thai Kid Voucher's ticket among
 * them), a Golden Ticket entry at ฿0, a party's package price, a deposit,
 * wallet credit used as payment, a hand-over prize and a credit voucher (they
 * take nothing off the bill).
 *
 * One order includes what Edit order adds to it later: an added sale may carry
 * a discount only when the order it is added to carries none.
 *
 * The till and the platform read the same list from here, so the till greys
 * its other discount controls on exactly the carts the platform would refuse.
 */

/** The refusal's code, on a sale, a quote and an Edit order addition. */
export const ONE_DISCOUNT_REFUSAL = 'ONE_DISCOUNT_PER_ORDER';
/** The refusal's code for a discount that reaches an Eat & Play pass. */
export const EAT_AND_PLAY_DISCOUNT_REFUSAL = 'EAT_AND_PLAY_NO_DISCOUNT';

export type OrderDiscountKind = 'manual' | 'promo' | 'voucher' | 'benefit';

/** One discount on an order, by what staff call it. */
export interface OrderDiscount {
  kind: OrderDiscountKind;
  name: string;
}

/** The voucher effects that take money off the bill. */
export const MONEY_OFF_VOUCHER_EFFECTS = ['amount_off', 'percent_off', 'free_item', 'free_kids_ticket'] as const;

/**
 * Whether a voucher of this effect is the order's discount. A Golden Ticket
 * (`gift_ticket`), a hand-over prize and a credit voucher are not.
 */
export function voucherEffectIsDiscount(type: string | null | undefined): boolean {
  return (MONEY_OFF_VOUCHER_EFFECTS as readonly string[]).includes(type ?? '');
}

/** The discounts one cart carries, in the order staff see them. */
export function orderDiscountsOf(input: {
  manualDiscounts?: readonly { reason?: string | null }[];
  promoCodes?: readonly string[];
  /** The voucher on the cart and its effect's type; counted only when it takes money off. */
  voucher?: { effectType: string | null | undefined } | null;
  /** A colleague's staff benefit scanned onto the cart. */
  benefit?: boolean;
}): OrderDiscount[] {
  const out: OrderDiscount[] = [];
  for (const md of input.manualDiscounts ?? []) {
    out.push(
      isStaffBenefitReason(md.reason)
        ? { kind: 'benefit', name: 'the staff benefit' }
        : { kind: 'manual', name: 'a manual discount' },
    );
  }
  if (input.benefit) out.push({ kind: 'benefit', name: 'the staff benefit' });
  if (input.voucher && voucherEffectIsDiscount(input.voucher.effectType)) {
    out.push({ kind: 'voucher', name: 'a voucher' });
  }
  for (const code of input.promoCodes ?? []) {
    out.push({ kind: 'promo', name: `the promo code ${code.toUpperCase()}` });
  }
  return out;
}

function listed(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** What the till says beside its greyed discount controls, or null when the cart has no discount. */
export function oneDiscountHeldWords(discounts: readonly OrderDiscount[]): string | null {
  const first = discounts[0];
  if (!first) return null;
  return `An order takes one discount, and this one has ${first.name}. Remove it to use another.`;
}

/** The platform's refusal of a cart that carries more than one discount. */
export function oneDiscountRefusalWords(discounts: readonly OrderDiscount[]): string {
  return (
    `An order takes one discount. This one carries ${listed(discounts.map((d) => d.name))}: ` +
    'remove all but one and try again. Nothing was saved.'
  );
}

/** The platform's refusal of an Edit order addition that brings a second discount to the order. */
export function oneDiscountOnOrderWords(receiptNumber: string | null): string {
  const order = receiptNumber ? `order ${receiptNumber}` : 'the order this is added to';
  return `An order takes one discount, and ${order} already has one. Remove the discount from this addition and try again. Nothing was saved.`;
}

/** The refusal of a discount that would take money off an Eat & Play pass. */
export const EAT_AND_PLAY_NO_DISCOUNT_WORDS =
  'Eat & Play passes take no discount. Put the discount on another line of this order, or remove it. Nothing was saved.';

/**
 * An EAT & PLAY PASS: a ticket whose children earn food credit
 * (`creditRule.appliesTo` kids or both) — the Eat & Play Kids Pass, which
 * gives the full ticket value back as food credit. Regular tickets give credit
 * to adults only, and keep their own wallets and their discounts.
 */
export function isEatAndPlayCreditRule(raw: unknown): boolean {
  const rule = walletCreditRuleOf(raw);
  return !!rule && (rule.appliesTo === 'kids' || rule.appliesTo === 'both');
}

/**
 * Whether any of the cart's discounts reaches an Eat & Play line, read from
 * each discount's own scope (the engine's: `computeTicketCartTotals`), never
 * from the totals: a whole-order discount and a code whose target covers one
 * of the pass's rows reach it; a line discount, a line-aimed code and a free
 * item reach only their own line; a staff benefit only the lines it names.
 */
export function discountReachesEatAndPlay(input: {
  units: readonly CartUnit[];
  eatAndPlayLineIds: ReadonlySet<string>;
  manualDiscounts: readonly Pick<ManualDiscount, 'scope' | 'targetLineId' | 'lineShares'>[];
  promos: readonly Pick<CartPromo, 'type' | 'value' | 'target' | 'line'>[];
  socksAddOnId: string;
}): boolean {
  const passUnits = input.units.filter((unit) => input.eatAndPlayLineIds.has(unit.lineId) && unit.base > 0);
  if (passUnits.length === 0) return false;
  const isPass = (lineId: string | undefined | null) => !!lineId && input.eatAndPlayLineIds.has(lineId);
  for (const md of input.manualDiscounts) {
    if (md.lineShares && md.lineShares.length > 0) {
      if (md.lineShares.some((share) => isPass(share.lineId))) return true;
      continue;
    }
    if (md.scope === 'line' && md.targetLineId) {
      if (isPass(md.targetLineId)) return true;
      continue;
    }
    return true; // the whole order, the pass included
  }
  for (const promo of input.promos) {
    if (promo.value <= 0) continue; // a code worth nothing takes nothing
    if (promo.line) {
      if (isPass(promo.line.lineId)) return true;
      continue;
    }
    if (promo.type === 'free_item') continue; // its own item's line
    const target = promo.target ?? { kind: 'everything' as const };
    if (target.kind === 'everything') return true;
    if (
      passUnits.some(
        (unit) => unit.row !== null && rowMatchesTarget(unit.row, unit.packageId, target, input.socksAddOnId),
      )
    ) {
      return true;
    }
  }
  return false;
}
