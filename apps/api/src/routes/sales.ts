import { familyHistoryPage } from '../services/family-history';
import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import { and, eq, isNull } from 'drizzle-orm';
import { foodPickup, member, sale, station } from '@oto/db';
import { claimFoodNumber } from '../services/food-pickup';
import {
  AdmissionDoorChoiceSchema,
  BenefitBreakdownSchema,
  CartBandHolderSchema,
  CartBenefitSchema,
  CartPrepaidSchema,
  GuestLanguageSchema,
  HeldSalesAnswerSchema,
  REFUND_MODES,
  SALE_REPRINT_KINDS,
  SaleHoldAnswerSchema,
  SaleHoldBodySchema,
  SaleResumeAnswerSchema,
  SaleResumeBodySchema,
  SalePartyArrivalsAnswerSchema,
  BandDiscardViewSchema,
  TaxableCategorySchema,
  WalletTenderInstructionSchema,
  BandCreditSelectionSchema,
  normaliseBandCode,
  normalizePhone,
  wholeSatangWhenMoney,
  type Permission,
} from '@oto/shared';
import type { App } from '../app';
import { AppError, errors } from '../lib/errors';
import { PermissionDeniedError } from '../plugins/session';
import { branchReach } from '../services/access-control';
import { findBandsByCode, readBandHolder } from '../services/bands';
import { grantBandExitPass } from '../services/band-exit-pass';
import { refundsOfSale } from '../services/refund-slices';
import { refundSale, settleGatewayRefunds, type RefundActor } from '../services/refunds';
import { partyRefundNoticeOf } from '../services/party-refund-notice';
import { reprintSale } from '../services/sale-printing';
import { gatewayFor } from '../services/payments/gateway';
import { recoverSaleTerminalAttempts } from '../services/payments/terminal';
import { opCtx, withTx } from '../services/tx';
import { queueDrawerKick, type DrawerKick } from '../services/payments/drawer';
import { writeBackSalePass } from '../services/booking-event-passes';
import { writeBackPartySettlement } from '../services/party-settlement';
import { removeSaleBenefit } from '../services/benefit-checkout';
import { holdSale, listHeldSales, resumeHeldSale } from '../services/sale-holds';
import { recordPaidAtTillRefusal } from '../services/checkin-paid-at-till';
import { attachSaleMember } from '../services/sale-member';
import {
  commitSale,
  finaliseSale,
  getSaleDetail,
  listSales,
  quoteSale,
  voidSale,
  type ActorContext,
  type CartInput,
  type CommitSaleInput,
} from '../services/sale';

/**
 * S2-09a (SCRUM-203) — the till's money path: price a cart, then record the
 * sale it becomes.
 *
 * WHAT IS GUARDED BY WHAT, and why the quote is not a read permission:
 * quoting a cart is the act of ringing one up, so it takes `pos:sale:create`
 * — reception's, not an administrator's. `pos:sale:discount` is checked
 * SEPARATELY, on any request carrying a manual discount or a promo code,
 * because "may take money" and "may decide how much less a guest pays" are
 * different questions and the park has no manager-approval step to catch the
 * difference later (R-08). `pos:sale:read` covers the two reads, and
 * `pos:sale:void` the till's cancel of a sale that took no money.
 *
 * THE BODY SHAPE IS THE TILL'S. `apps/pos/src/api/sales.ts` sends the cart
 * either flat or nested under `cart`, with the action id in the body; both are
 * accepted here so the two halves meet. What is NOT accepted from it is
 * authority over the money: the tier, the rate mode, the business date and
 * every ticket price are resolved on this side, and the till's own figures are
 * reconciled against them rather than used.
 */

const ComponentTarget = z.union([
  z.object({ kind: z.literal('kids') }),
  z.object({ kind: z.literal('adults') }),
  z.object({ kind: z.literal('socks') }),
  z.object({ kind: z.literal('addon'), addOnId: z.string().min(1).max(100) }),
]);

const AddOn = z.object({
  /**
   * A `pos.product` id where one exists; otherwise the prototype's own add-on
   * id (`a-locker`), which is why this is not a uuid. See the service.
   */
  id: z.string().min(1).max(100),
  name: z.string().max(160).optional(),
  unitSatang: z.number().int().min(0).max(100_000_000).optional(),
  quantity: z.number().int().min(1).max(99),
  taxCategoryOverride: TaxableCategorySchema.optional(),
  variantBreakdown: z
    .array(
      z.object({
        variantId: z.string().min(1).max(100),
        variantLabel: z.string().max(60),
        quantity: z.number().int().min(0).max(99),
      }),
    )
    .max(20)
    .optional(),
});

const CartLine = z.object({
  /** The till's own cart line id, so the receipt can group its rows again. */
  id: z.string().uuid(),
  packageId: z.string().uuid(),
  /** Display only — the label is frozen from the catalogue row. */
  packageName: z.string().max(160).optional(),
  /** Ignored: the tier is resolved from the member. Accepted so the till's payload validates. */
  tier: z.string().max(40).optional(),
  kids: z.number().int().min(0).max(50),
  adults: z.number().int().min(0).max(50),
  socks: z.number().int().min(0).max(50).default(0),
  addOns: z.array(AddOn).max(20).default([]),
  doorChoice: AdmissionDoorChoiceSchema.optional(),
  serviceFee: z
    .object({ label: z.string().max(120), amountSatang: z.number().int().min(0) })
    .nullish(),
  foodProvision: z
    .object({
      mode: z.enum(['prepaid_items', 'prepaid_credit']),
      paidSatang: z.number().int().min(0),
    })
    .nullish(),
  promoItem: z
    .object({
      itemId: z.string().min(1).max(100),
      itemKind: z.enum(['menu', 'merch']),
      name: z.string().max(160),
      priceSatang: z.number().int().min(0),
    })
    .nullish(),
  /** What the screen showed. Reconciled against the platform's price, never charged. */
  lineTotalSatang: z.number().int().min(0).optional(),
  stayHours: z.number().int().min(0).max(24).optional(),
  stayDurationLabel: z.string().max(60).optional(),
  /**
   * SCRUM-798 — the line the till rang a Golden Ticket up on: the child the
   * gift admits. Says which line only; the voucher's worth is the platform's.
   */
  voucherGift: z.boolean().optional(),
  /**
   * SCRUM-1203 — reception collected the guest's physical voucher for this
   * line. A campaign ticket that needs one is refused without it
   * (VOUCHER_NOT_COLLECTED).
   */
  voucherCollected: z.boolean().optional(),
  /**
   * SCRUM-1203 — sell and enter now: this Golden Ticket Entry is on a Golden
   * Ticket bought on this same sale. The cart carries the Golden Ticket item
   * for it (GOLDEN_SOLD_NOW_WITHOUT_TICKET otherwise), and the code that item
   * mints is used up by this sale when it closes.
   */
  goldenSoldNow: z.boolean().optional(),
  /**
   * SCRUM-1203 — a group sale's accompanying adults pay ("Adults pay"): each
   * is charged the adult price set on the ticket in the Console for the day.
   * A choice only, never a price; absent is "Adults free", the starting choice.
   * Refused on any other ticket, and on a group ticket with no adult price
   * (GROUP_ADULT_PRICE_NOT_SET).
   */
  groupAdultsPay: z.boolean().optional(),
  /**
   * SCRUM-1048 — extra food credit for one child on a ticket line, as a line
   * of its own: this line carries the prepaid credit and nobody, and names
   * the ticket line of this cart and which of its children (0 is the first).
   * The credit loads on that child's band when the sale is paid.
   */
  creditFor: z
    .object({
      cartLineId: z.string().uuid(),
      kidOrdinal: z.number().int().min(0).max(49),
    })
    .nullish(),
});

/**
 * S2-09b (SCRUM-204) — an F&B or shop line.
 *
 * WHAT IT MAY SAY: which item, how many, which options were chosen under which
 * question, what staff typed on it, and which size came off the shelf. There is
 * no price field on it and no tax field: the unit price is composed on the
 * platform from `pos.product` and `pos.modifier_option`, and `lineTotalSatang`
 * — like a ticket line's — can only cause a refusal.
 */
const CartItemLine = z.object({
  /** The till's own order-line id, so the receipt can group its rows again. */
  id: z.string().uuid(),
  productId: z.string().uuid(),
  quantity: z.number().int().min(1).max(99),
  /** The prototype's `SelectedModifier[]`: one entry per question answered. */
  modifiers: z
    .array(
      z.object({
        groupId: z.string().uuid(),
        optionIds: z.array(z.string().uuid()).max(20),
      }),
    )
    .max(12)
    .default([]),
  /** "no pickles" — follows the item to the kitchen or the bar, and to the receipt. */
  note: z.string().max(280).optional(),
  variant: z
    .object({
      variantId: z.string().min(1).max(100),
      variantLabel: z.string().min(1).max(60),
    })
    .nullish(),
  /** What the screen showed. Reconciled against the platform's price, never charged. */
  lineTotalSatang: z.number().int().min(0).optional(),
  /**
   * SCRUM-494 — served from the band holder's prepaid items: priced at ฿0 and
   * checked against what is left on the child's stay.
   */
  prepaid: CartPrepaidSchema.nullish(),
});

/**
 * SCRUM-271 — A DISCOUNT THAT CARRIES MONEY CARRIES WHOLE SATANG.
 *
 * Every other money field on this route is named for its unit and declared
 * `.int()`, and `test/money-fields.test.ts` walks the OpenAPI document to keep
 * it so. A discount's `value` cannot be: it is a percentage for `percent` —
 * which may be 12.5 — and satang for `fixed` (and, on a promo, for a free
 * item's price). So the whole-satang rule is checked here, on the types that
 * carry money, and a fraction of a satang is refused by name rather than
 * reaching an engine that works in integers.
 */
// The rule itself is `wholeSatangWhenMoney` in `@oto/shared` — the box's
// bridge and the sync push (SCRUM-294) refuse with the same sentence.

const ManualDiscount = z
  .object({
    id: z.string().uuid(),
    scope: z.enum(['order', 'line']),
    targetLineId: z.string().uuid().optional(),
    targetComponent: ComponentTarget.optional(),
    targetLabel: z.string().max(120).optional(),
    type: z.enum(['percent', 'fixed', 'comp']),
    /** A percentage for `percent`, satang for `fixed`, ignored for `comp`. */
    value: z.number().min(0).max(100_000_000).default(0),
    /** Required: a discount with no reason is what the discounts report exists to stop. */
    reason: z.string().min(1).max(120),
    note: z.string().max(500).optional(),
    /**
     * The till names who applied it; the platform records the SESSION's account
     * instead, because that is the one it authenticated. Accepted so the till's
     * payload validates, and ignored.
     */
    appliedByAccountId: z.string().uuid().optional(),
    appliedByName: z.string().max(160).optional(),
    appliedAt: z.string().max(40).optional(),
  })
  .superRefine(wholeSatangWhenMoney(['fixed']));

/**
 * A park promo code as the till applied it. SCRUM-401 — ONLY `code` IS PRICED:
 * the service reads the code's value, scope, window, branch, stacking rule and
 * usage limits from the park's own definition (`services/promo-codes.ts`) and
 * refuses by name a code it has no live definition for. The rest is what the
 * till computed from its copy of that definition; it is accepted so the till's
 * payload validates, and it moves no money.
 */
const Promo = z
  .object({
    code: z.string().min(1).max(40),
    label: z.string().max(160),
    type: z.enum(['percent', 'fixed', 'free_item']),
    value: z.number().min(0).max(100_000_000),
    freeItemId: z.string().max(100).optional(),
    freeItemKind: z.enum(['menu', 'merch']).optional(),
    target: z.unknown().optional(),
  })
  .superRefine(wholeSatangWhenMoney(['fixed', 'free_item']))
  .describe(
    "A promo code as the till applied it. Only the code is priced, from the park's own " +
      'definition; the type, value and target beside it are the till’s and move no money.',
  );

/**
 * NOTHING HERE DECIDES A PRICE. The body says what was sold; the platform says
 * what it costs. `expectedTotalSatang` and a line's `lineTotalSatang` are the
 * only numbers a caller may send about money, and the only thing either can do
 * is cause a refusal.
 */
const Cart = z.object({
  branchId: z.string().uuid().optional(),
  stationId: z.string().uuid().optional(),
  /**
   * SCRUM-343 — WHICH LANE OF THE TILL THIS CART WAS RUNG UP ON. The three the
   * POS has: the ticket counter, the F&B station and the shop. Only these three
   * of `SALES_CHANNELS`, because the others are not a cart's to claim — a
   * kiosk's and a booth's channel is their station's kind, and a booking's is
   * written by the booking path.
   *
   * A CLAIM, NOT A FIELD THAT IS BELIEVED: `resolveSalesChannel` checks it
   * against the station's kind and capabilities and refuses a mismatch, so a
   * till that is not set up to sell food cannot file a sale under `fnb`.
   */
  channel: z.enum(['till', 'fnb', 'shop']).optional(),
  memberId: z.string().uuid().nullish(),
  /**
   * SCRUM-1205 — the paid order this cart is added to by Edit order
   * (SCRUM-1204). An order takes one discount, the sales added to it included,
   * so a discount here is refused `ONE_DISCOUNT_PER_ORDER` when the order
   * already carries one.
   */
  addToSaleId: z.string().uuid().nullish(),
  /**
   * The tier staff picked. Prices the cart only when it is the operator's
   * default tier (`resolveTier` in services/sale.ts); otherwise reported back
   * when it differs from the platform's.
   */
  tier: z.string().max(40).optional(),
  /**
   * SCRUM-307 — the action id of a document check reception recorded through
   * `POST /sales/tier-claims`. A POINTER, and the one thing in this body that
   * can move a cart off the default tier: the tier itself is read from that
   * claim row, which names the account that made it and the branch it was made
   * at, so naming another session's claim resolves to nothing.
   */
  tierClaimActionId: z.string().min(1).max(200).optional(),
  pricingMode: z.enum(['weekday', 'weekend']).optional(),
  pricingModeReason: z.string().max(160).optional(),
  socks: z
    .object({
      addOnId: z.string().min(1).max(100),
      unitSatang: z.number().int().min(0).optional(),
      label: z.string().max(60).optional(),
    })
    .optional(),
  /**
   * The ticket lines. No longer `.min(1)`: an F&B or shop order has none. A
   * cart carrying neither kind of line is refused by the service (`priceCart`)
   * unless a voucher's code on it gives it one — a free item's line, which the
   * platform puts on the bill — or it is a held hand-over prize's code alone,
   * a ฿0 sale of its own (S2-10b).
   */
  lines: z.array(CartLine).max(50).default([]),
  /** S2-09b — the F&B and shop lines. */
  items: z.array(CartItemLine).max(100).default([]),
  /**
   * S2-09b — the pick-up code the till minted for this order. Required before a
   * sale carrying any F&B line can be finalised, and accepted again at the cash
   * step for a sale committed without one.
   */
  pickupCode: z.string().max(12).optional(),
  takeaway: z.boolean().optional(),
  noServe: z.boolean().optional(),
  pickupClaimId: z.string().uuid().optional(),
  manualDiscounts: z.array(ManualDiscount).max(20).default([]),
  promos: z.array(Promo).max(10).default([]),
  /** Codes with no definition: refused by name. */
  promoCodes: z.array(z.string().min(1).max(40)).max(10).default([]),
  customerPhone: z.string().max(40).nullish(),
  customerNickname: z.string().max(120).nullish(),
  /**
   * SCRUM-1077 — the language the guest chose at the till in this sale, one of
   * the customer display's five. Kept on the sale and sent to the gate box
   * with each of its bands. Omitted or null when nobody chose; anything else
   * is kept as none rather than refused, because a sale is never refused over
   * wording.
   */
  guestLanguage: GuestLanguageSchema.nullish().catch(null),
  expectedTotalSatang: z.number().int().min(0).optional(),
  /**
   * SCRUM-494 — the child's stay behind the band the F&B order was taken
   * against (`GET /wallets/scan`), and the food-consent override when staff
   * recorded one. The prep ticket prints that child's own allergy line.
   */
  bandHolder: CartBandHolderSchema.nullish(),
  creditGuestWalletId: z.string().uuid().nullish(),
  /**
   * S2-21 round 3 — a colleague's staff benefit on this F&B order: the QR the
   * till scanned and the application id it minted for the scan. Verified and
   * priced on every quote; applied — its quota claimed — by the commit, in the
   * sale's own transaction. Needs `pos:benefit:apply`. The "Staff benefit" row
   * is the platform's: a till sending one among its manual discounts is
   * refused `BENEFIT_DISCOUNT_UNLINKED`.
   */
  benefit: CartBenefitSchema.nullish(),
});

/** The till sends the cart nested under `cart`; a curl sends it flat. */
const CommitBody = Cart.extend({
  /**
   * The sale's id, minted by the till (UUIDv7) with every line's (SCRUM-270,
   * OD-12). The same id with the same line ids is a replay, answered with the
   * sale under `x-oto-replay`; the same id with other line ids is refused
   * `409 SALE_LINES_DIFFER` (`commitSale`).
   */
  id: z.string().uuid().optional(),
  actionId: z.string().min(1).max(200).optional(),
  cart: Cart.optional(),
  /** The till's clock when Pay was pressed. Believed within the platform's tolerance. */
  occurredAt: z.string().max(40).optional(),
  visitId: z.string().uuid().nullish(),
  /** A tender token. Recording the money itself is S2-10a. */
  paymentMethod: z.string().max(40).nullish(),
  note: z.string().max(500).nullish(),
  finalise: z.boolean().default(false),
}).partial({ lines: true });

/** The till's cash step: what was taken, and what went back in change. */
const Tender = z.object({
  /** The tender token the branch is configured with. Cash today; S2-10a brings the EDC and the QR. */
  method: z.string().max(40).optional(),
  /** Which kind of tender that token is — the till's own classification of it. */
  kind: z.string().max(20).optional(),
  /** Satang this tender settles. Defaults to the whole outstanding balance. */
  amountSatang: z.number().int().min(0).optional(),
  /** What the guest handed over, when staff typed it. */
  tenderedSatang: z.number().int().min(0).optional(),
  /**
   * The change the TILL showed. The platform works its own out from what was
   * handed over, and records both when they differ — the same rule the cart's
   * totals follow: the till's figure is kept as a fact about the till, never
   * used as the answer.
   */
  changeSatang: z.number().int().min(0).optional(),
  reference: z.string().max(120).optional(),
});

/**
 * Sent flat or nested under `tender`; an empty body settles the balance in
 * cash. `nullish`, not `optional`: a POST with no payload at all arrives here
 * as `null`, and the till's cash step is allowed to be exactly that — a press
 * of the button with nothing typed into it.
 */
const FinaliseBody = Tender.extend({
  tender: Tender.optional(),
  actionId: z.string().min(1).max(200).optional(),
  /** S2-09b — the pick-up code, for a food order committed without one. */
  pickupCode: z.string().max(12).optional(),
  takeaway: z.boolean().optional(),
  noServe: z.boolean().optional(),
  /**
   * S2-14a round 2 — the scanned wallet and "use credit" (or an exact figure).
   * The platform writes the wallet tender itself, first; the tender above, if
   * any, settles what is left (cash when it names no method).
   */
  wallet: WalletTenderInstructionSchema.optional(),
  wallets: z.array(BandCreditSelectionSchema).min(1).optional(),
}).refine(body => !(body.wallet && body.wallets), { message: 'Choose either one wallet or a list of wristbands.' }).nullish();

/**
 * S2-11 — a refund, as History's Refund dialog sends it (`RefundModal.tsx`).
 * `lineIds` for a by-item refund, `amountSatang` for a custom one; a whole
 * refund names neither. What it may NOT name is where the money goes: that is
 * the platform's allocation, wallet → same tender → cash.
 */
const RefundBody = z
  .object({
    mode: z.enum(REFUND_MODES),
    lineIds: z.array(z.string().uuid()).min(1).max(200).optional(),
    quantities: z.record(z.string().uuid(), z.number().int().positive()).optional(),
    amountSatang: z.number().int().min(1).max(10_000_000_000).optional(),
    /** Required, as a void's is. */
    reason: z.string().trim().min(1).max(120),
    note: z.string().max(500).nullish(),
    actionId: z.string().min(1).max(200).optional(),
    /** SCRUM-1200 — the tick that the party's guests have arrived: needed on such a settlement only. */
    arrivalsAcknowledged: z.boolean().optional(),
  })
  .refine((b) => b.mode !== 'items' || (b.lineIds?.length ?? 0) > 0, {
    message: 'A by-item refund names the lines it covers',
    path: ['lineIds'],
  })
  .refine((b) => b.mode !== 'custom' || b.amountSatang !== undefined, {
    message: 'A custom refund names its amount',
    path: ['amountSatang'],
  });

/** SCRUM-1203 — "Undo this entry": the reason is required, as a refund's is. */
const UndoEntryBody = z.object({
  reason: z.string().trim().min(1).max(120),
  actionId: z.string().min(1).max(200).optional(),
});

/**
 * SCRUM-900 — a refund's answer, of which only the part the till reads for
 * paper is declared: `printing.notes`, the void and updated slips the kitchen
 * and the bar were not sent, in the shape of a sale's. Everything else passes
 * through as `refundSale` returned it. The default is for a replay stored
 * before the field existed.
 */
const RefundAnswerSchema = z
  .object({ printing: z.object({ notes: z.array(z.string()) }).default({ notes: [] }) })
  .passthrough();

const ReprintBody = z.object({
  /** `TransactionDetail.tsx:171-197`: the receipt, a band group, the pick-up ticket, a shop receipt. */
  kind: z.enum(SALE_REPRINT_KINDS),
  bandId: z.string().uuid().optional(),
  /** Where to print it. Defaults to the station this session is at, then the sale's own. */
  stationId: z.string().uuid().optional(),
  reason: z.string().trim().max(200).optional(),
  actionId: z.string().min(1).max(200).optional(),
});

export async function saleRoutes(app: App): Promise<void> {
  app.post('/food-pickups/claim', {
    config: { permission: 'pos:sale:create', stationTrading: true },
    schema: {
      body: z.object({ id: z.string().uuid(), code: z.string().trim().min(1).max(12), useAnyway: z.boolean() }),
      response: { 200: z.object({
        reserved: z.boolean(),
        other: z.object({ station: z.string(), receipt: z.string().nullable() }).nullable(),
      }) },
    },
  }, async (req) => {
    const auth = req.requireAuth();
    const stationId = auth.stationId;
    if (!stationId) throw errors.badRequest('Choose your station before entering a pickup number.');
    return withTx(app.db, opCtx(req), 'food_pickup.claim', async tx => {
      const [counter] = await tx.select().from(station).where(and(eq(station.id, stationId), eq(station.operatorId, auth.operatorId)));
      if (!counter || counter.archivedAt) throw errors.notFound('Station not found');
      await req.requirePermission('pos:sale:create', { branchId: counter.branchId });
      return claimFoodNumber(tx, counter, auth.accountId, req.body, req.body.useAnyway);
    });
  });
  const foodParams = z.object({ id: z.string().uuid() });
  const collectionResult = z.object({ collectedAt: z.string().datetime().nullable() });
  const sentToPrep = (status: string | undefined) => status === 'finalised' || status === 'on_tab';
  async function pickupFor(req: FastifyRequest, id: string, permission: Permission) {
    const auth = req.requireAuth();
    const [row] = await app.db.select({ id: foodPickup.id, branchId: foodPickup.branchId,
      collectedAt: foodPickup.collectedAt, status: sale.status }).from(foodPickup).innerJoin(sale, eq(sale.id, foodPickup.saleId))
      .where(and(eq(foodPickup.saleId, id), eq(foodPickup.operatorId, auth.operatorId)));
    if (row) await req.requirePermission(permission, { branchId: row.branchId });
    return row ?? null;
  }
  app.get('/:id/food-pickup', { config: { permission: 'pos:sale:read' }, schema: {
    params: foodParams, response: { 200: collectionResult.extend({ available: z.boolean() }) },
  } }, async req => {
    const row = await pickupFor(req, req.params.id, 'pos:sale:read');
    return { available: sentToPrep(row?.status), collectedAt: row?.collectedAt?.toISOString() ?? null };
  });
  app.post('/:id/food-pickup/collect', { config: { permission: 'pos:sale:update' }, schema: {
    params: foodParams, response: { 200: collectionResult },
  } }, async req => {
    const row = await pickupFor(req, req.params.id, 'pos:sale:update');
    if (!row || !sentToPrep(row.status)) throw errors.conflict('PICKUP_NOT_READY', 'This order cannot be marked collected.');
    return withTx(app.db, opCtx(req), 'food_pickup.collect', async tx => {
      const [order] = await tx.select({ status: sale.status }).from(sale).where(eq(sale.id, req.params.id)).for('update');
      if (!sentToPrep(order?.status)) throw errors.conflict('PICKUP_NOT_READY', 'This order cannot be marked collected.');
      const [changed] = await tx.update(foodPickup).set({ collectedAt: new Date(), collectedBy: req.requireAuth().accountId })
        .where(and(eq(foodPickup.id, row.id), isNull(foodPickup.collectedAt))).returning({ collectedAt: foodPickup.collectedAt });
      if (changed) return { collectedAt: changed.collectedAt?.toISOString() ?? null };
      const [existing] = await tx.select({ collectedAt: foodPickup.collectedAt }).from(foodPickup).where(eq(foodPickup.id, row.id));
      return { collectedAt: existing?.collectedAt?.toISOString() ?? null };
    });
  });
  /**
   * The acting account, carrying the scope check for whichever branch the cart
   * turns out to be for.
   *
   * The route guard cannot make that check: `requirePermission` with an empty
   * target falls back to the SESSION's branch, so a declared permission with
   * no target says yes to a cart written onto any branch at all. The target
   * below catches the flat `branchId`, and this closure catches the rest — a
   * cart nested under `cart`, and a cart naming no branch whose station
   * belongs to another one. The service calls it the moment the branch is
   * settled and before anything is written.
   */
  const actorOf = (req: FastifyRequest, permission: Permission): ActorContext => {
    const auth = req.requireAuth();
    return {
      accountId: auth.accountId,
      operatorId: auth.operatorId,
      branchId: auth.branchId,
      requestId: req.id,
      assertBranchAllowed: async (branchId: string) => {
        await req.requirePermission(permission, { branchId });
      },
    };
  };

  /**
   * Whoever prices or records a cart carrying a discount must be allowed to
   * give one — checked against the branch the cart is for, not only the
   * session's.
   */
  /**
   * S2-21 round 3 — whoever prices or records a cart carrying a staff benefit
   * must be allowed to apply one, at the branch the cart is for. A comp needs
   * nothing more (plan Q3's default: the sensitive audit row is the control).
   */
  const requireBenefitPermission = async (
    req: FastifyRequest,
    cart: { benefit?: unknown; branchId?: string },
    fallbackBranchId: string | null,
  ): Promise<void> => {
    if (!cart.benefit) return;
    await req.requirePermission('pos:benefit:apply', {
      branchId: cart.branchId ?? fallbackBranchId ?? undefined,
    });
  };

  const requireDiscountPermission = async (
    req: FastifyRequest,
    cart: { manualDiscounts?: unknown[]; promos?: unknown[]; promoCodes?: unknown[]; branchId?: string },
    fallbackBranchId: string | null,
  ): Promise<void> => {
    const carries =
      (cart.manualDiscounts?.length ?? 0) > 0 ||
      (cart.promos?.length ?? 0) > 0 ||
      (cart.promoCodes?.length ?? 0) > 0;
    if (!carries) return;
    await req.requirePermission('pos:sale:discount', {
      branchId: cart.branchId ?? fallbackBranchId ?? undefined,
    });
  };

  app.post(
    '/quote',
    {
      config: { permission: 'pos:sale:create', target: { branchId: 'body.branchId' }, stationTrading: true },
      schema: {
        description:
          'Price a ticket cart with the platform engine — the one answer to what this costs',
        body: Cart,
      },
    },
    async (req) => {
      const actor = actorOf(req, 'pos:sale:create');
      await requireDiscountPermission(req, req.body, actor.branchId);
      await requireBenefitPermission(req, req.body, actor.branchId);
      return quoteSale(app.db, actor, req.body as CartInput);
    },
  );

  app.post(
    '/',
    {
      config: { permission: 'pos:sale:create', target: { branchId: 'body.branchId' }, stationTrading: true },
      schema: {
        description:
          'Record a ticket sale. It is written unfinalised and with no receipt number; ' +
          'the tender at /sales/:id/finalise closes it. A ฿0 comp has nothing to tender, ' +
          'so `finalise` may close it here; the ticket and F&B tills leave it open instead ' +
          'and close it at their confirm press, so it can still be voided until then. ' +
          'The till names the sale and every line: the same sale id with the same line ids ' +
          'answers with the recorded sale under x-oto-replay, and with other line ids is ' +
          'refused 409 SALE_LINES_DIFFER.',
        body: CommitBody,
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:sale:create');
      const body = req.body;
      const cart = body.cart ?? (body as unknown as z.infer<typeof Cart>);
      // Either kind of line makes a cart: admission, or food and merchandise —
      // or a voucher's code on its own (S2-10b). A free-item voucher's line is
      // put on the bill by the platform, never sent by the till, so a guest
      // claiming only their Kids Pizza is a cart of no lines and one code.
      // What the code is, is the service's to decide: `priceCart` refuses a cart
      // whose codes add no line as empty, unless its one code is a held
      // hand-over prize, which is a ฿0 sale of its own (C2).
      if (
        (cart.lines?.length ?? 0) === 0 &&
        (cart.items?.length ?? 0) === 0 &&
        (cart.promoCodes?.length ?? 0) === 0
      ) {
        throw errors.badRequest('The cart is empty');
      }
      const stationId = body.stationId ?? cart.stationId;
      if (!stationId) throw errors.badRequest('A sale has to name the station that rang it up');
      await requireDiscountPermission(req, cart, actor.branchId);
      await requireBenefitPermission(req, cart, actor.branchId);

      const headerActionId = req.headers['x-oto-action-id'];
      const input: CommitSaleInput = {
        ...(cart as unknown as CartInput),
        id: body.id,
        stationId,
        visitId: body.visitId ?? null,
        note: body.note ?? undefined,
        occurredAt: body.occurredAt,
        expectedTotalSatang: cart.expectedTotalSatang ?? body.expectedTotalSatang,
        finalise: body.finalise,
        actionId:
          body.actionId ?? (typeof headerActionId === 'string' ? headerActionId : null) ?? null,
      };
      // The sale, its lines, its discounts and the audit row are one
      // operation: a sale whose lines are missing is a receipt nobody can
      // reprint and a figure nobody can explain.
      const result = await withTx(app.db, opCtx(req), 'sale.create', (tx) =>
        commitSale(tx, actor, input, undefined, { tillSessionId: req.requireAuth().sessionId, printPendingBill: true }),
      ).catch(async (err: unknown) => {
        // SCRUM-740 — a second charge for a child a till sale already paid
        // for is refused inside the sale's transaction; its trail is written
        // after the rollback.
        await recordPaidAtTillRefusal(
          app.db,
          { ...actor, branchId: cart.branchId ?? actor.branchId },
          err,
          { saleId: input.id ?? null, stationId },
        ).catch((auditErr: unknown) => req.log.error({ err: auditErr, reqId: req.id }, 'refusal audit failed'));
        throw err;
      });
      if (result.replay) reply.header('x-oto-replay', 'true');
      return result;
    },
  );

  /**
   * THE TILL'S "CONFIRM PAYMENT RECEIVED". Calling it says the money was
   * taken: the tender is recorded and the sale is closed and numbered in one
   * transaction. The branch is not in the URL — it is the sale's own — so the
   * scope check happens when the row is loaded, through `assertBranchAllowed`.
   */
  // The dedicated route lets a newer till recognise an older API before it records any money.
  for (const path of ['/:id/finalise', '/:id/finalise-band-credit']) app.post(
    path,
    {
      config: { permission: 'pos:sale:update', stationTrading: true },
      schema: {
        description:
          'Take the tender and close the sale: record the payment attempt, allocate the ' +
          'receipt number, finalise. An empty body settles the balance in cash. A sale ' +
          'that owes nothing — a ฿0 comp, a voucher’s free item on its own — is closed ' +
          'with no payment recorded, and its voucher is used up here. The call that closes the ' +
          'sale also queues its paper (S2-11): `printing` carries the print jobs — a receipt; a ' +
          'kids band per child and an adult band per adult, each with its signed code; an item ' +
          'voucher per add-on; a prep ticket per kitchen or bar station — the bands issued, and ' +
          'the "not printed" notes for a station with no printer for a role. Printing never ' +
          'fails the sale.',
        params: z.object({ id: z.string().uuid() }),
        body: FinaliseBody,
      },
    },
    async (req, reply) => {
      const body = req.body ?? {};
      const saleActor = actorOf(req, 'pos:sale:update');
      if (path.endsWith('band-credit') && !body.wallets) throw errors.badRequest('Scan the wristbands for this payment.');
      // S2-14a — spending a wallet needs `pos:wallet:spend` at the sale's own
      // branch as well, checked when the service has the row.
      const hasCredit = Boolean(body.wallet || body.wallets);
      const actor: ActorContext = hasCredit
        ? {
            ...saleActor,
            assertBranchAllowed: async (branchId: string) => {
              await saleActor.assertBranchAllowed?.(branchId);
              await req.requirePermission('pos:wallet:spend', { branchId });
            },
          }
        : saleActor;
      // The till sends the tender both nested and flat; either reading is the
      // same tender, so the nested one wins and the flat one is the fallback.
      const flat = {
        method: body.method,
        kind: body.kind,
        amountSatang: body.amountSatang,
        tenderedSatang: body.tenderedSatang,
        changeSatang: body.changeSatang,
        reference: body.reference,
      };
      // S2-14a — a wallet press naming no tender at all spends the credit and
      // leaves the remainder owed; without a wallet, an empty body is cash.
      const namesTender = body.tender !== undefined || Object.values(flat).some((v) => v !== undefined);
      const tender = body.tender ?? (namesTender || !hasCredit ? flat : undefined);
      const headerActionId = req.headers['x-oto-action-id'];
      let drawerKick: DrawerKick | null = null;
      const answer = await withTx(app.db, opCtx(req), 'sale.finalise', async (tx) => {
        const result = await finaliseSale(tx, actor, req.params.id, {
          tender,
          actionId:
            body.actionId ?? (typeof headerActionId === 'string' ? headerActionId : null) ?? null,
          ...(body.takeaway !== undefined && { takeaway: body.takeaway }),
          ...(body.noServe !== undefined && { noServe: body.noServe }),
          ...(body.pickupCode ? { pickupCode: body.pickupCode } : {}),
          ...(body.wallet ? { wallet: body.wallet } : {}),
          ...(body.wallets ? { wallets: body.wallets } : {}),
          // SCRUM-494 — the counter is confirming now: a prepaid line it can no longer serve is refused.
          prepaidGate: 'refuse',
          // SCRUM-774 — a sale parked in Held sales is resumed to a till before money is taken on it.
          heldGate: 'refuse',
        });
        const { drawerKick: kick, ...response } = result;
        drawerKick = kick;
        return response;
      }).catch(async (err: unknown) => {
        // SCRUM-740 — the confirm refused for a child another sale has paid
        // for since; its trail is written after the rollback.
        await recordPaidAtTillRefusal(app.db, saleActor, err, {
          saleId: req.params.id,
          stationId: null,
        }).catch((auditErr: unknown) => req.log.error({ err: auditErr, reqId: req.id }, 'refusal audit failed'));
        throw err;
      });
      /**
       * S2-10a (O-4) — THE DRAWER, once the money is committed and not before.
       *
       * Outside the transaction deliberately: the command is the box's own row
       * with its own audit entry, and a drawer asked to open for a sale that
       * then rolled back is a drawer open with nothing in it. It cannot fail
       * this request — `queueDrawerKick` answers null and logs instead — because
       * the money is already taken and the receipt is already numbered.
       *
       * It is handed this request's context for the actor, the branch and the
       * request id, and drops the idempotency claim off it before opening its
       * own transaction (`services/payments/drawer.ts`,
       * `withoutIdempotencyClaim`): the answer stored under the till's key must
       * stay the finalise's, or the retry replays a command instead of a sale.
       */
      if (drawerKick) {
        await queueDrawerKick(app.db, opCtx(req), actor, drawerKick);
      }
      // SCRUM-732 — a pass this close put on the roster goes to the OTO App, and
      // the till's close after a QR is that write-back's second chance. Nothing
      // is sent for any other sale, and it cannot fail this request.
      if (answer.finalised) await writeBackSalePass(app.db, req.log, req.params.id);
      // SCRUM-804 — and a party this close settled tells the OTO App which sale did.
      if (answer.finalised) await writeBackPartySettlement(app.db, req.log, req.params.id);
      if (answer.replay) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  /**
   * S2-10b — THE TILL'S CANCEL: void a sale that was rung up and took no money
   * (or only tenders that failed), so it can never be paid and a voucher it
   * held is free again. The rules are `voidSale`'s; like finalise, the branch
   * is the sale's own and is checked on the row once it is loaded.
   */
  app.post(
    '/:id/void',
    {
      config: { permission: 'pos:sale:void', stationTrading: true },
      schema: {
        description:
          'Void a sale that was rung up and took no money — the till’s cancel. The sale is ' +
          'closed as void and can never be paid; a voucher it held is released. Refused when ' +
          'money was taken (that is a refund) or a tender is still in progress. Voiding a ' +
          'void sale answers it unchanged.',
        params: z.object({ id: z.string().uuid() }),
        body: z.object({
          /** Why — required: a void with no reason is what the voids report exists to stop. */
          reason: z.string().trim().min(1).max(120),
        }),
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:sale:void');
      const result = await withTx(app.db, opCtx(req), 'sale.void', (tx) =>
        voidSale(tx, actor, req.params.id, { reason: req.body.reason }),
      );
      if (result.replay) reply.header('x-oto-replay', 'true');
      return result;
    },
  );

  /**
   * SCRUM-774 — HOLD SALE and SAVE AS PARTLY PAID, the payment step's two
   * buttons. The sale is parked in the branch's Held sales list under the
   * customer's name or band; nothing is issued while it waits. Like finalise
   * and void, the branch is the sale's own and is checked on the row once it
   * is loaded (`services/sale-holds.ts`).
   */
  const pressOf = (req: FastifyRequest, bodyActionId: string | undefined): string | undefined => {
    const header = req.headers['x-oto-action-id'];
    return bodyActionId ?? (typeof header === 'string' ? header : undefined);
  };
  app.post(
    '/:id/hold',
    {
      config: { permission: 'pos:sale:update', stationTrading: true },
      schema: {
        description:
          'Park an open sale in the branch’s Held sales list under the customer’s name or band, with an optional ' +
          'note: `kind: held` (Hold sale — nothing paid) or `kind: part_paid` (Save as partly paid — after a part ' +
          'payment). Nothing is issued while it is held: no bands, no receipt, no check-in, no wallet credit. ' +
          'Refused, with the reason, when the sale is closed or voided, already held, has a payment in progress, ' +
          'owes nothing, or when the kind does not match the money on it. Replaying the same `actionId` answers the ' +
          'hold it made. Needs `pos:sale:update` at the sale’s branch.',
        params: z.object({ id: z.string().uuid() }),
        body: SaleHoldBodySchema,
        response: { 200: SaleHoldAnswerSchema },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      const seller = actorOf(req, 'pos:sale:update');
      const actor = { ...seller, stationId: auth.stationId ?? null };
      const actionId = pressOf(req, req.body.actionId);
      const result = await withTx(app.db, opCtx(req), 'sale.hold', (tx) =>
        holdSale(tx, actor, req.params.id, { ...req.body, ...(actionId ? { actionId } : {}) }),
      );
      if (result.replay) reply.header('x-oto-replay', 'true');
      return result;
    },
  );

  app.post(
    '/:id/resume',
    {
      config: { permission: 'pos:sale:update', stationTrading: true },
      schema: {
        description:
          'Take a sale out of Held sales to the till this session took: the hold ends, the sale moves to this till ' +
          '(its receipt and bands print here, the money taken now goes in this drawer) and the till asks for the ' +
          'balance only. Refused, with the reason, without a till, at another branch, or when the sale was already ' +
          'resumed, paid or voided. Needs `pos:sale:update` at the sale’s branch.',
        params: z.object({ id: z.string().uuid() }),
        body: SaleResumeBodySchema,
        response: { 200: SaleResumeAnswerSchema },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      const seller = actorOf(req, 'pos:sale:update');
      const actor = { ...seller, stationId: auth.stationId ?? null };
      const actionId = pressOf(req, req.body.actionId);
      const result = await withTx(app.db, opCtx(req), 'sale.resume', (tx) =>
        resumeHeldSale(tx, actor, req.params.id, { ...(actionId ? { actionId } : {}) }),
      );
      if (result.replay) reply.header('x-oto-replay', 'true');
      return result;
    },
  );

  /**
   * SCRUM-779 — THE MEMBER A WALK-IN BECAME AFTER THE SALE WAS RUNG UP. The
   * open sale takes the member; its lines, its money, its tier and the claim
   * that priced it stay as rung up, so the till never rings the same order up
   * twice. The rules are `services/sale-member.ts`'s; like hold and void, the
   * branch is the sale's own and is checked on the row once it is loaded.
   */
  app.post(
    '/:id/member',
    {
      config: { permission: 'pos:sale:update', stationTrading: true },
      schema: {
        description:
          'Add the member a walk-in became to their open sale — the customer display’s details saved to a new ' +
          'or found profile after the payment screen rang the sale up. Only the member changes: the lines, the ' +
          'money, the tier it was priced at and the tier claim behind it stay as rung up. Refused, with the reason, ' +
          'for a sale not on the platform, one already closed or voided, one that belongs to another member, and a ' +
          'member who is not this operator’s. The same member again answers a replay. Needs `pos:sale:update` at ' +
          'the sale’s branch.',
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ memberId: z.string().uuid() }).strict(),
        response: {
          200: z.object({
            replay: z.boolean(),
            saleId: z.string().uuid(),
            memberId: z.string().uuid(),
            status: z.string(),
            customerTier: z.string(),
            tierClaimId: z.string().uuid().nullable(),
          }),
        },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:sale:update');
      const result = await withTx(app.db, opCtx(req), 'sale.member_attach', (tx) =>
        attachSaleMember(tx, actor, req.params.id, req.body),
      );
      if (result.replay) reply.header('x-oto-replay', 'true');
      return result;
    },
  );

  /**
   * S2-21 round 3 — THE STAFF BENEFIT ON AN F&B ORDER, before and after Pay.
   *
   *   POST   /sales/:id/benefit/preview  the four amounts for this cart, from
   *                                      the platform; claims nothing
   *   POST   /sales                      APPLIES it: the quota is claimed in
   *                                      the sale's own transaction (H1, H2)
   *   DELETE /sales/:id/benefit          takes it off a rung-up sale before
   *                                      any money, giving the quota back
   *
   * `:id` is the sale id the till minted for its cart — the one it sends to
   * `POST /sales` — so on the preview it usually names no row yet. The rules
   * are `services/benefit-checkout.ts`'s.
   */
  app.post(
    '/:id/benefit/preview',
    {
      config: {
        permission: 'pos:benefit:apply',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
        // The answer is read-only and cheap to ask again, and it is computed
        // from a scanned credential: kept out of the replay store, like resolve.
        secretResponse: true,
      },
      schema: {
        description:
          'Preview a scanned staff benefit on this F&B cart: the platform verifies the QR, reads the staff member’s profile for the sale’s trading day and their usage this period, and answers the four amounts (comp, free items, credit, standing discount), what comes off the bill after the order’s own manual discounts, each line’s share, and the cart’s totals with it. Writes nothing and claims nothing — the commit (`POST /sales` with `benefit`) applies it. `:id` is the till’s own sale id; a sale already closed is refused. Refused in the prototype’s words for a QR this park did not issue (`No staff benefit found for "<code>".`, echoed short of its signature) or a person with nothing set up, and `BENEFIT_FNB_ONLY` away from the F&B station.',
        params: z.object({ id: z.string().uuid() }),
        body: Cart.extend({ benefit: CartBenefitSchema }),
        response: {
          200: z.object({
            saleId: z.string().uuid(),
            benefit: BenefitBreakdownSchema.nullable(),
            totals: z.record(z.number()),
          }),
        },
      },
    },
    async (req) => {
      const actor = actorOf(req, 'pos:benefit:apply');
      const auth = req.requireAuth();
      const [held] = await app.db
        .select({ status: sale.status, operatorId: sale.operatorId })
        .from(sale)
        .where(eq(sale.id, req.params.id))
        .limit(1);
      if (held && held.operatorId === auth.operatorId && held.status !== 'tendering') {
        throw errors.conflict(
          'SALE_CLOSED',
          `This sale is ${held.status}: a staff benefit is previewed on an order still being rung up`,
        );
      }
      await requireDiscountPermission(req, req.body, actor.branchId);
      const quoted = (await quoteSale(app.db, actor, req.body as CartInput)) as {
        benefit: z.infer<typeof BenefitBreakdownSchema> | null;
        totals: Record<string, number>;
      };
      return { saleId: req.params.id, benefit: quoted.benefit, totals: quoted.totals };
    },
  );

  app.delete(
    '/:id/benefit',
    {
      config: { permission: 'pos:benefit:apply', stationTrading: true },
      schema: {
        description:
          'Take the staff benefit off a sale that was rung up and took no money: its free items and credit go back to the staff member’s quota, the application is closed and audited `benefit.remove`, and the sale can no longer be closed with that relief (`BENEFIT_APPLICATION_RELEASED`) — the till rings the order up again. Answers `removed: false` when the sale carries no live benefit. Refused once money is taken or a tender is in progress, and on a closed sale: a benefit used on a closed sale stays used (plan Q4’s default). A void gives the quota back the same way.',
        params: z.object({ id: z.string().uuid() }),
        response: {
          200: z.object({
            removed: z.boolean(),
            saleId: z.string().uuid(),
            applicationId: z.string().uuid().nullable(),
            released: z.array(
              z.object({
                /** The counter: `free:<free item id>` or `credit`. */
                item: z.string(),
                periodKind: z.enum(['daily', 'monthly']),
                periodKey: z.string(),
                qty: z.number().int(),
                creditSatang: z.number().int(),
              }),
            ),
          }),
        },
      },
    },
    async (req) => {
      const actor = actorOf(req, 'pos:benefit:apply');
      return withTx(app.db, opCtx(req), 'benefit.remove', (tx) =>
        removeSaleBenefit(
          tx,
          {
            accountId: actor.accountId,
            operatorId: actor.operatorId,
            requestId: actor.requestId ?? null,
            ...(actor.assertBranchAllowed ? { assertBranchAllowed: actor.assertBranchAllowed } : {}),
          },
          req.params.id,
        ),
      );
    },
  );

  /** SCRUM-774 — the branch's Held sales list: every till at the branch reads it. */
  app.get(
    '/held',
    {
      config: { permission: 'pos:sale:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          'The branch’s Held sales list, oldest first: each held sale with its name or band, note, who held it, ' +
          'where and when, and its money read live — paid, balance, and whether it is `held` (nothing paid) or ' +
          '`part_paid` — plus the counts of each. A part-paid sale the midnight job left for the manager carries ' +
          '`flaggedAt`.',
        querystring: z.object({ branchId: z.string().uuid() }),
        response: { 200: HeldSalesAnswerSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return listHeldSales(app.db, auth.operatorId, req.query.branchId);
    },
  );

  app.get(
    '/',
    {
      /**
       * SCRUM-297 — WHICH BRANCHES THIS ANSWER COVERS.
       *
       * Declared dynamic because the branch is not in the URL: it is the one
       * asked for, or the one the session happens to be sitting at, or — when
       * there is neither — nothing at all. A route-level `permission` with no
       * target is checked against `auth.branchId`, and that is the case this
       * ticket is about: a session with no branch made the guard ask about no
       * branch, and the handler then filtered by operator alone. Today only an
       * operator-wide holder gets that far, so nothing leaked; but the width
       * of the answer was coming from where the session happened to be seated
       * rather than from what the caller holds, and the seat is something the
       * caller sets for themselves (SCRUM-249).
       */
      config: { dynamicPermission: true },
      schema: {
        description: 'Sales for a branch and business-date range',
        querystring: z.object({
          branchId: z.string().uuid().optional(),
          stationId: z.string().uuid().optional(),
          familyHistory: z.literal('true').optional(),
          shopPaymentRecovery: z.literal('true').optional(),
          waitingFoodPickup: z.literal('true').optional(),
          pickupSearch: z.string().trim().max(80).optional(),
          memberId: z.string().uuid().optional(),
          status: z.enum(['tendering', 'on_tab', 'paid', 'finalised', 'voided', 'refunded']).optional(),
          /** One trading day — the till's own list. Same thing as from = to. */
          businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
          offset: z.coerce.number().int().min(0).default(0),
        }),
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const branchId = req.query.branchId ?? auth.branchId ?? undefined;
      let branchIds: string[] | undefined;
      if (branchId) {
        // One branch named: answered explicitly, and refused explicitly when
        // it is not one the caller holds.
        await req.requirePermission('pos:sale:read', { branchId });
      } else {
        const reach = branchReach(
          await req.effectivePermissions(),
          'pos:sale:read',
          auth.operatorId,
        );
        if (reach.kind === 'branches') {
          /**
           * Holding it nowhere is a refusal, not an empty day. A till that
           * showed "no sales" to somebody who may not see them would be the
           * worse of the two answers: one of them is read as the takings.
           */
          if (reach.branchIds.length === 0) throw new PermissionDeniedError('pos:sale:read');
          branchIds = reach.branchIds;
        }
      }
      const result = await listSales(app.db, auth.operatorId, {
        ...req.query,
        shopPaymentRecovery: req.query.shopPaymentRecovery === 'true',
        waitingFoodPickup: req.query.waitingFoodPickup === 'true',
        branchId,
        branchIds,
        from: req.query.businessDate ?? req.query.from,
        to: req.query.businessDate ?? req.query.to,
      });
      return req.query.familyHistory && branchId ? familyHistoryPage(app.db, auth.operatorId, branchId, result.sales) : result;
    },
  );

  app.get('/band-holder', {
    config: { permission: 'pos:checkin:read', target: { branchId: 'query.branchId' } },
    schema: {
      querystring: z.object({ branchId: z.string().uuid(), band: z.string().trim().min(1).max(128) }),
      response: { 200: z.discriminatedUnion('found', [
        z.object({ found: z.literal(false), ambiguous: z.boolean() }),
        z.object({ found: z.literal(true), kind: z.enum(['kid', 'adult']), status: z.string(),
          name: z.string().nullable(), photoFileId: z.string().nullable(), timed: z.boolean(), entryAt: z.string().nullable(),
          bandId: z.string().uuid(), saleId: z.string().uuid().nullable(),
          // SCRUM-1205 — when the play ends, and until when the exit lets the guest out without paying.
          validUntil: z.string().nullable(), exitGraceUntil: z.string().nullable(),
          // SCRUM-1200 — the short code the Discard dialog names, and who discarded the band.
          shortCode: z.string().nullable(), discarded: BandDiscardViewSchema.nullable() }),
      ]) },
    },
  }, async req => {
    const { branchId, band } = req.query;
    const mayReadEvents = await req.requirePermission('pos:event:read', { branchId }).then(() => true, () => false);
    return readBandHolder(app.db, req.requireAuth().operatorId, branchId, band, mayReadEvents);
  });

  /**
   * SCRUM-1205 — "Allow exit" on a scanned band: a staff pass that lets the
   * band out by the exit gate once within ten minutes, whatever its play
   * time. Never the entrance. A reason is required; the pass is a band event
   * and an audit row (`grantBandExitPass`).
   */
  app.post('/band-exit-pass', {
    config: { permission: 'pos:gate:allow_exit', target: { branchId: 'body.branchId' } },
    schema: {
      description: 'Allow one exit by the exit gate for a band within ten minutes, whatever its play time, with a reason',
      body: z.object({
        branchId: z.string().uuid(),
        band: z.string().trim().min(1).max(128),
        reason: z.string().trim().min(1).max(300),
      }).strict(),
      response: { 200: z.object({
        bandId: z.string().uuid(), passId: z.string().uuid(), validFrom: z.string(), validUntil: z.string(),
      }) },
    },
  }, async req => {
    const auth = req.requireAuth();
    return withTx(app.db, opCtx(req), 'band.exit_pass.create', tx => grantBandExitPass(tx, {
      accountId: auth.accountId, operatorId: auth.operatorId, stationId: auth.stationId ?? null, requestId: req.id,
    }, req.body));
  });

  /**
   * S2-11 — History's search box, for the two things a guest hands over at the
   * desk: a band, and a phone. A band is found by its full signed code (what a
   * scanner reads off the QR) or by its short code (`T1-7KMQ4X`, printed under
   * the QR and on the receipt); a phone is normalised the way every phone in
   * the platform is and finds every sale of the member(s) holding it. Scoped
   * exactly as the list is: one branch named and checked, or the branches the
   * caller's grants reach.
   */
  app.get(
    '/lookup',
    {
      config: { dynamicPermission: true },
      schema: {
        description:
          'Find sales by a band code or short code (`band`), by a member phone in any format (`phone`) or by an exact receipt number (`receipt`, SCRUM-648) — one of the three. Answers the list shape of `GET /sales`, plus what matched. Branch-scoped as the list is.',
        querystring: z
          .object({
            band: z.string().trim().min(1).max(80).optional(),
            phone: z.string().trim().min(1).max(40).optional(),
            familyHistory: z.literal('true').optional(),
            receipt: z.string().trim().min(1).max(64).optional(),
            branchId: z.string().uuid().optional(),
            limit: z.coerce.number().int().min(1).max(200).default(50),
          })
          .refine((q) => [q.band, q.phone, q.receipt].filter(Boolean).length === 1, {
            message: 'Search by a band, a phone or a receipt number — one of the three',
          }),
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const branchId = req.query.branchId ?? auth.branchId ?? undefined;
      let branchIds: string[] | undefined;
      if (branchId) {
        await req.requirePermission('pos:sale:read', { branchId });
      } else {
        const reach = branchReach(await req.effectivePermissions(), 'pos:sale:read', auth.operatorId);
        if (reach.kind === 'branches') {
          if (reach.branchIds.length === 0) throw new PermissionDeniedError('pos:sale:read');
          branchIds = reach.branchIds;
        }
      }
      const scope = { branchId, branchIds, limit: req.query.limit, offset: 0 };
      const withFamily = async (found: Awaited<ReturnType<typeof listSales>>) => {
        if (!branchId || !req.query.familyHistory || !found.sales.length) return found;
        const matched = new Set(found.sales.map(row => row.id));
        const family = await familyHistoryPage(app.db, auth.operatorId, branchId, found.sales);
        return { sales: family.sales.filter(row => matched.has(row.id)), relatedSales: family.sales.filter(row => !matched.has(row.id)) };
      };
      if (req.query.receipt) {
        // Receipt numbers are printed upper-case; the series and sequence are unique per branch.
        const receiptNumber = req.query.receipt.toUpperCase();
        const found = await listSales(app.db, auth.operatorId, { ...scope, receiptNumber });
        return { match: { by: 'receipt' as const, receiptNumber }, ...await withFamily(found) };
      }
      if (req.query.band) {
        const bands = await findBandsByCode(app.db, auth.operatorId, req.query.band);
        const found = await listSales(app.db, auth.operatorId, {
          ...scope,
          saleIds: bands.flatMap(b => b.saleId ? [b.saleId] : []),
          bandWalletCodes: bands.map(b => normaliseBandCode(b.code)),
        });
        return {
          match: { by: 'band' as const, bandIds: bands.map((b) => b.id) },
          ...await withFamily(found),
        };
      }
      const phone = normalizePhone(req.query.phone ?? '');
      if (!phone) {
        throw new AppError(400, 'PHONE_INVALID', 'That is not a phone number this platform can read');
      }
      const members = await app.db
        .select({ id: member.id })
        .from(member)
        .where(and(eq(member.operatorId, auth.operatorId), eq(member.phone, phone)));
      const found = await listSales(app.db, auth.operatorId, {
        ...scope,
        memberIds: members.map((m) => m.id),
      });
      return { match: { by: 'phone' as const, phone, memberIds: members.map((m) => m.id) }, ...await withFamily(found) };
    },
  );

  /**
   * SCRUM-1200 — WHAT A PARTY SETTLEMENT'S REFUND WINDOW SHOWS before anything
   * can be confirmed: the party's guest wristbands issued and still active,
   * and the guests on the party's tab with the band each wears and whether
   * their charge is still unpaid. `party` is null for any other sale. Read
   * only, behind the refund's own permission.
   */
  app.get(
    '/:id/party-arrivals',
    {
      config: { permission: 'pos:refund:create' },
      schema: {
        description:
          "For a party's settlement sale: the party's guest wristbands issued (`bandsIssued`) and still active (`bandsActive`), and the guests on the party's tab (`onTab`: guest, band, price, whether still unpaid), so the refund window warns that the guests have arrived and offers to discard their wristbands. `party` is null for any other sale. Writes nothing.",
        params: z.object({ id: z.string().uuid() }),
        response: { 200: SalePartyArrivalsAnswerSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const [found] = await app.db.select().from(sale).where(eq(sale.id, req.params.id)).limit(1);
      if (!found || found.operatorId !== auth.operatorId) throw errors.notFound('Sale not found');
      await req.requirePermission('pos:refund:create', { branchId: found.branchId });
      return { party: await partyRefundNoticeOf(app.db, found.id, { forDisplay: true }) };
    },
  );

  /**
   * S2-11 — REFUND A FINALISED SALE (`mockApi.ts:recordRefund`, with the plan's
   * manager approval). Reception may open the dialog — the route takes
   * `pos:refund:create` — and is refused `REFUND_APPROVAL_REQUIRED` at the
   * press unless the account also holds `pos:refund:approve` at the sale's
   * branch. Online only: a station forced offline is refused before the key is
   * claimed, and the till queues a "refund requested" note instead.
   */
  app.post(
    '/:id/refunds',
    {
      config: { permission: 'pos:refund:create', stationTrading: true },
      schema: {
        description:
          'Refund a finalised sale: the whole of what is left, chosen lines, or a custom amount, clamped to what is left, with a reason. Needs `pos:refund:approve` at the sale’s branch (403 `REFUND_APPROVAL_REQUIRED` without it). Numbered from the station’s refund series. The money goes back wallet → same tender → cash: a whole card tender is voided on its terminal (the answer arrives from the box; a refusal falls back to cash), a gateway QR is refunded through the gateway after the refund commits, cash is handed back. The sale walks paid → partially_refunded → refunded. A part-paid sale (money taken, the rest never came) is refunded whole: everything taken goes back and the sale is closed as void, releasing its vouchers. Replaying the same `actionId` answers the refund it recorded. `printing.notes` names each void or updated slip the kitchen or the bar was not sent — "Void slip for the bar not printed — no bar printer at …" — in the shape of a sale’s printing notes, empty when all were queued or none was due; a replay says the same (SCRUM-900).',
        params: z.object({ id: z.string().uuid() }),
        body: RefundBody,
        response: { 200: RefundAnswerSchema },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      const headerActionId = req.headers['x-oto-action-id'];
      const actor: RefundActor = {
        accountId: auth.accountId,
        operatorId: auth.operatorId,
        stationId: auth.stationId,
        requestId: req.id,
        assertBranchAllowed: async (branchId) => {
          await req.requirePermission('pos:refund:create', { branchId });
        },
        assertCanApprove: async (branchId) => {
          try {
            await req.requirePermission('pos:refund:approve', { branchId });
          } catch (err) {
            if (err instanceof PermissionDeniedError) {
              throw new AppError(
                403,
                'REFUND_APPROVAL_REQUIRED',
                'A refund needs a manager’s approval — ask a manager to make it',
              );
            }
            throw err;
          }
        },
      };
      const result = await withTx(app.db, opCtx(req), 'sale.refund', (tx) =>
        refundSale(tx, actor, req.params.id, {
          mode: req.body.mode,
          lineIds: req.body.lineIds,
          quantities: req.body.quantities,
          amountSatang: req.body.amountSatang,
          reason: req.body.reason,
          note: req.body.note ?? null,
          actionId:
            req.body.actionId ?? (typeof headerActionId === 'string' ? headerActionId : null) ?? null,
          ...(req.body.arrivalsAcknowledged !== undefined ? { arrivalsAcknowledged: req.body.arrivalsAcknowledged } : {}),
        }),
      );
      if (result.replay) reply.header('x-oto-replay', 'true');
      const gatewayPending = result.refund.tenderAllocation.some(
        (slice) => slice.route === 'gateway_refund' && slice.status === 'pending',
      );
      // Spread, so the answer is a plain object the passthrough schema takes.
      if (!gatewayPending) return { ...result };
      // After the commit: a call to the gateway's server must not hold the
      // sale's row lock. The answer then carries the slice as it ended.
      await settleGatewayRefunds(app.db, opCtx(req), result.refund.id, gatewayFor(app.env, req.log).qr);
      const refreshed = (await refundsOfSale(app.db, req.params.id)).find((r) => r.id === result.refund.id);
      return refreshed ? { ...result, refund: refreshed } : { ...result };
    },
  );

  /**
   * SCRUM-1203 — UNDO A ฿0 ENTRY (`entry-undo.ts`): History's "Undo this
   * entry" on a closed sale whose total is 0, which a refund cannot put right
   * because there is no money to return. The same permissions as a refund,
   * the same transaction, numbered from the same refund series; it prints
   * nothing. Replaying the same `actionId` answers the undo it recorded.
   */
  app.post(
    '/:id/undo-entry',
    {
      config: { permission: 'pos:refund:create', stationTrading: true },
      schema: {
        description:
          'Undo a closed sale whose total is ฿0 (a Golden Ticket redeemed by its code or by a collected paper ticket, a campaign or comp entry), with a reason. Needs `pos:refund:approve` at the sale’s branch, as a refund does. In one transaction: its wristbands stop, its Golden Ticket is unused again (a collected paper ticket is recorded as handed back), free items it gave go back on the shelf, a stay it started is closed as a refund closes it, and the sale reads refunded. Refused (409) on a sale that took money (`ENTRY_UNDO_NOT_ZERO`: refund it), while a child of the entry is in the park on Drop-Off or the Nanny Service (`ENTRY_UNDO_CHILD_CHECKED_IN`), while an order on one of its wristbands is unpaid (`ENTRY_UNDO_UNPAID_ORDERS`), or when it used a voucher that is not a Golden Ticket (`ENTRY_UNDO_OTHER_VOUCHER`). Prints nothing. Replaying the same `actionId` answers the undo it recorded.',
        params: z.object({ id: z.string().uuid() }),
        body: UndoEntryBody,
        response: { 200: RefundAnswerSchema },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      const headerActionId = req.headers['x-oto-action-id'];
      const actor: RefundActor = {
        accountId: auth.accountId,
        operatorId: auth.operatorId,
        stationId: auth.stationId,
        requestId: req.id,
        assertBranchAllowed: async (branchId) => {
          await req.requirePermission('pos:refund:create', { branchId });
        },
        assertCanApprove: async (branchId) => {
          try {
            await req.requirePermission('pos:refund:approve', { branchId });
          } catch (err) {
            if (err instanceof PermissionDeniedError) {
              throw new AppError(403, 'REFUND_APPROVAL_REQUIRED', 'Undoing an entry needs a manager’s approval — ask a manager to do it');
            }
            throw err;
          }
        },
      };
      const result = await withTx(app.db, opCtx(req), 'sale.entry_undo', (tx) =>
        refundSale(tx, actor, req.params.id, {
          mode: 'whole',
          reason: req.body.reason,
          note: null,
          actionId: req.body.actionId ?? (typeof headerActionId === 'string' ? headerActionId : null) ?? null,
          undoZeroEntry: true,
        }),
      );
      if (result.replay) reply.header('x-oto-replay', 'true');
      return { ...result };
    },
  );

  /**
   * S2-11 — HISTORY'S REPRINT (`TransactionDetail.tsx:171-212`,
   * `mockApi.ts:recordReprint`). A new print job per printout, `reprint_of`
   * naming the original, an audit row each; a band reprint keeps the band and
   * its code and marks the paper it replaces.
   */
  app.post(
    '/:id/reprints',
    {
      config: { permission: 'pos:print:reprint', stationTrading: true },
      schema: {
        description:
          'Print a finalised sale’s paper again: `receipt` (or `merch_receipt`), `kids_bands`, `adult_bands`, or `prep` (the F&B pick-up tickets). Each copy is a new print job whose `reprintOf` names the original, with an audit row. A band keeps its id and code; its old print is marked replaced by a `reprinted` band event. Prints at the station this session is at unless `stationId` names another at the same park.',
        params: z.object({ id: z.string().uuid() }),
        body: ReprintBody,
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const [found] = await app.db.select().from(sale).where(eq(sale.id, req.params.id)).limit(1);
      if (!found || found.operatorId !== auth.operatorId) throw errors.notFound('Sale not found');
      await req.requirePermission('pos:print:reprint', { branchId: found.branchId });
      const headerActionId = req.headers['x-oto-action-id'];
      const actionId =
        req.body.actionId ?? (typeof headerActionId === 'string' ? headerActionId : null) ?? req.id;
      return withTx(app.db, opCtx(req), 'sale.reprint', async (tx) => {
        const [row] = await tx.select().from(sale).where(eq(sale.id, found.id)).limit(1);
        if (!row) throw errors.notFound('Sale not found');
        return reprintSale(
          tx,
          { accountId: auth.accountId, operatorId: auth.operatorId, requestId: req.id, stationId: auth.stationId },
          row,
          { kind: req.body.kind, bandId: req.body.bandId, stationId: req.body.stationId ?? null, reason: req.body.reason ?? null, actionId },
        );
      });
    },
  );

  app.get(
    '/:id',
    {
      config: { permission: 'pos:sale:read' },
      schema: {
        description:
          'One sale with its lines, discounts and payment attempts — the Sale detail view — and, since S2-11, its refunds (`refunds`, `refundStatus`, `refundableSatang`), its print jobs with reprints marked by `reprintOf` (`printJobs`) and its bands by short code (`bands`).',
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const detail = await getSaleDetail(app.db, auth.operatorId, req.params.id);
      const view = detail.sale as { branchId: string };
      // A sale at another branch is only readable by somebody scoped to it.
      await req.requirePermission('pos:sale:read', { branchId: view.branchId });
      // SCRUM-979 — a card payment that ended at the box settles on this read
      // as on its own (`GET /payments/attempts/:id`), so History's detail is not
      // left holding "Void unpaid sale" back. This one sale's attempts only.
      if (await recoverSaleTerminalAttempts(app.db, opCtx(req), auth.operatorId, req.params.id)) {
        return getSaleDetail(app.db, auth.operatorId, req.params.id);
      }
      return detail;
    },
  );
}
