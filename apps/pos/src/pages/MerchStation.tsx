import { CustomerDisplayNotice } from '@/components/shared/CustomerDisplayNotice';
import { displacedOrder, registerSaleAtDisplacement } from '@/station/occupancy';
import { useBandHandoff } from '@/lib/bandHandoff';
import { useRecordedPaymentScope } from '@/lib/recordedPaymentScope';
import { DISPLAY_HANDOVER_WAIT } from '@/lib/displaySession';
import { paymentOrderIdentity } from '@/lib/paymentScope';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StationHeader } from '@/components/shared/StationHeader';
import { rungUpSaleOf, setSaleAtStake, setSaleOpen, setSaleRungUp } from '@/pwa/openSale';
import { Discount, ManualDiscount, MerchItem, MerchOrder, MerchOrderLine, Wristband } from '@/types';
import { customerScreenOnDisplay, useCustomerDisplayPref } from '@/lib/customerDisplayPref';
import { codeDiscountTotal } from '@/lib/customerDisplayCopy';
import { useCustomerTheme } from '@/lib/themePref';
import { getActiveMerchItems, getDiscountByCode, getDiscountReasons, recordMerchOrder } from '@/mockApi';
import { asksForSize, isOutOfStock, merchSizes } from '@/lib/merch';
import { merchLineTotal } from '@/lib/cartWire';
import { readProductScan, useStationScans, type StationScanEvent } from '@/lib/scanChannel';
import { useCounterTabScan } from '@/lib/tabScan';
import { usePageScanRoute } from '@/lib/pageScan';
import { validateItemPromoCode } from '@/lib/itemPromo';
import { useItemCartQuote } from '@/lib/cartQuote';
import { useSaleWriter, type SaleWriteOutcome } from '@/lib/saleWriter';
import { takeShopAddition, type ShopAdditionCustomer } from '@/lib/correctedOrder';
import { shopListedItems, takeCampaignShopSale } from '@/lib/campaigns';
import { useAddedSaleLink } from '@/lib/orderAddition';
import { usePaymentStage, type PaymentSettlement } from '@/lib/usePaymentStage';
import { changeToGive, type CashChange } from '@/lib/changeToGive';
import { ChangeToGiveNotice } from '@/components/till/ChangeToGiveNotice';
import { CANCELLED_AT_THE_TILL } from '@/lib/tillVoucher';
import { TillRefusalNotice } from '@/components/till/RedeemVoucher';
import { ORDER_RAIL_FRAME, useOrderPanelFold } from '@/lib/orderPanelFold';
import { useMerchDisplay } from '@/lib/merchDisplaySession';
import { hasBridgeOrigin } from '@/api/bridge';
import { apiBranchIdForSlug } from '@/api/catalogBridge';
import { useBranch } from '@/branch/BranchContext';
import { useStation } from '@/station/StationContext';
import { useCatalogStore } from '@/store/CatalogStoreContext';
import { getDefaultTier } from '@/store/catalogStore';
import { menuIsServerBacked } from '@/api/menu';
import {
  availableMerchQuantity,
  inventoryFor,
  refreshSellableStock,
  stockIsServerBacked,
  useSellableStockVersion,
  withPlatformStock,
} from '@/api/stock';
import {
  buildItemCartPayload,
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
import { VariantPickerModal } from '@/components/shared/VariantPickerModal';
import { ScanWristband, useHeldBandOnBox } from '@/components/fnb/ScanWristband';
import { PartyOrderBanner, partyBandTab, usePartyOrder } from '@/components/fnb/PartyOrderBanner';
import { linkGuestOrderToParty } from '@/api/partyGuestOrders';
import { newId, oneDiscountHeldWords, orderDiscountsOf } from '@oto/shared';
import { MerchGrid } from '@/components/merch/MerchGrid';
import { ShopPaymentRecovery } from '@/components/merch/ShopPaymentRecovery';
import { rememberShopPayment, forgetShopPayment } from '@/lib/shopPaymentBookmark';
import { MerchCart } from '@/components/merch/MerchCart';
import { FnbPayment, fnbPaymentResult, walletBalanceAfter } from '@/components/fnb/FnbPayment';
import { walletKeyOf } from '@/api/wallet';
import { MerchConfirmation } from '@/components/merch/MerchConfirmation';
import { MerchCustomerDisplay, MerchCustomerStage } from '@/components/merch/MerchCustomerDisplay';
import { PublicMerchCustomerDisplay } from '@/components/merch/PublicMerchCustomerDisplay';
import { ManualDiscountModal } from '@/components/shared/ManualDiscountModal';
import { useOperator } from '@/auth/OperatorContext';
import { toast } from '@/hooks/use-toast';
import { useTillChoice } from '@/lib/tillChoice';
import { announceSalePrinting } from '@/lib/printRouting';
import { Button } from '@/components/ui/button';
import { Monitor } from 'lucide-react';

type Stage = 'scan' | 'order' | 'payment' | 'confirmation';

let orderCounter = 1;
let lineCounter = 1;

export default function MerchStation() {
  // SCRUM-977 — drawn for the till that shows it: the phone shell's or the desk's (`lib/tillChoice.ts`).
  const mobile = useTillChoice() === 'phone';
  const { operator, locked, offlineUnlock } = useOperator();
  const staffLocked = useRef(locked);
  staffLocked.current = locked;
  const stationOffline = (): boolean =>
    (typeof navigator !== 'undefined' && navigator.onLine === false) || offlineUnlock !== null;
  const { branch } = useBranch();
  const { station } = useStation();

  const [stage, setStage] = useState<Stage>('scan');
  useEffect(() => {
    if (!locked && stage === 'scan') void refreshSellableStock();
  }, [branch.id, locked, stage]);
  const [wristband, setWristband] = useState<Wristband | null>(null);
  /** SCRUM-1204 — "Add to this order": the order's customer, whose sale this is. */
  const [orderCustomer, setOrderCustomer] = useState<ShopAdditionCustomer | null>(null);
  /**
   * SCRUM-1200 — a party wristband on this sale: the guest pays here and the
   * sale is recorded under the party. Never on the party bill from the shop:
   * a charge on the bill moves no stock.
   */
  const partyBranchId = apiBranchIdForSlug(branch.id);
  const partyOrder = usePartyOrder(partyBranchId, wristband?.code ?? null, { hostPays: false });
  /** A code no tab knows may still be a party wristband: it opens its own tab, with no credit. */
  const findPartyBand = (code: string) => partyBandTab(partyBranchId, code);
  /**
   * S2-14a round 2 — spend the scanned wallet here: the SAME pool as the F&B
   * counter (the platform files it as a merch order). Preselected with credit.
   */
  const [useCredit, setUseCredit] = useState(true);
  const [cart, setCart] = useState<MerchOrderLine[]>([]);
  // Item awaiting a size: one the platform sells in two or more sizes (S2-09b),
  // or — on the ported catalogue — a multi-variant inventory item.
  const [pendingVariantItem, setPendingVariantItem] = useState<MerchItem | null>(null);
  const [manualDiscounts, setManualDiscounts] = useState<ManualDiscount[]>([]);
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  /**
   * THE PROMO CODES ON THIS SALE — SCRUM-362, the same state the F&B station
   * holds: the branch's own discount definitions, sent with the sale so the
   * platform prices them, and priced here by the same engine when it cannot.
   */
  const [promoCodes, setPromoCodes] = useState<Discount[]>([]);
  /** The refusal for the last code entered, drawn under the entry. */
  const [promoError, setPromoError] = useState('');
  const [completedOrder, setCompletedOrder] = useState<MerchOrder | null>(null);
  /** SCRUM-1232 — the change to hand back from the completed sale's cash, for its confirmation. */
  const [saleChange, setSaleChange] = useState<CashChange | null>(null);
  const [newBalance, setNewBalance] = useState<number | null>(null);
  /** The same writer the till and the F&B station use — see `lib/saleWriter.ts`. */
  const saleWriter = useSaleWriter();
  // SCRUM-1204 — "Add to this order" from History: the next shop sale finished here is linked to that order.
  // SCRUM-1205 — the order rides on the cart, so its one discount counts.
  const [addToSaleId, setAddToSaleId] = useState<string | null>(null);
  const addedSaleLink = useAddedSaleLink(saleWriter.state, toast, (target) => setAddToSaleId(target?.sourceSaleId ?? null));
  useEffect(() => {
    const handoff = takeShopAddition();
    if (!handoff) return;
    if (handoff.branchId && handoff.branchId !== apiBranchIdForSlug(branch.id)) {
      toast({ title: 'Switch to the original park before adding to this order', variant: 'destructive' });
      return;
    }
    addedSaleLink.arm(handoff.addTo);
    // The order's customer is carried over: no wristband to scan, no guest sale.
    // SCRUM-1222 — the bracelet the order was found by comes too, so its credit is offered as on a scanned sale.
    if (handoff.customer || handoff.wristband) {
      setOrderCustomer(handoff.customer ?? null);
      setWristband(handoff.wristband ?? null);
      setUseCredit(true);
      setStage('order');
    }
    toast({
      title: 'Add to this order',
      description: `Adding to order ${handoff.addTo.receiptNumber ?? ''}`.trim() + '. Choose what to add, then take payment as usual.',
      duration: 20000,
    });
  }, [addedSaleLink, branch.id]);
  const recordedPayments = useRecordedPaymentScope();
  /** The platform's words when X or Clear could not void the sale rung up (SCRUM-866). */
  const [cancelRefusal, setCancelRefusal] = useState<string | null>(null);
  const [platformSale, setPlatformSale] = useState<ApiSale | null>(null);
  const [preparingPayment, setPreparingPayment] = useState(false);
  const [stockRead, setStockRead] = useState<'idle' | 'reading' | 'failed'>('idle');
  const stockRequest = useRef(0);
  const rereadRefusedStock = () => {
    const request = ++stockRequest.current;
    setStockRead('reading');
    void refreshSellableStock().then((read) => {
      if (request === stockRequest.current) setStockRead(read ? 'idle' : 'failed');
    });
  };
  const [recovered, setRecovered] = useState<ApiSale | null>(null);
  const completedSaleRef = useRef<string | null>(null);
  const paymentSnapshotRef = useRef<{ epoch: number; scope: string; prepare: () => Promise<SaleWriteOutcome>; complete: (sale: ApiSale, settlements: readonly PaymentSettlement[]) => void } | null>(null);
  /** Bumped on every new sale, so a late answer cannot land on the next guest. */
  const saleEpochRef = useRef(0);
  /** Bumped when a sale finishes, so the grid re-reads the stock it decremented. */
  const [soldEpoch, setSoldEpoch] = useState(0);

  // Same reason as the till's (S2-06): a new build must not be swapped in
  // under a sale somebody is still ringing up.
  const saleOnScreen = cart.length > 0 || completedOrder !== null || recovered !== null;
  useEffect(() => {
    setSaleOpen('merch-station', saleOnScreen);
    return () => setSaleOpen('merch-station', false);
  }, [saleOnScreen]);
  // SCRUM-878 — what a staff session's end keeps: a cart, never a finished sale.
  const saleAtStake = stage !== 'confirmation' && (cart.length > 0 || recovered !== null);
  useEffect(() => {
    setSaleAtStake('merch-station', saleAtStake);
    return () => setSaleAtStake('merch-station', false);
  }, [saleAtStake]);
  // SCRUM-964 — a sale rung up (a QR or card payment may be waiting) is offered Continue only, as the till's is.
  const rungUpNow = rungUpSaleOf(saleWriter.state);
  useEffect(() => {
    setSaleRungUp('merch-station', rungUpNow);
    return () => setSaleRungUp('merch-station', null);
  }, [rungUpNow]);
  const [showCustomerDisplay, setShowCustomerDisplay] = useCustomerDisplayPref();
  const [customerTheme] = useCustomerTheme();

  /**
   * THE SHOP GRID IS THE PLATFORM'S (S2-09b). The merch rows live in the same
   * `pos.product` table the menu does and arrive in the same answer, hydrated
   * into the catalogue store at sign-in and after any admin save
   * (`api/menu.ts:reloadMenuInto`). Read through the store rather than
   * snapshotted at mount, so a price edited in the Merch panel is on the shop
   * grid at the next pull without the station being reopened.
   *
   * `getActiveMerchItems()` rather than the snapshot's raw list: it drops the
   * retired rows. Each item's on-hand stock is the PLATFORM's since S2-14b
   * (`withPlatformStock`, `api/stock.ts`): everything the branch holds, which
   * is what its guard at commit counts.
   */
  const catalogue = useCatalogStore();
  const stockVersion = useSellableStockVersion();
  const merchItems = useMemo(
    () => getActiveMerchItems().map(withPlatformStock),
    // Recomputed when any of what it reads moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalogue.merchItems, catalogue.inventory, soldEpoch, stockVersion],
  );
  const shopFromPlatform = menuIsServerBacked();
  /** SCRUM-1203 — what the grid lists: an item sold from Campaigns is left off it. */
  const shopGridItems = useMemo(() => shopListedItems(merchItems), [merchItems]);

  const lines = cart;

  /**
   * WHO THIS SALE BELONGS TO, in the platform's own ids. Null when this device
   * is on no platform station, in which case the sale is priced here, said to
   * be, and the confirmation says plainly that nothing reached the ledger.
   */
  const saleIdentity: ItemCartIdentity | null = useMemo(() => {
    const branchId = apiBranchIdForSlug(branch.id);
    if (!branchId || !station?.stationId || !operator) return null;
    return {
      branchId,
      stationId: station.stationId,
      // A merch row is flat-priced from its catalogue row; no tier reads it.
      tier: getDefaultTier()?.id ?? 'tourist',
      channel: 'shop',
      // SCRUM-1204 — an addition to an order is that order's customer's sale.
      memberId: orderCustomer?.memberId ?? null,
      customerPhone: orderCustomer?.phone ?? null,
      customerNickname: orderCustomer?.name ?? null,
      accountId: operator.id,
      accountName: operator.name,
      ...(addToSaleId ? { addToSaleId } : {}),
    };
  }, [branch.id, station?.stationId, operator, orderCustomer, addToSaleId]);

  /**
   * THE PRICE THE PLATFORM QUOTES FOR THIS SALE. The prototype totalled the
   * shop cart in the browser (`computeMerchTotals`); the fallback is now the
   * platform's own engine run on this till (`itemOrderTotals`, SCRUM-271), and
   * when it is what is on screen the note above the charge button says so.
   */
  const sale = useItemCartQuote({
    kind: 'shop',
    lines,
    manualDiscounts,
    promos: promoCodes,
    identity: saleIdentity,
    enabled: !locked && stage !== 'confirmation',
  });
  const { subtotal, manualAmounts, taxBreakdown } = sale.totals;
  const total = recovered ? recovered.totals.grossSatang / 100 : sale.totals.total;

  /**
   * THE PLATFORM LOOKED AT THIS SALE AND OBJECTED — SCRUM-352, the rule the
   * F&B station has carried since SCRUM-342/351 (`pages/OrderStation.tsx`).
   *
   * While a refusal stands the charge button is off. The rule that refused the
   * quote is the rule the commit meets, so the press could only carry the guest
   * to the payment screen and fail there; before this the refusal was advisory
   * — the note said the sale was refused and the button beneath it invited the
   * press anyway. It clears the moment a later quote answers — the stale line
   * re-priced, the item taken off — and the button comes back with it.
   *
   * A FAULT IS NOT THAT: the api breaking, or a proxy answering in its place.
   * Neither is a judgement on this sale, so the button stays on and the shop
   * sells through the outage on this till's own figures — `QuoteFaultNote` says
   * the platform failed and `PriceSourceNote` says whose figure is on the
   * screen. Until this ticket both arrived at `QuoteRefusalNote` together and
   * an outage read to the counter as "the platform refused this order".
   *
   * A sale the platform was never asked about is a third thing and reaches
   * neither note: `quoteItemCart` answers that one with this till's figures and
   * a reason rather than rejecting (`api/sales.ts`), so `sale.error` is null
   * and only the source note is drawn.
   */
  const quoteError = sale.error;
  const quoteRefusal = quoteError && quoteError.kind === 'refusal' ? quoteError : null;
  const quoteFault = quoteError && quoteError.kind === 'fault' ? quoteError : null;

  /** The rows as the panel draws them — the platform's figure where it quoted one. */
  const displayLines = useMemo(() => {
    const quoted = sale.quote.lineTotals;
    if (!quoted) return lines;
    return lines.map((line) =>
      quoted[line.id] === undefined ? line : { ...line, lineTotal: quoted[line.id] },
    );
  }, [lines, sale.quote.lineTotals]);
  const recoveryInScope = !recovered || (saleIdentity?.stationId === recovered.stationId
    && (!recovered.branchId || recovered.branchId === saleIdentity.branchId)
    && (operator?.role === 'manager' || recovered.soldBy?.accountId === operator?.id || recovered.resumedFromHold?.accountId === operator?.id));
  const paymentEpoch = saleEpochRef.current;
  const paymentScope = JSON.stringify([paymentEpoch, paymentOrderIdentity(saleIdentity), recovered?.id, lines, manualDiscounts, promoCodes]);
  const paymentScopeRef = useRef({ epoch: paymentEpoch, scope: paymentScope });
  paymentScopeRef.current = { epoch: paymentEpoch, scope: paymentScope };
  const paymentContextCurrent = (): boolean => saleEpochRef.current === paymentEpoch && paymentScopeRef.current.scope === paymentScope;
  const notePaymentLeftBehind = (saleId: string) => {
    if (saleId) toast({ title: 'Check the previous sale in History', description: `The payment answer belongs to sale ${saleId}. This station changed, so no local sale was completed.`, variant: 'destructive' });
  };

  // Total qty per merch item across all lines — drives the in-grid badge and the
  // remaining-availability clamp.
  const quantities = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of cart) map[line.merchItem.id] = (map[line.merchItem.id] ?? 0) + line.qty;
    return map;
  }, [cart]);

  // Core add-to-cart helper — merges into an existing line that matches both item
  // id AND variantId (multi-variant merch items get one line per variant).
  const addToCart = (item: MerchItem, variantId?: string, variantLabel?: string) => {
    setCart((prev) => {
      const existing = prev.find(
        (l) => l.merchItem.id === item.id && l.variantId === variantId,
      );
      const current = existing?.qty ?? 0;

      // Per-variant stock clamp when variantId is known; total stock otherwise.
      let maxStock: number;
      if (variantId && item.inventoryItemId) {
        const invItem = inventoryFor(item.inventoryItemId);
        const v = invItem?.variants.find((vv) => vv.id === variantId);
        maxStock = v?.stock ?? Infinity;
      } else {
        maxStock = item.stock ?? Infinity;
      }
      if (current >= maxStock) return prev;

      if (existing) {
        const newQty = current + 1;
        return prev.map((l) =>
          l === existing
            ? { ...l, qty: newQty, lineTotal: merchLineTotal(item, newQty) }
            : l,
        );
      }
      const line: MerchOrderLine = {
        id: `mline-${lineCounter++}`,
        merchItem: item,
        qty: 1,
        lineTotal: merchLineTotal(item, 1),
        ...(variantId ? { variantId, variantLabel } : {}),
      };
      return [...prev, line];
    });
  };

  // Tap on the merch grid: an item with sizes opens a picker first. The
  // platform's sizes win (S2-09b); the inventory's are the ported catalogue's,
  // for a deployment with no platform menu behind it.
  const handleAdd = (item: MerchItem) => {
    if (isOutOfStock(item)) return;
    if (asksForSize(item)) {
      setPendingVariantItem(item);
      return;
    }
    if (item.inventoryItemId) {
      const invItem = inventoryFor(item.inventoryItemId);
      if (invItem && invItem.variants.length > 1) {
        setPendingVariantItem(item);
        return;
      }
    }
    addToCart(item);
  };

  const handlePickMerchVariant = (variantId: string) => {
    if (!pendingVariantItem) return;
    const label = asksForSize(pendingVariantItem)
      ? merchSizes(pendingVariantItem).find((v) => v.id === variantId)?.label
      : inventoryFor(pendingVariantItem.inventoryItemId!)?.variants.find(
          (v) => v.id === variantId,
        )?.label;
    addToCart(pendingVariantItem, variantId, label);
    setPendingVariantItem(null);
  };

  /**
   * A BARCODE SCANNED AT THIS STATION (S2-09b) — from the scanner on the box,
   * the Console's scanner simulator, or anything else that reaches the box.
   *
   * The box has already decided what the code means (`lib/scanChannel.ts`);
   * this puts it on the sale the way a tap would. A code on one size's tag adds
   * that size — even one this screen's copy of the catalogue does not list yet;
   * the item's own code on an item with sizes asks which one, as the tile does;
   * "Unknown barcode" adds nothing and says so. Scanned before a wristband is
   * chosen, it starts a guest sale — the guest at the counter is holding the
   * thing. During payment it adds nothing: the sale being paid for must not
   * change under the person paying.
   *
   * SCRUM-731 — a wristband or a credit voucher opens what a typed code opens,
   * from the same form, and only on the first screen.
   */
  const tabScan = useCounterTabScan({ stage, held: wristband, locked, noun: 'sale' });
  useBandHandoff('/merch-station', station?.stationId, branch.id, locked, tabScan.take);
  // SCRUM-766 — and the same from the scanner in the iPad, heard anywhere on
  // this screen (the shell's one listener, `lib/pageScan.ts`).
  usePageScanRoute({ tab: tabScan.take }, !locked);
  const handleScan = (event: StationScanEvent) => {
    if (staffLocked.current) return;
    if (tabScan.hear(event)) return;
    const scan = readProductScan(event);
    if (!scan) return;
    if (scan.kind === 'unknown') {
      toast({
        title: scan.message,
        description: 'Nothing was added to the sale.',
        variant: 'destructive',
      });
      return;
    }
    const scannedSize = scan.line.variant;
    // What was scanned, in the words the cart line uses: "Grip Socks (M)".
    const scanned = scannedSize ? `${scan.line.name} (${scannedSize.label})` : scan.line.label;
    if (stage === 'payment' || stage === 'confirmation') {
      toast({
        title: `Scanned ${scanned}`,
        description: 'Finish this sale first — nothing was added.',
        variant: 'destructive',
      });
      return;
    }
    const item = shopGridItems.find((m) => m.id === scan.line.productId);
    if (!item) {
      toast({
        title: `${scanned} is not on this shop's grid`,
        description: 'Nothing was added. It may be retired, or sold at another branch.',
        variant: 'destructive',
      });
      return;
    }
    if (isOutOfStock(item)) {
      toast({
        title: `${scanned} is out of stock`,
        description: 'Nothing was added to the sale.',
        variant: 'destructive',
      });
      return;
    }
    if (stage === 'scan') loadBand(null);
    if (scannedSize) {
      // The box named the size from the platform's catalogue as it read the
      // tag. This screen's copy can be older than that — a size added since it
      // loaded — so when the grid does not list the size, the line takes the
      // scan's own id and label rather than losing the size. The platform
      // checks the id when it prices the sale, and refuses one the item does
      // not have.
      const listed = merchSizes(item).find((v) => v.id === scannedSize.id);
      addToCart(item, scannedSize.id, listed?.label ?? scannedSize.label);
      return;
    }
    if (asksForSize(item)) setPendingVariantItem(item);
    else addToCart(item);
  };
  useStationScans(locked ? undefined : station?.stationId, handleScan);

  const handleChangeQty = (lineId: string, qty: number) => {
    if (qty <= 0) {
      // Line removed — drop any manual discount that targeted it.
      setManualDiscounts((prev) => prev.filter((md) => md.targetLineId !== lineId));
    }
    setCart((prev) => {
      if (qty <= 0) return prev.filter((l) => l.id !== lineId);
      return prev.map((l) => {
        if (l.id !== lineId) return l;
        const maxStock = availableMerchQuantity(l.merchItem, l.variantId) ?? Infinity;
        if (qty > l.qty && qty > maxStock) return l;
        return { ...l, qty, lineTotal: merchLineTotal(l.merchItem, qty) };
      });
    });
  };

  /** SCRUM-1205 — one discount per order, said before a second one is taken (`orderDiscountsOf`). */
  const oneDiscountNote = oneDiscountHeldWords(
    orderDiscountsOf({ manualDiscounts, promoCodes: promoCodes.map((promo) => promo.code) }),
  );

  const handleApplyManualDiscount = (md: ManualDiscount) => {
    if (oneDiscountNote) {
      toast({ title: 'One discount per order', description: oneDiscountNote, variant: 'destructive' });
      return;
    }
    setManualDiscounts((prev) => [...prev, md]);
  };

  const handleRemoveManualDiscount = (id: string) => {
    setManualDiscounts((prev) => prev.filter((md) => md.id !== id));
  };

  /**
   * Put a promo code on the sale, or say why it cannot go on — the F&B
   * station's handler, against shop rows. The code is checked against THIS sale
   * by the engine that will price it (`lib/itemPromo.ts`), over this station's
   * copy of the park's codes. The platform reads the code from the park's own
   * definition (SCRUM-401), so a code the copy still passes — withdrawn since,
   * used up, out of its window, another branch's — can come back refused, and
   * it then comes off the sale with the platform's reason (below).
   */
  const handleApplyPromoCode = (code: string) => {
    if (oneDiscountNote) {
      setPromoError(oneDiscountNote);
      return;
    }
    const promo = getDiscountByCode(code);
    if (!promo) {
      setPromoError(`Code "${code.toUpperCase()}" was not found.`);
      return;
    }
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
   * SCRUM-401 — A CODE THE PLATFORM REFUSED COMES OFF THE SALE, as it does at
   * the F&B station and on the ticket till (`pages/Till.tsx`).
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
   * about the sale on screen, codes included, and the removal changes the sale,
   * so each answer is acted on once.
   */
  useEffect(() => {
    const refused = refusedPromoCodes(sale.quote, promoCodes);
    if (refused.length === 0) return;
    for (const { code } of refused) handleRemovePromoCode(code);
    setPromoError(refused.map((rejected) => rejected.reason).join(' '));
    // `promoCodes` is read as it stands with this quote, which was answered for
    // it; `handleRemovePromoCode` is redefined every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sale.quote]);

  const handleClearCart = () => {
    setCart([]);
    setManualDiscounts([]);
    setPromoCodes([]);
    setPromoError('');
  };

  const loadBand = (wb: Wristband | null) => {
    setWristband(wb);
    setUseCredit(true);
    setStage('order');
  };

  /**
   * SCRUM-1203 — "SELL A GOLDEN TICKET" FROM THE CAMPAIGNS DOOR: the gift item
   * and how many arrive here once, on a guest sale, as if tapped on the grid
   * that many times; Charge then takes it to this shop's own payment. The item
   * is found in this shop's catalogue even when it is kept off the grid.
   */
  useEffect(() => {
    const handoff = takeCampaignShopSale();
    if (!handoff) return;
    if (handoff.branchId && handoff.branchId !== apiBranchIdForSlug(branch.id)) {
      toast({ title: 'Switch to the original park before selling this', variant: 'destructive' });
      return;
    }
    const item = merchItems.find((m) => m.id === handoff.item.id) ?? handoff.item;
    const available = availableMerchQuantity(item, undefined) ?? Infinity;
    const qty = Math.min(handoff.quantity, available);
    if (qty <= 0) {
      toast({ title: `${item.name} is out of stock`, description: 'Nothing was added to the sale.', variant: 'destructive' });
      return;
    }
    loadBand(null);
    setCart([{ id: `mline-${lineCounter++}`, merchItem: item, qty, lineTotal: merchLineTotal(item, qty) }]);
    toast({ title: `${item.name} × ${qty}`, description: 'Press Charge to take payment.' });
    // Once, on arrival: the hand-over is taken and cleared by the first read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetOrder = () => {
    stockRequest.current++;
    // SCRUM-1204 — an "Add to this order" cart that is cancelled links nothing.
    addedSaleLink.clear();
    setStockRead('idle');
    const original = recovered?.id ?? saleWriter.committed?.id;
    if (saleIdentity && original) forgetShopPayment(saleIdentity.branchId, saleIdentity.stationId, original);
    // A new sale takes new ids; any answer still in flight for the previous one
    // is ignored rather than drawn onto this guest.
    saleEpochRef.current += 1;
    saleWriter.reset();
    completedSaleRef.current = null;
    paymentSnapshotRef.current = null;
    setCancelRefusal(null);
    setPlatformSale(null);
    setRecovered(null);
    setStage('scan');
    setWristband(null);
    setOrderCustomer(null);
    setUseCredit(true);
    setCart([]);
    setManualDiscounts([]);
    setPromoCodes([]);
    setPromoError('');
    setCompletedOrder(null);
    setSaleChange(null);
    setNewBalance(null);
    setSoldEpoch((n) => n + 1); // re-read on-hand stock after the sale's decrement
  };

  /**
   * SCRUM-866 — THE SALE THROWN AWAY: the cart's X and Clear, as the F&B
   * station's `letOrderGo` (`pages/OrderStation.tsx`). A sale this station
   * rang up at Charge that took no money is voided, reason "Cancelled at the
   * till" (`saleWriter.cancel`), so Back from the payment screen and then X
   * or Clear leaves no Unpaid sale on the platform — before this the shop
   * only reset its own state, and the ticket till kept offering the orphan
   * back as a sale left behind. A void the platform refuses — money taken,
   * a tender in progress, a sale already closed — leaves the sale on screen
   * with the platform's words.
   */
  const letOrderGo = async (): Promise<boolean> => {
    if (staffLocked.current) return false;
    const epoch = saleEpochRef.current;
    const scope = paymentScopeRef.current.scope;
    const current = () =>
      !staffLocked.current && saleEpochRef.current === epoch && paymentScopeRef.current.scope === scope;
    setCancelRefusal(null);
    const cancelled = await saleWriter.cancel(CANCELLED_AT_THE_TILL);
    if (!current()) return false;
    if (!cancelled.ok) {
      setCancelRefusal(cancelled.message);
      return false;
    }
    // A voided sale's ids are spent: whatever is charged next is a new sale.
    if (cancelled.voided) saleWriter.reset();
    return true;
  };
  /** The cart's X and Clear, with what was rung up voided first (`letOrderGo`). */
  const cancelOrder = async () => {
    if (await letOrderGo()) resetOrder();
  };
  const clearOrder = async () => {
    if (await letOrderGo()) handleClearCart();
  };

  const handleCheckout = () => {
    setPreparingPayment(true);
    setStage('payment');
  };

  /** The sale as the platform receives it, or null when there is nowhere to send it. */
  const commitPayload = (): SaleCartPayload | null => {
    if (!saleIdentity) return null;
    return buildItemCartPayload(displayLines, manualDiscounts, saleIdentity, total, {
      mode: sale.quote.pricingMode,
      modeReason: sale.quote.pricingModeReason,
      // The codes the quote was answered for, so the sale the platform prices
      // at commit is the sale it quoted.
      promos: promoCodes,
    });
  };

  const unwritableReason = (): string =>
    !saleIdentity
      ? 'This device is not on a platform station, so there is nowhere to write the sale.'
      : (sale.quote.reason ?? 'The platform could not price this sale.');

  /** Reaching the payment screen is the Pay press — the till's seam (S2-09a). */
  const recordSaleOnPlatform = async (epoch: number): Promise<SaleWriteOutcome> => {
    if (staffLocked.current || saleEpochRef.current !== epoch || !paymentContextCurrent()) return { ok: false, saleId: '', message: 'This order is locked or changed before it could be saved.', retryable: false };
    if (recovered) {
      if (!recoveryInScope || recovered.stationId !== saleIdentity?.stationId || saleWriter.committed?.id !== recovered.id) {
        return { ok: false, saleId: recovered.id, message: 'Reopen this payment at its original station.', retryable: false };
      }
      return { ok: true, written: true, sale: recovered, saleId: recovered.id, replay: true };
    }
    // A rung-up order stays this sale even when the operator changes.
    const existing = recordedPayments.replay(saleWriter.committed, paymentScope);
    if (existing) return existing;
    if (staffLocked.current) return { ok: false, saleId: saleWriter.committed?.id ?? '', message: 'Unlock this station before saving the sale.', retryable: false };
    if (saleEpochRef.current !== epoch || !paymentContextCurrent()) return { ok: false, saleId: saleWriter.committed?.id ?? '', message: 'This sale or station changed before it could be saved.', retryable: false };
    const payload = commitPayload();
    if (!payload) return { ok: false, saleId: saleWriter.committed?.id ?? '', message: unwritableReason(), retryable: false };
    const outcome = await recordedPayments.record(paymentScope, () => saleWriter.commit({ cart: payload, finalise: false }));
    if (outcome.ok && outcome.written && paymentContextCurrent() && saleIdentity) {
      rememberShopPayment(saleIdentity.branchId, saleIdentity.stationId, outcome.saleId);
    }
    if (!staffLocked.current && (saleEpochRef.current !== epoch || !paymentContextCurrent()) && outcome.ok && outcome.written) {
      // The station moved on before the answer landed. The sale IS on the
      // platform and nothing on this screen will mention it again, so it is
      // said out loud rather than dropped.
      toast({
        title: 'A sale was saved for the previous guest',
        description: `This station moved on before it could finish. Sale ${outcome.sale.receiptNumber ?? outcome.saleId} is recorded and nothing was printed for it — find it in the sale list.`,
        variant: 'destructive',
      });
    }
    return outcome;
  };

  useEffect(() => {
    if (locked || stage !== 'payment') return;
    let currentScreen = true;
    const done = () => { if (currentScreen) setPreparingPayment(false); };
    void paymentSnapshotRef.current?.prepare().then(done, done);
    return () => { currentScreen = false; };
  }, [stage, locked]);

  /** The local stock/receipt record follows the platform's finalised sale once. */
  const completeSale = (written: ApiSale, settlements: readonly PaymentSettlement[]) => {
    if (staffLocked.current) return;
    if (!paymentContextCurrent() || written.stationId !== saleIdentity?.stationId) { notePaymentLeftBehind(written.id); return; }
    if (!operator || written.status !== 'finalised') return;
    if (completedSaleRef.current === written.id) return;
    completedSaleRef.current = written.id;
    if (saleIdentity) forgetShopPayment(saleIdentity.branchId, saleIdentity.stationId, written.id);
    // SCRUM-1232 — both confirmations below say the change still to hand back.
    setSaleChange(changeToGive(settlements));
    if (recovered) {
      setPlatformSale(written);
      setStage('confirmation');
      void refreshSellableStock();
      void announceSalePrinting(written.id, () => undefined);
      return;
    }
    const payment = fnbPaymentResult(settlements);
    setPlatformSale(written);
    // SCRUM-1200 — a party guest paid their own shop sale: record it under the party.
    const guestOf = partyOrder.party;
    if (guestOf && partyOrder.payer === 'guest' && partyBranchId) {
      const link = {
        branchId: partyBranchId,
        eventId: guestOf.party.eventId,
        bandId: guestOf.band.id,
        saleId: written.id,
        stationId: written.stationId,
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

    // S2-14a — the balance the platform left on the wallet, when credit paid.
    const balanceAfter = walletBalanceAfter(settlements) ?? wristband?.creditBalanceTHB ?? null;
    const paidWristband = wristband && balanceAfter !== null ? { ...wristband, creditBalanceTHB: balanceAfter } : wristband;

    // The record this till keeps, carrying the figures the guest was shown.
    const record: MerchOrder = {
      id: String(orderCounter++).padStart(4, '0'),
      operatorId: operator.id,
      operatorName: operator.name,
      wristband: paidWristband ?? undefined,
      ...(!paidWristband && orderCustomer?.name ? { customerName: orderCustomer.name } : {}),
      lines: displayLines,
      manualDiscounts,
      // SCRUM-373 — the codes the commit carried, so the till's reports and
      // this confirmation re-total the sale with them, as the platform did.
      ...(promoCodes.length > 0 ? { discounts: promoCodes } : {}),
      total: written.totals.grossSatang / 100,
      payment,
      createdAt: new Date().toISOString(),
      status: 'paid',
      refunds: [],
    };
    // S2-14b — the platform took the stock off its shelves when it closed the
    // sale; the local record is kept, and the ported inventory is not touched.
    recordMerchOrder(record, { decrementStock: false });
    void refreshSellableStock();
    setCompletedOrder(record);
    setNewBalance(balanceAfter);
    setStage('confirmation');
    // S2-11 — the platform printed the shop receipt when it closed the sale;
    // the toast says where. This station never routed a receipt of its own,
    // so a deployment with no print jobs has nothing to stand in for.
    void announceSalePrinting(written.id, () => undefined);
  };

  if (stage === 'payment') {
    paymentSnapshotRef.current = { epoch: paymentEpoch, scope: paymentScope, prepare: () => recordSaleOnPlatform(paymentEpoch), complete: completeSale };
  }
  const paymentStage = usePaymentStage({
    resumeSaleId: recovered?.id ?? recordedPayments.resumeSaleId(saleWriter.committed, paymentScope),
    scope: paymentScope,
    isCurrentScope: (scope) => !staffLocked.current && scope === paymentScopeRef.current.scope && paymentScopeRef.current.epoch === saleEpochRef.current,
    active: stage === 'payment' && recoveryInScope,
    paused: locked || !recoveryInScope,
    onStockShort: rereadRefusedStock,
    totalSatang: Math.round(total * 100),
    prepareSale: () => paymentSnapshotRef.current?.prepare() ?? recordSaleOnPlatform(paymentEpoch),
    finaliseSale: saleWriter.finalise,
    onComplete: (sale, settlements) => paymentSnapshotRef.current?.complete(sale, settlements),
    onLeftBehind: notePaymentLeftBehind,
    // S2-14a round 2 — the scanned wallet, spent first by the platform on the confirm press.
    wallet: wristband && wristband.creditBalanceTHB > 0
      ? { key: walletKeyOf(wristband), useCredit, previewSatang: Math.round(wristband.creditBalanceTHB * 100) }
      : null,
  });
  // SCRUM-483 — the counter moved to its box with a band held: read the band
  // again there, so the credit offered is what the box will take. Not once the
  // payment has taken anything, so a figure being settled is never changed.
  useHeldBandOnBox(wristband, setWristband, () => stage !== 'confirmation' && !paymentStage.busy
    && paymentStage.state.settlements.length === 0 && paymentStage.state.creditSaleId === null);
  const backFromPayment = async () => {
    // A pending gateway QR: Back abandons it and stays at the method choice.
    if (paymentStage.canCancel) { void paymentStage.cancel(); return; }
    if (!paymentStage.canBack) return;
    if (recovered) { resetOrder(); return; }
    if (!(await letOrderGo())) return;
    saleEpochRef.current += 1;
    paymentSnapshotRef.current = null;
    setStage('order');
  };

  let customerStage: MerchCustomerStage;
  if (stage === 'confirmation') customerStage = 'thankyou';
  else if (stage === 'payment') customerStage = 'payment';
  else if (stage === 'order') customerStage = 'order';
  else customerStage = 'welcome';

  useEffect(() => registerSaleAtDisplacement(async () => {
    if (completedOrder || stage === 'confirmation') return '';
    const items = cart.map((line) => `${line.qty} x ${line.merchItem.name}${line.variantLabel ? ` (${line.variantLabel})` : ''}`);
    return displacedOrder(items, Boolean(recovered || platformSale || saleWriter.committed || paymentStage.state.saleId),
      saleWriter.state.kind === 'writing' || saleWriter.state.kind === 'failed' || paymentStage.busy);
  }), [cart, completedOrder, stage, recovered, platformSale, saleWriter.committed, saleWriter.state.kind, paymentStage.busy, paymentStage.state.saleId]);

  const separateDisplay = useMerchDisplay(station?.stationId ?? null, {
    sessionKey: `${operator?.id ?? ''}:${station?.branchId ?? branch.id}:${station?.stationId ?? ''}:${saleEpochRef.current}`,
    stage: customerStage, online: !stationOffline(), bridgeAvailable: hasBridgeOrigin(),
    // S2-14a round 2 — a scanned wallet no longer excludes the purchase: the
    // credit the stage takes rides the payment frame as a figure, so the
    // separate display shows "From your credit / Left to pay" (CLAUDE.md §7 rule 4).
    excluded: !!recovered || promoCodes.length > 0 || !shopFromPlatform,
    lines, manualDiscounts, quote: sale.quote, pending: sale.pending, quoteFailed: !!sale.error,
    payment: paymentStage.display, completedOrder, platformSale,
  }, !locked && (!stationOffline() || hasBridgeOrigin()));
  const inlineDisplay = !mobile && showCustomerDisplay && (!separateDisplay.connected.length || !separateDisplay.supported || !!separateDisplay.error);

  // SCRUM-1213 — the order column folded to its rail, remembered on this device.
  const orderFold = useOrderPanelFold();

  // Preserve the sale hooks across a lock without staff controls or portals.
  if (locked) return null;

  const staffStation = (
    <div className="h-full w-full flex flex-col bg-background text-foreground overflow-hidden">
      {stage === 'scan' && saleIdentity && operator && !stationOffline() && (
        <ShopPaymentRecovery key={JSON.stringify([saleIdentity.branchId, saleIdentity.stationId, operator.id])}
          branchId={saleIdentity.branchId} stationId={saleIdentity.stationId} accountId={operator.id} manager={operator.role === 'manager'}
          onOpen={original => {
            if (staffLocked.current || !saleWriter.adopt(original)) return;
            saleEpochRef.current += 1;
            setRecovered(original);
            setStage('payment');
          }} />
      )}
      <div className="flex-1 min-h-0">
        {stage === 'scan' && (
          <ScanWristband
            title="Retail Sale"
            subtitle="Scan a wristband to put the sale on the customer's tab, or continue as a guest."
            onLoadTab={(wb) => loadBand(wb)}
            onGuest={() => loadBand(null)}
            findPartyBand={findPartyBand}
            scanned={tabScan.scanned}
            onScannedTaken={tabScan.taken}
          />
        )}

        {stage === 'order' && (
          <div className={`flex h-full min-h-0 ${mobile ? 'flex-col overflow-y-auto' : ''}`}>
            <div className={`min-w-0 flex flex-col bg-card/20 ${mobile ? 'h-[45dvh] min-h-72 shrink-0 p-4 border-b' : 'flex-1 p-(--pad) border-r'}`}>
              {/* SCRUM-1200 — staff side only, never on the customer display. */}
              <PartyOrderBanner state={partyOrder} />
              {(!stockIsServerBacked() || !shopFromPlatform) && (
                <div role="status" className="mb-4 shrink-0 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-foreground/15 bg-foreground/5 px-4 py-2 text-xs text-muted-foreground">
                  {!stockIsServerBacked() && <span>Live stock counts are unavailable. Check availability before taking an order.</span>}
                  {!shopFromPlatform && <span>Current catalogue unavailable. Check prices before taking an order.</span>}
                </div>
              )}

              <div className="flex-1 min-h-0">
                {stockRead === 'reading' && <p role="status">Checking updated stock…</p>}
                {stockRead === 'failed' && (
                  <p role="status">Stock could not be refreshed. Check availability before adding items.{' '}
                    <Button variant="link" onClick={rereadRefusedStock}>Refresh stock</Button>
                  </p>
                )}
                <MerchGrid items={shopGridItems} quantities={quantities} onAdd={handleAdd} stockConfirmed={stockRead === 'idle'} />
              </div>
            </div>
            {/* Scrolls as a column on a short screen, as the ticket till's panel does. */}
            <div className={`shrink-0 bg-sidebar ${mobile ? 'w-full p-4' : orderFold.folded ? ORDER_RAIL_FRAME : 'w-(--pane) p-6 overflow-y-auto compact:px-3.5 compact:py-3'}`}>
              <MerchCart
                // SCRUM-1213 — the iPad mini column (not on the phone): lines scroll, the foot stays, it folds.
                {...(mobile ? {} : { column: orderFold })}
                wristband={wristband}
                customerName={orderCustomer?.name ?? null}
                lines={displayLines}
                total={total}
                manualDiscounts={manualDiscounts}
                manualAmounts={manualAmounts}
                taxBreakdown={taxBreakdown}
                priceNote={
                  lines.length > 0 ? (
                    <div className="space-y-2">
                      <QuoteRefusalNote error={quoteRefusal} blocking />
                      <QuoteFaultNote error={quoteFault} />
                      <PriceSourceNote quote={sale.quote} pending={sale.pending} />
                      {/* SCRUM-1213 — in the column it stands above the foot (`notices`), where the rail can flag it. */}
                      {mobile && cancelRefusal && (
                        <TillRefusalNotice
                          message={cancelRefusal}
                          onDismiss={() => setCancelRefusal(null)}
                          testId="cancel-refusal"
                        />
                      )}
                    </div>
                  ) : null
                }
                notices={
                  !mobile && cancelRefusal && lines.length > 0 ? (
                    <TillRefusalNotice
                      message={cancelRefusal}
                      onDismiss={() => setCancelRefusal(null)}
                      testId="cancel-refusal"
                    />
                  ) : null
                }
                chargeBlockedReason={quoteRefusal?.message ?? null}
                onChangeQty={handleChangeQty}
                onClear={() => void clearOrder()}
                onCheckout={handleCheckout}
                onSwitchTab={() => void cancelOrder()}
                onAddManualDiscount={() => setShowDiscountModal(true)}
                onRemoveManualDiscount={handleRemoveManualDiscount}
                promoCodes={sale.totals.scannedDiscounts}
                promoError={promoError}
                onApplyPromoCode={handleApplyPromoCode}
                oneDiscountNote={oneDiscountNote}
                onRemovePromoCode={handleRemovePromoCode}
              />
            </div>
          </div>
        )}

        {stage === 'payment' && !recoveryInScope && (
          <div role="status" className="space-y-2 p-4">
            <p>This payment belongs to the original shop station and cashier.</p>
            <Button onClick={resetOrder}>Return to Shop</Button>
          </div>
        )}
        {stage === 'payment' && recoveryInScope && (
          <div className="h-full min-h-0 overflow-y-auto">
            {cancelRefusal && <TillRefusalNotice message={cancelRefusal} onDismiss={() => setCancelRefusal(null)} testId="payment-cancel-refusal" />}
            {preparingPayment ? (
              <p role="status" className="p-6 text-center">Preparing this sale for payment…</p>
            ) : <FnbPayment
              total={total}
              wristband={wristband}
              creditBalanceOverride={wristband?.creditBalanceTHB ?? 0}
              pickupCode=""
              creditLabel="Credit"
              stage={paymentStage}
              onBack={backFromPayment}
              useCredit={useCredit}
              onUseCreditChange={setUseCredit}
              // SCRUM-960 — the order stays part-paid on the platform; the station starts afresh.
              onSavePartPaid={resetOrder}
              saleWriting={saleWriter.state.kind === 'writing' || saleWriter.state.kind === 'finalising'}
              // SCRUM-963 — the Shop calls it a sale, and its dialog says so.
              saleWord="sale"
            />}
            <div className="mx-auto w-full max-w-2xl px-6 pb-6">
              {saleWriter.state.kind === 'failed' && <SaleWriteFailure
                state={saleWriter.state}
                onRetry={() => { if (saleWriter.state.kind === 'failed' && saleWriter.state.stage === 'finalise') void paymentStage.retry(); else void paymentSnapshotRef.current?.prepare(); }}
                onDismiss={backFromPayment}
              />}
            </div>
          </div>
        )}

        {stage === 'confirmation' && recovered && platformSale && (
          <div role="status" className="mx-auto max-w-xl space-y-3 p-6">
            <h2 className="text-xl font-semibold">Shop payment confirmed</h2>
            <ChangeToGiveNotice change={saleChange} />
            <p>Receipt {platformSale.receiptNumber} · ฿{(platformSale.totals.grossSatang / 100).toFixed(2)}</p>
            <Button onClick={resetOrder}>New sale</Button>
          </div>
        )}
        {stage === 'confirmation' && completedOrder && (
          <div className="h-full min-h-0 overflow-y-auto">
            <div className="mx-auto w-full max-w-xl px-6 pt-6">
              <SaleNotSavedNotice state={saleWriter.state} />
            </div>
            <MerchConfirmation
              order={completedOrder}
              newBalance={newBalance}
              onNewOrder={resetOrder}
              receiptNumber={platformSale?.receiptNumber ?? null}
              saleId={platformSale?.id ?? null}
              change={saleChange}
            />
          </div>
        )}
      </div>

      {/* Size picker for an item sold in sizes (S2-09b) */}
      {pendingVariantItem && asksForSize(pendingVariantItem) && (
        <VariantPickerModal
          open={true}
          itemName={pendingVariantItem.name}
          variants={merchSizes(pendingVariantItem).map((size) => {
            // S2-14b — each size with the platform's count, so a size that is
            // out is greyed out in the picker and the rest stay on sale.
            const counted = inventoryFor(pendingVariantItem.inventoryItemId)?.variants.find(
              (v) => v.id === size.id,
            );
            return counted
              ? { ...size, stock: counted.stock, lowStockThreshold: counted.lowStockThreshold }
              : size;
          })}
          onPick={handlePickMerchVariant}
          onCancel={() => setPendingVariantItem(null)}
        />
      )}

      {/* Variant picker for multi-variant inventory items (the ported catalogue) */}
      {pendingVariantItem && !asksForSize(pendingVariantItem) && pendingVariantItem.inventoryItemId && (() => {
        const invItem = inventoryFor(pendingVariantItem.inventoryItemId!);
        return invItem ? (
          <VariantPickerModal
            open={true}
            itemName={pendingVariantItem.name}
            variants={invItem.variants}
            onPick={handlePickMerchVariant}
            onCancel={() => setPendingVariantItem(null)}
          />
        ) : null;
      })()}
    </div>
  );

  return (
    <div className={`${mobile ? 'h-full' : 'h-[100dvh]'} w-full flex flex-col bg-background overflow-hidden`}>
      {!mobile && <>
      {/* SCRUM-1213 — the old test-harness strip: its Show/Hide is the row's
          Customer screen button and its words are in Settings → Display; a
          display that has failed still says so here, as the Tickets till does. */}
      <div className="shrink-0" inert={stage === 'payment' && !paymentStage.canBack}><StationHeader
        active="merch"
        customerScreen={{
          shown: showCustomerDisplay,
          onToggle: () => setShowCustomerDisplay((v) => !v),
          status: separateDisplay.connected.length
            ? `Display connected: ${separateDisplay.connected.map(device => device.name).join(', ')} — ${separateDisplay.supported ? 'guest purchase and payment are shared.' : 'follow the staff screen for this flow.'}`
            : separateDisplay.error ? separateDisplay.error === DISPLAY_HANDOVER_WAIT ? DISPLAY_HANDOVER_WAIT : 'Separate display unavailable — use the inline customer display.'
              : 'Test harness — staff station (left) + customer display (right) share one live sale. In production the customer display runs on a separate device.',
          // SCRUM-1213 — a working paired display has the customer screen: the button says so.
          onDisplay: customerScreenOnDisplay(separateDisplay),
        }}
      /></div>
      {!separateDisplay.error && <CustomerDisplayNotice disconnected={separateDisplay.disconnected}
        unavailable={separateDisplay.presenceUnavailable} />}
      {!separateDisplay.connected.length && separateDisplay.error && <p role="status" className="shrink-0 flex items-center gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-950"><Monitor className="w-4 h-4 shrink-0" />{separateDisplay.error === DISPLAY_HANDOVER_WAIT ? DISPLAY_HANDOVER_WAIT : 'Separate display unavailable — use the inline customer display.'}</p>}
      </>}

      <div className="flex-1 flex min-h-0">
        <div
          className={`${inlineDisplay ? 'w-1/2 border-r border-foreground/10' : 'w-full'} h-full min-w-0`}
        >
          {staffStation}
        </div>
        {inlineDisplay && (
          <div className={`w-1/2 h-full min-w-0 ${customerTheme === 'dark' ? 'dark' : 'light'}`}>
            {/* The in-till harness keeps the prototype's wallet visuals (the balance chip, the remaining credit); only the separate device reads the captured frame. */}
            {separateDisplay.presentation && !wristband ? <PublicMerchCustomerDisplay
              stage={customerStage} cart={separateDisplay.presentation.cart}
              totals={separateDisplay.presentation.totals} payment={paymentStage.display}
            /> : <MerchCustomerDisplay
              stage={customerStage}
              wristband={wristband}
              lines={displayLines}
              manualDiscounts={manualDiscounts}
              total={total}
              taxBreakdown={taxBreakdown}
              promptpayAmount={null}
              completedOrder={completedOrder}
              newBalance={newBalance}
              creditSatang={paymentStage.display.creditSatang ?? 0}
              payment={stage === 'payment' ? paymentStage.display : undefined}
              codeDiscount={codeDiscountTotal(sale.totals.scannedDiscounts)}
            />}
          </div>
        )}
      </div>

      {operator && (
        <ManualDiscountModal
          open={showDiscountModal}
          onOpenChange={setShowDiscountModal}
          subtotal={subtotal}
          lines={lines.map((l) => ({
            id: l.id,
            label: `${l.qty}× ${l.merchItem.name}`,
            amount: l.lineTotal,
          }))}
          reasons={getDiscountReasons()}
          operatorId={operator.id}
          operatorName={operator.name}
          onApply={handleApplyManualDiscount}
        />
      )}
    </div>
  );
}
