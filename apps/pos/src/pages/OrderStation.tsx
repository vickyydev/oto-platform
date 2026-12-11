import { CustomerDisplayNotice } from '@/components/shared/CustomerDisplayNotice';
import { displacedOrder, registerSaleAtDisplacement } from '@/station/occupancy';
import { useBandHandoff } from '@/lib/bandHandoff';
import { useRecordedPaymentScope } from '@/lib/recordedPaymentScope';
import { DISPLAY_HANDOVER_WAIT } from '@/lib/displaySession';
import { paymentOrderIdentity } from '@/lib/paymentScope';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { StationHeader } from '@/components/shared/StationHeader';
import { Discount, FnbOrder, FnbOrderLine, ManualDiscount, MenuItem, SelectedModifier, Wristband } from '@/types';
import { useStation } from '@/station/StationContext';
import { announceSalePrinting, dispatchPrintJobs, fnbPrintJobs, promptSetupStation } from '@/lib/printRouting';
import { rungUpSaleOf, setSaleAtStake, setSaleOpen, setSaleRungUp } from '@/pwa/openSale';
import { takeCorrectedOrder } from '@/lib/correctedOrder';
import { useAddedSaleLink } from '@/lib/orderAddition';
import { customerScreenOnDisplay, useCustomerDisplayPref } from '@/lib/customerDisplayPref';
import { codeDiscountTotal } from '@/lib/customerDisplayCopy';
import { useCustomerTheme } from '@/lib/themePref';
import {
  getDiscountByCode,
  getDiscountReasons,
  recordFnbOrder,
} from '@/mockApi';
import { benefitsApi } from '@/api/benefits';
import { INVENTORY_DEFAULT_VARIANT_ID } from '@/types';
import { inventoryFor, refreshSellableStock, stockIsServerBacked } from '@/api/stock';
import { VariantPickerModal, type PickableVariant } from '@/components/shared/VariantPickerModal';
import { describeModifiers, hasModifiers, modifierSignature } from '@/lib/fnb';
import { PartyOrderBanner, partyBandOf, usePartyOrder } from '@/components/fnb/PartyOrderBanner';
import { chargeOrderToParty, linkGuestOrderToParty } from '@/api/partyGuestOrders';
import { fnbLineTotal } from '@/lib/cartWire';
import { validateItemPromoCode } from '@/lib/itemPromo';
import { useItemCartQuote } from '@/lib/cartQuote';
import { useSaleWriter, type SaleWriteInput, type SaleWriteOutcome } from '@/lib/saleWriter';
import { usePaymentStage, type PaymentSettlement } from '@/lib/usePaymentStage';
import { changeToGive, type CashChange } from '@/lib/changeToGive';
import { useFnbDisplay } from '@/lib/fnbDisplaySession';
import { useFoodCardCheckpoint, useRecalledFoodPayment } from '@/lib/recalledFoodPayment';
import { hasBridgeOrigin } from '@/api/bridge';
import { readBenefitScan, readVoucherScan, useStationScans, type StationScanEvent } from '@/lib/scanChannel';
import { useCounterTabScan } from '@/lib/tabScan';
import { usePageScanRoute } from '@/lib/pageScan';
import {
  CANCELLED_AT_THE_TILL,
  VOUCHER_AFTER_PAY,
  VOUCHER_AFTER_SALE,
  VOUCHER_BEING_PRICED,
  VOUCHER_NOT_COMBINABLE,
  isVoucherWebLink,
  looksLikeVoucherCode,
  looksLikeTypedFnbVoucher,
  useTillVoucher,
  voucherUnpricedReason,
  type HeldVoucher,
} from '@/lib/tillVoucher';
import { vouchersApi } from '@/api/vouchers';
import {
  RedeemVoucherEntry,
  UnsupportedVoucherAlert,
  TillRefusalNotice,
  VoucherCard,
  VoucherFreeItemLine,
  VoucherRefusalCard,
  VoucherUsedNote,
  appliedVoucherOf,
  voucherIsGift,
} from '@/components/till/RedeemVoucher';
import { ORDER_RAIL_FRAME, useOrderPanelFold } from '@/lib/orderPanelFold';
import { type ApiSalePrintJob } from '@/api/history';
import { apiBranchIdForSlug } from '@/api/catalogBridge';
import { GuestTabs } from '@/components/fnb/GuestTabs';
import { useBranch } from '@/branch/BranchContext';
import { useCatalogStore } from '@/store/CatalogStoreContext';
import { getDefaultTier } from '@/store/catalogStore';
import { catalogueSizesOf, menuIsServerBacked } from '@/api/menu';
import {
  buildItemCartPayload,
  offLedgerOnly,
  refusedPromoCodes,
  type ApiSale,
  type ItemCartIdentity,
  type SaleCartPayload,
} from '@/api/sales';
import {
  PriceSourceNote,
  SaleNotSavedNotice,
  SaleWriteFailure,
} from '@/components/till/SaleWriteStatus';
import { QuoteRefusalNote } from '@/components/fnb/QuoteRefusalNote';
import { QuoteFaultNote } from '@/components/fnb/QuoteFaultNote';
import { dropDiscountsForRemovedLines } from '@/lib/manualDiscount';
import { NO_TAB_FOUND_HINT, ScanWristband, noTabFoundTitle, plainBandTab, useHeldBandOnBox } from '@/components/fnb/ScanWristband';
import { ToastAction } from '@/components/ui/toast';
import { FoodSafetyBanner } from '@/components/fnb/FoodSafetyBanner';
import { BenefitScanModal, type ScannedBenefit } from '@/components/fnb/BenefitScanModal';
import { newId, oneDiscountHeldWords, orderDiscountsOf } from '@oto/shared';
import { MenuGrid } from '@/components/fnb/MenuGrid';
import { FnbCart } from '@/components/fnb/FnbCart';
import { FnbPayment, fnbPaymentResult, walletBalanceAfter } from '@/components/fnb/FnbPayment';
import { useCreditBands } from '@/lib/creditBands';
import { BAND_FOOD_REFUSALS } from '@oto/shared';
import { effectivePrepStation, effectiveTaxCategory } from '@/lib/menu';
import { bandHolderOf, withPrepaidServed } from '@/lib/bandFood';
import { FnbConfirmation } from '@/components/fnb/FnbConfirmation';
import { RecoveredFoodOrder } from '@/components/fnb/RecoveredFoodOrder';
import type { FoodPickupOptions } from '@oto/shared';
import { PickupCodeModal } from '@/components/fnb/PickupCodeModal';
import { ModifierSheet } from '@/components/fnb/ModifierSheet';
import { ManualDiscountModal } from '@/components/shared/ManualDiscountModal';
import { FnbCustomerDisplay, FnbCustomerStage } from '@/components/fnb/FnbCustomerDisplay';
import { FoodConsentModal } from '@/components/fnb/FoodConsentModal';
import { useOperator } from '@/auth/OperatorContext';
import { toast } from '@/hooks/use-toast';
import { Monitor, Ban, Gift } from 'lucide-react';
import { bahtText, satangText } from '@/lib/bahtText';

const STAFF_BENEFIT_DISCOUNT_ID = 'staff-benefit';

type Stage = 'scan' | 'order' | 'payment' | 'confirmation';

let orderCounter = 1;
let lineCounter = 1;

export default function OrderStation() {
  const { operator, offlineUnlock, can, locked } = useOperator();
  const staffLocked = useRef(locked);
  staffLocked.current = locked;
  const { station } = useStation();
  const { branch } = useBranch();
  const [, navigate] = useLocation();
  /**
   * THE MENU IS THE PLATFORM'S — SCRUM-232 landed `GET /branches/:id/menu` and
   * the catalogue store is hydrated from it at sign-in
   * (`api/catalogBridge.loadMenuFromApi`). Read through the store rather than
   * snapshotted at mount, so an item edited in the admin panel and pulled again
   * appears here without the station being reopened.
   *
   * `menuIsServerBacked()` says whether that hydration actually happened; when
   * it did not — a deployment with no menu route — the ported catalogue is what
   * is on screen and the grid says so rather than passing it off as the park's.
   */
  const { menuItems: branchMenu, menuCategories } = useCatalogStore();
  const menuFromPlatform = menuIsServerBacked();

  const [stage, setStage] = useState<Stage>('scan');
  // SCRUM-1226 — read by a band look-up's late answer and the refusal's guest button.
  const stageRef = useRef<Stage>(stage);
  stageRef.current = stage;
  const [wristband, setWristband] = useState<Wristband | null>(null);
  const menuItems = useMemo(() => wristband?.stayId
    ? branchMenu.filter(item => effectiveTaxCategory(item, menuCategories) !== 'bar')
    : branchMenu, [branchMenu, menuCategories, wristband?.stayId]);
  /**
   * S2-14a round 2 — whether this order spends the scanned wallet. Preselected
   * whenever the band carries credit (the prototype's tender card); staff can
   * take it off to collect the whole order another way.
   */
  const [useCredit, setUseCredit] = useState(true);
  const [cart, setCart] = useState<FnbOrderLine[]>([]);
  const [orderNote, setOrderNote] = useState('');
  const [manualDiscounts, setManualDiscounts] = useState<ManualDiscount[]>([]);
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  /**
   * THE PROMO CODES ON THIS ORDER — SCRUM-362. The branch's own discount
   * definitions, as the catalogue store holds them; they travel with the order
   * to the platform, which prices them, and the local fallback prices them with
   * the same engine when the platform cannot be asked.
   */
  const [promoCodes, setPromoCodes] = useState<Discount[]>([]);
  /** The refusal for the last code entered, drawn under the entry. */
  const [promoError, setPromoError] = useState('');
  const [completedOrder, setCompletedOrder] = useState<FnbOrder | null>(null);
  /** SCRUM-1232 — the change to hand back from the completed order's cash, for its confirmation. */
  const [orderChange, setOrderChange] = useState<CashChange | null>(null);
  const [newBalance, setNewBalance] = useState<number | null>(null);
  /**
   * WRITING THE ORDER — the same writer the till uses (`lib/saleWriter.ts`), so
   * pressing Pay twice produces one sale, a retry is the same sale, and a
   * refusal is shown rather than swallowed. Nothing here re-implements any of
   * that.
   */
  const saleWriter = useSaleWriter();
  // SCRUM-1204 — "Add to this order" from History: the next order this station finishes is linked to that order.
  // SCRUM-1205 — the order rides on the cart, so its one discount counts.
  const [addToSaleId, setAddToSaleId] = useState<string | null>(null);
  const addedSaleLink = useAddedSaleLink(saleWriter.state, toast, (target) => setAddToSaleId(target?.sourceSaleId ?? null));
  const recordedPayments = useRecordedPaymentScope();
  /** The sale the platform holds for the order on the confirmation screen. */
  const [platformSale, setPlatformSale] = useState<ApiSale | null>(null);
  /**
   * SCRUM-208 — the platform's own print jobs for the closed order, so the
   * confirmation names only the prep stations it actually printed. Null until
   * they land, and on a deployment whose sale read carries none — the
   * confirmation then falls back to what the order built.
   */
  const [platformPrintJobs, setPlatformPrintJobs] = useState<ApiSalePrintJob[] | null>(null);
  const completedSaleRef = useRef<string | null>(null);
  const paymentSnapshotRef = useRef<{ epoch: number; scope: string; prepare: () => Promise<SaleWriteOutcome>; complete: (sale: ApiSale, settlements: readonly PaymentSettlement[]) => void } | null>(null);
  /**
   * S2-10b (SCRUM-207) — a Lucky Wheel voucher on this order: the Kids Pizza
   * the wheel gave away is redeemed here. The same hook and the same rules as
   * the ticket till (`lib/tillVoucher.ts`): looked up and held by the platform,
   * priced by the quote, used up when the order is paid, online only.
   */
  const stationOffline = (): boolean =>
    (typeof navigator !== 'undefined' && navigator.onLine === false) || offlineUnlock !== null;
  // A sale this screen rang up is the writer's to void when the order changes
  // after the charge opened (`ownsSale`); any other the platform names is voided
  // only when staff choose the refusal's offer (C1, M12).
  const voucher = useTillVoucher({ isOffline: stationOffline, ownsSale: saleWriter.ownsSale });
  /** The platform's words when throwing the order away could not void the sale it was rung up as. */
  const [cancelRefusal, setCancelRefusal] = useState<string | null>(null);
  /** The voucher the last order used up, for its confirmation screen. */
  const [voucherUsed, setVoucherUsed] = useState<HeldVoucher | null>(null);
  /** The voucher's code as the order carries it, one stable list per voucher. */
  const voucherCodes = useMemo(
    () => (voucher.held ? [voucher.held.code] : []),
    [voucher.held],
  );
  /**
   * Bumped whenever this station starts a new order, so an answer for the
   * previous guest cannot land on the one now at the counter — the same guard
   * `saleEpochRef` is in `pages/Till.tsx`.
   */
  const orderEpochRef = useRef(0);

  // Same reason as the till's (S2-06): a new build must not be swapped in
  // under an order somebody is still taking.
  const orderOnScreen = cart.length > 0 || completedOrder !== null || voucher.held !== null;
  useEffect(() => {
    setSaleOpen('order-station', orderOnScreen);
    return () => setSaleOpen('order-station', false);
  }, [orderOnScreen]);
  // SCRUM-878 — what a staff session's end keeps: an order with something to
  // lose, never a finished order still on screen.
  const orderAtStake = completedOrder === null && (cart.length > 0 || voucher.held !== null);
  useEffect(() => {
    setSaleAtStake('order-station', orderAtStake);
    return () => setSaleAtStake('order-station', false);
  }, [orderAtStake]);
  // SCRUM-964 — an order rung up (a QR or card payment may be waiting) is offered Continue only, as the till's is.
  const rungUpNow = rungUpSaleOf(saleWriter.state);
  useEffect(() => {
    setSaleRungUp('order-station', rungUpNow);
    return () => setSaleRungUp('order-station', null);
  }, [rungUpNow]);
  const [pickupOptions, setPickupOptions] = useState<FoodPickupOptions>({});
  const [pickupCode, setPickupCode] = useState('');
  const [pickupClaimId, setPickupClaimId] = useState<string | null>(null);
  const [showPickupModal, setShowPickupModal] = useState(false);
  const [showCustomerDisplay, setShowCustomerDisplay] = useCustomerDisplayPref();
  const [customerTheme] = useCustomerTheme();

  // Staff benefit (Task #231): a scanned staff member's QR applies their comp/
  // free-items/credit/standing-discount to the current cart, ONLY here at the
  // F&B order station. S2-21 round 3 — the PLATFORM prices it: the QR rides
  // every quote and the commit (`benefitPayload`), the platform answers the
  // four amounts and claims the quota when the order is rung up, and the
  // breakdown and the "Staff benefit" row below are drawn from its answer.
  const [showBenefitScan, setShowBenefitScan] = useState(false);
  const [benefit, setBenefit] = useState<ScannedBenefit | null>(null);

  // Modifier selection sheet. lineId is set when editing an existing cart line.
  const [sheetItem, setSheetItem] = useState<MenuItem | null>(null);
  const [sheetMode, setSheetMode] = useState<'add' | 'edit'>('add');
  const [sheetLineId, setSheetLineId] = useState<string | null>(null);

  // Food consent: when the band's child is not authorized to order food
  // (mayOrderFood:false), adding is blocked until staff record an explicit
  // override (stamped on the finalized order). pendingItem is held over the modal.
  const [showFoodConsent, setShowFoodConsent] = useState(false);
  const [pendingItem, setPendingItem] = useState<MenuItem | null>(null);
  const [foodOverride, setFoodOverride] = useState<FnbOrder['foodConsentOverride'] | null>(null);

  // Variant (size/flavour) picker for stock-tracked F&B items with >1 variant
  // (e.g. Slushie Red/Blue/Green). variantItem holds the item awaiting a pick;
  // pendingVariant carries the choice through the modifier sheet into the cart.
  const [variantItem, setVariantItem] = useState<MenuItem | null>(null);
  const [pendingVariant, setPendingVariant] = useState<
    { variantId: string; variantLabel: string } | null
  >(null);

  const lines = cart;

  // Consume a "start corrected order" handoff from the History screen (after a
  // refund). Preloads the wristband + cart (with fresh line ids) and drops staff
  // at the order stage to rebuild and re-charge. Runs once on mount.
  useEffect(() => {
    const correction = takeCorrectedOrder();
    if (!correction || correction.kind !== 'fnb') return;
    if (correction.branchId && correction.branchId !== branch.apiId) {
      toast({ title: 'Switch to the original park before correcting this sale', variant: 'destructive' });
      return;
    }
    setPickupOptions({ takeaway: correction.takeaway, noServe: correction.noServe });
    setPickupCode(correction.pickupCode ?? '');
    setOrderNote(correction.note ?? '');
    addedSaleLink.arm(correction.addTo);
    if (correction.notice) toast({ title: correction.addTo ? 'Add to this order' : 'Complete the corrected order', description: correction.notice, duration: 20000 });
    setWristband(correction.wristband ?? null);
    setCart(correction.lines.map((l) => ({ ...l, id: `line-${lineCounter++}` })));
    setStage('order');
  }, [branch.apiId, addedSaleLink]);

  /**
   * The scanned benefit as the order carries it to the platform: the QR and
   * this scan's application id (S2-21 round 3). Never a figure — the platform
   * prices it on every quote and claims its quota at the commit.
   */
  const benefitPayload = useMemo(
    () => (benefit ? { applicationId: benefit.applicationId, code: benefit.code } : null),
    [benefit],
  );

  /**
   * WHO THIS ORDER BELONGS TO, in the platform's own ids — S2-09b.
   *
   * Null when this deployment has no platform station or no platform branch for
   * the one on screen. The order is then priced on this till and said to be, and
   * the confirmation says plainly that nothing was written to the ledger.
   */
  const orderIdentity: ItemCartIdentity | null = useMemo(() => {
    const branchId = apiBranchIdForSlug(branch.id);
    if (!branchId || !station?.stationId || !operator) return null;
    return {
      branchId,
      stationId: station.stationId,
      // An F&B item is priced from its catalogue row, not from a tier table;
      // the field is the ticket cart's and the platform ignores it here.
      tier: getDefaultTier()?.id ?? 'tourist',
      channel: 'fnb',
      ...pickupOptions,
      pickupCode: pickupCode || null,
      pickupClaimId,
      // SCRUM-208 — name the band's member to the platform where the tab has
      // one, so the prep ticket carries the member's children's allergy line.
      // A guest order or a walk-in band names none; nothing is looked up here.
      memberId: wristband?.memberId ?? null,
      customerPhone: null,
      customerNickname: null,
      accountId: operator.id,
      accountName: operator.name,
      // SCRUM-494 — the band's child, so the prep ticket prints their own
      // allergy line and the prepaid lines are served from their stay.
      bandHolder: bandHolderOf(wristband, foodOverride),
      creditGuestWalletId: wristband?.creditWalletId,
      ...(addToSaleId ? { addToSaleId } : {}),
    };
  }, [branch.id, station?.stationId, operator, pickupOptions, pickupCode, pickupClaimId, wristband, foodOverride, addToSaleId]);
  const foodRecovery = useRecalledFoodPayment(orderIdentity?.branchId, orderIdentity?.stationId, operator?.id);
  /**
   * SCRUM-1200 — a party wristband on this order: who pays by the host's
   * choice at booking (switchable for this order), the party bill or the
   * counter.
   */
  const partyBranchId = apiBranchIdForSlug(branch.id);
  const partyOrder = usePartyOrder(partyBranchId, wristband?.code ?? null);
  const [partyCharging, setPartyCharging] = useState(false);

  /**
   * THE PRICE THE PLATFORM QUOTES FOR THIS ORDER. Every figure the order panel,
   * the customer display and the payment screen show comes from here. The
   * prototype totalled the order in the browser (`computeFnbTotals`); the
   * fallback is now the platform's own engine run on this till
   * (`itemOrderTotals`, SCRUM-271), and when it is what is on screen
   * `PriceSourceNote` says so beside the total.
   *
   * Switched off once the order is confirmed: the sale's own figures stand from
   * then on, and re-quoting a finished order could only disagree with the
   * receipt in the guest's hand.
   */
  const order = useItemCartQuote({
    kind: 'fnb',
    lines,
    manualDiscounts,
    promos: promoCodes,
    identity: orderIdentity,
    enabled: !locked && stage !== 'confirmation',
    // S2-10b — the held voucher rides by its code; the platform prices it.
    promoCodes: voucherCodes,
    // S2-21 round 3 — the scanned staff benefit rides by its QR; the platform prices it.
    benefit: benefitPayload,
  });
  const { subtotal, total, taxBreakdown } = order.totals;

  /**
   * THE BENEFIT AS THE PLATFORM PRICED IT for this scan — or, with the link
   * down, as the counter's box did (comp and the standing percent; free items
   * and credit "online only"). Null until a quote answers for this scan, and
   * whenever the platform's figure is not the one on screen: this device never
   * works a benefit out itself.
   */
  const benefitQuote =
    benefit && order.quote.benefit && order.quote.benefit.applicationId === benefit.applicationId
      ? order.quote.benefit
      : null;

  // The prototype's fold, from the platform's figures: ONE order-scope
  // "Staff benefit" row on the panel, the receipt and the customer display —
  // comp for an owner's comp, otherwise the combined relief. Display only: the
  // platform builds the row itself and refuses one sent by a till.
  const benefitDiscount: ManualDiscount | null = useMemo(() => {
    if (!benefitQuote || benefitQuote.totalReliefSatang <= 0) return null;
    return {
      id: STAFF_BENEFIT_DISCOUNT_ID,
      scope: 'order',
      type: benefitQuote.isComp ? 'comp' : 'fixed',
      value: benefitQuote.isComp ? 0 : benefitQuote.totalReliefSatang / 100,
      reason: 'Staff benefit',
      note: `Scanned: ${benefitQuote.name} (${benefitQuote.benefitRole})`,
      amountTHB: benefitQuote.appliedSatang / 100,
      appliedBy: operator?.name ?? benefitQuote.name,
      appliedById: operator?.id ?? benefitQuote.employeeId,
      appliedAt: new Date().toISOString(),
    };
  }, [benefitQuote, operator]);

  const effectiveManualDiscounts = useMemo(
    () => (benefitDiscount ? [...manualDiscounts, benefitDiscount] : manualDiscounts),
    [manualDiscounts, benefitDiscount],
  );
  const manualAmounts = useMemo(
    () =>
      benefitDiscount && benefitQuote
        ? { ...order.totals.manualAmounts, [STAFF_BENEFIT_DISCOUNT_ID]: benefitQuote.appliedSatang / 100 }
        : order.totals.manualAmounts,
    [order.totals.manualAmounts, benefitDiscount, benefitQuote],
  );

  /**
   * A BENEFIT THE PLATFORM (OR THE BOX) REFUSED comes off the order, with its
   * words — a revoked QR, someone who has left, nothing set up today, a QR
   * already used on a closed sale. Keyed on the refusal itself, so each is acted
   * on once.
   */
  useEffect(() => {
    const refused = order.error;
    if (!benefit || !refused || refused.kind !== 'refusal' || !refused.code?.startsWith('BENEFIT_')) return;
    setBenefit(null);
    toast({ title: 'Staff benefit not applied', description: refused.message, variant: 'destructive' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.error]);

  /**
   * THE PLATFORM LOOKED AT THIS ORDER AND OBJECTED — SCRUM-342, told apart by
   * kind since SCRUM-351.
   *
   * While a refusal stands the charge button is off. The rule that refused the
   * quote is the rule the commit meets, so the press could only carry the guest
   * to the payment screen and fail there; the refusal was advisory and the money
   * never moved. It clears the moment a later quote answers — the question
   * answered, the line taken off — and the button comes back with it.
   *
   * A FAULT IS NOT THAT, and this station used to have to recognise one by its
   * message text. The hook now says which it got (`lib/cartQuote.ts`): the api
   * breaking, or a proxy answering in its place. Neither is a judgement on this
   * order, so the button stays on and the station sells through the outage on
   * this till's own figures — `QuoteFaultNote` says the platform failed and
   * `PriceSourceNote` says whose figure is on the screen.
   *
   * An order the platform was never asked about is a third thing and reaches
   * neither note: `quoteItemCart` answers that one with this till's figures and
   * a reason rather than rejecting (`api/sales.ts`), so `order.error` is null
   * and only the source note is drawn.
   */
  const quoteError = order.error;
  const quoteRefusal = quoteError && quoteError.kind === 'refusal' ? quoteError : null;
  const quoteFault = quoteError && quoteError.kind === 'fault' ? quoteError : null;

  /**
   * S2-10b — the voucher on this order as the platform priced it, and whether
   * that holds the charge back: an order carrying a voucher is charged only at
   * the platform's own figure, and not while the platform says the voucher has
   * nothing to come off here. The reason rides the charge button as its title,
   * as a refusal's does, and the voucher's card says it in full.
   */
  const voucherQuote =
    voucher.held && order.quote.source === 'platform' ? (order.quote.voucher ?? null) : null;
  /** Rung up with the voucher: it goes only with a void now, which the X and Clear do. */
  const voucherRungUp =
    voucher.held !== null && saleWriter.committed?.id === voucher.held.saleId;
  /**
   * Why the platform's figure is missing, when it is: its refusal in its own
   * words (a lost hold answers VOUCHER_NOT_HELD), and "online only" only when
   * nothing answered (`voucherUnpricedReason`).
   */
  const voucherUnpriced = voucher.held
    ? voucherUnpricedReason({
        quote: order.quote,
        pending: order.pending,
        error: order.error,
        offline: stationOffline(),
      })
    : null;
  const voucherChargeBlock = !voucher.held
    ? null
    : voucher.busy
      ? 'Checking the voucher…'
      : voucherQuote === null
        ? (voucherUnpriced ?? 'Pricing the voucher…')
        : !voucherQuote.applicable
          ? (voucherQuote.reason ?? 'This voucher has nothing to come off on this order')
          : null;

  /**
   * The rows as the panel draws them: the platform's figure against each line
   * where it has quoted one, the till's where it has not.
   *
   * The cart itself is never rewritten with a quoted figure — `cart` stays the
   * record of what staff put in it, and this is the view of it. Rewriting the
   * cart would make the next quote reconcile against the previous quote's
   * answer instead of against what was ordered.
   */
  const displayLines = useMemo(() => {
    const quoted = order.quote.lineTotals;
    if (!quoted) return lines;
    return lines.map((line) =>
      quoted[line.id] === undefined ? line : { ...line, lineTotal: quoted[line.id] },
    );
  }, [lines, order.quote.lineTotals]);
  const paymentEpoch = orderEpochRef.current;
  const paymentScope = JSON.stringify([paymentEpoch, paymentOrderIdentity(orderIdentity), lines, manualDiscounts, voucherCodes, orderNote, benefit?.applicationId]);
  const paymentScopeRef = useRef({ epoch: paymentEpoch, scope: paymentScope });
  paymentScopeRef.current = { epoch: paymentEpoch, scope: paymentScope };
  const paymentContextCurrent = (): boolean => orderEpochRef.current === paymentEpoch && paymentScopeRef.current.scope === paymentScope;
  const notePaymentLeftBehind = (saleId: string) => {
    if (saleId) toast({ title: 'Check the previous order in History', description: `The payment answer belongs to sale ${saleId}. This station changed, so no local order was completed or printed.`, variant: 'destructive' });
  };

  // Total qty per menu item across all lines — drives the badge in the grid.
  const quantities = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of cart) map[line.menuItem.id] = (map[line.menuItem.id] ?? 0) + line.qty;
    return map;
  }, [cart]);

  const makeLine = (
    item: MenuItem,
    selected: SelectedModifier[],
    qty: number,
    note?: string,
    variant?: { variantId: string; variantLabel: string } | null,
  ): FnbOrderLine => ({
    id: `line-${lineCounter++}`,
    menuItem: item,
    qty,
    selectedModifiers: selected,
    lineTotal: fnbLineTotal(item, selected, qty),
    note,
    ...(variant
      ? { variantId: variant.variantId, variantLabel: variant.variantLabel }
      : {}),
  });

  // Available stock for a (stock-tracked) item's chosen variant, or null when the
  // item isn't tracked. Single-variant items have no variantId on the line, so
  // they resolve against the Default variant — same as recordFnbOrder's decrement.
  const variantStockCap = (item: MenuItem, variantId?: string): number | null => {
    if (!item.inventoryItemId) return null;
    const inv = inventoryFor(item.inventoryItemId);
    if (!inv) return null;
    const v = inv.variants.find((x) => x.id === (variantId ?? INVENTORY_DEFAULT_VARIANT_ID));
    return v ? v.stock : null;
  };

  // --- Prepaid item redemption -------------------------------------------
  // How many units of a given menuItemId are already sitting in the cart as
  // pending prepaid lines (not yet committed). Used to block over-redemption.
  const pendingPrepaidQty = (menuItemId: string): number =>
    cart.filter((l) => l.isPrepaid && l.menuItem.id === menuItemId).reduce((s, l) => s + l.qty, 0);

  const handleRedeemPrepaidItem = (entitlement: { menuItemId: string; qty: number; redeemedQty: number }) => {
    const remaining = entitlement.qty - entitlement.redeemedQty - pendingPrepaidQty(entitlement.menuItemId);
    if (remaining <= 0) return;
    const menuItem = menuItems.find((m) => m.id === entitlement.menuItemId);
    if (!menuItem) return;
    // Zero-charge line — already paid at booking. Does NOT merge with paid lines.
    const line: FnbOrderLine = {
      id: `line-${lineCounter++}`,
      menuItem,
      qty: 1,
      selectedModifiers: [],
      lineTotal: 0,
      isPrepaid: true,
      // SCRUM-494 — served from the platform stay the scan resolved.
      ...(wristband?.stayId ? { prepaidStayId: wristband.stayId } : {}),
    };
    setCart((prev) => [...prev, line]);
  };

  const addOrMerge = (
    item: MenuItem,
    selected: SelectedModifier[],
    qty: number,
    note?: string,
    variant?: { variantId: string; variantLabel: string } | null,
  ) => {
    const sig = modifierSignature(selected);
    const variantId = variant?.variantId;
    setCart((prev) => {
      // Clamp against the chosen variant's stock, counting everything already in
      // the cart for the same item+variant so split lines can't oversell as a set.
      const cap = variantStockCap(item, variantId);
      let addQty = qty;
      if (cap !== null) {
        const committed = prev
          .filter(
            (l) =>
              l.menuItem.id === item.id && (l.variantId ?? '') === (variantId ?? ''),
          )
          .reduce((s, l) => s + l.qty, 0);
        addQty = Math.min(qty, Math.max(0, cap - committed));
        if (addQty <= 0) return prev;
      }
      // Only merge into a twin with the SAME note + variant — distinct notes or
      // sizes stay separate lines so each reaches the kitchen/bar as its own line.
      const idx = prev.findIndex(
        (l) =>
          l.menuItem.id === item.id &&
          modifierSignature(l.selectedModifiers) === sig &&
          (l.note ?? '') === (note ?? '') &&
          (l.variantId ?? '') === (variantId ?? '')
      );
      if (idx >= 0) {
        const next = [...prev];
        const merged = next[idx];
        const newQty = merged.qty + addQty;
        next[idx] = { ...merged, qty: newQty, lineTotal: fnbLineTotal(item, selected, newQty) };
        return next;
      }
      return [...prev, makeLine(item, selected, addQty, note, variant)];
    });
  };

  // After any variant choice (or none), branch to the modifier sheet or add
  // straight to the cart, carrying the chosen variant through.
  const continueAdd = (
    item: MenuItem,
    variant: { variantId: string; variantLabel: string } | null,
  ) => {
    if (hasModifiers(item)) {
      setPendingVariant(variant);
      setSheetItem(item);
      setSheetMode('add');
      setSheetLineId(null);
      return;
    }
    addOrMerge(item, [], 1, undefined, variant);
  };

  /**
   * The sizes the counter asks about: a stocked item's sizes with their counts
   * (`api/stock.ts`). An item the platform tracks whose counts this till could
   * not read is offered its catalogue sizes uncounted (S2-14b), since the
   * platform asks which size of it was sold; an untracked item is asked nothing,
   * as in the prototype.
   */
  const pickableSizesFor = (item: MenuItem | null): PickableVariant[] => {
    if (!item?.inventoryItemId) return [];
    const inv = inventoryFor(item.inventoryItemId);
    if (inv) return inv.variants.length > 1 ? inv.variants : [];
    return catalogueSizesOf(item.id);
  };

  const proceedAdd = (item: MenuItem) => {
    // Multi-variant stocked item → ask staff which size/flavour first.
    if (pickableSizesFor(item).length > 1) {
      setVariantItem(item);
      return;
    }
    // Single-variant or untracked → no variant label needed (decrement falls back
    // to the Default variant in recordFnbOrder).
    continueAdd(item, null);
  };

  const handlePickVariant = (variantId: string) => {
    const item = variantItem;
    setVariantItem(null);
    if (!item || !item.inventoryItemId) return;
    const v = pickableSizesFor(item).find((x) => x.id === variantId);
    continueAdd(item, v ? { variantId: v.id, variantLabel: v.label } : null);
  };

  const handleAdd = (item: MenuItem) => {
    if (wristband?.stayId && effectiveTaxCategory(item, menuCategories) === 'bar') {
      toast({ title: BAND_FOOD_REFUSALS.CHILD_ITEM_RESTRICTED, variant: 'destructive' });
      return;
    }
    // Block adds entirely until staff record a food-consent override for a band
    // whose child the parent did not authorize to order food.
    if (wristband?.mayOrderFood === false && !foodOverride) {
      setPendingItem(item);
      setShowFoodConsent(true);
      return;
    }
    proceedAdd(item);
  };

  const handleFoodOverride = () => {
    if (!operator) return;
    setFoodOverride({
      byId: operator.id,
      byName: operator.name,
      at: new Date().toISOString(),
    });
    setShowFoodConsent(false);
    const item = pendingItem;
    setPendingItem(null);
    if (item) proceedAdd(item);
  };

  const handleEditLine = (line: FnbOrderLine) => {
    // Every line opens the edit sheet — even no-modifier items — so staff can add
    // or change a free-text note (qty is still also editable inline via the stepper).
    setSheetItem(line.menuItem);
    setSheetMode('edit');
    setSheetLineId(line.id);
  };

  const handleSheetSave = (selected: SelectedModifier[], qty: number, note?: string) => {
    const item = sheetItem;
    if (!item) return;
    if (sheetMode === 'edit' && sheetLineId) {
      const editedId = sheetLineId;
      const sig = modifierSignature(selected);
      setCart((prev) => {
        // If the edited configuration now matches another existing line (same
        // item + modifiers + note), merge their quantities so identical items
        // stay collapsed. Differing notes keep the lines separate.
        const twinIdx = prev.findIndex(
          (l) =>
            l.id !== editedId &&
            l.menuItem.id === item.id &&
            modifierSignature(l.selectedModifiers) === sig &&
            (l.note ?? '') === (note ?? '')
        );
        if (twinIdx >= 0) {
          const edited = prev.find((l) => l.id === editedId);
          const addQty = edited?.qty ?? qty;
          const next = prev
            .filter((l) => l.id !== editedId)
            .map((l) => {
              if (l.id !== prev[twinIdx].id) return l;
              const newQty = l.qty + addQty;
              return { ...l, qty: newQty, lineTotal: fnbLineTotal(item, selected, newQty) };
            });
          // The edited line merged into its twin and no longer exists — drop
          // any manual discount that targeted it.
          setManualDiscounts((mds) => dropDiscountsForRemovedLines(mds, next.map((l) => l.id)));
          return next;
        }
        return prev.map((l) =>
          l.id === editedId
            ? {
                ...l,
                selectedModifiers: selected,
                qty,
                lineTotal: fnbLineTotal(item, selected, qty),
                note,
              }
            : l
        );
      });
    } else {
      addOrMerge(item, selected, qty, note, pendingVariant ?? undefined);
    }
    closeSheet();
  };

  const closeSheet = () => {
    setSheetItem(null);
    setSheetLineId(null);
    setPendingVariant(null);
  };

  const handleChangeQty = (lineId: string, qty: number) => {
    if (qty <= 0) {
      // Line is being removed — drop any manual discount that targeted it.
      setManualDiscounts((prev) => prev.filter((md) => md.targetLineId !== lineId));
    }
    setCart((prev) => {
      if (qty <= 0) return prev.filter((l) => l.id !== lineId);
      return prev.map((l) => {
        if (l.id !== lineId) return l;
        // Clamp the new qty to the variant's stock, less what other lines of the
        // same item+variant already hold, so the stepper can't oversell.
        let nextQty = qty;
        const cap = variantStockCap(l.menuItem, l.variantId);
        if (cap !== null) {
          const others = prev
            .filter(
              (o) =>
                o.id !== lineId &&
                o.menuItem.id === l.menuItem.id &&
                (o.variantId ?? '') === (l.variantId ?? ''),
            )
            .reduce((s, o) => s + o.qty, 0);
          nextQty = Math.min(nextQty, Math.max(1, cap - others));
        }
        return {
          ...l,
          qty: nextQty,
          lineTotal: fnbLineTotal(l.menuItem, l.selectedModifiers, nextQty),
        };
      });
    });
  };

  /**
   * SCRUM-1205 — ONE DISCOUNT PER ORDER, said here before a second one is
   * taken (the platform's list, `orderDiscountsOf`): a manual discount, a promo
   * code, the staff benefit or a money-off voucher. A new benefit scan still
   * replaces the one on the order.
   */
  const cartDiscounts = orderDiscountsOf({
    manualDiscounts,
    promoCodes: promoCodes.map((promo) => promo.code),
    voucher: voucher.held ? { effectType: voucher.held.view.effect?.type } : null,
    benefit: !!benefit,
  });
  const oneDiscountNote = oneDiscountHeldWords(cartDiscounts);
  const oneDiscountNoteBesides = (kind: 'benefit') =>
    oneDiscountHeldWords(cartDiscounts.filter((d) => d.kind !== kind));

  const handleApplyManualDiscount = (md: ManualDiscount) => {
    if (oneDiscountNote) {
      toast({ title: 'One discount per order', description: oneDiscountNote, variant: 'destructive' });
      return;
    }
    setManualDiscounts((prev) => [...prev, md]);
  };

  /**
   * Take the scanned benefit off the order. Rung up already (the payment
   * screen was opened, then Back): the platform is asked to give its quota back
   * now (`DELETE /sales/:id/benefit`) — best effort, since the sale cannot be
   * closed with it any more and a void gives it back too — and the next Pay
   * rings the order up again without it.
   */
  const removeBenefit = () => {
    const rungUp = saleWriter.committed;
    if (benefit && rungUp && rungUp.status === 'tendering') {
      void benefitsApi.removeFromSale(rungUp.id).catch(() => undefined);
    }
    setBenefit(null);
  };

  const handleRemoveManualDiscount = (id: string) => {
    // The staff-benefit row isn't stored in `manualDiscounts` — it's derived
    // from the platform's figures for the scan — so removing it means
    // un-scanning instead.
    if (id === STAFF_BENEFIT_DISCOUNT_ID) {
      removeBenefit();
      return;
    }
    setManualDiscounts((prev) => prev.filter((md) => md.id !== id));
  };

  /** A benefit scanned at the dialog or at this counter's scanner. One per order: a new scan replaces it. */
  const applyBenefit = (scanned: ScannedBenefit) => {
    // SCRUM-1205 — one discount per order: the benefit replaces only a benefit.
    const besides = oneDiscountNoteBesides('benefit');
    if (besides) {
      toast({ title: 'One discount per order', description: besides, variant: 'destructive' });
      return;
    }
    if (benefit && benefit.applicationId !== scanned.applicationId) removeBenefit();
    setBenefit(scanned);
  };

  /**
   * Put a promo code on the order, or say why it cannot go on.
   *
   * The code is looked up in the branch's discount definitions and checked
   * against THIS order — its scope, its window, its limits — before it is
   * applied, the way the ticket till checks one (`pages/Till.tsx`). What makes
   * a code applicable here is `lib/itemPromo.ts`: the same engine, over the
   * same rows, that the platform will price the order with. The platform reads
   * the code from the park's own definition, not this station's copy of it
   * (SCRUM-401), so a code the copy still passes can come back refused, and it
   * then comes off the order with the platform's reason (below).
   */
  const handleApplyPromoCode = (code: string) => {
    // S2-10b — no promo code beside a voucher: the platform's own rule, said
    // here before the code is taken rather than at the charge.
    if (voucher.held) {
      setPromoError(VOUCHER_NOT_COMBINABLE);
      return;
    }
    // SCRUM-1205 — one discount per order.
    if (oneDiscountNote) {
      setPromoError(oneDiscountNote);
      return;
    }
    const promo = getDiscountByCode(code);
    if (!promo) {
      // A Lucky Wheel voucher in the promo box is never taken as a discount
      // code: its value is the platform's, and it goes on through Redeem voucher.
      setPromoError(
        looksLikeVoucherCode(code)
          ? `"${code.toUpperCase()}" is a Lucky Wheel voucher, not a promo code — use Redeem voucher`
          : `Code "${code.toUpperCase()}" was not found.`,
      );
      return;
    }
    // No customer phone is passed: an order at this counter is against a band
    // or no one at all, and a band carries no phone (`types.ts:Wristband`), so
    // a per-customer limit has nobody to count against here.
    const result = validateItemPromoCode(promo, lines, { applied: promoCodes });
    if (!result.ok) {
      setPromoError(result.reason);
      return;
    }
    setPromoError('');
    setPromoCodes((prev) => [...prev, promo]);
  };

  const handleRemovePromoCode = (code: string) => {
    setPromoCodes((prev) => prev.filter((promo) => promo.code !== code));
    setPromoError('');
  };

  /**
   * SCRUM-401 — A CODE THE PLATFORM REFUSED COMES OFF THE ORDER, as it does on
   * the ticket till (`pages/Till.tsx`).
   *
   * The platform prices every code from the park's own definition, so a code
   * this station's copy still honours can come back refused on the quote. The
   * panel draws code badges from the platform's figures, which leaves a refused
   * code with no badge and no remove button. Kept, it would be sent with every
   * quote and commit, it would still count in this station's own stacking check
   * (`validateItemPromoCode`), refusing the next code against one nobody can
   * see, and typed again it would be "already applied". So it is taken off as
   * its remove button would take it, and the platform's reason goes on the promo
   * box's refusal line, after the removal has cleared it (`refusedPromoCodes`).
   *
   * Keyed on the quote alone: the platform's answer replaces it only when it is
   * about the order on screen, codes included, and the removal changes the
   * order, so each answer is acted on once.
   */
  useEffect(() => {
    const refused = refusedPromoCodes(order.quote, promoCodes);
    if (refused.length === 0) return;
    for (const { code } of refused) handleRemovePromoCode(code);
    setPromoError(refused.map((rejected) => rejected.reason).join(' '));
    // `promoCodes` is read as it stands with this quote, which was answered for
    // it; `handleRemovePromoCode` is redefined every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.quote]);

  /**
   * S2-10b — A VOUCHER CODE, HOWEVER IT ARRIVED: the box's scanner through the
   * station channel, a USB scanner typing into this page, or Redeem voucher.
   * What this counter knows before asking is said here; every other answer is
   * the platform's (`lib/tillVoucher.ts`).
   */
  const redeemVoucher = (raw: string): Promise<boolean> => {
    const typed = raw.trim().toUpperCase();
    // One of the park's own discount codes belongs in the promo box: asked
    // about as a voucher it would count a wrong code against this till.
    const blockedBy = getDiscountByCode(typed)
      ? `"${typed}" is a promo code — enter it in the promo code box`
      : stage === 'payment'
        ? VOUCHER_AFTER_PAY
        : promoCodes.length > 0
          ? VOUCHER_NOT_COMBINABLE
          : null;
    return voucher.redeem(typed, blockedBy);
  };

  /** A scan — from the box, or from a USB scanner on this computer. */
  const redeemScannedVoucher = (code: string) => {
    if (staffLocked.current) return;
    if (stage === 'confirmation') {
      toast({ title: VOUCHER_AFTER_SALE, description: isVoucherWebLink(code) ? undefined : code, variant: 'destructive' });
      return;
    }
    if (stage === 'payment') {
      // The cart panel is not on the payment screen: say it where staff look.
      toast({ title: VOUCHER_AFTER_PAY, description: code, variant: 'destructive' });
      return;
    }
    // Scanned before a band is chosen, it starts a guest order — the guest at
    // the counter is holding the slip (the shop screen's rule for a product).
    if (stage === 'scan') loadBand(null);
    void redeemVoucher(code);
  };
  // SCRUM-731 — a wristband or a credit voucher at this counter's scanner opens
  // what a typed code opens, from the same form, and only on the first screen.
  const tabScan = useCounterTabScan({ stage, held: wristband, locked, noun: 'order' });
  useBandHandoff('/order-station', station?.stationId, branch.id, locked, tabScan.take);
  useStationScans(locked ? undefined : station?.stationId, (event: StationScanEvent) => {
    if (tabScan.hear(event)) return;
    // S2-21 round 3 — a staff benefit QR at this counter's scanner, checked by
    // the box: applied to the order on screen, or its refusal said here.
    const benefitRead = readBenefitScan(event);
    if (benefitRead) {
      if (staffLocked.current) return;
      if (!benefitRead.ok) {
        toast({ title: 'Staff benefit not applied', description: benefitRead.message, variant: 'destructive' });
        return;
      }
      if (stage === 'payment' || stage === 'confirmation') {
        toast({ title: 'Go back to the order to apply a staff benefit', variant: 'destructive' });
        return;
      }
      if (stage === 'scan') loadBand(null);
      applyBenefit({
        code: benefitRead.code,
        applicationId: newId(),
        name: benefitRead.name || null,
        benefitRole: benefitRead.benefitRole,
        provisional: false,
      });
      return;
    }
    const code = readVoucherScan(event);
    if (code) redeemScannedVoucher(code);
  });
  // SCRUM-766 — the scanner in the iPad, heard anywhere on this screen (the
  // shell's one listener, `lib/pageScan.ts`): a wristband or a credit voucher
  // goes where the counter box's scan of it goes, and a Lucky Wheel voucher
  // where it always went.
  usePageScanRoute({ tab: tabScan.take, voucher: redeemScannedVoucher }, !locked);

  /**
   * S2-10b — THE ORDER THROWN AWAY: the order panel's X and Clear.
   *
   * AN ORDER THIS STATION RANG UP THAT TOOK NO MONEY IS VOIDED, voucher or not
   * and ฿0 included, with the reason "Cancelled at the till"
   * (`saleWriter.cancel`): it can never be paid, and a voucher it held is free
   * again. The payment screen only rings an order up — nothing is closed or used
   * up before its confirm — so Back and then X is always a void, never an order
   * finished and then lost with no confirmation and no kitchen ticket.
   *
   * A void the platform refuses — money taken, which is refunded (later), not
   * voided; a tender in progress; an order already closed — leaves the order on
   * screen with the platform's words. An order not rung up lets its voucher go
   * (`DELETE`; best effort — a hold this till cannot release lapses, and this
   * till takes it over on its next order).
   */
  const letOrderGo = async (): Promise<boolean> => {
    if (staffLocked.current) return false;
    const epoch = orderEpochRef.current;
    const scope = paymentScopeRef.current.scope;
    const current = () => !staffLocked.current && orderEpochRef.current === epoch && paymentScopeRef.current.scope === scope;
    setCancelRefusal(null);
    const cancelled = await saleWriter.cancel(CANCELLED_AT_THE_TILL);
    if (!current()) return false;
    if (!cancelled.ok) {
      setCancelRefusal(cancelled.message);
      return false;
    }
    // A voucher still held for an order that was never rung up is let go; one
    // the void has just freed answers that it is no longer held for it.
    if (voucher.current()) await voucher.release();
    if (!current()) return false;
    voucher.reset();
    // A voided order's ids are spent: whatever is charged next is a new sale.
    if (cancelled.voided) saleWriter.reset();
    return true;
  };

  /** Leaving this station lets a voucher on an order not rung up go. */
  const leaveStation = useRef<() => void>(() => undefined);
  leaveStation.current = () => {
    const held = voucher.current();
    if (!held || saleWriter.committed?.id === held.saleId) return;
    void vouchersApi.release(held.saleId, held.view.id).catch(() => undefined);
  };
  useEffect(() => () => leaveStation.current(), []);

  const handleClearCart = () => {
    if (staffLocked.current) return;
    orderEpochRef.current += 1;
    setCart([]);
    setOrderNote('');
    setManualDiscounts([]);
    setPromoCodes([]);
    setPromoError('');
    setBenefit(null);
    setShowBenefitScan(false);
  };

  // Any allergy/medical flag is surfaced as a persistent red banner on the order
  // stage (not a blocking modal), so scans always go straight to the order stage.
  const loadBand = (wb: Wristband | null) => {
    if (staffLocked.current) return;
    setWristband(wb);
    setUseCredit(true);
    setStage('order');
  };

  /**
   * SCRUM-1200 — a code no tab knows may still be a party wristband (a parent's
   * band carries no wallet and no stay): it opens its own tab, with no credit.
   */
  const loadUnknownCode = async (code: string) => {
    // An answer that lands after staff moved on (a guest order started) belongs to nobody.
    const stillScanning = () => !staffLocked.current && stageRef.current === 'scan';
    const hit = await partyBandOf(partyBranchId, code);
    if (!stillScanning()) return;
    if (hit) {
      loadBand({ id: hit.band.id, code, customerNickname: hit.band.label, creditBalanceTHB: 0, gateAccess: false });
      return;
    }
    // SCRUM-1226 — a plain ticket wristband: its own tab, no credit, paid the normal ways.
    const plain = await plainBandTab(partyBranchId, code);
    if (!stillScanning()) return;
    if (plain) {
      loadBand(plain);
      return;
    }
    // No wristband of this park: refused, never a dead end.
    toast({
      title: noTabFoundTitle(code),
      description: NO_TAB_FOUND_HINT,
      variant: 'destructive',
      action: (
        <ToastAction altText="Continue as guest" onClick={() => { if (stageRef.current === 'scan') loadBand(null); }}>
          Continue as guest
        </ToastAction>
      ),
    });
  };

  /**
   * SCRUM-1200 — the host pays: the order goes on the party bill by the party
   * page's own path, with the band that ordered. Nothing is paid here.
   */
  const chargeToParty = async () => {
    const hit = partyOrder.party;
    if (!hit || !partyBranchId || partyCharging || lines.length === 0) return;
    // A voucher, a promo code or a staff benefit is used up only by a paid sale.
    if (voucher.held || benefit || promoCodes.length > 0) {
      toast({
        title: 'Not for the party bill',
        description: 'A voucher, a promo code or a staff benefit works only on an order paid here. Remove it, or switch this order to Guest pays.',
        variant: 'destructive',
      });
      return;
    }
    setPartyCharging(true);
    const outcome = await chargeOrderToParty({
      branchId: partyBranchId,
      eventId: hit.party.eventId,
      bandId: hit.band.id,
      // Where each item is made and its note go with it: the kitchen and the
      // bar print this order as they print a food sale.
      items: displayLines.map((l) => {
        const mods = describeModifiers(l.menuItem, l.selectedModifiers);
        return {
          name: mods.length > 0 ? `${l.menuItem.name} (${mods.join(', ')})` : l.menuItem.name,
          qty: l.qty,
          lineTotal: l.lineTotal,
          prepStation: effectivePrepStation(l.menuItem),
          ...(l.note?.trim() ? { note: l.note.trim() } : {}),
        };
      }),
      total,
      ...(orderNote.trim() ? { orderNote: orderNote.trim() } : {}),
      stationId: station?.stationId ?? null,
      ids: partyOrder.chargeIds(),
    });
    setPartyCharging(false);
    if (outcome.ok) {
      partyOrder.forgetChargeIds();
      // SCRUM-1200 — a ticket that did not go to a printer is said, as a food sale's printing note is.
      const notes = outcome.notes ?? [];
      toast({
        title: `Added to the party bill${hit.party.bookingNumber ? ` · ${hit.party.bookingNumber}` : ''}`,
        description:
          notes.length > 0
            ? `Nothing was paid here. ${notes.map((n) => (n.endsWith('.') ? n : `${n}.`)).join(' ')}`
            : 'Nothing was paid here. The kitchen and bar tickets are sent as for any food order.',
        ...(notes.length > 0 ? { variant: 'destructive' as const } : {}),
      });
      resetOrder();
      return;
    }
    if (!outcome.retryable) partyOrder.forgetChargeIds();
    toast({
      title: outcome.retryable ? 'Charge not confirmed' : 'Not added to the party bill',
      description: outcome.retryable ? `${outcome.message}. Press Charge again: it is never charged twice.` : outcome.message,
      variant: 'destructive',
    });
  };

  const resetOrder = () => {
    if (staffLocked.current) return;
    foodRecovery.clear();
    // SCRUM-1204 — an "Add to this order" cart that is cancelled links nothing.
    addedSaleLink.clear();
    // A new order takes new sale ids, and any answer still in flight for the
    // previous one is ignored rather than drawn onto this guest.
    orderEpochRef.current += 1;
    saleWriter.reset();
    completedSaleRef.current = null;
    paymentSnapshotRef.current = null;
    voucher.reset();
    setVoucherUsed(null);
    setCancelRefusal(null);
    setPlatformSale(null);
    setPlatformPrintJobs(null);
    setStage('scan');
    setWristband(null);
    setUseCredit(true);
    setCart([]);
    setOrderNote('');
    setManualDiscounts([]);
    setPromoCodes([]);
    setPromoError('');
    setBenefit(null);
    setShowBenefitScan(false);
    setCompletedOrder(null);
    setOrderChange(null);
    setNewBalance(null);
    setPickupOptions({});
    setPickupCode('');
    setPickupClaimId(null);
    setShowPickupModal(false);
    setShowFoodConsent(false);
    setPendingItem(null);
    setFoodOverride(null);
    setVariantItem(null);
    closeSheet();
  };

  /**
   * S2-10b — THE FREE ITEM A VOUCHER PUT ON THE BILL, AS AN ORDER LINE.
   *
   * THE KITCHEN-TICKET DECISION: it sends one, like any F&B line. The platform
   * puts the item on the sale (`voucherPricing`); the kitchen and bar tickets
   * are built on this till from the order's lines (`lib/fnb.ts:buildPrepTickets`),
   * so the line is added here or nobody is told to make the pizza. It is ฿0 on
   * this till's record — the platform took its price off — routed by the menu
   * item's own prep station, and its note says which voucher it came from, so
   * the ticket answers "why is this free".
   *
   * A HAND-OVER PRIZE (C2) is a line too, named after the prize, so the receipt
   * and this till's record say what was handed over. It is nothing the kitchen
   * or the bar makes, so it goes to no prep station and prints no ticket.
   */
  const voucherOrderLine = (held: HeldVoucher): FnbOrderLine | null => {
    const effect = held.view.effect;
    // S2-14a round 5: a wallet-credit voucher is a line the same way — nothing
    // the kitchen makes; the platform loads the credit when the sale closes.
    if (effect.type === 'hand_over' || effect.type === 'wallet_credit') {
      return {
        id: `voucher-${held.view.id}`,
        menuItem: {
          id: `voucher-prize-${held.view.id}`,
          name:
            effect.type === 'wallet_credit'
              ? `฿${satangText(effect.valueSatang)} wallet credit`
              : held.view.prize.nameEn,
          category: '',
          price: { weekday: 0, weekend: 0 },
          prepStationOverride: 'none',
        },
        qty: 1,
        selectedModifiers: [],
        lineTotal: 0,
        note: `Lucky Wheel voucher ${held.code}`,
      };
    }
    if (effect.type !== 'free_item') return null;
    const menuItem: MenuItem = menuItems.find((item) => item.id === effect.product.id) ?? {
      id: effect.product.id,
      name: effect.product.name,
      category: '',
      price: { weekday: 0, weekend: 0 },
      prepStationOverride: effect.product.kind === 'menu' ? 'kitchen' : 'none',
    };
    return {
      id: `voucher-${held.view.id}`,
      menuItem,
      qty: 1,
      selectedModifiers: [],
      lineTotal: 0,
      note: `Lucky Wheel voucher ${held.code}`,
    };
  };

  /** The order panel's X and Clear, with what was rung up voided first (`letOrderGo`). */
  const cancelOrder = async () => {
    if (await letOrderGo()) resetOrder();
  };
  const clearOrder = async () => {
    if (await letOrderGo()) handleClearCart();
  };

  const handlePickupConfirm = (code: string, claimId: string | undefined, options: FoodPickupOptions) => {
    setPickupOptions(options);
    setPickupClaimId(claimId ?? null);
    setPickupCode(code);
    setShowPickupModal(false);
    setStage('payment');
  };

  /**
   * The order as the platform receives it, or null when there is nowhere to
   * send it — no platform station or branch for this device.
   *
   * Built from `displayLines`, which is what the panel and the customer display
   * have on them: the figures reconciled by the platform are the figures the
   * guest was shown.
   */
  const commitPayload = (): SaleCartPayload | null => {
    if (!orderIdentity || offLedgerOnly(lines)) return null;
    const held = voucher.held;
    return buildItemCartPayload(displayLines, manualDiscounts, orderIdentity, total, {
      mode: order.quote.pricingMode,
      modeReason: order.quote.pricingModeReason,
      // The codes the quote was answered for: the order the platform prices at
      // commit is the order it quoted, down to the code on it.
      promos: promoCodes,
      // S2-10b — the voucher rides by its code; `total` above is then the
      // platform's quoted figure, the only one that knows what it took off.
      ...(held ? { promoCodes: [held.code] } : {}),
      // S2-21 round 3 — the staff benefit rides by its QR and this scan's id,
      // with the relief the guest was shown: the platform claims the quota in
      // the sale's own transaction and refuses a relief that has shrunk since.
      ...(benefit
        ? {
            benefit: {
              applicationId: benefit.applicationId,
              code: benefit.code,
              ...(benefitQuote ? { expectedReliefSatang: benefitQuote.totalReliefSatang } : {}),
            },
          }
        : {}),
    });
  };

  /**
   * S2-10b — the order with a voucher on it is written only against the
   * platform's own price, and only under the id the voucher is held for —
   * decided first (`saleWriter.prepare`), and the voucher moved to it when a
   * refused attempt spent the one it was held for. See `pages/Till.tsx`.
   */
  const voucherReadyFor = async (input: SaleWriteInput): Promise<boolean> => {
    if (!voucher.held) return true;
    if (order.quote.source !== 'platform') {
      // Why, in the platform's words where it gave some — the card says the same.
      voucher.refuse(
        voucherUnpriced ?? VOUCHER_BEING_PRICED,
        voucher.held.code,
        order.error?.code ?? 'VOUCHER_NOT_PRICED',
      );
      return false;
    }
    return voucher.moveTo(saleWriter.prepare(input));
  };

  /**
   * The commit's input, with the voucher's sale id when one is held.
   *
   * NEVER CLOSED WHEN THE PAYMENT SCREEN OPENS, ฿0 INCLUDED (S2-10b). Opening it
   * rings the order up; "Complete Order" (or "Confirm Payment") closes it
   * (`completeOrder`), through the finalise that takes no tender when nothing is
   * owed. A ฿0 order closed on opening had its voucher used up before anybody
   * confirmed it, and Back then X threw the finished order away.
   */
  const writeInput = (payload: SaleCartPayload): SaleWriteInput => ({
    cart: payload,
    note: orderNote.trim() || undefined,
    finalise: false,
    ...(voucher.held ? { preferSaleId: voucher.held.saleId } : {}),
  });

  /** Why this order cannot be offered to the ledger at all. */
  const unwritableReason = (): string =>
    !orderIdentity
      ? 'This device is not on a platform station, so there is nowhere to write the order.'
      : (offLedgerOnly(lines) ??
        order.quote.reason ??
        'The platform could not price this order.');

  /**
   * ENTERING THE PAYMENT SCREEN IS THE PAY PRESS — the same seam the till has
   * (S2-09a). The order is written in `tendering`, with no receipt number,
   * because no money has arrived yet; confirming the money finalises it and
   * that is what allocates the number. A ฿0 order is written the same way and
   * closed by "Complete Order" (S2-10b), so until then it can still be voided.
   */
  const recordOrderOnPlatform = async (epoch: number): Promise<SaleWriteOutcome> => {
    if (staffLocked.current || orderEpochRef.current !== epoch || !paymentContextCurrent()) return { ok: false, saleId: '', message: 'This order is locked or changed before it could be saved.', retryable: false };
    // A rung-up order stays this sale even when the operator changes.
    const existing = recordedPayments.replay(saleWriter.committed, paymentScope);
    if (existing) return existing;
    const payload = commitPayload();
    const refused = (message: string): SaleWriteOutcome => ({ ok: false, saleId: saleWriter.committed?.id ?? '', message, retryable: false });
    if (staffLocked.current) return refused('Unlock this station before saving the order.');
    if (!station) {
      promptSetupStation(navigate);
      return refused('Set up this station before taking payment.');
    }
    if (!payload) return refused(unwritableReason());
    const input = writeInput(payload);
    if (!(await voucherReadyFor(input))) return refused('Recheck the voucher before taking payment.');
    if (staffLocked.current) return refused('Unlock this station before saving the order.');
    if (orderEpochRef.current !== epoch || !paymentContextCurrent()) return refused('This order or station changed before it could be saved.');
    const outcome = await recordedPayments.record(paymentScope, () => saleWriter.commit(input));
    if (!staffLocked.current && (orderEpochRef.current !== epoch || !paymentContextCurrent()) && outcome.ok && outcome.written) {
      // This station moved on before the answer landed. The order IS on the
      // platform and nothing on this screen will ever mention it again, so it
      // is said out loud rather than dropped — the same thing the till does
      // when a sale finishes after Cancel (`noteSaleLeftBehind`).
      toast({
        title: 'An order was saved for the previous guest',
        description: `This station moved on before it could finish. Order ${outcome.sale.receiptNumber ?? outcome.saleId} is recorded and nothing was printed for it — find it in the sale list.`,
        variant: 'destructive',
      });
    }
    return outcome;
  };

  useEffect(() => {
    if (locked || stage !== 'payment') return;
    void paymentSnapshotRef.current?.prepare();
  }, [stage, locked]);

  /** Complete local kitchen/receipt work only after the platform closed this sale. */
  const completeOrder = (written: ApiSale, settlements: readonly PaymentSettlement[]) => {
    if (staffLocked.current) return;
    if (!paymentContextCurrent() || written.stationId !== orderIdentity?.stationId) { notePaymentLeftBehind(written.id); return; }
    if (!operator || !station || written.status !== 'finalised') return;
    if (completedSaleRef.current === written.id) return;
    completedSaleRef.current = written.id;
    const payment = fnbPaymentResult(settlements);
    setPlatformSale(written);
    // SCRUM-1200 — the guest paid their own order: record it under the party.
    const guestOf = partyOrder.party;
    if (guestOf && partyOrder.payer === 'guest' && partyBranchId) {
      const link = {
        branchId: partyBranchId,
        eventId: guestOf.party.eventId,
        bandId: guestOf.band.id,
        saleId: written.id,
        stationId: station.stationId,
        // One id for the link and its one retry: the same link, never two.
        linkId: newId(),
      };
      const said = (linked: { ok: false; message: string }) =>
        toast({ title: 'Paid, but not recorded under the party', description: linked.message, variant: 'destructive' });
      void linkGuestOrderToParty(link).then((linked) => {
        if (linked.ok) return;
        if (!linked.retryable) return said(linked);
        setTimeout(() => void linkGuestOrderToParty(link).then((again) => { if (!again.ok) said(again); }), 3000);
      });
    }

    /**
     * S2-10b — THE VOUCHER IS USED UP: an order closed under the id the voucher
     * is held for, with its code on the cart, used it — the platform does that
     * in the transaction this confirm's finalise closes the sale in (with no
     * tender, for an order the voucher took to ฿0) and refuses the close when
     * it cannot (`consumeSaleVouchers`).
     */
    const heldVoucher = voucher.current();
    const usedVoucher =
      heldVoucher && written?.status === 'finalised' && written.id === heldVoucher.saleId
        ? heldVoucher
        : null;
    const voucherLine = usedVoucher ? voucherOrderLine(usedVoucher) : null;
    if (usedVoucher) {
      setVoucherUsed(usedVoucher);
      voucher.reset();
    }

    // S2-14a — the balance the platform left on the wallet, when credit paid.
    const balanceAfter = walletBalanceAfter(settlements) ?? wristband?.creditBalanceTHB ?? null;
    // SCRUM-494 — the platform served the prepaid lines from the child's stay
    // in the transaction that closed the order; this till's copy of the band
    // shows the same counts.
    const servedWristband = wristband ? withPrepaidServed(wristband, lines) : wristband;
    const paidWristband = servedWristband && balanceAfter !== null ? { ...servedWristband, creditBalanceTHB: balanceAfter } : servedWristband;

    // S2-21 round 3 — the staff benefit was applied by the platform when the
    // order was rung up (its quota claimed in the sale's own transaction); the
    // record keeps the platform's figures for the confirmation and the receipt.
    let staffBenefit: FnbOrder['staffBenefit'];
    const committedDiscounts = benefitDiscount ? [...manualDiscounts, benefitDiscount] : manualDiscounts;
    if (benefitQuote && benefitQuote.totalReliefSatang > 0) {
      staffBenefit = {
        auditId: benefitQuote.applicationId,
        scannedOperatorId: benefitQuote.employeeId,
        scannedOperatorName: benefitQuote.name,
        isComp: benefitQuote.isComp,
        compedTHB: benefitQuote.compedSatang / 100,
        freeItemsTHB: benefitQuote.freeItemsSatang / 100,
        creditTHB: benefitQuote.creditSatang / 100,
        discountTHB: benefitQuote.discountSatang / 100,
        totalReliefTHB: benefitQuote.totalReliefSatang / 100,
      };
    }

    /**
     * The record this till keeps, which History, Today and the reprint path
     * still read (S2-11 moves them onto the API). Its rows and its total are
     * the ones the guest was shown — the platform's, where the platform
     * priced the order — rather than a second arithmetic that happens to
     * agree.
     */
    const record: FnbOrder = {
      id: String(orderCounter++).padStart(4, '0'),
      operatorId: operator.id,
      operatorName: operator.name,
      wristband: paidWristband ?? undefined,
      // The voucher's free item with the order's own lines: it goes to the
      // kitchen, onto the receipt and into the stock count like any F&B line.
      lines: voucherLine ? [...displayLines, voucherLine] : displayLines,
      manualDiscounts: committedDiscounts,
      // SCRUM-373 — the codes the commit carried, so the till's reports and
      // this confirmation re-total the order with them, as the platform did.
      ...(promoCodes.length > 0 ? { discounts: promoCodes } : {}),
      total: written.totals.grossSatang / 100,
      ...pickupOptions,
      pickupCode,
      orderNote: orderNote.trim() || undefined,
      payment,
      createdAt: new Date().toISOString(),
      status: 'paid',
      refunds: [],
      foodConsentOverride: foodOverride ?? undefined,
      staffBenefit,
    };
    // S2-14b — the platform took the stock off its shelves when it closed the
    // order; the local record is kept and the ported inventory is not touched.
    recordFnbOrder(record, { decrementStock: false });
    void refreshSellableStock();
    setCompletedOrder(record);
    setOrderChange(changeToGive(settlements));
    setNewBalance(balanceAfter);
    setStage('confirmation');
    // S2-11 — the platform printed the receipt and one prep ticket per station
    // when it closed the order; the toast says what it queued and where. The
    // till's own routing is only the stand-in for a deployment whose sale read
    // carries no print jobs. SCRUM-208 — the jobs it queued are kept so the
    // confirmation names only the prep stations that actually printed.
    void announceSalePrinting(written.id, () => dispatchPrintJobs(fnbPrintJobs(station, record))).then(
      (jobs) => {
        if (jobs && completedSaleRef.current === written.id) setPlatformPrintJobs(jobs);
      },
    );
  };

  if (stage === 'payment') {
    paymentSnapshotRef.current = { epoch: paymentEpoch, scope: paymentScope, prepare: () => recordOrderOnPlatform(paymentEpoch), complete: completeOrder };
  }
  const creditBands = useCreditBands(paymentScope, wristband);
  const paymentStage = usePaymentStage({
    resumeSaleId: recordedPayments.resumeSaleId(saleWriter.committed, paymentScope),
    scope: paymentScope,
    isCurrentScope: (scope) => !staffLocked.current && scope === paymentScopeRef.current.scope && paymentScopeRef.current.epoch === orderEpochRef.current,
    active: stage === 'payment',
    paused: locked,
    totalSatang: Math.round(total * 100),
    prepareSale: () => paymentSnapshotRef.current?.prepare() ?? recordOrderOnPlatform(paymentEpoch),
    finaliseSale: saleWriter.finalise,
    onComplete: (sale, settlements) => paymentSnapshotRef.current?.complete(sale, settlements),
    onLeftBehind: notePaymentLeftBehind,
    // S2-14a round 2 — the scanned wallet, spent first by the platform on the confirm press.
    wallets: creditBands.wallets(useCredit),
  });
  // SCRUM-483 — the counter moved to its box with a band held: read the band
  // again there, so the credit offered is what the box will take. Not once the
  // payment has taken anything, so a figure being settled is never changed.
  useHeldBandOnBox(wristband, setWristband, () => stage !== 'confirmation' && !paymentStage.busy
    && paymentStage.state.settlements.length === 0 && paymentStage.state.creditSaleId === null);
  /**
   * The promo codes on the order as the quote has them: the order panel's code
   * rows, and SCRUM-960's "Discount code" row on the customer half. A held
   * voucher's row is its own card on the panel, not a code.
   */
  const promoRows = voucher.held
    ? order.totals.scannedDiscounts.filter((p) => p.code !== voucher.held?.code)
    : order.totals.scannedDiscounts;
  const backFromPayment = async () => {
    // A pending gateway QR: Back abandons it and stays at the method choice.
    if (paymentStage.canCancel) { void paymentStage.cancel(); return; }
    if (!paymentStage.canBack) return;
    if (!(await letOrderGo())) return;
    orderEpochRef.current += 1;
    paymentSnapshotRef.current = null;
    setStage('order');
  };

  let customerStage: FnbCustomerStage;
  if (stage === 'confirmation') customerStage = 'thankyou';
  else if (stage === 'payment') customerStage = 'payment';
  else if (stage === 'order') customerStage = 'order';
  else customerStage = 'welcome';

  useEffect(() => registerSaleAtDisplacement(async () => {
    if (completedOrder || stage === 'confirmation') return '';
    const items = cart.map((line) => {
      const options = [line.variantLabel, ...describeModifiers(line.menuItem, line.selectedModifiers), line.note].filter(Boolean);
      return `${line.qty} x ${line.menuItem.name}${options.length ? ` (${options.join(', ')})` : ''}`;
    });
    if (orderNote) items.push(orderNote);
    return displacedOrder(items, Boolean(platformSale || saleWriter.committed || paymentStage.state.saleId),
      saleWriter.state.kind === 'writing' || saleWriter.state.kind === 'failed' || paymentStage.busy);
  }), [cart, completedOrder, stage, orderNote, platformSale, saleWriter.committed, saleWriter.state.kind, paymentStage.busy, paymentStage.state.saleId]);

  const separateDisplay = useFnbDisplay(station?.stationId ?? null, {
    sessionKey: `${operator?.id ?? ''}:${station?.branchId ?? branch.id}:${station?.stationId ?? ''}:${orderEpochRef.current}`,
    stage: customerStage, online: !stationOffline(), bridgeAvailable: hasBridgeOrigin(),
    // S2-14a round 2 — a scanned wallet no longer excludes the order: its lines
    // and total are the platform's quote, and the credit the stage takes rides
    // the payment frame as a figure (`creditSatang`), so the separate display —
    // the production device (CLAUDE.md §7 rule 4) — shows "From your credit /
    // Left to pay" like the in-till harness. An order with a prepaid line stays
    // on the in-till display.
    excluded: !!benefit || !!voucher.held || !!voucherUsed || promoCodes.length > 0
      || !!offLedgerOnly(lines) || lines.some(line => line.isPrepaid),
    lines, orderNote, manualDiscounts: effectiveManualDiscounts, quote: order.quote,
    pending: order.pending, quoteFailed: !!order.error, payment: paymentStage.display, completedOrder, platformSale,
  }, !locked && (!stationOffline() || hasBridgeOrigin()), foodRecovery.active ? {
    stage: foodRecovery.guest ? 'thankyou' : 'payment',
    step: null, member: null, prompt: null,
    cart: foodRecovery.guest?.cart ?? foodRecovery.previousGuest?.cart
      ?? { kind: 'fnb', supported: false, lines: [], orderNote: '', manualDiscounts: [], completion: null },
    totals: foodRecovery.guest?.totals ?? foodRecovery.previousGuest?.totals ?? null,
    payment: foodRecovery.guest || !foodRecovery.detail ? null : {
      status: foodRecovery.pending ? 'pending' : 'blocked', saleId: foodRecovery.detail.sale.id,
      amountSatang: foodRecovery.detail.sale.totals.grossSatang, online: !stationOffline(), offline: stationOffline(),
      qrPayload: null, qrImageUrl: null, expiresAt: null,
    },
  } : undefined);
  useFoodCardCheckpoint(foodRecovery, stage, paymentStage.state, saleWriter.committed?.id, separateDisplay.presentation ?? null);
  const inlineDisplay = showCustomerDisplay && (!separateDisplay.connected.length || !separateDisplay.supported || !!separateDisplay.error);

  // SCRUM-1213 — the order column folded to its rail, remembered on this device.
  const orderFold = useOrderPanelFold();

  // Keep the order and payment hooks mounted, without staff controls or portals.
  if (locked) return null;

  const staffStation = (
    <div className="h-full w-full flex flex-col bg-background text-foreground overflow-hidden">
      {/* Body */}
      <div className="flex-1 min-h-0">
        {foodRecovery.active && (
          <RecoveredFoodOrder recovery={foodRecovery} mayReprint={can('pos:print:reprint')} onHistory={() => navigate('/history')} onNewOrder={resetOrder} />
        )}
        {stage === 'scan' && !foodRecovery.active && (
          /*
           * S2-10b — THE BAND FIELD TAKES A VOUCHER TOO. The band field has the
           * keyboard on this screen, so a USB scanner's voucher lands in it, and
           * so does one typed off the slip. A printed band short code reaches
           * the band lookup first: a four-character prefix can also look like
           * a legacy voucher. Other voucher-shaped values are claimed here,
           * and handled as the box's scan is: a guest order opens and the voucher
           * is held. Every other value reaches the band lookup unchanged.
           * `ScanWristband` is shared with the shop screen and the phone order
           * station, so the claim is made here rather than in it.
           */
          <div
            className="h-full"
            onSubmitCapture={(event) => {
              const typed =
                (event.target as HTMLFormElement).querySelector('input')?.value.trim() ?? '';
              if (!looksLikeTypedFnbVoucher(typed)) return;
              event.preventDefault();
              event.stopPropagation();
              redeemScannedVoucher(typed);
            }}
          >
            <ScanWristband
              onLoadTab={(wb) => loadBand(wb)}
              onGuest={() => loadBand(null)}
              onUnknownCode={(code) => void loadUnknownCode(code)}
              scanned={tabScan.scanned}
              onScannedTaken={tabScan.taken}
            />
            <GuestTabs park={partyBranchId} />
          </div>
        )}

        {stage === 'order' && (
          <div className="flex h-full min-h-0">
            <div className="flex-1 min-w-0 flex flex-col p-(--pad) border-r bg-card/20">
              {/* Staff-only safety banners — persist for the whole session. Never
                  rendered on the customer display. */}
              <PartyOrderBanner state={partyOrder} />
              <FoodSafetyBanner wristband={wristband} />
              {wristband?.mayOrderFood === false && (
                <div className="mb-4 shrink-0 rounded-xl border border-amber-500/50 bg-amber-500/15 px-4 py-3 text-amber-900 dark:text-amber-100">
                  <div className="flex items-start gap-2.5">
                    <Ban className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold uppercase tracking-wide text-amber-800 dark:text-amber-200">
                        Food not authorized
                      </div>
                      <div className="text-sm">
                        {foodOverride
                          ? `Overridden by ${foodOverride.byName} — orders allowed.`
                          : 'Parent did not authorize food orders for this child.'}
                      </div>
                    </div>
                  </div>
                </div>
              )}
              {/* Prepaid item entitlements — staff only, never on customer display */}
              {wristband?.foodProvision?.mode === 'prepaid_items' && wristband.foodProvision.items && wristband.foodProvision.items.length > 0 && (
                <div className="mb-4 shrink-0 rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-3">
                  <div className="flex items-center gap-2 mb-2.5">
                    <Gift className="w-4 h-4 text-violet-700 dark:text-violet-300 shrink-0" />
                    <span className="text-xs font-bold uppercase tracking-wide text-violet-800 dark:text-violet-200">
                      Prepaid entitlements · {wristband.holderName ?? wristband.customerNickname}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {wristband.foodProvision.items.map((ent) => {
                      const alreadyPending = pendingPrepaidQty(ent.menuItemId);
                      const remaining = ent.qty - ent.redeemedQty - alreadyPending;
                      const fullyUsed = remaining <= 0;
                      const unavailable = !menuItems.some(item => item.id === ent.menuItemId);
                      return (
                        <button
                          key={ent.menuItemId}
                          type="button"
                          disabled={fullyUsed || unavailable}
                          title={unavailable ? "This item is unavailable for the child's band." : undefined}
                          onClick={() => handleRedeemPrepaidItem(ent)}
                          className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-all
                            ${fullyUsed
                              ? 'cursor-not-allowed border-violet-500/20 text-violet-600/70 dark:text-violet-400/60 bg-violet-500/5'
                              : 'border-violet-500/50 text-violet-900 dark:text-violet-100 bg-violet-500/15 hover:bg-violet-500/25 active:scale-[0.97]'
                            }`}
                        >
                          <Gift className="w-3.5 h-3.5 shrink-0" />
                          <span>{ent.menuItemName}</span>
                          <span className={`tabular-nums text-xs ${fullyUsed ? 'text-violet-600/70 dark:text-violet-400/60' : 'text-violet-700 dark:text-violet-300'}`}>
                            {fullyUsed ? 'Served' : `${remaining} left`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {/* Prepaid credit info — shown when band carries child-tagged F&B credit */}
              {wristband?.foodProvision?.mode === 'prepaid_credit' && (
                <div className="mb-4 shrink-0 rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Gift className="w-4 h-4 text-violet-700 dark:text-violet-300 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold uppercase tracking-wide text-violet-800 dark:text-violet-200">
                        Prepaid credit · {wristband.holderName ?? wristband.customerNickname}
                      </span>
                      <div className="text-sm text-violet-900 dark:text-violet-100 mt-0.5">
                        ฿{bahtText(wristband.creditBalanceTHB)} remaining — spends like credit at checkout.
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {(!stockIsServerBacked() || !menuFromPlatform) && (
                <div role="status" className="mb-4 shrink-0 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-foreground/15 bg-foreground/5 px-4 py-2 text-xs text-muted-foreground">
                  {!stockIsServerBacked() && <span>Live stock counts are unavailable. Check availability before taking an order.</span>}
                  {!menuFromPlatform && <span>Current catalogue unavailable. Check prices before taking an order.</span>}
                </div>
              )}

              <div className="flex-1 min-h-0">
                <MenuGrid items={menuItems} quantities={quantities} onAdd={handleAdd} />
              </div>
            </div>
            {/* Scrolls as a column on a short screen, as the ticket till's panel does.
                SCRUM-1236 — the till's one order-column width (`--pane`, the owner's responsive note). */}
            <div className={orderFold.folded ? ORDER_RAIL_FRAME : 'w-(--pane) shrink-0 bg-sidebar p-6 overflow-y-auto compact:px-3.5 compact:py-3'}>
              <FnbCart
                // SCRUM-1213 — the iPad mini column: lines scroll, the foot stays, it folds.
                column={orderFold}
                wristband={wristband}
                lines={displayLines}
                total={total}
                priceNote={
                  lines.length > 0 || voucher.held ? (
                    <div className="space-y-2">
                      <QuoteRefusalNote error={quoteRefusal} blocking />
                      <QuoteFaultNote error={quoteFault} />
                      <PriceSourceNote quote={order.quote} pending={order.pending} />
                    </div>
                  ) : null
                }
                chargeBlockedReason={quoteRefusal?.message ?? voucherChargeBlock ?? null}
                manualDiscounts={effectiveManualDiscounts}
                manualAmounts={manualAmounts}
                taxBreakdown={taxBreakdown}
                benefitBreakdown={
                  benefitQuote &&
                  (benefitQuote.totalReliefSatang > 0 || benefitQuote.onlineOnly.length > 0)
                    ? {
                        scannedOperatorName: benefitQuote.name,
                        compedTHB: benefitQuote.compedSatang / 100,
                        freeItemsTHB: benefitQuote.freeItemsSatang / 100,
                        creditTHB: benefitQuote.creditSatang / 100,
                        discountTHB: benefitQuote.discountSatang / 100,
                        totalReliefTHB: benefitQuote.totalReliefSatang / 100,
                        // With the link down the box says which stages wait for it.
                        ...(benefitQuote.onlineOnly.length > 0 ? { onlineOnly: benefitQuote.onlineOnly } : {}),
                      }
                    : null
                }
                onChangeQty={handleChangeQty}
                onEditLine={handleEditLine}
                onClear={() => void clearOrder()}
                onCheckout={() => (partyOrder.chargesToParty ? void chargeToParty() : setShowPickupModal(true))}
                onSwitchTab={() => void cancelOrder()}
                onAddManualDiscount={() => setShowDiscountModal(true)}
                onRemoveManualDiscount={handleRemoveManualDiscount}
                // The voucher's own row is its card below, not a promo row with a
                // promo's remove button.
                promoCodes={promoRows}
                promoError={promoError}
                onApplyPromoCode={handleApplyPromoCode}
                onRemovePromoCode={handleRemovePromoCode}
                onScanStaffBenefit={() => setShowBenefitScan(true)}
                oneDiscountNote={oneDiscountNote}
                staffBenefitBlocked={!!oneDiscountNoteBesides('benefit')}
                // The voucher is a line of the order only when it is what the
                // order hands over — a free item, or a hand-over prize (C2) — so
                // an order holding one of those alone is not empty and can be
                // charged at ฿0. One that takes money off is its card below.
                voucherLine={
                  voucher.held && voucherIsGift(voucher.held) ? (
                    <VoucherFreeItemLine held={voucher.held} />
                  ) : undefined
                }
                voucher={
                  <div className="space-y-2">
                    {voucher.held && (
                      <VoucherCard
                        held={voucher.held}
                        quoted={voucherQuote}
                        busy={voucher.busy}
                        // The platform has not priced this order: a voucher's value
                        // is only ever its, so the card says why, in its words.
                        note={voucherUnpriced}
                        {...(voucherRungUp ? {} : { onRemove: () => void voucher.release() })}
                      />
                    )}
                    <RedeemVoucherEntry
                      onRedeem={redeemVoucher}
                      heldCode={voucher.held?.code ?? null}
                      busy={voucher.busy}
                    />
                  </div>
                }
                // SCRUM-1213 — the held voucher as the "Discount or voucher" button names it.
                appliedVoucher={
                  voucher.held
                    ? appliedVoucherOf(
                        voucher.held,
                        voucherQuote,
                        voucherRungUp || voucher.busy ? undefined : () => void voucher.release(),
                      )
                    : null
                }
                // SCRUM-1213 — the voucher's refusal: in the "Discount or voucher"
                // window while it is open, else above the tax rows and Charge.
                voucherNotice={
                  voucher.refusal && voucher.refusal.code !== 'UNSUPPORTED_VOUCHER_INPUT' ? (
                    <VoucherRefusalCard
                      refusal={voucher.refusal}
                      onDismiss={voucher.dismiss}
                      busy={voucher.busy}
                      // C1 — the unpaid sale the voucher was left on is voided
                      // only by this press, by an account the platform lets void.
                      {...(can('pos:sale:void')
                        ? { onVoidRungUp: () => void voucher.voidRungUp() }
                        : {})}
                    />
                  ) : null
                }
                // The counter's Cancel refused: said above the tax rows and Charge.
                notices={
                  cancelRefusal ? (
                    <TillRefusalNotice
                      message={cancelRefusal}
                      onDismiss={() => setCancelRefusal(null)}
                      testId="cancel-refusal"
                    />
                  ) : null
                }
              />
            </div>
          </div>
        )}

        {stage === 'payment' && (
          <div className="h-full min-h-0 overflow-y-auto">
            {cancelRefusal && <TillRefusalNotice message={cancelRefusal} onDismiss={() => setCancelRefusal(null)} testId="payment-cancel-refusal" />}
            <FnbPayment
              total={total}
              wristband={wristband}
              pickupCode={pickupCode}
              stage={paymentStage}
              onBack={backFromPayment}
              useCredit={useCredit}
              onUseCreditChange={setUseCredit}
              creditBands={creditBands}
              // SCRUM-960 — the order stays part-paid on the platform; the station starts afresh.
              onSavePartPaid={resetOrder}
              payLaterAction={<GuestTabs park={partyBranchId} order={{ saleId: saleWriter.committed?.id ?? paymentStage.state.saleId,
                band: wristband?.code, pickup: pickupCode, amount: Math.round(total * 100), onSent: resetOrder,
                disabled: !paymentStage.online || paymentStage.busy || !paymentStage.canBack || !!paymentStage.state.settlements.length || (Boolean(partyOrder.party) && partyOrder.payer === 'host') }} />}
              saleWriting={saleWriter.state.kind === 'writing' || saleWriter.state.kind === 'finalising'}
            />
            {/*
              What the platform has done with this order, in the same panels the
              till uses: saving, recorded-and-unpaid, or a refusal with what to
              press. Nothing is drawn while there is nothing to say.
            */}
            <div className="mx-auto w-full max-w-2xl px-6 pb-6">
              {saleWriter.state.kind === 'failed' && <SaleWriteFailure
                state={saleWriter.state}
                onRetry={() => { if (saleWriter.state.kind === 'failed' && saleWriter.state.stage === 'finalise') void paymentStage.retry(); else void paymentSnapshotRef.current?.prepare(); }}
                onDismiss={backFromPayment}
              />}
            </div>
          </div>
        )}

        {stage === 'confirmation' && completedOrder && (
          <div className="h-full min-h-0 overflow-y-auto">
            <div className="mx-auto w-full max-w-xl px-6 pt-6">
              <SaleNotSavedNotice state={saleWriter.state} />
            </div>
            <FnbConfirmation
              order={completedOrder}
              newBalance={newBalance}
              onNewOrder={resetOrder}
              receiptNumber={platformSale?.receiptNumber ?? null}
              platformPrintJobs={platformPrintJobs}
              platformSaleId={platformSale?.id}
              mayReprint={can('pos:print:reprint')}
              flowLayout
              note={voucherUsed ? <VoucherUsedNote held={voucherUsed} /> : undefined}
              change={orderChange}
            />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-background overflow-hidden">
      <UnsupportedVoucherAlert refusal={voucher.refusal} onDismiss={voucher.dismiss} />
      {/* SCRUM-1213 — the old test-harness strip: its Show/Hide is the row's
          Customer screen button and its words are in Settings → Display; a
          display that has failed still says so here, as the Tickets till does. */}
      <div className="shrink-0" inert={stage === 'payment' && !paymentStage.canBack}><StationHeader
        active="fnb"
        customerScreen={{
          shown: showCustomerDisplay,
          onToggle: () => setShowCustomerDisplay((v) => !v),
          status: separateDisplay.connected.length
            ? separateDisplay.supported ? 'Separate display connected — guest order and payment are shared.'
              : 'Separate display connected — follow the staff screen for this flow.'
            : separateDisplay.error ? separateDisplay.error === DISPLAY_HANDOVER_WAIT ? DISPLAY_HANDOVER_WAIT : 'Separate display unavailable — use the inline customer display.'
              : 'Test harness — staff station (left) + customer display (right) share one live order. In production the customer display runs on a separate device.',
          // SCRUM-1213 — a working paired display has the customer screen: the button says so.
          onDisplay: customerScreenOnDisplay(separateDisplay),
        }}
      /></div>
      {!separateDisplay.error && <CustomerDisplayNotice disconnected={separateDisplay.disconnected}
        unavailable={separateDisplay.presenceUnavailable} />}
      {!separateDisplay.connected.length && separateDisplay.error && <p role="status" className="shrink-0 flex items-center gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-950"><Monitor className="w-4 h-4 shrink-0" />{separateDisplay.error === DISPLAY_HANDOVER_WAIT ? DISPLAY_HANDOVER_WAIT : 'Separate display unavailable — use the inline customer display.'}</p>}

      <div className="flex-1 flex min-h-0">
        <div className={`${inlineDisplay ? 'w-1/2 border-r border-foreground/10' : 'w-full'} h-full min-w-0`}>
          {staffStation}
        </div>
        {inlineDisplay && (
          <div className={`w-1/2 h-full min-w-0 ${customerTheme === 'dark' ? 'dark' : 'light'}`}>
            <FnbCustomerDisplay
              // The in-till harness keeps the prototype's wallet visuals (the
              // greeting, the balance chip, the remaining credit); only the
              // separate device reads the captured frame.
              presentation={wristband ? undefined : separateDisplay.presentation}
              stage={customerStage}
              wristband={wristband}
              lines={displayLines}
              orderNote={orderNote}
              manualDiscounts={effectiveManualDiscounts}
              total={total}
              taxBreakdown={taxBreakdown}
              payment={paymentStage.display}
              completedOrder={completedOrder}
              newBalance={newBalance}
              codeDiscount={codeDiscountTotal(promoRows)}
            />
          </div>
        )}
      </div>

      <PickupCodeModal
        open={showPickupModal}
        total={total}
        initialOptions={pickupOptions}
        hasPrepItems={lines.some(line => effectivePrepStation(line.menuItem) !== 'none')}
        initialCode={pickupCode}
        initialClaimId={pickupClaimId}
        stationId={station?.stationId}
        onOpenChange={setShowPickupModal}
        onConfirm={handlePickupConfirm}
      />

      <BenefitScanModal
        open={showBenefitScan}
        onOpenChange={setShowBenefitScan}
        onScanned={applyBenefit}
      />

      {operator && (
        <ManualDiscountModal
          open={showDiscountModal}
          onOpenChange={setShowDiscountModal}
          subtotal={subtotal}
          lines={lines.map((l) => ({
            id: l.id,
            label: `${l.qty}× ${l.menuItem.name}`,
            amount: l.lineTotal,
          }))}
          reasons={getDiscountReasons()}
          operatorId={operator.id}
          operatorName={operator.name}
          onApply={handleApplyManualDiscount}
        />
      )}

      <ModifierSheet
        open={sheetItem !== null}
        item={sheetItem}
        mode={sheetMode}
        initialSelections={
          sheetLineId ? cart.find((l) => l.id === sheetLineId)?.selectedModifiers : undefined
        }
        initialQty={sheetLineId ? cart.find((l) => l.id === sheetLineId)?.qty : 1}
        initialNote={sheetLineId ? cart.find((l) => l.id === sheetLineId)?.note : undefined}
        onClose={closeSheet}
        onSave={handleSheetSave}
      />

      <VariantPickerModal
        open={variantItem !== null}
        itemName={variantItem?.name ?? ''}
        variants={pickableSizesFor(variantItem)}
        onPick={handlePickVariant}
        onCancel={() => setVariantItem(null)}
      />

      <FoodConsentModal
        open={showFoodConsent}
        wristband={wristband}
        onOpenChange={(open) => {
          setShowFoodConsent(open);
          if (!open) setPendingItem(null);
        }}
        onOverride={handleFoodOverride}
      />
    </div>
  );
}
