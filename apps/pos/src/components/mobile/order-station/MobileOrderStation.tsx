import { useRecordedPaymentScope } from '@/lib/recordedPaymentScope';
import { useFoodCardCheckpoint, useRecalledFoodPayment } from '@/lib/recalledFoodPayment';
import { RecoveredFoodOrder } from '@/components/fnb/RecoveredFoodOrder';
import { paymentOrderIdentity } from '@/lib/paymentScope';
import { takeCorrectedOrder } from '@/lib/correctedOrder';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import {
  FnbOrder,
  FnbOrderLine,
  ManualDiscount,
  MenuItem,
  SelectedModifier,
  Wristband,
} from '@/types';
import { useOperator } from '@/auth/OperatorContext';
import { useStation } from '@/station/StationContext';
import {
  getDiscountReasons,
  recordFnbOrder,
} from '@/mockApi';
import { BAND_FOOD_REFUSALS } from '@oto/shared';
import { effectiveTaxCategory } from '@/lib/menu';
import { bandHolderOf, withPrepaidServed } from '@/lib/bandFood';
import {
  hasModifiers,
  modifierSignature,
} from '@/lib/fnb';
import { fnbLineTotal } from '@/lib/cartWire';
import { dropDiscountsForRemovedLines } from '@/lib/manualDiscount';
import { announceSalePrinting, dispatchPrintJobs, fnbPrintJobs, promptSetupStation } from '@/lib/printRouting';
import type { ApiSalePrintJob } from '@/api/history';
import { useBranch } from '@/branch/BranchContext';
import { useCatalogStore } from '@/store/CatalogStoreContext';
import { getDefaultTier } from '@/store/catalogStore';
import { apiBranchIdForSlug } from '@/api/catalogBridge';
import { GuestTabs } from '@/components/fnb/GuestTabs';
import { buildItemCartPayload, offLedgerOnly, type ApiSale, type ItemCartIdentity } from '@/api/sales';
import { useItemCartQuote } from '@/lib/cartQuote';
import { useSaleWriter, type SaleWriteOutcome } from '@/lib/saleWriter';
import { usePaymentStage, type PaymentSettlement } from '@/lib/usePaymentStage';
import { changeToGive, type CashChange } from '@/lib/changeToGive';
import { rungUpSaleOf, setPaymentContextLocked, setSaleAtStake, setSaleOpen, setSaleRungUp } from '@/pwa/openSale';
import { PriceSourceNote } from '@/components/till/SaleWriteStatus';
import { toast } from '@/hooks/use-toast';

import { ScanWristband, useHeldBandOnBox } from '@/components/fnb/ScanWristband';
import { FoodSafetyBanner } from '@/components/fnb/FoodSafetyBanner';
import { MenuGrid } from '@/components/fnb/MenuGrid';
import { ModifierSheet } from '@/components/fnb/ModifierSheet';
import { FnbPayment, fnbPaymentResult, walletBalanceAfter } from '@/components/fnb/FnbPayment';
import { useCreditBands } from '@/lib/creditBands';
import { FnbConfirmation } from '@/components/fnb/FnbConfirmation';
import { FoodConsentModal } from '@/components/fnb/FoodConsentModal';
import { effectivePrepStation } from '@/lib/menu';
import type { FoodPickupOptions } from '@oto/shared';
import { PickupCodeModal } from '@/components/fnb/PickupCodeModal';
import { ManualDiscountModal } from '@/components/shared/ManualDiscountModal';
import { HandToCustomer } from '@/components/mobile/HandToCustomer';
import { useLanguage } from '@/i18n/LanguageContext';
import { MobileFnbCartSheet } from './MobileFnbCartSheet';
import { MobileOrderQrScreen, MobileOrderReviewScreen } from './MobileOrderCustomerScreens';

import { Button } from '@/components/ui/button';
import {
  Ban,
  StickyNote,
  Gift,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { bahtText } from '@/lib/bahtText';

type Stage = 'scan' | 'order' | 'payment' | 'confirmation';
/** Which customer-facing content to show via HandToCustomer. */
type HandoffMode = 'review' | 'qr' | null;

let orderCounter = 100; // separate counter so mobile orders don't collide with iPad
let lineCounter = 100;

export function MobileOrderStation() {
  // SCRUM-964 — the phone's F&B keeps its order under a lock, as the phone's
  // till and shop do (`App.tsx`): while locked it asks nothing and draws nothing.
  const { operator, locked, can } = useOperator();
  const staffLocked = useRef(locked);
  staffLocked.current = locked;
  const { station } = useStation();
  const { branch } = useBranch();
  const { t } = useLanguage();
  const [, navigate] = useLocation();
  const { menuItems: branchMenu, menuCategories } = useCatalogStore();
  const saleWriter = useSaleWriter();
  const recordedPayments = useRecordedPaymentScope();
  const orderEpochRef = useRef(0);
  const completedSaleRef = useRef<string | null>(null);
  const paymentSnapshotRef = useRef<{ epoch: number; scope: string; prepare: () => Promise<SaleWriteOutcome>; complete: (sale: ApiSale, settlements: readonly PaymentSettlement[]) => void } | null>(null);

  const [stage, setStage] = useState<Stage>('scan');
  const [wristband, setWristband] = useState<Wristband | null>(null);
  const menuItems = useMemo(() => wristband?.stayId
    ? branchMenu.filter(item => effectiveTaxCategory(item, menuCategories) !== 'bar')
    : branchMenu, [branchMenu, menuCategories, wristband?.stayId]);
  /** S2-14a round 2 — spend the scanned wallet on this order; preselected when it has credit. */
  const [useCredit, setUseCredit] = useState(true);
  const [cart, setCart] = useState<FnbOrderLine[]>([]);
  const [orderNote, setOrderNote] = useState('');
  useEffect(() => {
    const correction = takeCorrectedOrder();
    if (!correction || correction.kind !== 'fnb') return;
    if (correction.branchId && correction.branchId !== branch.apiId) {
      toast({ title: 'Switch to the original park before correcting this sale', variant: 'destructive' });
      return;
    }
    setWristband(correction.wristband ?? null);
    setCart(correction.lines.map((line) => ({ ...line, id: `line-${lineCounter++}` })));
    setPickupOptions({ takeaway: correction.takeaway, noServe: correction.noServe });
    setPickupCode(correction.pickupCode ?? '');
    setOrderNote(correction.note ?? '');
    if (correction.notice) toast({ title: 'Complete the corrected order', description: correction.notice, duration: 20000 });
    setStage('order');
  }, [branch.apiId]);

  const [manualDiscounts, setManualDiscounts] = useState<ManualDiscount[]>([]);
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<FnbOrder | null>(null);
  /** SCRUM-1232 — the change to hand back from the completed order's cash, for its confirmation. */
  const [orderChange, setOrderChange] = useState<CashChange | null>(null);
  const [receiptNumber, setReceiptNumber] = useState<string | null>(null);
  const [platformPrintJobs, setPlatformPrintJobs] = useState<ApiSalePrintJob[] | null>(null);
  const [newBalance, setNewBalance] = useState<number | null>(null);
  const [pickupOptions, setPickupOptions] = useState<FoodPickupOptions>({});
  const [pickupCode, setPickupCode] = useState('');
  const [pickupClaimId, setPickupClaimId] = useState<string | null>(null);
  const [showPickupModal, setShowPickupModal] = useState(false);
  const [showCartSheet, setShowCartSheet] = useState(false);
  const [handoffMode, setHandoffMode] = useState<HandoffMode>(null);

  // Modifier sheet state
  const [sheetItem, setSheetItem] = useState<MenuItem | null>(null);
  const [sheetMode, setSheetMode] = useState<'add' | 'edit'>('add');
  const [sheetLineId, setSheetLineId] = useState<string | null>(null);

  // Food consent / override
  const [showFoodConsent, setShowFoodConsent] = useState(false);
  const [pendingItem, setPendingItem] = useState<MenuItem | null>(null);
  const [foodOverride, setFoodOverride] = useState<FnbOrder['foodConsentOverride'] | null>(null);

  const lines = cart;

  const orderIdentity: ItemCartIdentity | null = useMemo(() => {
    const branchId = apiBranchIdForSlug(branch.id);
    if (!branchId || !station?.stationId || !operator) return null;
    return {
      branchId, stationId: station.stationId, tier: getDefaultTier()?.id ?? 'tourist', channel: 'fnb',
      ...pickupOptions,
      pickupCode: pickupCode || null, memberId: null, customerPhone: null, customerNickname: null,
      pickupClaimId,
      accountId: operator.id, accountName: operator.name,
      // SCRUM-494 — the band's child: their own allergy line on the prep ticket, their prepaid items.
      bandHolder: bandHolderOf(wristband, foodOverride),
      creditGuestWalletId: wristband?.creditWalletId,
    };
  }, [branch.id, station?.stationId, operator, pickupOptions, pickupCode, pickupClaimId, wristband, foodOverride]);
  const foodRecovery = useRecalledFoodPayment(orderIdentity?.branchId, orderIdentity?.stationId, operator?.id);
  const orderQuote = useItemCartQuote({ kind: 'fnb', lines, manualDiscounts, identity: orderIdentity, enabled: !locked && stage !== 'confirmation' });
  const { total, manualAmounts } = orderQuote.totals;
  const displayLines = useMemo(() => lines.map((line) => orderQuote.quote.lineTotals?.[line.id] === undefined
    ? line : { ...line, lineTotal: orderQuote.quote.lineTotals[line.id] }), [lines, orderQuote.quote.lineTotals]);
  const paymentEpoch = orderEpochRef.current;
  const paymentScope = JSON.stringify([paymentEpoch, paymentOrderIdentity(orderIdentity), lines, manualDiscounts, orderNote]);
  const paymentScopeRef = useRef({ epoch: paymentEpoch, scope: paymentScope });
  paymentScopeRef.current = { epoch: paymentEpoch, scope: paymentScope };
  const paymentContextCurrent = (): boolean => orderEpochRef.current === paymentEpoch && paymentScopeRef.current.scope === paymentScope;
  const notePaymentLeftBehind = (saleId: string) => {
    if (saleId) toast({ title: 'Check the previous order in History', description: `The payment answer belongs to sale ${saleId}. This station changed, so no local order was completed or printed.`, variant: 'destructive' });
  };

  const quantities = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of cart) map[line.menuItem.id] = (map[line.menuItem.id] ?? 0) + line.qty;
    return map;
  }, [cart]);

  // ── Cart manipulation ──────────────────────────────────────────────────────

  const makeLine = (
    item: MenuItem,
    selected: SelectedModifier[],
    qty: number,
    note?: string,
  ): FnbOrderLine => ({
    id: `mline-${lineCounter++}`,
    menuItem: item,
    qty,
    selectedModifiers: selected,
    lineTotal: fnbLineTotal(item, selected, qty),
    note,
  });

  const addOrMerge = (item: MenuItem, selected: SelectedModifier[], qty: number, note?: string) => {
    const sig = modifierSignature(selected);
    setCart((prev) => {
      const idx = prev.findIndex(
        (l) =>
          l.menuItem.id === item.id &&
          modifierSignature(l.selectedModifiers) === sig &&
          (l.note ?? '') === (note ?? ''),
      );
      if (idx >= 0) {
        const next = [...prev];
        const merged = next[idx];
        const newQty = merged.qty + qty;
        next[idx] = { ...merged, qty: newQty, lineTotal: fnbLineTotal(item, selected, newQty) };
        return next;
      }
      return [...prev, makeLine(item, selected, qty, note)];
    });
  };

  const proceedAdd = (item: MenuItem) => {
    if (hasModifiers(item)) {
      setSheetItem(item);
      setSheetMode('add');
      setSheetLineId(null);
      return;
    }
    addOrMerge(item, [], 1);
  };

  const handleAdd = (item: MenuItem) => {
    if (wristband?.stayId && effectiveTaxCategory(item, menuCategories) === 'bar') {
      toast({ title: BAND_FOOD_REFUSALS.CHILD_ITEM_RESTRICTED, variant: 'destructive' });
      return;
    }
    if (wristband?.mayOrderFood === false && !foodOverride) {
      setPendingItem(item);
      setShowFoodConsent(true);
      return;
    }
    proceedAdd(item);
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
      id: `mline-${lineCounter++}`,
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
        const twinIdx = prev.findIndex(
          (l) =>
            l.id !== editedId &&
            l.menuItem.id === item.id &&
            modifierSignature(l.selectedModifiers) === sig &&
            (l.note ?? '') === (note ?? ''),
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
            : l,
        );
      });
    } else {
      addOrMerge(item, selected, qty, note);
    }
    closeSheet();
  };

  const closeSheet = () => {
    setSheetItem(null);
    setSheetLineId(null);
  };

  const handleChangeQty = (lineId: string, qty: number) => {
    if (qty <= 0) {
      setManualDiscounts((prev) => prev.filter((md) => md.targetLineId !== lineId));
    }
    setCart((prev) => {
      if (qty <= 0) return prev.filter((l) => l.id !== lineId);
      return prev.map((l) =>
        l.id === lineId
          ? { ...l, qty, lineTotal: fnbLineTotal(l.menuItem, l.selectedModifiers, qty) }
          : l,
      );
    });
  };

  const handleClearCart = () => {
    setCart([]);
    setOrderNote('');
    setManualDiscounts([]);
  };

  // ── Stage transitions ──────────────────────────────────────────────────────

  const loadBand = (wb: Wristband | null) => {
    setWristband(wb);
    setUseCredit(true);
    setStage('order');
  };

  const resetOrder = () => {
    orderEpochRef.current += 1;
    foodRecovery.clear();
    saleWriter.reset();
    completedSaleRef.current = null;
    paymentSnapshotRef.current = null;
    setStage('scan');
    setWristband(null);
    setUseCredit(true);
    setCart([]);
    setOrderNote('');
    setManualDiscounts([]);
    setCompletedOrder(null);
    setOrderChange(null);
    setReceiptNumber(null);
    setPlatformPrintJobs(null);
    setNewBalance(null);
    setPickupOptions({});
    setPickupCode('');
    setPickupClaimId(null);
    setShowPickupModal(false);
    setShowCartSheet(false);
    setHandoffMode(null);
    setShowFoodConsent(false);
    setPendingItem(null);
    setFoodOverride(null);
    closeSheet();
  };

  // Pickup code confirmed → show customer review via HandToCustomer
  const handlePickupConfirm = (code: string, claimId: string | undefined, options: FoodPickupOptions) => {
    setPickupOptions(options);
    setPickupClaimId(claimId ?? null);
    setPickupCode(code);
    setShowPickupModal(false);
    // Show the order to the customer for review before charging
    setHandoffMode('review');
  };

  // Customer finished reviewing → proceed to payment step
  const handleReviewDone = () => {
    if (orderQuote.pending || orderQuote.error?.kind === 'refusal') {
      toast({ title: 'Recheck this order', description: orderQuote.error?.message ?? 'Wait for the order price before taking payment.', variant: 'destructive' });
      return;
    }
    setHandoffMode(null);
    setStage('payment');
  };

  const recordOrderOnPlatform = async (epoch: number): Promise<SaleWriteOutcome> => {
    if (staffLocked.current || orderEpochRef.current !== epoch || !paymentContextCurrent()) return { ok: false, saleId: '', message: 'This order is locked or changed before it could be saved.', retryable: false };
    // A rung-up order stays this sale even when the operator changes.
    const existing = recordedPayments.replay(saleWriter.committed, paymentScope);
    if (existing) return existing;
    const refused = (message: string): SaleWriteOutcome => ({ ok: false, saleId: saleWriter.committed?.id ?? '', message, retryable: false });
    if (!station) {
      promptSetupStation(navigate);
      return refused('Set up this station before taking payment.');
    }
    if (!orderIdentity) return refused('This device is not on a platform station.');
    const prepaidOnly = offLedgerOnly(lines);
    if (prepaidOnly) return refused(prepaidOnly);
    if (orderQuote.pending || orderQuote.error?.kind === 'refusal') return refused(orderQuote.error?.message ?? 'Wait for the order price.');
    if (orderEpochRef.current !== epoch || !paymentContextCurrent()) return refused('This order or station changed before it could be saved.');
    const cartPayload = buildItemCartPayload(displayLines, manualDiscounts, orderIdentity, total, {
      mode: orderQuote.quote.pricingMode, modeReason: orderQuote.quote.pricingModeReason,
    });
    const outcome = await recordedPayments.record(paymentScope, () => saleWriter.commit({ cart: cartPayload, note: orderNote.trim() || undefined, finalise: false }));
    if ((orderEpochRef.current !== epoch || !paymentContextCurrent()) && outcome.ok && outcome.written) {
      toast({ title: 'An order was saved for the previous guest', description: `Order ${outcome.sale.receiptNumber ?? outcome.saleId} is recorded; nothing was printed for it. Find it in the sale list.`, variant: 'destructive' });
    }
    return outcome;
  };

  const handleConfirmPayment = (written: ApiSale, settlements: readonly PaymentSettlement[]) => {
    if (!paymentContextCurrent() || written.stationId !== orderIdentity?.stationId) { notePaymentLeftBehind(written.id); return; }
    if (!operator || !station || written.status !== 'finalised' || completedSaleRef.current === written.id) return;
    completedSaleRef.current = written.id;
    const payment = fnbPaymentResult(settlements);
    // S2-14a — the balance the platform left on the wallet, when credit paid.
    const balanceAfter = walletBalanceAfter(settlements) ?? wristband?.creditBalanceTHB ?? null;
    // SCRUM-494 — the platform served the prepaid lines from the child's stay
    // when it closed the order; this till's copy of the band shows the same counts.
    const servedWristband = wristband ? withPrepaidServed(wristband, lines) : wristband;
    const paidWristband = servedWristband && balanceAfter !== null ? { ...servedWristband, creditBalanceTHB: balanceAfter } : servedWristband;

    const order: FnbOrder = {
      id: String(orderCounter++).padStart(4, '0'),
      operatorId: operator.id,
      operatorName: operator.name,
      wristband: paidWristband ?? undefined,
      lines: displayLines,
      manualDiscounts,
      total: written.totals.grossSatang / 100,
      ...pickupOptions,
      pickupCode,
      orderNote: orderNote.trim() || undefined,
      payment,
      createdAt: new Date().toISOString(),
      status: 'paid',
      refunds: [],
      foodConsentOverride: foodOverride ?? undefined,
    };
    recordFnbOrder(order);
    setCompletedOrder(order);
    setOrderChange(changeToGive(settlements));
    setReceiptNumber(written.receiptNumber ?? null);
    setNewBalance(balanceAfter);
    setHandoffMode(null);
    setStage('confirmation');
    // S2-11 — the platform printed the receipt and the prep tickets when it
    // closed the order; the toast says what it queued and where.
    void announceSalePrinting(written.id, () => dispatchPrintJobs(fnbPrintJobs(station, order))).then(jobs => {
      if (completedSaleRef.current === written.id) setPlatformPrintJobs(jobs);
    });
  };

  if (stage === 'payment') {
    paymentSnapshotRef.current = { epoch: paymentEpoch, scope: paymentScope, prepare: () => recordOrderOnPlatform(paymentEpoch), complete: handleConfirmPayment };
  }
  const creditBands = useCreditBands(paymentScope, wristband);
  const paymentStage = usePaymentStage({
    resumeSaleId: recordedPayments.resumeSaleId(saleWriter.committed, paymentScope),
    scope: paymentScope, isCurrentScope: (scope) => !staffLocked.current && scope === paymentScopeRef.current.scope && paymentScopeRef.current.epoch === orderEpochRef.current,
    active: stage === 'payment', paused: locked, totalSatang: Math.round(total * 100),
    prepareSale: () => paymentSnapshotRef.current?.prepare() ?? recordOrderOnPlatform(paymentEpoch), finaliseSale: saleWriter.finalise,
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
  const paymentContextLocked = stage === 'payment' && (paymentStage.locked || paymentStage.state.settlements.length > 0);
  useEffect(() => {
    setPaymentContextLocked('mobile-fnb', paymentContextLocked);
    return () => setPaymentContextLocked('mobile-fnb', false);
  }, [paymentContextLocked]);
  const backFromPayment = async () => {
    // A pending gateway QR: Back abandons it and stays at the method choice.
    if (paymentStage.canCancel) { void paymentStage.cancel(); return; }
    if (!paymentStage.canBack) return;
    const epoch = orderEpochRef.current;
    const scope = paymentScopeRef.current.scope;
    const cancelled = await saleWriter.cancel('Cancelled at the till');
    if (staffLocked.current || orderEpochRef.current !== epoch || paymentScopeRef.current.scope !== scope) return;
    if (!cancelled.ok) { toast({ title: 'Could not leave payment', description: cancelled.message, variant: 'destructive' }); return; }
    if (cancelled.voided) saleWriter.reset();
    orderEpochRef.current += 1;
    paymentSnapshotRef.current = null;
    setHandoffMode(null);
    setStage('order');
  };
  const qrAttemptId = paymentStage.display.online && paymentStage.display.status === 'pending'
    && (paymentStage.display.qrPayload || paymentStage.display.qrImageUrl) ? paymentStage.state.attempt?.id : null;
  useEffect(() => { if (qrAttemptId) setHandoffMode('qr'); }, [qrAttemptId]);

  // SCRUM-964 — as the counter's F&B says (`pages/OrderStation.tsx`): an order
  // on screen holds off a shell update, and one with something to lose is kept
  // for the next sign-in when a staff session ends mid-order, rung up or not.
  const orderOnScreen = cart.length > 0 || completedOrder !== null;
  useEffect(() => {
    setSaleOpen('mobile-fnb', orderOnScreen);
    return () => setSaleOpen('mobile-fnb', false);
  }, [orderOnScreen]);
  const orderAtStake = completedOrder === null && cart.length > 0;
  useEffect(() => {
    setSaleAtStake('mobile-fnb', orderAtStake);
    return () => setSaleAtStake('mobile-fnb', false);
  }, [orderAtStake]);
  const rungUpNow = rungUpSaleOf(saleWriter.state);
  useEffect(() => {
    setSaleRungUp('mobile-fnb', rungUpNow);
    return () => setSaleRungUp('mobile-fnb', null);
  }, [rungUpNow]);

  const balance = wristband?.creditBalanceTHB ?? 0;

  // Kept under the lock, it draws nothing: no member, order or payment shows through.
  useFoodCardCheckpoint(foodRecovery, stage, paymentStage.state, saleWriter.committed?.id);
  if (locked) return null;
  if (foodRecovery.active) return <RecoveredFoodOrder recovery={foodRecovery} mayReprint={can('pos:print:reprint')} onHistory={() => navigate('/history')} onNewOrder={resetOrder} />;

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="h-full flex flex-col bg-background text-foreground overflow-hidden">
      {/* ── Scan stage ── */}
      {stage === 'scan' && (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="min-h-full">
            <ScanWristband onLoadTab={loadBand} onGuest={() => loadBand(null)} />
            <GuestTabs park={apiBranchIdForSlug(branch.id)} />
          </div>
        </div>
      )}

      {/* ── Order stage ── */}
      {stage === 'order' && (
        <>
          <div className="flex-1 min-h-0 flex flex-col">
            {/* Staff-only safety banners — NEVER shown in customer-facing content */}
            {(wristband?.allergiesMedical || wristband?.foodRestrictions || wristband?.mayOrderFood === false) && (
              <div className="shrink-0 px-4 pt-3 space-y-2">
                <FoodSafetyBanner wristband={wristband} compact />
                {wristband?.mayOrderFood === false && (
                  <div className="rounded-xl border border-amber-500/50 bg-amber-500/15 px-4 py-3 text-amber-900 dark:text-amber-100">
                    <div className="flex items-start gap-2.5">
                      <Ban className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold uppercase tracking-wide text-amber-800 dark:text-amber-200">
                          Food not authorized
                        </div>
                        <div className="text-xs">
                          {foodOverride
                            ? `Overridden by ${foodOverride.byName} — orders allowed.`
                            : 'Parent did not authorize food orders for this child.'}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Prepaid item entitlements — staff only, never on customer display */}
            {wristband?.foodProvision?.mode === 'prepaid_items' &&
              wristband.foodProvision.items &&
              wristband.foodProvision.items.length > 0 && (
                <div className="shrink-0 px-4 pt-3">
                  <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-3">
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
                              ${
                                fullyUsed
                                  ? 'cursor-not-allowed border-violet-500/20 text-violet-600/70 dark:text-violet-400/60 bg-violet-500/5'
                                  : 'border-violet-500/50 text-violet-900 dark:text-violet-100 bg-violet-500/15 hover:bg-violet-500/25 active:scale-[0.97]'
                              }`}
                          >
                            <Gift className="w-3.5 h-3.5 shrink-0" />
                            <span>{ent.menuItemName}</span>
                            <span
                              className={`tabular-nums text-xs ${fullyUsed ? 'text-violet-600/70 dark:text-violet-400/60' : 'text-violet-700 dark:text-violet-300'}`}
                            >
                              {fullyUsed ? 'Served' : `${remaining} left`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            {/* Prepaid credit info — shown when band carries child-tagged F&B credit */}
            {wristband?.foodProvision?.mode === 'prepaid_credit' && (
              <div className="shrink-0 px-4 pt-3">
                <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-3">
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
              </div>
            )}

            {/* Order note bar */}
            <div className="shrink-0 px-4 pt-2 pb-1">
              <OrderNoteBar value={orderNote} onChange={setOrderNote} />
              {lines.length > 0 && (
                <PriceSourceNote quote={orderQuote.quote} pending={orderQuote.pending} />
              )}
            </div>

            {/* Menu — fills remaining space */}
            <div className="flex-1 min-h-0 px-4 pt-2 pb-1">
              <MenuGrid items={menuItems} quantities={quantities} onAdd={handleAdd} />
            </div>
          </div>

          {/* Sticky cart bar + sheet */}
          <MobileFnbCartSheet
            open={showCartSheet}
            onOpenChange={setShowCartSheet}
            wristband={wristband}
            lines={displayLines}
            manualDiscounts={manualDiscounts}
            manualAmounts={manualAmounts}
            onChangeQty={handleChangeQty}
            onEditLine={handleEditLine}
            onClear={handleClearCart}
            onAddManualDiscount={() => setShowDiscountModal(true)}
            onRemoveManualDiscount={(id) =>
              setManualDiscounts((prev) => prev.filter((md) => md.id !== id))
            }
            onSwitchTab={resetOrder}
            onCheckout={() => {
              if (orderQuote.pending || orderQuote.error?.kind === 'refusal') {
                toast({ title: 'Recheck this order', description: orderQuote.error?.message ?? 'Wait for the order price.', variant: 'destructive' });
                return;
              }
              setShowPickupModal(true);
            }}
          />
        </>
      )}

      {/* ── Payment stage ── */}
      {stage === 'payment' && (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="min-h-full">
          {qrAttemptId && <Button variant="outline" className="mx-6 mt-4" onClick={() => setHandoffMode('qr')}>{t('handToCustomer.scanQrTitle')}</Button>}
          <FnbPayment
            total={total}
            wristband={wristband}
            pickupCode={pickupCode}
            stage={paymentStage}
            onBack={backFromPayment}
            useCredit={useCredit}
              onUseCreditChange={setUseCredit}
              creditBands={creditBands}
            // SCRUM-960 — the order stays part-paid on the platform; the phone starts afresh.
            onSavePartPaid={resetOrder}
            payLaterAction={<GuestTabs park={apiBranchIdForSlug(branch.id)} order={{ saleId: saleWriter.committed?.id ?? paymentStage.state.saleId,
              band: wristband?.code, pickup: pickupCode, amount: Math.round(total * 100), onSent: resetOrder,
              disabled: !paymentStage.online || paymentStage.busy || !paymentStage.canBack || !!paymentStage.state.settlements.length }} />}
            saleWriting={saleWriter.state.kind === 'writing' || saleWriter.state.kind === 'finalising'}
          />
          </div>
        </div>
      )}

      {/* ── Confirmation stage ── */}
      {stage === 'confirmation' && completedOrder && (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <FnbConfirmation
            order={completedOrder}
            newBalance={newBalance}
            receiptNumber={receiptNumber}
            platformSaleId={completedSaleRef.current}
            mayReprint={can('pos:print:reprint')}
            platformPrintJobs={platformPrintJobs}
            onNewOrder={resetOrder}
            flowLayout
            change={orderChange}
          />
        </div>
      )}

      {/* ── Hand-to-customer overlay ── */}
      {handoffMode === 'review' && (
        <HandToCustomer
          title={t('handToCustomer.showOrderTitle')}
          subtitle={t('handToCustomer.showOrderSubtitle')}
          handBackLabel={t('handToCustomer.customerConfirmedHandBack')}
          onDone={handleReviewDone}
          onCancel={() => setHandoffMode(null)}
        >
          <MobileOrderReviewScreen pickupCode={pickupCode} lines={displayLines} creditBalance={balance} total={total} />
        </HandToCustomer>
      )}

      {handoffMode === 'qr' && (
        <HandToCustomer
          title={t('handToCustomer.scanQrTitle')}
          subtitle={t('handToCustomer.scanQrSubtitle')}
          handBackLabel={t('handToCustomer.handBackDefault')}
          onDone={() => setHandoffMode(null)}
          onCancel={() => setHandoffMode(null)}
        >
          <MobileOrderQrScreen pickupCode={pickupCode} payment={paymentStage.display} showCode={Boolean(qrAttemptId)} />
        </HandToCustomer>
      )}

      {/* ── Shared modals ── */}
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

      {operator && (
        <ManualDiscountModal
          open={showDiscountModal}
          onOpenChange={setShowDiscountModal}
          subtotal={orderQuote.totals.subtotal}
          lines={lines.map((l) => ({
            id: l.id,
            label: `${l.qty}× ${l.menuItem.name}`,
            amount: l.lineTotal,
          }))}
          reasons={getDiscountReasons()}
          operatorId={operator.id}
          operatorName={operator.name}
          onApply={(md) => setManualDiscounts((prev) => [...prev, md])}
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

// ── Order note bar (compact, inline) ──────────────────────────────────────────

function OrderNoteBar({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <div className="flex gap-2 items-center">
        <input
          autoFocus
          className={cn(
            'flex-1 h-9 rounded-xl border bg-card px-3 text-sm outline-none',
            'focus:ring-1 focus:ring-primary focus:border-primary',
            'placeholder:text-muted-foreground',
          )}
          placeholder="Order note for kitchen / bar…"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => e.key === 'Enter' && setEditing(false)}
          maxLength={200}
        />
        <Button
          size="sm"
          variant="ghost"
          className="h-9 px-3 text-xs"
          onClick={() => setEditing(false)}
        >
          Done
        </Button>
      </div>
    );
  }

  // Use a div + role for the row so we can nest the clear button without a
  // nested-button accessibility violation.
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setEditing(true)}
      className={cn(
        'w-full flex items-center gap-2 h-9 px-3 rounded-xl border text-sm transition-colors cursor-pointer select-none',
        value
          ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
          : 'border-dashed bg-card/50 text-muted-foreground hover:border-primary/50',
      )}
    >
      <StickyNote className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate flex-1">{value || 'Add order note…'}</span>
      {value && (
        <button
          type="button"
          className="ml-auto shrink-0 text-amber-400 hover:text-amber-200"
          onClick={(e) => {
            e.stopPropagation();
            onChange('');
          }}
          aria-label="Clear order note"
        >
          ×
        </button>
      )}
    </div>
  );
}
