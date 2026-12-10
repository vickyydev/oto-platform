import type { RateMode } from './pricing-mode';
import { resolveRate } from './pricing-mode';
import type { Satang, WWPrice } from './money';
import type { TaxableCategory, TierAdultRuleShape } from './catalog-shapes';

/**
 * Ticket pricing — a faithful port of the prototype's `lib/pricing.ts`
 * (priceForTier / resolveAdultLine / computeLineTotal / computeLineBreakdown /
 * lineComponentBases), pure and in satang. The rules are approved behaviour:
 *   - kid price: the package's per-tier {weekday, weekend} pair; a tier with
 *     no entry is "not priced" and resolves to 0 (defensive, as in the
 *     prototype).
 *   - adults per tier: same_as_kid (default when absent) | set_price |
 *     free_adults (first N free PER LINE, overflow at kid price or the set price).
 *   - a line is kids + adults + socks + add-ons + any service fee.
 *   - SCRUM-768 — the free items set on the ticket in Admin (a free adult,
 *     child or add-on, for chosen tiers) ride every child ticket charged at
 *     the rate; see `resolveLineFreebies`.
 */
export interface PackagePricingShape {
  prices: Record<string, WWPrice>;
  adultRules?: Record<string, TierAdultRuleShape> | null;
  /** SCRUM-768 — Admin's "Free items in the rate" (`TicketFreebieSchema`). Absent = none. */
  freebies?: readonly TicketFreebieRule[] | null;
}

/**
 * One free item bundled into a ticket's rate, as Admin → Tickets saves it
 * ("Bundle a free adult, child or add-on into this ticket"): what is free, how
 * many, and for which tiers. An empty tier list is shown in Admin as covering
 * every tier, and is read the same way here.
 */
export interface TicketFreebieRule {
  kind: 'adult' | 'child' | 'addon';
  /** Which add-on, when `kind` is `addon`. */
  addOnId?: string;
  quantity: number;
  tiers: readonly string[];
}

/**
 * What the ticket's free items make free on one line, counted, never priced:
 * the till's own engine and this one both read it, so the two cannot part.
 */
export interface LineFreebies {
  /** Child tickets charged at the rate; each brings the bundle. */
  paidKids: number;
  /** Children entering free as a bundled "Free child". */
  freeKids: number;
  /** Adults entering free on top of the adult rule's own allowance. */
  freeAdults: number;
  /** Socks free, when the bundled add-on is the socks the line counts. */
  freeSocks: number;
  /** Units free of each add-on, by its index in the line's `addOns`. */
  freeAddOns: number[];
}

/** The free items of this ticket that apply at this tier. */
export function freebiesForTier(pkg: Pick<PackagePricingShape, 'freebies'>, tier: string): TicketFreebieRule[] {
  const rules = Array.isArray(pkg.freebies) ? pkg.freebies : [];
  return rules.filter(
    (f) =>
      Number.isInteger(f.quantity) &&
      f.quantity > 0 &&
      (!Array.isArray(f.tiers) || f.tiers.length === 0 || f.tiers.includes(tier)),
  );
}

/**
 * SCRUM-768 — THE TICKET'S FREE ITEMS, ON ONE LINE.
 *
 * Admin bundles free items "into this ticket" and lists them as "Free items in
 * the rate", so each child ticket charged at the rate carries the bundle:
 *
 *   - a Free child: each paid child brings that many more children free (the
 *     prototype's own example is "a second child free"), so one child on a
 *     line is always charged;
 *   - a Free adult: that many adults per paid child enter free, on top of the
 *     adult rule's own free allowance, out of the adults it would charge;
 *   - a Free add-on: that many of the add-on per paid child are free, out of
 *     what the line carries. The till does not add the item by itself; once
 *     staff add it, the bundled units are ฿0.
 *
 * A free child is one of the bundled items and brings none of its own. Every
 * count is capped by what is on the line, so a free item never pays money
 * back, and a ticket with no free items prices exactly as before.
 */
export function resolveLineFreebies(
  pkg: Pick<PackagePricingShape, 'freebies'>,
  tier: string,
  line: { kids: number; socks: number; addOns: readonly { id: string; quantity: number }[] },
  /** The adults the adult rule charges on this line. */
  adultsCharged: number,
  /**
   * The ids the line's `socks` count answers to: the id it is sold under and,
   * where that is the prototype's `a-socks`, the branch's socks product
   * (`socksIdsOf`), which is the id Admin saves a free Regular Socks under.
   */
  socksAddOnId: string | readonly string[],
): LineFreebies {
  const rules = freebiesForTier(pkg, tier);
  const kids = Math.max(0, line.kids);
  const none: LineFreebies = {
    paidKids: kids,
    freeKids: 0,
    freeAdults: 0,
    freeSocks: 0,
    freeAddOns: line.addOns.map(() => 0),
  };
  if (rules.length === 0 || kids === 0) return none;

  const sum = (kind: TicketFreebieRule['kind']) =>
    rules.filter((r) => r.kind === kind).reduce((total, r) => total + r.quantity, 0);
  const perChild = sum('child');
  const paidKids = perChild > 0 ? Math.ceil(kids / (1 + perChild)) : kids;
  const freeAdults = Math.min(Math.max(0, adultsCharged), sum('adult') * paidKids);

  // One allowance per bundled add-on, spent on the socks count first, then on
  // the line's add-ons of that id in cart order.
  const allowance = new Map<string, number>();
  for (const r of rules) {
    if (r.kind !== 'addon' || !r.addOnId) continue;
    allowance.set(r.addOnId, (allowance.get(r.addOnId) ?? 0) + r.quantity * paidKids);
  }
  const take = (id: string, wanted: number): number => {
    const left = allowance.get(id) ?? 0;
    const taken = Math.min(left, Math.max(0, wanted));
    if (taken > 0) allowance.set(id, left - taken);
    return taken;
  };
  let freeSocks = 0;
  for (const id of new Set(typeof socksAddOnId === 'string' ? [socksAddOnId] : socksAddOnId)) {
    freeSocks += take(id, line.socks - freeSocks);
  }
  const freeAddOns = line.addOns.map((addOn) => take(addOn.id, addOn.quantity));
  return { paidKids, freeKids: kids - paidKids, freeAdults, freeSocks, freeAddOns };
}

/**
 * The sizes of a split add-on, divided between its free units and the rest:
 * the free ones are taken from the sizes in the order staff added them.
 */
export function splitVariantBreakdown<T extends { quantity: number }>(
  breakdown: readonly T[],
  free: number,
): { free: T[]; paid: T[] } {
  const freeParts: T[] = [];
  const paidParts: T[] = [];
  let left = free;
  for (const part of breakdown) {
    const taken = Math.min(left, part.quantity);
    left -= taken;
    if (taken > 0) freeParts.push({ ...part, quantity: taken });
    if (part.quantity - taken > 0) paidParts.push({ ...part, quantity: part.quantity - taken });
  }
  return { free: freeParts, paid: paidParts };
}

export function priceForTier(pkg: PackagePricingShape, tier: string, mode: RateMode): Satang {
  return resolveRate(pkg.prices[tier], mode);
}

export interface ResolvedAdultLine {
  freeCount: number;
  paidCount: number;
  paidUnit: Satang;
  total: Satang;
}

/** Port of prototype `resolveAdultLine` (lib/pricing.ts:42) — free count is per LINE. */
export function resolveAdultLine(
  pkg: PackagePricingShape,
  tier: string,
  adults: number,
  mode: RateMode,
): ResolvedAdultLine {
  const kidPrice = priceForTier(pkg, tier, mode);
  const rule = pkg.adultRules?.[tier];
  if (!rule || rule.kind === 'same_as_kid') {
    return { freeCount: 0, paidCount: adults, paidUnit: kidPrice, total: adults * kidPrice };
  }
  if (rule.kind === 'set_price') {
    const unit = resolveRate(rule.price, mode);
    return { freeCount: 0, paidCount: adults, paidUnit: unit, total: adults * unit };
  }
  // free_adults
  const freeCount = Math.min(adults, Math.max(0, rule.freeAdults ?? 0));
  const paidCount = adults - freeCount;
  const paidUnit = rule.overflow === 'set_price' ? resolveRate(rule.price, mode) : kidPrice;
  return { freeCount, paidCount, paidUnit, total: paidCount * paidUnit };
}

/**
 * SCRUM-1203 — A GROUP ADMISSION'S ACCOMPANYING ADULTS (the staff who bring a
 * school or an international group) are included at ฿0: the price per child is
 * the group's price, and no adult on a group line is ever priced from the
 * ticket's own adult rule. Every adult is free at every rate named here, so the
 * till and the platform price the line identically (`resolveAdultLine`).
 */
export const GROUP_ACCOMPANYING_ADULTS_FREE = 1000;

export function groupAdultRules(tiers: readonly string[]): Record<string, TierAdultRuleShape> {
  return Object.fromEntries(
    tiers.map((tier) => [
      tier,
      { kind: 'free_adults' as const, freeAdults: GROUP_ACCOMPANYING_ADULTS_FREE, overflow: 'same_as_kid' as const },
    ]),
  );
}

/**
 * SCRUM-1203 — "ADULTS PAY" ON A GROUP SALE. Staff choose, per sale, whether
 * a School or International group's accompanying adults go in free (the
 * starting choice, `groupAdultRules`) or pay. When they pay, each adult is
 * charged the adult price set on THAT ticket in the Console for the group's
 * rate: its "Set adult price", or the price a "Free adults, then charge" rule
 * charges past its free ones. "Same as kid price" (no rule saved) is no adult
 * price: such a ticket cannot be set to "Adults pay". Works on a pair in any
 * unit: satang on the platform and the box, baht on the till.
 */
export function groupAdultPricePair<P extends { weekday: number; weekend: number }>(
  rule: { kind: string; price?: P | null; freeAdults?: number; overflow?: string | null } | null | undefined,
): P | null {
  if (!rule?.price) return null;
  if (rule.kind === 'set_price' || (rule.kind === 'free_adults' && rule.overflow === 'set_price')) return rule.price;
  return null;
}

/** What one paying accompanying adult is charged at this rate mode: 0 when the ticket sets no adult price. */
export function groupAdultUnit(
  rule: { kind: string; price?: WWPrice | null; freeAdults?: number; overflow?: string | null } | null | undefined,
  mode: RateMode,
): Satang {
  const pair = groupAdultPricePair(rule);
  return pair ? Math.max(0, resolveRate(pair, mode)) : 0;
}

/**
 * The adult rules a group line is priced by: every adult free, as before; or,
 * with "Adults pay", every adult at the ticket's own adult price (a rate with
 * none keeps its adults free, and the platform refuses such a sale first).
 */
export function groupAdultRulesFor(
  ticketRules: Record<string, TierAdultRuleShape> | null | undefined,
  tiers: readonly string[],
  adultsPay: boolean,
): Record<string, TierAdultRuleShape> {
  const free = groupAdultRules(tiers);
  if (!adultsPay) return free;
  return Object.fromEntries(
    tiers.map((tier) => {
      const pair = groupAdultPricePair(ticketRules?.[tier]);
      return [tier, pair ? { kind: 'set_price' as const, price: pair } : free[tier]!];
    }),
  );
}

export interface TicketLineInput {
  pkg: PackagePricingShape;
  tier: string;
  kids: number;
  adults: number;
}

export interface TicketLineBreakdown {
  kidUnit: Satang;
  kidsTotal: Satang;
  adults: ResolvedAdultLine;
  lineTotal: Satang;
}

/**
 * Kids + adults only. Kept for the public booking quote (SCRUM-36), which sells
 * admission with no extras; a till line goes through `priceCartLine`, which is
 * the pricing authority for anything in a ticket cart.
 */
export function computeTicketLine(input: TicketLineInput, mode: RateMode): TicketLineBreakdown {
  const kidUnit = priceForTier(input.pkg, input.tier, mode);
  const kidsTotal = input.kids * kidUnit;
  const adults = resolveAdultLine(input.pkg, input.tier, input.adults, mode);
  return { kidUnit, kidsTotal, adults, lineTotal: kidsTotal + adults.total };
}

// --- Cart lines -------------------------------------------------------------

/**
 * An add-on placed on a line. `price` is a SNAPSHOT: the catalogue's
 * weekday/weekend pair already resolved at the rate mode active when staff
 * added it, so a cart open across a mode change cannot mix rates for add-ons
 * (prototype `types.ts:244`, `lib/pricing.ts:82`). Socks are the deliberate
 * exception — see PricingContext.
 */
export interface CartAddOn {
  id: string;
  name: string;
  price: Satang;
  quantity: number;
  /** Set when staff split a stocked add-on across sizes; quantity is the sum. */
  variantBreakdown?: { variantId: string; variantLabel: string; quantity: number }[];
  /**
   * Points this add-on at a DIFFERENT taxable category. It never overrides a
   * rate — the rate always comes from that category's rule (prototype
   * `types.ts:221`). Absent = the `addons` category.
   */
  taxCategoryOverride?: TaxableCategory;
  /**
   * SCRUM-344 — SET WHEN THIS ROW IS AN F&B OR SHOP ITEM, not a ticket add-on.
   *
   * An F&B or shop line reaches the engine as one priced quantity of one
   * catalogue item on its own cart line, which is exactly what a `CartAddOn` is
   * (`resolveItemLines` in `apps/api/src/services/sale.ts` says why). The shape
   * fits; the MEANING does not, and the discount scopes are where that showed:
   * every such row answered `true` to the `addOns` scope and `false` to `fnb`,
   * `fnbCategory`, `menuItems` and `merch`, so a code scoped to food found no
   * base and a code scoped to add-ons reached the food.
   *
   * These two fields are what tells the two apart. Absent = a ticket add-on,
   * which is what every row carried before this ticket, so nothing about a
   * ticket cart changes.
   */
  itemKind?: 'menu' | 'merch';
  /**
   * The item's own menu category AND its parent, in that order — the walk an
   * `fnbCategory` scope matches on.
   *
   * Both levels, because scoping a code to a top-level category covers its
   * sub-categories: the prototype's `menuItemMatchesTarget` answers `true` when
   * the item's category IS the target or when its parent is
   * (`apps/pos/src/lib/discountTarget.ts:88-92`), and the seeded Iced Latte is
   * filed under Coffee, a sub-category of Drinks. Two levels is the whole tree
   * (`types.ts:717-729`), so this is never longer than two ids.
   */
  categoryIds?: readonly string[];
}

/**
 * Everything the engine needs about the branch catalogue to price a line.
 *
 * Socks are here rather than in `addOns` because the prototype keeps them as a
 * separate integer on the line (`CartLine.socks`) with a hard-coded add-on id
 * `'a-socks'` literal in eight files, re-read from the live catalogue on every
 * call and NOT snapshotted (`lib/pricing.ts:10,158,232`). The behaviour is
 * preserved — the caller resolves the current socks price and passes it — but
 * the id is context, not a constant, because the platform's add-ons are UUIDs
 * and a branch is entitled to its own.
 */
export interface PricingContext {
  mode: RateMode;
  socks: {
    addOnId: string;
    price: Satang;
    /** The prototype's visible row label, "Regular Socks". */
    label: string;
    /**
     * SCRUM-768 — the branch's socks product (catalogue code `AO-SOCKS`) when
     * the socks count is sold under another id: the till names its counter's
     * socks by the prototype's `a-socks`, while Admin saves a free Regular
     * Socks on a ticket under the product. Naming it here makes that free item
     * a free sock on the counter. Absent when the socks are named by the
     * product itself, or the branch sells none.
     */
    productId?: string | null;
  };
}

/** SCRUM-768 — every id a line's socks count answers to, for `resolveLineFreebies`. */
export function socksIdsOf(socks: PricingContext['socks']): string[] {
  return socks.productId && socks.productId !== socks.addOnId ? [socks.addOnId, socks.productId] : [socks.addOnId];
}

/** The price-bearing parts of a cart line. */
export interface LinePricingInput {
  package: PackagePricingShape;
  tier: string;
  kids: number;
  adults: number;
  socks: number;
  addOns: readonly CartAddOn[];
  /** Drop-off / nanny service fee, added on top of the ticket (S2-13 fills it). */
  serviceFee?: { label: string; amount: Satang } | null;
}

/**
 * A line in a ticket cart. `lineTotal` is stored on the line exactly as the
 * prototype stores it, because a promo line's total is its item's shelf price
 * and is never recomputed from participants.
 */
export interface TicketCartLine extends LinePricingInput {
  id: string;
  /** Identifies the package for `ticketType`-scoped discounts. */
  packageId: string;
  lineTotal: Satang;
  /**
   * Present only on the synthetic line a `free_item` promo injects, at the
   * item's shelf price, id `promo-<CODE>` (prototype `pages/Till.tsx:580-587`).
   */
  promoItem?: { itemId: string; itemKind: 'menu' | 'merch'; name: string; price: Satang };
  /**
   * Prepaid food on a drop-off line. Carried by the port because it changes
   * which taxable category the money lands in (prototype `lib/sale.ts:52-60`);
   * no drop-off logic lives here (S2-13). It IS part of the line total — see
   * `priceCartLine`.
   */
  foodProvision?: { mode: 'prepaid_items' | 'prepaid_credit'; paid: Satang };
}

/**
 * Port of prototype `computeLineTotal` (lib/pricing.ts:148) — and, like the
 * prototype's, it prices PARTICIPANTS AND EXTRAS ONLY: kids, adults, socks,
 * add-ons, service fee. It does NOT know about prepaid food, exactly as the
 * prototype's does not; there the drop-off builder adds it on top
 * (`lib/dropoff.ts:87`, `lib/dropoff.ts:165`).
 *
 * This is not the function to call for a cart line. `priceCartLine` is.
 */
export function computeLineTotal(input: LinePricingInput, ctx: PricingContext): Satang {
  const kidPrice = priceForTier(input.package, input.tier, ctx.mode);
  const adultLine = resolveAdultLine(input.package, input.tier, input.adults, ctx.mode);
  // SCRUM-768 — the ticket's free items take their units off what is charged.
  const free = resolveLineFreebies(input.package, input.tier, input, adultLine.paidCount, socksIdsOf(ctx.socks));

  let total = free.paidKids * kidPrice + (adultLine.paidCount - free.freeAdults) * adultLine.paidUnit;
  total += ctx.socks.price * (input.socks - free.freeSocks);
  input.addOns.forEach((addOn, i) => {
    total += addOn.price * (addOn.quantity - (free.freeAddOns[i] ?? 0));
  });
  total += input.serviceFee?.amount ?? 0;
  return total;
}

/**
 * THE LINE TOTAL FOR A CART LINE — the pricing authority for anything that goes
 * in a ticket cart, promo and drop-off lines included. A promo line carries its
 * item's shelf price and has no participants to price; every other line is
 * `computeLineTotal` PLUS any prepaid food.
 *
 * WHY THE FOOD IS HERE. The prototype keeps prepaid food out of
 * `computeLineTotal` and adds it in the drop-off builder, so its `lineTotal`
 * always includes it (`lib/dropoff.ts:87` builds `priceForTier + serviceFee +
 * food`; `lib/dropoff.ts:165` re-derives it as `computeLineTotal(...) + food`).
 * The port moved `foodProvision` onto the line itself, which made a trap: the
 * tax engine charges the food (`ticketCartTaxInputs` routes `foodProvision.paid`
 * to fnb or stored_value, per `lib/sale.ts:52-60`) while this function left it
 * out, so one drop-off line with ฿500 of prepaid credit priced a subtotal
 * ฿500 short of the bases the tax engine had already taxed.
 *
 * The prototype states the invariant that settles it at `lib/sale.ts:50-51`:
 * the food is routed to a category "so the tax engine's grandTotal equals the
 * sum of line totals". A line total that omits money the tax engine charges
 * breaks exactly that. So it is added here, and `computeLineTotal` stays a
 * faithful port of the function of the same name. A caller porting prototype
 * code must therefore NOT add the food a second time.
 */
export function priceCartLine(line: TicketCartLine, ctx: PricingContext): Satang {
  if (line.promoItem) return line.promoItem.price;
  return computeLineTotal(line, ctx) + (line.foodProvision?.paid ?? 0);
}

export type LineBreakdownKind = 'kids' | 'adults' | 'socks' | 'addon';

export interface LineBreakdownItem {
  key: string;
  kind: LineBreakdownKind;
  label: string;
  unitPrice: Satang;
  quantity: number;
  subtotal: Satang;
  /**
   * SCRUM-344 — copied from the add-on this row was rendered from, and present
   * only on an F&B or shop item row. See `CartAddOn.itemKind`; `rowMatchesTarget`
   * is what reads them.
   */
  itemKind?: 'menu' | 'merch';
  categoryIds?: readonly string[];
  /**
   * SCRUM-768 — the sizes THIS row takes, present only on an add-on row split
   * between free and paid units, so each row's stock is its own and a size is
   * never taken twice. Absent = the add-on's own breakdown, as before.
   */
  variantBreakdown?: readonly { variantId: string; variantLabel: string; quantity: number }[];
}

/** Compact size summary for a multi-variant add-on, e.g. "1×S, 2×M". */
export function addOnVariantSummary(
  breakdown: readonly { variantLabel: string; quantity: number }[],
): string {
  return breakdown.map((b) => `${b.quantity}×${b.variantLabel}`).join(', ');
}

/**
 * Itemised breakdown of a cart line, in the row order the display, the receipt
 * and the discount math all rely on: kids, adults (paid), adults (free), socks,
 * add-ons in cart order, service fee. Mirrors `computeLineTotal` exactly so the
 * rows sum to the line total. Port of prototype `computeLineBreakdown`
 * (lib/pricing.ts:188).
 *
 * SCRUM-768 — a ticket's free items add their own ฿0 rows beside the row they
 * come out of, as the free adults always have: `kids-free` after kids, the
 * bundled adults inside `adults-free`, `socks-free` after socks, and a free
 * add-on row under the add-on's own key after its paid row. A line with no
 * free items renders exactly the rows it did.
 */
export function computeLineBreakdown(
  line: TicketCartLine,
  ctx: PricingContext,
): LineBreakdownItem[] {
  // A promo line has no ticket components — its price is meant to be wholly
  // offset by the matching discount, so it contributes no component rows.
  // (This is also why its base never reaches the tax engine; see
  // ticketCartTaxInputs, where the consequence is recorded.)
  if (line.promoItem) return [];

  const kidPrice = priceForTier(line.package, line.tier, ctx.mode);
  const items: LineBreakdownItem[] = [];
  const adultLine = resolveAdultLine(line.package, line.tier, line.adults, ctx.mode);
  const free = resolveLineFreebies(line.package, line.tier, line, adultLine.paidCount, socksIdsOf(ctx.socks));

  if (line.kids > 0) {
    items.push({
      key: 'kids',
      kind: 'kids',
      label: 'Kids',
      unitPrice: kidPrice,
      quantity: free.paidKids,
      subtotal: free.paidKids * kidPrice,
    });
  }
  if (free.freeKids > 0) {
    items.push({
      key: 'kids-free',
      kind: 'kids',
      label: 'Kids (free)',
      unitPrice: 0,
      quantity: free.freeKids,
      subtotal: 0,
    });
  }
  if (line.adults > 0) {
    const paidAdults = adultLine.paidCount - free.freeAdults;
    const freeAdults = adultLine.freeCount + free.freeAdults;
    if (paidAdults > 0) {
      items.push({
        key: 'adults',
        kind: 'adults',
        label: 'Adults',
        unitPrice: adultLine.paidUnit,
        quantity: paidAdults,
        subtotal: paidAdults * adultLine.paidUnit,
      });
    }
    if (freeAdults > 0) {
      // Free adults get their own row at ฿0 so the guest can see they were
      // counted and not charged.
      items.push({
        key: 'adults-free',
        kind: 'adults',
        label: 'Adults (free)',
        unitPrice: 0,
        quantity: freeAdults,
        subtotal: 0,
      });
    }
  }
  const paidSocks = line.socks - free.freeSocks;
  if (paidSocks > 0) {
    items.push({
      key: 'socks',
      kind: 'socks',
      label: ctx.socks.label,
      unitPrice: ctx.socks.price,
      quantity: paidSocks,
      subtotal: paidSocks * ctx.socks.price,
    });
  }
  if (free.freeSocks > 0) {
    items.push({
      key: 'socks-free',
      kind: 'socks',
      label: `${ctx.socks.label} (free)`,
      unitPrice: 0,
      quantity: free.freeSocks,
      subtotal: 0,
    });
  }
  line.addOns.forEach((addOn, i) => {
    const freeUnits = free.freeAddOns[i] ?? 0;
    const sized = addOn.variantBreakdown && addOn.variantBreakdown.length > 0 ? addOn.variantBreakdown : null;
    const split = sized && freeUnits > 0 ? splitVariantBreakdown(sized, freeUnits) : null;
    const labelOf = (parts: readonly { variantLabel: string; quantity: number }[] | null) =>
      parts && parts.length > 0 ? `${addOn.name} (${addOnVariantSummary(parts)})` : addOn.name;
    // Carried through so the discount scopes can tell an F&B or shop item
    // from a ticket add-on; absent on every ticket add-on (SCRUM-344).
    const scopes = {
      ...(addOn.itemKind ? { itemKind: addOn.itemKind } : {}),
      ...(addOn.categoryIds ? { categoryIds: addOn.categoryIds } : {}),
    };
    const paidUnits = addOn.quantity - freeUnits;
    if (paidUnits > 0 || freeUnits === 0) {
      items.push({
        key: addOn.id,
        kind: 'addon',
        label: labelOf(split ? split.paid : sized),
        unitPrice: addOn.price,
        quantity: paidUnits,
        subtotal: addOn.price * paidUnits,
        ...scopes,
        ...(split ? { variantBreakdown: split.paid } : {}),
      });
    }
    if (freeUnits > 0) {
      items.push({
        key: addOn.id,
        kind: 'addon',
        label: `${labelOf(split ? split.free : sized)} (free)`,
        unitPrice: 0,
        quantity: freeUnits,
        subtotal: 0,
        ...scopes,
        ...(split ? { variantBreakdown: split.free } : {}),
      });
    }
  });
  // The service-fee row reuses the 'addon' kind so icon maps stay exhaustive,
  // and comes last so the rows sum to the line total.
  if (line.serviceFee && line.serviceFee.amount > 0) {
    items.push({
      key: SERVICE_FEE_ROW_KEY,
      kind: 'addon',
      label: line.serviceFee.label,
      unitPrice: line.serviceFee.amount,
      quantity: 1,
      subtotal: line.serviceFee.amount,
    });
  }

  return items;
}

/**
 * The breakdown key the drop-off / nanny service-fee row carries. It reuses the
 * 'addon' kind, so every place that means "a real add-on" has to exclude this
 * key by name — the prototype does the same (`lib/discountTarget.ts:41`).
 */
export const SERVICE_FEE_ROW_KEY = 'dropoff-service';

/** Which part of a line a component-scoped manual discount targets. */
export type DiscountComponentTarget =
  { kind: 'kids' } | { kind: 'adults' } | { kind: 'socks' } | { kind: 'addon'; addOnId: string };

/**
 * Stable key for a component target, shared by the discount math, the picker
 * and both displays. kids/adults/socks keep their kind; an add-on becomes
 * `addon:<id>`.
 */
export function componentKey(target: DiscountComponentTarget): string {
  return target.kind === 'addon' ? `addon:${target.addOnId}` : target.kind;
}

/** The same key derived from a rendered breakdown row. */
export function breakdownComponentKey(item: LineBreakdownItem): string {
  return item.kind === 'addon' ? `addon:${item.key}` : item.kind;
}

/**
 * The satang base of each discountable component of a line, keyed by
 * componentKey. Paid and free adults collapse into one `adults` base, because
 * both rows carry the `adults` kind. Port of prototype `lineComponentBases`.
 */
export function lineComponentBases(
  line: TicketCartLine,
  ctx: PricingContext,
): Record<string, Satang> {
  const bases: Record<string, Satang> = {};
  for (const item of computeLineBreakdown(line, ctx)) {
    const key = breakdownComponentKey(item);
    bases[key] = (bases[key] ?? 0) + item.subtotal;
  }
  return bases;
}
