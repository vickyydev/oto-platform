import { isNannyOnShift, useLiveNannyRoster } from '@/lib/nannyRoster';
import { IdentifyCoach } from '@/components/till/IdentifyCoach';
import { useRecordedPaymentScope } from '@/lib/recordedPaymentScope';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'wouter';
import {
  CustomerTier, CartLine, CheckIn, ContactChannel, Discount, ManualDiscount, Sale,
  SaleQuotedPricing, TicketType,
  Member, TierVerification, DropOffServiceType, SelectedAddOn, Booking,
} from '@/types';
import type { DiscountComponentOption } from '@/components/shared/ManualDiscountModal';
import { useStation } from '@/station/StationContext';
import { announceSalePrinting, dispatchPrintJobs, promptSetupStation, ticketPrintJobs } from '@/lib/printRouting';
import { useAddedSaleLink, type OrderAdditionTarget } from '@/lib/orderAddition';
import { takeCorrectedOrder } from '@/lib/correctedOrder';
import { takeBookingRedeemHandoff, takeDropOffHandoff } from '@/lib/dropoffHandoff';
import {
  computeLineTotal,
  computeLineBreakdown,
  isTierPriced,
  unpricedCartLines,
  unpricedLineReason,
  unpricedReason,
} from '@/lib/pricing';
import { makeDropOffLine, normalizeDropOffFees, resolveDropOffPricing } from '@/lib/dropoff';
import { resolveGroupRequirements, resolveSupervisionOutcome, sortedConfirmations } from '@/lib/supervision';
import { messagingPhoneProblem, takeConsentAction, staffConsentSlotChange, visitCareNote } from '@/lib/consentForm';
import { prefillGate, profileGuardianName } from '@/lib/returningFamily';
import { extraCreditOfSlot, asksOrderWithIncluded, includedCreditTHB, includedTicksDropped, includedTicksDroppedNotice, ordersWithIncluded } from '@/lib/dropOffFoodCredit';
import { consentMissing } from '@/lib/consentFinish';
import { buildSale } from '@/lib/sale';
import { branchTradingDate } from '@/lib/pricingMode';
import { withPlatformCredit } from '@/lib/saleCredit';
import { taxRowsOf, ticketTotals } from '@/lib/cartWire';
import { dropOrphanedDiscounts } from '@/lib/manualDiscount';
import { resolveAutoTier, tierLabel } from '@/lib/membership';
import { savedRateSummary } from '@/lib/tierApproval';
import { confirmTierAtTill } from '@/lib/thaiRateConfirmation';
import { saveDeferredVerification } from '@/lib/deferredTierVerification';
import {
  getDiscountReasons,
  recordSale, getTicketTypes, getDropOffPricing, getDefaultTier,
  getSupervisionPolicy,
  getPrintTemplate, ensureSaleGrantWallet, issueWalkInBands, getDiscountByCode, incrementPromoUsage,
} from '@/mockApi';
import { validatePromoCode, resolveFreeItem } from '@/lib/promoVoucher';
import { paymentMethodLabel } from '@/lib/payments';
import { getAddOns, subscribeCatalog } from '@/store/catalogStore';

import { useOperator } from '@/auth/OperatorContext';
import { seesCheckIn } from '@/lib/checkInAccess';
import { useBranch } from '@/branch/BranchContext';
import { apiBranchIdForSlug } from '@/api/catalogBridge';
import { ApiError, isMissingRoute } from '@/api/client';
import { apiCheckinToCheckIn, checkinApi, foodProvisionToWire, TILL_NOT_LINKED, waitingStaysOf } from '@/api/checkin';
import { membersApi } from '@/api/platform';
import { getSale } from '@/api/history';
import { closedOnBox, EXTRA_CREDIT_NEEDS_INTERNET, laneSale } from '@/api/boxSales';
import { followTickets, kidLabel, withExtraCredit } from '@/lib/extraCredit';
import { apiMemberToMember } from '@/api/mappers';
import { rebuildResumedSale } from '@/lib/resumeSale';
import { bahtLabel, holdButtonReasons, partPaidShown, useHeldSaleDesk, type ResumedHold } from '@/lib/heldSales';
import { HeldSaleDeskDialog, HeldSalesWindow, HoldSaleButtons, SaleHeldNotice, SaleHeldWindow } from '@/components/till/HeldSales';
import { HeldSalesButton } from '@/components/till/HeldSalesButton';
import { PairedDisplaysDialog } from '@/components/till/PairedDisplays';
import { lookupMember } from '@/api/members';
import { type PlatformBooking, type RedeemOutcome, type ScannedBooking } from '@/api/bookings';
import { announceBookingRedemption, redeemBookingOnPlatform, redeemedOutcome } from '@/lib/bookingRedemption';
import {
  buildCartPayload,
  claimVerifiedTier,
  promoChargeSatang,
  quotedPricing,
  refusedPromoCodes,
  toSatang,
  type ApiSale,
  type CartIdentity,
  type SaleCartPayload,
} from '@/api/sales';
import { useCartQuote, type CartQuoteState } from '@/lib/cartQuote';
import { useSaleWriter, type SaleWriteOutcome } from '@/lib/saleWriter';
import { CANCELLED_AT_THE_TILL } from '@/lib/tillVoucher';
import { TillRefusalNotice } from '@/components/till/RedeemVoucher';
import { usePaymentStage, type PaymentSettlement } from '@/lib/usePaymentStage';
import { changeToGive, type CashChange } from '@/lib/changeToGive';
import { ChangeToGiveNotice } from '@/components/till/ChangeToGiveNotice';
import { cartBodyIdentity } from '@/lib/paymentScope';
import { useTicketDisplay } from '@/lib/displaySession';
import { guestLanguageChoice, guestLanguageFor, withGuestLanguage, type GuestLanguageChoice } from '@/lib/guestLanguage';
import {
  phoneTillDisplayStage,
  phoneTillInlineDisplay,
  type PhoneHandoffMode,
  type PhoneTillStep,
} from '@/lib/phoneTillDisplay';
import { rungUpSaleOf, setPaymentContextLocked, setSaleAtStake, setSaleOpen, setSaleRungUp } from '@/pwa/openSale';
import { PriceSourceNote, SaleNotSavedNotice, SaleWriteFailure } from '@/components/till/SaleWriteStatus';
import { QuoteRefusalNote } from '@/components/fnb/QuoteRefusalNote';
import { QuoteFaultNote } from '@/components/fnb/QuoteFaultNote';
import { saleNumberLabel, useSaleIssue, type SaleNumber } from '@/components/till/StepConfirmation';
import { toast } from '@/hooks/use-toast';
import { useLanguage } from '@/i18n/LanguageContext';

import { StepCustomerType } from '@/components/till/StepCustomerType';
import { StepAddTicket } from '@/components/till/StepAddTicket';
import { DropOffLineConfig, type DropOffLineUpdate } from '@/components/till/DropOffLineConfig';
import { AddDropOffModal } from '@/components/till/AddDropOffModal';
import { StepPayment } from '@/components/till/StepPayment';
import { StepAwaitCustomer } from '@/components/till/StepAwaitCustomer';
import { SupervisionGate, slotAge, type SupervisedSlot } from '@/components/till/SupervisionGate';
import { PublicConsentCapture } from '@/components/till/PublicConsentCapture';
import { CameraCapture } from '@/components/shared/CameraCapture';
import { collectDisplayConsentPhoto } from '@/api/consentPhoto';
import { ConsentPromptSchema, consentActionAllowed, type ConsentAction, type ConsentFormStep, type ConsentPrompt } from '@oto/shared';
import { profileCareNote, profileMedicalNote } from '@/lib/displayCareNotes';
import { CustomerDisplay, type CustomerStage } from '@/components/till/CustomerDisplay';
import { OrderSummary } from '@/components/till/OrderSummary';
import { ManualDiscountModal } from '@/components/shared/ManualDiscountModal';
import { VerifyTierModal } from '@/components/shared/VerifyTierModal';
import { QrCode } from '@/components/till/QrCode';
import { RedeemBookingModal } from '@/components/till/RedeemBookingModal';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';

import { HandToCustomer } from './HandToCustomer';
import { MobileCartSheet } from './MobileCartSheet';

import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { AlertTriangle, ArrowLeft, CheckCircle2, Baby, Monitor, User, UtensilsCrossed, Printer, QrCode as QrCodeIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLane } from '@/lib/lane';
import { bahtText } from '@/lib/bahtText';

/** One empty cart, so a resumed sale does not hand a new array to every render. */
const NO_LINES: readonly CartLine[] = [];

/**
 * Why the order of a sale taken back from Held sales cannot be changed here,
 * as the counter's till says it (`pages/Till.tsx`, `RESUMED_ORDER_FROZEN`).
 */
const RESUMED_ORDER_FROZEN =
  'This sale was taken back from Held sales: its order cannot be changed. Take the payment, or hold it again.';

// ─── Mobile step types ────────────────────────────────────────────────────────

// The step names are shared with `lib/phoneTillDisplay.ts`, which says each
// one in the counter's numbering for a paired customer display (SCRUM-686).
type MobileStep = PhoneTillStep;

/** Which customer-facing content to show in the hand-to-customer overlay. */
type HandoffMode = PhoneHandoffMode;

// ─── Mobile confirmation screen ───────────────────────────────────────────────

function MobileConfirmation({
  sale,
  saleNumber,
  onNewSale,
  change = null,
}: {
  sale: Sale;
  /** The platform's answer about this sale's number — see `SaleNumber`. */
  saleNumber: SaleNumber;
  onNewSale: () => void;
  /** SCRUM-1232 — the change still to hand back (`changeToGive`), under the paid line. */
  change?: CashChange | null;
}) {
  const braceletRows = sale.lines.flatMap((line) => {
    const rows: { id: string; kind: 'child' | 'adult'; count: number; ticket: string; duration: string }[] = [];
    if (line.kids > 0)
      rows.push({ id: `${line.id}-c`, kind: 'child', count: line.kids, ticket: line.ticketType.name, duration: line.ticketType.durationLabel });
    if (line.adults > 0)
      rows.push({ id: `${line.id}-a`, kind: 'adult', count: line.adults, ticket: line.ticketType.name, duration: line.ticketType.durationLabel });
    return rows;
  });

  // The sale's own quoted figures where it has them (S2-09a) — the same rule as
  // the counter till's confirmation: one price, wherever a person reads one.
  const taxRows =
    sale.quoted?.taxRows ??
    taxRowsOf(ticketTotals(sale.lines, sale.discounts ?? [], sale.manualDiscounts).taxBreakdown);
  const receiptTpl = getPrintTemplate('receipt');
  const showCreditInfo = receiptTpl ? !!receiptTpl.fields.voucherInfo : true;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="shrink-0 p-5 text-center border-b">
        <div className="w-14 h-14 bg-emerald-500/20 rounded-full flex items-center justify-center text-emerald-500 mx-auto mb-3">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold tracking-tight">Payment Successful</h2>
        {/* The receipt number, never the internal id — SCRUM-203. */}
        <p className="text-muted-foreground mt-1 text-sm">
          {[saleNumberLabel(saleNumber), `฿${bahtText(sale.total)}`, paymentMethodLabel(sale.paymentMethod ?? '')]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <ChangeToGiveNotice change={change} className="mt-3" />
        {taxRows.length > 0 && (
          <p className="text-muted-foreground/70 mt-0.5 text-[11px]">
            {taxRows.map((r) => `${r.label} ฿${bahtText(r.amount)}`).join(' · ')}
          </p>
        )}
      </div>

      <ScrollArea className="flex-1">
        <div className="p-4 space-y-5">
          {/* Bracelets */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Printer className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-bold">Bracelets to Print</h3>
              <span className="ml-auto text-xs text-muted-foreground">
                {sale.bracelets.children + sale.bracelets.adults} total
              </span>
            </div>
            <div className="space-y-2">
              {braceletRows.map((row) => (
                <div key={row.id} className="flex items-center gap-3 bg-card border rounded-xl p-3">
                  <div
                    className={cn(
                      'w-9 h-9 rounded-full flex items-center justify-center shrink-0',
                      row.kind === 'child' ? 'bg-primary/15 text-primary' : 'bg-sky-500/15 text-sky-400',
                    )}
                  >
                    {row.kind === 'child' ? <Baby className="w-4.5 h-4.5" /> : <User className="w-4.5 h-4.5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-sm">
                      {row.count}× {row.kind === 'child' ? 'Child' : 'Adult'} bracelet
                      {row.count !== 1 ? 's' : ''}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">
                      {row.duration} · {row.ticket}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Credit grants */}
          {showCreditInfo && sale.creditGrants.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <UtensilsCrossed className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-bold">Credit grants</h3>
                <span className="ml-auto text-xs text-muted-foreground">
                  {sale.creditGrants.length} total
                </span>
              </div>
              <div className="space-y-2">
                {sale.creditGrants.map((v, i) => (
                  <div key={v.id} className="flex items-center gap-3 bg-card border rounded-xl p-3">
                    {/* SCRUM-883 — a credit row's QR is its wallet's, only once the platform granted it. */}
                    {v.type === 'fnb_credit'
                      ? v.qrCode && <QrCode seed={v.qrCode} className="w-10 h-10 shrink-0" />
                      : <QrCode seed={v.id} className="w-10 h-10 shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-muted-foreground truncate">{v.label}</div>
                      {v.type === 'fnb_credit' ? (
                        <div className="font-bold text-primary">฿{v.valueTHB === undefined ? '' : bahtText(v.valueTHB)} credit</div>
                      ) : (
                        <div className="font-bold">×{v.quantity}</div>
                      )}
                    </div>
                    <div className="text-[10px] text-muted-foreground shrink-0">#{i + 1}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </ScrollArea>

      <div className="shrink-0 p-4 border-t">
        <Button size="lg" className="w-full h-14 text-lg font-bold" onClick={onNewSale}>
          Start New Sale
        </Button>
      </div>
    </div>
  );
}

/**
 * What the platform calls a sale it holds: its receipt number once the tender
 * closed it, and plainly "no number yet" until then (SCRUM-203).
 */
function saleNumberOf(sale: ApiSale): SaleNumber {
  return sale.receiptNumber ? { kind: 'receipt', number: sale.receiptNumber } : { kind: 'recorded' };
}

// ─── Line discount components helper ─────────────────────────────────────────

function lineDiscountComponents(line: CartLine): DiscountComponentOption[] {
  return computeLineBreakdown(line).map((item) => ({
    target:
      item.kind === 'addon'
        ? { kind: 'addon' as const, addOnId: item.key }
        : { kind: item.kind as 'kids' | 'adults' | 'socks' },
    label: item.quantity > 1 ? `${item.label} × ${item.quantity}` : item.label,
    amount: item.subtotal,
  }));
}

// ─── Step titles ──────────────────────────────────────────────────────────────

const STEP_TITLE: Record<MobileStep, string> = {
  tier: 'Customer Type',
  tickets: 'Add to Sale',
  configure: 'Configure Ticket',
  'dropoff-config': 'Configure Drop-Off',
  supervision: 'Children Playing Alone',
  review: 'Review Order',
  payment: 'Payment',
  done: 'Sale Complete',
};

function getHandoffCfg(
  t: (key: string) => string,
): Record<NonNullable<HandoffMode>, { title: string; subtitle: string; handBackLabel: string }> {
  return {
    input: {
      title: t('handToCustomer.inputTitle'),
      subtitle: t('handToCustomer.inputSubtitle'),
      handBackLabel: t('handToCustomer.handBackDefault'),
    },
    consent: {
      title: t('handToCustomer.consentTitle'),
      subtitle: t('handToCustomer.consentSubtitle'),
      // SCRUM-915 — the form has its own Done, which registers the children;
      // this button only hands the phone back, so it does not say Done.
      handBackLabel: t('handToCustomer.returnPhone'),
    },
    qr: {
      title: t('handToCustomer.qrTitle'),
      subtitle: t('handToCustomer.qrSubtitle'),
      handBackLabel: t('handToCustomer.handBackDefault'),
    },
  };
}

// ─── MobileTill ───────────────────────────────────────────────────────────────

/**
 * Self-contained mobile Till page. Mirrors all state and business logic from
 * the iPad Till.tsx (same lib/ functions, same mockApi mutators, same types)
 * but renders a portrait single-column wizard instead of the split-screen layout.
 *
 * Customer-facing moments (contact input, consent capture, QR payment) become
 * "hand to customer" full-screen takeovers on the single device.
 */
export default function MobileTill() {
  const { operator, locked, can } = useOperator();
  /**
   * SCRUM-371 — the phone keeps its sale through a staff lock, as the counter's
   * stations do (`pages/Till.tsx`): the shell stays mounted under the lock
   * screen (`App.tsx`), this screen draws nothing while locked, and the work
   * that talks to the platform pauses until the password is entered again.
   */
  const staffLocked = useRef(locked);
  staffLocked.current = locked;
  const { station } = useStation();
  const { branch } = useBranch();
  const { t } = useLanguage();
  const [, navigate] = useLocation();

  // ── Mobile-specific step & overlay state ──────────────────────────────────
  const [mStep, setMStep] = useState<MobileStep>('tier');
  const [handoffMode, setHandoffMode] = useState<HandoffMode>(null);
  /** SCRUM-762 — the details hand-off opened with the number already given: it is shown, not asked. */
  const [handoffPhoneKept, setHandoffPhoneKept] = useState(false);
  const [showCartSheet, setShowCartSheet] = useState(false);
  const [cancelRefusal, setCancelRefusal] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const cancellingRef = useRef(false);

  // ── Sale state (same pattern as Till.tsx) ─────────────────────────────────
  const [tier, setTier] = useState<CustomerTier | null>(null);
  // SCRUM-858 — the member staff asked every rate for on this sale, as the
  // counter till keeps it (`pages/Till.tsx` showAllTiersFor).
  const [showAllTiersFor, setShowAllTiersFor] = useState<string | null>(null);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [manualDiscounts, setManualDiscounts] = useState<ManualDiscount[]>([]);
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerNickname, setCustomerNickname] = useState('');
  const [customerContactChannel, setCustomerContactChannel] = useState<ContactChannel>('whatsapp');

  // Same "save per member" behaviour as Till.tsx: persist the new preference
  // on the member's platform profile (fire and forget) if the person is
  // already an identified member.
  const handleCustomerContactChannelChange = (channel: ContactChannel) => {
    setCustomerContactChannel(channel);
    if (member) void membersApi.update(member.id, { preferredChannel: channel }).catch(() => {});
  };
  const [activeLineId, setActiveLineId] = useState<string | null>(null);
  const [member, setMember] = useState<Member | null>(null);
  /**
   * SCRUM-686 — the visitor answered the paired display's identify prompt
   * this sale (found, not found or skipped), so the display moves on to the
   * welcome screen while staff choose the tier. The phone itself has no
   * identify step; the prompt exists only on a separate display.
   */
  const [identifyAnswered, setIdentifyAnswered] = useState(false);
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [verifyTier, setVerifyTier] = useState<CustomerTier | null>(null);
  const [pendingVerification, setPendingVerification] = useState<TierVerification | null>(null);
  /**
   * SCRUM-307 — the document check this cart is priced under, when the visitor
   * has no member record yet. It is an action id, never a tier: the row it
   * names was written on the platform's side under a permission check.
   */
  const [tierClaimActionId, setTierClaimActionId] = useState<string | null>(null);
  /**
   * SCRUM-311 — why the discounted rate that was on this screen has gone.
   *
   * Held rather than read off the live quote: acting on the refusal is what
   * makes it disappear, so without somewhere to keep it the cart would revert
   * to the default total with nothing on screen to say why.
   */
  const [tierClaimRefusal, setTierClaimRefusal] = useState<string | null>(null);
  const [showManualDiscountModal, setShowManualDiscountModal] = useState(false);
  const [showAddDropOff, setShowAddDropOff] = useState(false);
  const [saleResult, setSaleResult] = useState<Sale | null>(null);
  /** SCRUM-1232 — the change to hand back from the completed sale's cash, for its confirmation. */
  const [saleChange, setSaleChange] = useState<CashChange | null>(null);
  /** What the platform calls the finished sale, for the confirmation (SCRUM-203). */
  const [saleNumber, setSaleNumber] = useState<SaleNumber>({ kind: 'unknown' });
  const [pendingPaymentMethod, setPendingPaymentMethod] = useState<string | null>(null);
  const [promoError, setPromoError] = useState<string>('');

  /**
   * Tell the shell this phone is mid-sale, so a new build is not swapped in
   * under the cart while it sits behind the lock screen (S2-06; read by
   * `src/pwa/ServiceWorkerUpdater.tsx`) — the same flag the counter's till
   * raises. Sign-out or leaving the tab clears it on unmount.
   */
  const saleOnScreen = lines.length > 0 || saleResult !== null || customerPhone !== ''
    || customerNickname !== '' || member !== null || mStep !== 'tier';
  useEffect(() => {
    setSaleOpen('mobile-till', saleOnScreen);
    return () => setSaleOpen('mobile-till', false);
  }, [saleOnScreen]);
  // SCRUM-878 — what a staff session's end keeps for the next sign-in here:
  // a sale with something to lose (a sale rung up has its tier), never a
  // finished sale or a typed number.
  const saleAtStake = saleResult === null && (lines.length > 0 || member !== null || tier !== null);
  useEffect(() => {
    setSaleAtStake('mobile-till', saleAtStake);
    return () => setSaleAtStake('mobile-till', false);
  }, [saleAtStake]);

  // ── Booking redemption flow ───────────────────────────────────────────────
  const [showRedeemModal, setShowRedeemModal] = useState(false);
  // SCRUM-730 — the booking the board handed over, for a family who paid online.
  const [handedBooking, setHandedBooking] = useState<ScannedBooking | null>(null);
  // One idempotency key per booking per open dialog: a retry after a dropped
  // answer replays the platform's stored redemption instead of being told the
  // booking was already redeemed by this very press.
  const redeemKeyRef = useRef<{ bookingId: string; key: string } | null>(null);
  const [pendingDropOffRegistration, setPendingDropOffRegistration] = useState<{
    registrationId: string;
    childNames: string[];
  } | null>(null);

  // ── Supervision state ─────────────────────────────────────────────────────
  const [superSlots, setSuperSlots] = useState<SupervisedSlot[]>([]);
  const [superParentName, setSuperParentName] = useState('');
  /** SCRUM-1018 — the parent's name on the form is the profile's, shown, not asked. */
  const [superGuardianFromProfile, setSuperGuardianFromProfile] = useState(false);
  /** SCRUM-1018 — a member this sale made (a rate saved before the details): a first visit, not a profile. */
  const phoneCreatedMemberIdRef = useRef<string | null>(null);
  const [familyStep, setFamilyStep] = useState<ConsentFormStep>('children');
  const [familyView, setFamilyView] = useState<ConsentPrompt['familyView']>(null);
  const [guardianLineId, setGuardianLineId] = useState('');
  const [formRevision, setFormRevision] = useState(0);
  const [formVisitor, setFormVisitor] = useState(() => crypto.randomUUID());
  const [windowSale, setWindowSale] = useState<string | null>(null);
  const [superConsentAck, setSuperConsentAck] = useState(false);
  const [superAcknowledgedConfirmationIds, setSuperAcknowledgedConfirmationIds] = useState<string[]>([]);
  const [supervisionResolved, setSupervisionResolved] = useState(false);
  /** SCRUM-915 — the family's Done on this phone could not be saved: their form says the team will check it. */
  const [familyDoneNotSaved, setFamilyDoneNotSaved] = useState(false);

  const dropOffPricing = useMemo(() => resolveDropOffPricing(getDropOffPricing()), []);
  // Subscribe to catalog mutations so live Admin edits to the supervision
  // policy flow into the mobile till instead of a stale mount-time snapshot.
  useSyncExternalStore(subscribeCatalog, () => null);
  const supervisionPolicy = getSupervisionPolicy();

  /**
   * The park's nanny roster, from the platform (`GET /checkin/config`), as the
   * counter till reads it: a nanny already assigned on a handed-over
   * registration is named from it. Re-read when the gate opens.
   */
  const { roster: nannyRoster, refreshNannyRoster } = useLiveNannyRoster(branch.id, !locked && !!operator && can('pos:checkin:read'));

  /**
   * The ids the gate writes under, minted once per gate (OD-12): the
   * registration, each supervised child's stay (also its drop-off line's id)
   * and each waiver. A Continue pressed again after a failure re-sends the
   * same ids, and the platform answers with what already exists.
   */
  const gateRegistrationIdRef = useRef<string | null>(null);
  const gateStayIdsRef = useRef(new Map<string, string>());
  const gateWaiverIdsRef = useRef(new Map<string, string>());
  const gateIdFor = (ids: Map<string, string>, slotId: string): string => {
    const known = ids.get(slotId);
    if (known) return known;
    const id = checkinApi.newId();
    ids.set(slotId, id);
    return id;
  };
  /** True while the gate's registration and waivers are being written. */
  const [gateSaving, setGateSaving] = useState(false);
  /** True while the paid children are being checked in on the platform. */
  const checkInBusyRef = useRef(false);

  /**
   * A drop-off line under its STAY's id: the platform's sale line carries the
   * cart line id, and the check-in finds each child's paid line by it
   * (`cart_line_id = checkin.id`).
   */
  const stayLine = (args: Parameters<typeof makeDropOffLine>[0]): CartLine => ({
    ...makeDropOffLine(args),
    id: args.ci.id,
  });

  // ── Handoff corrections (same as Till.tsx) ────────────────────────────────



  // Shared helper: load a drop-off registration into the till as drop-off lines.
  // Used by both the handoff useEffect and the booking redemption "Check in now" flow.
  //
  // S2-09b (SCRUM-204): the parent is looked up on the platform — the member
  // the counter's membership check finds — not in this browser's fixtures. A
  // number the platform does not know loads at the default rate with no
  // member, as before; a lookup that fails says so and loads the same way,
  // as the counter's membership check does. A Cancel pressed while the lookup
  // is out wins (`saleEpochRef`).
  const loadDropOffRegistration = async (registrationId: string) => {
    // The registration is the platform's: its waiting, unpaid children are
    // read back (`waitingStaysOf`), as the counter till reads them.
    const epoch = saleEpochRef.current;
    const platformBranchId = apiBranchIdForSlug(branch.id);
    let children: CheckIn[];
    try {
      if (!platformBranchId) throw new Error(TILL_NOT_LINKED);
      children = await waitingStaysOf(platformBranchId, registrationId, nannyRoster);
    } catch (err) {
      if (saleEpochRef.current !== epoch) return;
      toast({
        title: 'Could not load the registration',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
      return;
    }
    if (saleEpochRef.current !== epoch) return;
    if (children.length === 0) return;
    const phone = children[0]?.phone ?? '';
    let found: Member | null = null;
    if (phone) {
      try {
        found = await lookupMember(phone);
      } catch (err) {
        if (saleEpochRef.current !== epoch) return;
        toast({
          title: 'Membership lookup failed',
          description: err instanceof Error ? err.message : 'Unknown error',
          variant: 'destructive',
        });
      }
    }
    if (saleEpochRef.current !== epoch) return;
    const resolvedTier = found ? resolveAutoTier(found) : getDefaultTier().id;
    const defaultTicket = getTicketTypes()[0];
    setMember(found);
    if (phone) setCustomerPhone(phone);
    if (found?.nickname) setCustomerNickname(found.nickname);
    if (found?.preferredChannel) setCustomerContactChannel(found.preferredChannel);
    setTier(resolvedTier);
    const dropOffLines = normalizeDropOffFees(
      children.map((ci) =>
        stayLine({
          ci,
          ticket: defaultTicket,
          tier: resolvedTier,
          service: ci.serviceType,
          lengthChosen: false,
          nannyId: ci.assignedNannyId,
          nannyName: ci.assignedNannyName,
          pricing: dropOffPricing,
        }),
      ),
      dropOffPricing,
    );
    setLines(dropOffLines);
    setActiveLineId(dropOffLines[0].id);
    // Land on tier so staff confirm rate before configuring
    setMStep('tier');
  };

  useEffect(() => {
    const registrationId = takeDropOffHandoff();
    if (!registrationId) return;
    void loadDropOffRegistration(registrationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on mount: a drop-off handoff is taken when the till opens, and loadDropOffRegistration is a new function every render
  }, []);

  useEffect(() => {
    const bookingId = takeBookingRedeemHandoff();
    if (!bookingId) return;
    setHandedBooking({ bookingId });
    setShowRedeemModal(true);
  }, []);

  // ── Handlers (same logic as Till.tsx, mobile-specific step transitions) ───

  /**
   * Which sale this till is on — see the same ref in `Till.tsx` for what it
   * stops: a deferred tier save that resolves after Cancel would otherwise
   * put the previous visitor on the next visitor's sale.
   */
  const saleEpochRef = useRef(0);
  /**
   * SCRUM-763 — this sale's name on the paired display, as the counter's till
   * keeps it (`saleKeyRef` in `pages/Till.tsx`): new with every sale and every
   * load, so Back from tickets to tier inside one sale does not ask the guest
   * for their language again, and the next guest is always asked.
   */
  const [firstSaleKey] = useState(() => crypto.randomUUID());
  const saleKeyRef = useRef(firstSaleKey);
  /**
   * SCRUM-1077 — the language the guest chose in this sale on the paired
   * display, under this sale's name, saved with the sale for the gate's
   * messages (`lib/guestLanguage.ts`). The phone has no customer half of its own.
   */
  const [guestLanguage, setGuestLanguage] = useState<GuestLanguageChoice | null>(null);

  /**
   * S2-09a (SCRUM-203). The phone-held till writes to the same ledger, through
   * the same writer, with the same guarantees — one sale per press, a visible
   * failure, and the platform's own price on the screen. A second till that
   * quietly kept selling into memory would be the same defect with a smaller
   * screen.
   */
  const saleWriter = useSaleWriter();
  const [addTo, setAddTo] = useState<OrderAdditionTarget | null>(null);
  const addedSaleLink = useAddedSaleLink(saleWriter.state, toast, setAddTo);
  useEffect(() => {
    const correction = takeCorrectedOrder();
    if (!correction || correction.kind !== 'ticket') return;
    if (correction.branchId && correction.branchId !== branch.apiId) {
      toast({ title: 'Switch to the original park before correcting this sale', variant: 'destructive' });
      return;
    }
    addedSaleLink.arm(correction.addTo);
    setMember(correction.member ?? null);
    if (correction.notice) toast({ title: 'Complete the corrected order', description: correction.notice, duration: 20000 });
    setTier(correction.tier);
    setLines(
      correction.lines.map((l) => ({
        ...l,
        id: Math.random().toString(36).substring(7),
      })),
    );
    if (correction.customerPhone) setCustomerPhone(correction.customerPhone);
    if (correction.customerNickname) setCustomerNickname(correction.customerNickname);
    setMStep('tickets');
  }, [branch.apiId, addedSaleLink]);
  const recordedPayments = useRecordedPaymentScope();
  // SCRUM-964 — a sale rung up (a QR or card payment may be waiting) is offered Continue only, as the counter's is.
  const rungUpNow = rungUpSaleOf(saleWriter.state);
  useEffect(() => {
    setSaleRungUp('mobile-till', rungUpNow);
    return () => setSaleRungUp('mobile-till', null);
  }, [rungUpNow]);
  /**
   * SCRUM-774 — A SALE TAKEN BACK FROM HELD SALES, as the counter's till
   * resumes one (`pages/Till.tsx`): the platform's row is the sale, its lines
   * are rebuilt from the ledger (`rebuildResumedSale`), its own figures stand
   * (`resumed.cart`, never re-quoted), the money already taken on it is read
   * by the payment stage (`resumeSaleId`), and the writer takes it over
   * (`saleWriter.adopt`) so the tender closes it under its own id. Its order
   * cannot be changed: it is paid, or held again.
   */
  const [resumed, setResumed] = useState<{ saleId: string; cart: CartQuoteState; held: ResumedHold } | null>(null);
  const resumingRef = useRef(false);
  /** SCRUM-774 — which way this till is working: Held sales need the platform. */
  const lane = useLane();
  const completedPaymentRef = useRef<string | null>(null);
  const [completionRetry, setCompletionRetry] = useState<{
    sale: ApiSale;
    settlements: readonly PaymentSettlement[];
    epoch: number;
    scope: string;
  } | null>(null);
  const cartIdentity: CartIdentity | null = useMemo(() => {
    const branchId = apiBranchIdForSlug(branch.id);
    if (!branchId || !station?.stationId || !operator || !tier) return null;
    return {
      branchId,
      stationId: station.stationId,
      tier,
      // SCRUM-307 — names the document check, so the platform prices the cart
      // at the tier that check supports. A member on the cart decides instead.
      tierClaimActionId,
      memberId: member?.id ?? null,
      ...(addTo && { addToSaleId: addTo.sourceSaleId }),
      customerPhone: customerPhone || member?.phone || null,
      customerNickname: customerNickname || member?.nickname || null,
      accountId: operator.id,
      accountName: operator.name,
    };
  }, [
    branch.id,
    station?.stationId,
    operator,
    tier,
    tierClaimActionId,
    addTo,
    member,
    customerPhone,
    customerNickname,
  ]);

  const liveCart = useCartQuote({
    // A resumed sale is never re-quoted: the platform's own figures stand.
    lines: resumed ? NO_LINES : lines,
    discounts,
    manualDiscounts,
    identity: cartIdentity,
    enabled: !locked && saleResult === null,
  });
  const cart: CartQuoteState = resumed?.cart ?? liveCart;

  const saleOwesNothing = lines.length > 0 && cart.totals.total === 0 &&
    unpricedCartLines(lines).length === 0;

  const resetSale = () => {
    setCancelRefusal(null);
    saleEpochRef.current += 1;
    saleKeyRef.current = crypto.randomUUID();
    setGuestLanguage(null);
    saleWriter.reset();
    addedSaleLink.clear();
    setResumed(null);
    setCompletionRetry(null);
    setMStep('tier');
    setHandoffMode(null);
    setTier(null);
    setShowAllTiersFor(null);
    setLines([]);
    setDiscounts([]);
    setManualDiscounts([]);
    setCustomerPhone('');
    setCustomerNickname('');
    setCustomerContactChannel('whatsapp');
    setActiveLineId(null);
    setSaleResult(null);
    setSaleChange(null);
    setSaleNumber({ kind: 'unknown' });
    setPendingPaymentMethod(null);
    setMember(null);
    setIdentifyAnswered(false);
    setShowVerifyModal(false);
    setVerifyTier(null);
    setPendingVerification(null);
    // The next visitor is not the one whose document was checked (SCRUM-307).
    setTierClaimActionId(null);
    setTierClaimRefusal(null);
    setSuperSlots([]);
    setSuperParentName('');
    setSuperGuardianFromProfile(false);
    phoneCreatedMemberIdRef.current = null;
    setSuperConsentAck(false);
    setSupervisionResolved(false);
    gateRegistrationIdRef.current = null;
    gateStayIdsRef.current = new Map();
    gateWaiverIdsRef.current = new Map();
    setShowCartSheet(false);
  };

  // Staff confirmed a paid booking in the RedeemBookingModal. The platform does
  // the rest in one transaction (`POST /bookings/:id/redeem`, or the counter's
  // box with the link down): it claims the booking, records the regular-guest
  // sale from what the family paid (drop-off lines are excluded — they get
  // their own check-in flow), mints the wristbands and prints through the
  // station. The phone says what was printed and what was not, then offers to
  // check in any drop-off children via the existing registration flow. The
  // same helpers as the counter's handleRedeemConfirm (`pages/Till.tsx`), so the
  // sale, the bands and the paper are the platform's alone (SCRUM-494).
  const handleRedeemConfirm = async (
    booking: Booking,
    platform: PlatformBooking,
  ): Promise<RedeemOutcome> => {
    if (!operator) {
      return { ok: false, message: 'No operator is signed in at this till.' };
    }

    // The platform files every paid line, a supervised child's included; that
    // child's band is minted when the board checks the child in. A booking of
    // event passes alone has no ticket line and is still redeemed (S2-20 E5).
    if (booking.lines.length === 0 && (booking.eventPasses ?? []).length === 0) {
      return {
        ok: false,
        message: 'None of this booking’s tickets are in this branch’s catalogue, so nothing can be issued here.',
      };
    }

    const claimed = await redeemBookingOnPlatform(
      platform.id,
      station?.stationId ? { stationId: station.stationId } : {},
      redeemKeyRef,
    );
    if (!claimed.ok) return claimed;
    const redeemed = claimed.redeemed;

    announceBookingRedemption(booking.reference, redeemed);

    // If the booking has drop-off children, prompt staff to check them in now.
    if (booking.registrationId) {
      const dropOffNames = booking.lines.flatMap((l) => (l.dropOff ? [l.dropOff.childName] : []));
      setPendingDropOffRegistration({ registrationId: booking.registrationId, childNames: dropOffNames });
    }

    return redeemedOutcome(redeemed);
  };

  const restateLinesToTier = (t: CustomerTier) => {
    setLines((prev) =>
      normalizeDropOffFees(
        prev.map((l) => ({
          ...l,
          tier: t,
          // An extra food credit line's total is its amount (SCRUM-1048).
          lineTotal: l.dropOff || l.extraCredit ? l.lineTotal : computeLineTotal({ ...l, tier: t }),
        })),
        dropOffPricing,
      ),
    );
  };

  const handlePickTier = (t: CustomerTier) => {
    setTier(t);
    restateLinesToTier(t);
    setMStep('tickets');
  };

  const handleRequestVerify = (t: CustomerTier) => {
    setVerifyTier(t);
    setShowVerifyModal(true);
  };

  // Proof confirmed: apply the tier and go back to ticketing. Same handler as
  // the counter till's (`pages/Till.tsx`), including the claim below — a phone
  // held by the same member of staff sells to the same visitors.
  const handleVerified = async ({
    member: verified,
    verification,
  }: {
    member: Member | null;
    verification: TierVerification;
  }) => {
    /**
     * SCRUM-307 — nobody to hold the verification yet, so the platform records
     * the CLAIM before anything is priced: the tier this document supports,
     * stamped with the verifier and the branch from the session. Awaited, not
     * fired off — a cart quoted before it lands is quoted at the tourist rate,
     * and the commit then refuses the difference as SALE_LINE_PRICE_MISMATCH.
     *
     * A refusal stops here with the reason on screen, because a discounted
     * rate the platform has not recorded is one it will not let anybody
     * charge. A deployment with no such route is the exception: there the till
     * prices the cart itself and already says so on the confirmation screen.
     */
    const apiBranchId = apiBranchIdForSlug(branch.id);
    // The sale this check belongs to (SCRUM-313). The modal closes before the
    // claim lands and Cancel is live for the round trip; a handler resuming
    // onto a fresh sale would set the tier and the claim id on a family that
    // showed no document. Same guard as handleCustomerDone.
    const epoch = saleEpochRef.current;
    if (!verified && apiBranchId) {
      try {
        const claimed = await claimVerifiedTier({
          branchId: apiBranchId,
          tier: verification.tier,
          proofType: verification.proofType,
          ...(verification.expiresAt ? { expiresAt: verification.expiresAt } : {}),
          ...(verification.note ? { note: verification.note } : {}),
        });
        if (saleEpochRef.current !== epoch) return;
        setTierClaimActionId(claimed);
        // A fresh check answers the last one's refusal (SCRUM-311).
        setTierClaimRefusal(null);
      } catch (err) {
        if (saleEpochRef.current !== epoch) return;
        if (!isMissingRoute(err)) {
          toast({
            title: 'Discounted rate not recorded',
            description: err instanceof Error ? err.message : 'Unknown error',
            variant: 'destructive',
          });
          return;
        }
      }
    }
    if (saleEpochRef.current !== epoch) return;
    setTier(verification.tier);
    restateLinesToTier(verification.tier);
    if (verified) {
      setMember(verified);
      if (verified.phone) setCustomerPhone(verified.phone);
      if (verified.nickname) setCustomerNickname(verified.nickname);
    } else {
      setPendingVerification(verification);
    }
    setMStep('tickets');
  };

  /**
   * SCRUM-772 — CONFIRM THAI RATE, with no document. The counter till's
   * handler (`pages/Till.tsx`): the phone sells to the same visitors.
   *
   * One press records the sale's claim — who, the branch, the till and the
   * time from the session — and saves the rate to the member as a document
   * check did: a member now, a walk-in once they give their details
   * (SCRUM-227), which joins the sale already rung up (SCRUM-779). A refusal
   * throws back to the modal, which stays open with the reason.
   */
  const handleConfirmedAtTill = async () => {
    const apiBranchId = apiBranchIdForSlug(branch.id);
    const confirmedTier = verifyTier;
    if (!apiBranchId || !confirmedTier || !operator) {
      throw new Error('This till has no platform branch, so the Thai rate cannot be recorded here.');
    }
    const epoch = saleEpochRef.current;
    const confirmed = await confirmTierAtTill({
      branchId: apiBranchId,
      tier: confirmedTier,
      member,
      confirmedBy: { id: operator.id, name: operator.name },
    });
    if (saleEpochRef.current !== epoch) return;
    setTierClaimActionId(confirmed.claimActionId);
    // A fresh confirmation answers the last check's refusal (SCRUM-311).
    setTierClaimRefusal(null);
    setTier(confirmedTier);
    restateLinesToTier(confirmedTier);
    if (confirmed.member) setMember(confirmed.member);
    if (confirmed.pending) setPendingVerification(confirmed.pending);
    toast({
      title: `${tierLabel(confirmedTier)} rate confirmed`,
      description: `${
        confirmed.member
          ? `Saved to ${confirmed.member.nickname}`
          : confirmed.pending
            ? 'Saved to their profile once they enter their details'
            : 'This sale'
      } · recorded by ${operator.name}`,
    });
    if (confirmed.profileError) {
      toast({
        title: `Couldn't save the ${tierLabel(confirmedTier)} rate to the profile`,
        description: `${confirmed.profileError} The rate stands on this sale.`,
        variant: 'destructive',
      });
    }
    setMStep('tickets');
  };

  /**
   * THE DOCUMENT CHECK BEHIND THIS CART HAS ALREADY PAID FOR A SALE — SCRUM-311.
   *
   * The counter till's handler, for the same reason (`pages/Till.tsx`): a
   * claim prices one sale, and a second cart naming it is quoted at the
   * default tier with a refusal beside it. The phone showed none of that — the
   * corner still said EXPAT, the panel still showed the expat prices it had
   * worked out itself, and the first sign was a 409 at Pay. So the till stops
   * naming a claim that prices nothing, puts the tier back where the platform
   * has it, restates the lines at that rate, and leaves the reason on the
   * panel for the person holding the phone.
   *
   * The same caveat as the counter's, written out there in full: the
   * platform's line-price reconciliation refuses the quote before it answers
   * the refusal, so this fires only for a cart sent without the optional
   * `lineTotalSatang`. The reason is given to the REVIEW step's panel and to
   * `MobileCartSheet`, which hands it to the panel it renders (SCRUM-329).
   */
  useEffect(() => {
    const refusal = cart.quote.tierClaimRefusal;
    // Forgetting the claim is the first thing this does, so the same guard
    // that asks "was a claim named?" is what stops it running twice.
    // SCRUM-865 — shown for every tier source, as on the counter till; the
    // lines are restated only when the platform fell back to the default rate.
    if (!refusal || !tierClaimActionId) return;
    const fallback = getDefaultTier().id;
    setTierClaimActionId(null);
    setTierClaimRefusal(refusal.message);
    if (cart.quote.tierSource === 'default' && tier && tier !== fallback) {
      setTier(fallback);
      restateLinesToTier(fallback);
    }
    // `restateLinesToTier` is redefined every render and closes over the cart
    // it restates; listing it would re-run this on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.quote.tierClaimRefusal, cart.quote.tierSource, tierClaimActionId, tier]);

  const handleRemoveLine = (id: string) => {
    setSupervisionResolved(false);
    setLines((prev) => {
      const next = normalizeDropOffFees(prev.filter((l) => l.id !== id), dropOffPricing);
      setManualDiscounts((mds) => dropOrphanedDiscounts(mds, next));
      return next;
    });
    setActiveLineId((prev) => (prev === id ? null : prev));
  };

  /**
   * SCRUM-1048 — extra food credit for one child on any child ticket, as the
   * counter offers it: its own line on the order, after that ticket
   * (`lib/extraCredit`). The same child again sets the amount.
   */
  const handleAddExtraCredit = (ticketLineId: string, kidOrdinal: number, amountTHB: number) => {
    setLines((prev) =>
      withExtraCredit(prev, ticketLineId, kidOrdinal, amountTHB, () => Math.random().toString(36).substring(7)),
    );
  };

  // SCRUM-1048 — an extra food credit line follows its ticket: gone with it,
  // gone when its child is, restated with its rate. Whatever changed the cart.
  useEffect(() => {
    const followed = followTickets(lines);
    if (followed === lines) return;
    setLines(followed);
    setManualDiscounts((mds) => dropOrphanedDiscounts(mds, followed));
  }, [lines]);

  const handleApplyManualDiscount = (md: ManualDiscount) => {
    setManualDiscounts((prev) => [...prev, md]);
  };

  const handleRemoveManualDiscount = (id: string) => {
    setManualDiscounts((prev) => prev.filter((md) => md.id !== id));
  };

  const handleApplyPromoCode = (code: string) => {
    const promo = getDiscountByCode(code);
    if (!promo) {
      setPromoError(`Code "${code.toUpperCase()}" was not found.`);
      return;
    }
    // The park's business date (its own clock and day start, SCRUM-1010),
    // as food and shop read it: never the UTC date, which in Bangkok turns
    // at 07:00. The platform re-checks the code at payment either way.
    const today = branchTradingDate();
    const custKey = customerPhone || member?.phone || undefined;
    const result = validatePromoCode(promo, lines, today, custKey, discounts);
    if (!result.ok) {
      setPromoError(result.reason);
      return;
    }
    setPromoError('');
    if (promo.type === 'free_item') {
      const item = resolveFreeItem(promo);
      if (!item) { setPromoError(`Code "${code.toUpperCase()}" item is no longer available.`); return; }
      const resolvedPromo = { ...promo, value: item.priceTHB };
      const stubTicketType = lines.find(l => !l.promoItem)!.ticketType;
      // Tie the synthetic line to its code so removing one of several stacked
      // promos drops exactly that promo's free-item line.
      const promoLine: CartLine = {
        id: `promo-${promo.code}`,
        ticketType: stubTicketType,
        tier: tier!,
        kids: 0, adults: 0, socks: 0, addOns: [],
        lineTotal: item.priceTHB,
        promoItem: { itemId: promo.freeItemId!, itemKind: promo.freeItemKind ?? 'menu', name: item.name, priceTHB: item.priceTHB },
      };
      setLines(prev => [...prev, promoLine]);
      setDiscounts(prev => [...prev, resolvedPromo]);
    } else {
      setDiscounts(prev => [...prev, promo]);
    }
  };

  /** Remove one applied promo code (and its free-item line, if any). */
  const handleRemoveDiscount = (code: string) => {
    setDiscounts(prev => prev.filter(d => d.code !== code));
    setLines(prev => prev.filter(l => l.id !== `promo-${code}`));
    setPromoError('');
  };

  /**
   * SCRUM-401 — A CODE THE PLATFORM REFUSED COMES OFF THE ORDER.
   *
   * The platform prices every code from the park's own definition, so a code
   * this till's copy still honours can come back refused on the quote. The
   * panel draws code badges from the platform's figures, which leaves a refused
   * code with no badge and no remove button. Kept, it would still count in this
   * till's own stacking check (`validatePromoCode`), refusing the next code
   * against one nobody can see, and typed again it would be "already applied".
   * So it is taken off as its remove button would take it — a free item's line
   * with it — and the platform's reason goes on the promo box's refusal line,
   * after the removal has cleared it (`refusedPromoCodes`).
   *
   * Keyed on the quote alone: the platform's answer replaces it only when it is
   * about the cart on screen, discounts included, and the removal changes the
   * cart, so each answer is acted on once.
   */
  useEffect(() => {
    const refused = refusedPromoCodes(cart.quote, discounts);
    if (refused.length === 0) return;
    for (const { code } of refused) handleRemoveDiscount(code);
    setPromoError(refused.map((rejected) => rejected.reason).join(' '));
    // `discounts` is read as it stands with this quote, which was answered for
    // it; `handleRemoveDiscount` is redefined every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.quote]);

  const handleSelectTicket = (ticket: TicketType) => {
    if (!tier) return;
    // The card for an unpriced tier does not answer a press (SCRUM-228); this
    // refuses the same choice arriving any other way, so a ฿0 line cannot be
    // built at all rather than being caught on the way to the money.
    if (!isTierPriced(ticket, tier)) {
      toast({
        title: 'This tier has no price',
        description: unpricedReason(ticket.name, tier),
        variant: 'destructive',
      });
      return;
    }
    const id = Math.random().toString(36).substring(7);
    const base = { ticketType: ticket, tier, kids: 1, adults: 1, socks: 0, addOns: [] };
    const line: CartLine = { id, ...base, lineTotal: computeLineTotal(base) };
    setLines((prev) => [...prev, line]);
    setActiveLineId(id);
    setSupervisionResolved(false);
    setMStep('configure');
  };

  const handleAttachDropOff = (
    children: CheckIn[],
    serviceOverride?: DropOffServiceType,
  ) => {
    const activeTier = tier ?? getDefaultTier().id;
    if (!tier) setTier(activeTier);
    const defaultTicket = getTicketTypes()[0];
    setLines((prev) => {
      const present = new Set(prev.filter((l) => l.dropOff).map((l) => l.dropOff!.checkInId));
      const template = prev.find((l) => l.dropOff?.lengthChosen);
      const additions = children
        .filter((ci) => !present.has(ci.id))
        .map((ci) =>
          stayLine({
            ci,
            ticket: template ? template.ticketType : defaultTicket,
            tier: activeTier,
            service: serviceOverride ?? template?.dropOff?.service ?? ci.serviceType,
            lengthChosen: !!template,
            nannyId: ci.assignedNannyId,
            // SCRUM-873 — the picker's rows carry a nanny assigned on the
            // board by id only; her name is the roster's, held by now.
            nannyName: ci.assignedNannyName ?? nannyRoster.find((n) => n.id === ci.assignedNannyId)?.name,
            pricing: dropOffPricing,
          }),
        );
      if (additions.length > 0) setActiveLineId(additions[0].id);
      return normalizeDropOffFees([...prev, ...additions], dropOffPricing);
    });
    setShowAddDropOff(false);
    setMStep('dropoff-config');
  };

  const cartNannyLoadsFor = (lineId: string): Record<string, number> => {
    const loads: Record<string, number> = {};
    for (const l of lines) {
      if (l.id === lineId) continue;
      const nid = l.dropOff?.service === 'nanny' ? l.dropOff.nannyId : undefined;
      if (nid) loads[nid] = (loads[nid] ?? 0) + 1;
    }
    return loads;
  };

  const handleAssignNannyToAll = (nannyId: string, nannyName: string) => {
    setLines((prev) =>
      normalizeDropOffFees(
        prev.map((l) =>
          l.dropOff?.service === 'nanny'
            ? { ...l, dropOff: { ...l.dropOff, nannyId, nannyName } }
            : l,
        ),
        dropOffPricing,
      ),
    );
  };

  const handleUpdateDropOffLine = (id: string, update: DropOffLineUpdate) => {
    setLines((prev) =>
      normalizeDropOffFees(
        prev.map((l) => {
          if (l.id !== id || !l.dropOff) return l;
          const ticketType = update.ticketType ?? l.ticketType;
          const lengthChosen = update.ticketType ? true : l.dropOff.lengthChosen;
          const service = update.service ?? l.dropOff.service;
          const nannyId =
            service === 'nanny' ? update.nannyId ?? l.dropOff.nannyId : undefined;
          const nannyName =
            service === 'nanny' ? update.nannyName ?? l.dropOff.nannyName : undefined;
          return {
            ...l,
            ticketType,
            dropOff: {
              ...l.dropOff,
              arrival: update.arrival ?? l.dropOff.arrival,
              service,
              hours: ticketType.hours,
              nannyHours: service === 'nanny' ? update.nannyHours ?? l.dropOff.nannyHours : undefined,
              lengthChosen,
              nannyId,
              nannyName,
            },
          };
        }),
        dropOffPricing,
      ),
    );
  };

  const handleUpdateDropOffExtras = (
    id: string,
    updates: { socks?: number; addOns?: SelectedAddOn[] },
  ) => {
    setLines((prev) =>
      normalizeDropOffFees(
        prev.map((l) => (l.id === id && l.dropOff ? { ...l, ...updates } : l)),
        dropOffPricing,
      ),
    );
  };

  const handleConfigureLine = (id: string) => {
    const line = lines.find((l) => l.id === id);
    setActiveLineId(id);
    setMStep(line?.dropOff ? 'dropoff-config' : 'configure');
  };

  const siblingNannyFor = (lineId: string): { id: string; name: string } | undefined => {
    for (const l of lines) {
      if (l.id === lineId) continue;
      if (l.dropOff?.service === 'nanny' && l.dropOff.nannyId) {
        return { id: l.dropOff.nannyId, name: l.dropOff.nannyName ?? '' };
      }
    }
    return undefined;
  };

  const handleDropOffLineDone = () => {
    const nextUnconfigured = lines.find(
      (l) =>
        l.id !== activeLineId &&
        l.dropOff &&
        (!l.dropOff.lengthChosen || (l.dropOff.service === 'nanny' && !isNannyOnShift(nannyRoster, l.dropOff.nannyId))),
    );
    if (nextUnconfigured) {
      setActiveLineId(nextUnconfigured.id);
      return;
    }
    handleBackToGrid();
  };

  const handleUpdateLine = (
    id: string,
    updates: Partial<Pick<CartLine, 'kids' | 'adults' | 'socks' | 'addOns'>>,
  ) => {
    setSupervisionResolved(false);
    setLines((prev) => {
      const next = prev.flatMap((l) => {
        if (l.id !== id) return [l];
        const merged = { ...l, ...updates };
        if (merged.kids + merged.adults === 0) return [];
        return [{ ...merged, lineTotal: computeLineTotal(merged) }];
      });
      setManualDiscounts((mds) => dropOrphanedDiscounts(mds, next));
      return next;
    });
    setActiveLineId((prev) => {
      if (prev !== id) return prev;
      const target = lines.find((l) => l.id === id);
      if (!target) return prev;
      const kids = updates.kids ?? target.kids;
      const adults = updates.adults ?? target.adults;
      return kids + adults === 0 ? null : prev;
    });
  };

  const dropEmptyActiveLine = () => {
    setLines((prev) => {
      const next = prev.filter((l) => l.id !== activeLineId || l.kids + l.adults > 0);
      setManualDiscounts((mds) => dropOrphanedDiscounts(mds, next));
      return next;
    });
  };

  const handleBackToGrid = () => {
    dropEmptyActiveLine();
    setActiveLineId(null);
    setMStep('tickets');
  };

  const evaluateUnaccompanied = () => !addTo?.originalHasAdult &&
    lines.filter((l) => !l.dropOff).reduce((a, l) => a + l.adults, 0) === 0 &&
    lines.filter((l) => !l.dropOff).reduce((a, l) => a + l.kids, 0) > 0;

  const openSupervisionGate = () => {
    const slots: SupervisedSlot[] = [];
    for (const l of lines) {
      if (l.dropOff) continue;
      for (let i = 0; i < l.kids; i++) {
        slots.push({
          id: `slot-${Math.random().toString(36).substring(2, 9)}`,
          sourceLineId: l.id,
          ticketType: l.ticketType,
          name: '',
          age: '',
          waived: false,
          allergiesMedical: '',
          foodRestrictions: '',
          // Default: food not authorized until the parent explicitly chooses a
          // prepaid mode. mayOrderFood is derived from foodProvision.mode at registration.
          mayOrderFood: false,
          foodProvision: { mode: 'none', paidTHB: 0 },
          childPhotoUrl: undefined,
          // Unaccompanied kids always run the full safety flow; a no-fee child
          // is auto-enrolled at ฿0 (no opt-in button). See Till.openSupervisionGate.
          optIn: true,
        });
      }
    }
    setFormVisitor(crypto.randomUUID());
    setFamilyStep('children');
    setFamilyView(null);
    setGuardianLineId('');
    setSuperSlots(prefillGate(slots, member?.savedChildren ?? [], null).slots);
    // SCRUM-1018 — the parent's name comes from the family's profile when the
    // lookup found them, as on the counter (`profileGuardianName`); a first
    // visit is asked it on the form, as before.
    const profileName = profileGuardianName(member, phoneCreatedMemberIdRef.current);
    setSuperParentName(profileName ?? '');
    setSuperGuardianFromProfile(profileName !== null);
    gateRegistrationIdRef.current = null;
    gateStayIdsRef.current = new Map();
    gateWaiverIdsRef.current = new Map();
    refreshNannyRoster();
    setSuperConsentAck(false);
    setSuperAcknowledgedConfirmationIds([]);
    setFamilyDoneNotSaved(false);
    setMStep('supervision');
    setHandoffMode('consent');
  };

  const handleUpdateSlot = (id: string, patch: Partial<SupervisedSlot>) =>
    setSuperSlots((prev) => {
      const next = prev.map((s) => (s.id === id ? { ...s, ...patch } : s));
      const resolved = resolveGroupRequirements(
        next
          .filter((s) => slotAge(s) !== null)
          .map((s) => ({ id: s.id, age: slotAge(s)! })),
        supervisionPolicy,
      );
      const eligibleById = new Map(resolved.map((r) => [r.id, r.waiverEligible]));
      return next.map((s) =>
        s.waived && !eligibleById.get(s.id) ? { ...s, waived: false } : s,
      );
    });

  const handleToggleWaiver = (id: string) =>
    setSuperSlots((prev) => prev.map((s) => (s.id === id ? { ...s, waived: !s.waived } : s)));

  /**
   * SCRUM-915 — THE FAMILY'S FORM ON THE PHONE ITSELF. The phone till has no
   * customer screen: the drop-off and nanny form the counter shows on its
   * customer half opens here, on the phone handed to the parent (the
   * hand-to-customer overlay), with the phone's camera for the photo, the
   * "Still needed" line and Done (SCRUM-1018: the number is shown, with no
   * tick). What the form
   * still needs is the counter's own reading (`consentMissing`): each child
   * named and aged, the name and consent, the confirmations, the number
   * confirmed for its channel, a photo of each child in care.
   */
  // SCRUM-1018 — the number is shown, not confirmed (the owner's answer of 19
  // November replaced the tick of SCRUM-857 / SCRUM-915): it must still be
  // one that can take the child's messages.
  const mobileContactProblem = messagingPhoneProblem(customerPhone);
  const mobileCareRows = () => {
    const known = superSlots.filter((s) => slotAge(s) !== null);
    const byId = new Map(resolveGroupRequirements(known.map((s) => ({ id: s.id, age: slotAge(s)! })), supervisionPolicy)
      .map((r) => [r.id, r]));
    return superSlots.map((s) => ({ slot: s, outcome: resolveSupervisionOutcome(byId.get(s.id)?.requirement ?? 'none', s.waived, s.optIn, s.requestedNanny) }));
  };
  const mobileFamilyMissing = () => {
    const rows = mobileCareRows().map(({ slot, outcome }) => ({ slot, needsConsent: outcome.needsConsent }));
    return consentMissing({
      children: superSlots.map((s) => ({ name: s.name, ageYears: slotAge(s) })),
      consentRequired: rows.some((r) => r.needsConsent),
      guardianName: superParentName,
      consentAcknowledged: superConsentAck,
      confirmations: sortedConfirmations(supervisionPolicy).map((c) => ({ required: c.required,
        acknowledged: superAcknowledgedConfirmationIds.includes(c.id) })),
      contact: { confirmed: true, problem: mobileContactProblem },
      photosTaken: rows.every((r) => !r.needsConsent || !!r.slot.childPhotoUrl),
    });
  };
  // SCRUM-1018 — the number and the channel on the form write the sale's
  // contact, as before; no tick is withdrawn (none is asked). Once a number
  // was given the form shows it and the family cannot change it
  // (`parentPhoneFixed`); only a form with no number yet takes one.
  const changeFormPhone = (next: string) => setCustomerPhone(next);
  const changeFormChannel = (next: ContactChannel) => handleCustomerContactChannelChange(next);
  /** SCRUM-1021 — the ticket's own food credit, shown on the form as included, as on the counter. */
  const formIncludedCreditTHB = (slot: SupervisedSlot): number =>
    Math.round(includedCreditTHB(slot.ticketType, tier ?? getDefaultTier().id,
      lines.some((line) => line.id === slot.sourceLineId && !!line.voucherGift)));

  /**
   * Mobile-specific supervision continue: opens the family's form on the
   * phone while it still needs anything (SCRUM-915: before, the gate's
   * Continue stayed grey until the form was done, and it was the only way to
   * open the form). With everything given, it resolves the gate as before.
   */
  const handleMobileSupervisionContinue = () => {
    if (mobileFamilyMissing().length > 0) {
      setHandoffMode('consent');
      return;
    }

    // All consent captured — resolve supervision (same logic as Till.tsx).
    // The registration is written on the platform, so the press is parked
    // until it answers.
    if (gateSaving) return;
    setGateSaving(true);
    void resolveMobileSupervisionGate().finally(() => setGateSaving(false));
  };

  /**
   * SCRUM-915 — the family's Done on the form on this phone: once nothing is
   * missing it writes the registration and moves the sale on through the same
   * gate staff's Continue runs (as the counter's customer half does), and the
   * phone comes back to staff on the step that follows. A Done that could not
   * be saved leaves the form open, saying the team will check it.
   */
  const handleFamilyDone = () => {
    if (gateSaving || mobileFamilyMissing().length > 0) return;
    setGateSaving(true);
    setFamilyDoneNotSaved(false);
    void resolveMobileSupervisionGate().then((saved) => {
      if (saved) setHandoffMode(null);
      else setFamilyDoneNotSaved(true);
    }).finally(() => setGateSaving(false));
  };

  const resolveMobileSupervisionGate = async (): Promise<boolean> => {
    if (!tier || !operator) return false;
    const epoch = saleEpochRef.current;
    const policy = supervisionPolicy;
    const resolved2 = resolveGroupRequirements(
      superSlots.map((s) => ({ id: s.id, age: slotAge(s) ?? -1 })),
      policy,
    );
    const reqById = new Map(resolved2.map((r) => [r.id, r.requirement]));

    const supervised: { slot: SupervisedSlot; service: DropOffServiceType }[] = [];
    const plainBySource = new Map<string, number>();
    const waiversToAudit: { slot: SupervisedSlot; covering: SupervisedSlot }[] = [];

    for (const slot of superSlots) {
      const base = reqById.get(slot.id) ?? 'none';
      const outcome = resolveSupervisionOutcome(base, slot.waived, slot.optIn);
      if (slot.waived && base !== 'none') {
        const covering = superSlots
          .filter(
            (o) =>
              o.id !== slot.id &&
              (slotAge(o) ?? -1) >= policy.siblingWaiver.guardianMinAge,
          )
          .sort((a, b) => (slotAge(b) ?? 0) - (slotAge(a) ?? 0))[0];
        if (covering) waiversToAudit.push({ slot, covering });
      }
      if (outcome.service !== null) {
        supervised.push({ slot, service: outcome.service });
      } else {
        plainBySource.set(slot.sourceLineId, (plainBySource.get(slot.sourceLineId) ?? 0) + 1);
      }
    }

    /**
     * The park in the PLATFORM's id: the registration and the waivers name the
     * platform's branch row. A phone with no platform branch is refused here,
     * before anything is written.
     */
    const platformBranchId = apiBranchIdForSlug(branch.id) ?? '';
    if (!platformBranchId && (supervised.length > 0 || waiversToAudit.length > 0)) {
      toast({
        title: "Couldn't register these children",
        description: `${TILL_NOT_LINKED} Nobody has been checked in or charged — the details are still on screen.`,
        variant: 'destructive',
      });
      return false;
    }

    /**
     * The registration and the waivers, on the platform — the counter till's
     * `checkinApi` calls (`pages/Till.tsx`). Both are written BEFORE the cart
     * changes: a refusal (an age the policy disagrees with, a waiver the
     * policy will not allow, consent not finished) leaves the gate as it was,
     * with nothing charged. The guardian's number and channel are the ones the
     * consent screen captured on this phone.
     */
    let created: CheckIn[] = [];
    let registrationId: string | null = null;
    try {
      if (supervised.length > 0) {
        const regId = gateRegistrationIdRef.current ?? checkinApi.newId();
        gateRegistrationIdRef.current = regId;
        const stayIds = supervised.map(({ slot }) => gateIdFor(gateStayIdsRef.current, slot.id));
        const reg = await checkinApi.createRegistration({
          id: regId,
          branchId: platformBranchId,
          stationId: station?.stationId ?? null,
          memberId: member?.id ?? null,
          visitId: null,
          guardianName: superParentName.trim(),
          ...(customerContactChannel === 'line' && guardianLineId.trim() ? { guardianLineId: guardianLineId.trim() } : {}),
          guardianPhone: customerPhone.trim() || null,
          contactChannel: customerContactChannel,
          // SCRUM-1018 — no confirmation of the number is taken any more.
          contactConfirmation: null,
          consentAcknowledged: superConsentAck,
          acknowledgedConfirmationIds: superAcknowledgedConfirmationIds,
          children: supervised.map(({ slot, service }, i) => ({
            checkinId: stayIds[i]!,
            childId: null,
            name: slot.name.trim(),
            ageYears: slotAge(slot) ?? 0,
            dateOfBirth: slot.dateOfBirth ?? null,
            service,
            allergies: visitCareNote(slot),
            foodRestrictions: slot.foodRestrictions.trim() || null,
            foodProvision: foodProvisionToWire(slot.foodProvision),
            // SCRUM-1054 — the parent's tick: may order food with the ticket's included credit.
            ...(ordersWithIncluded(slot, formIncludedCreditTHB(slot)) ? { orderWithIncludedCredit: true } : {}),
          })),
        });
        registrationId = reg.id;
        // SCRUM-1054 — a tick the counter box's lane did not carry is said to staff.
        const ticksDropped = includedTicksDropped(supervised.map(({ slot }, i) => ({ checkinId: stayIds[i]!,
          name: slot.name.trim(), orderWithIncludedCredit: ordersWithIncluded(slot, formIncludedCreditTHB(slot)) })), reg.children);
        if (ticksDropped.length > 0) toast(includedTicksDroppedNotice(ticksDropped));
        created = supervised.map(({ slot }, i) => {
          const stay = reg.children.find((c) => c.id === stayIds[i]);
          if (!stay) throw new Error(`${slot.name.trim() || 'A child'} is missing from the registration — press Continue again.`);
          return apiCheckinToCheckIn(stay, reg, { childPhotoUrl: slot.childPhotoUrl });
        });
        // The consent photo goes to file storage under the registration. A
        // photo that does not upload does not undo the registration — it is
        // said, so staff can retake it before pickup.
        for (const [i, { slot }] of supervised.entries()) {
          const stayId = stayIds[i]!;
          if (!slot.childPhotoUrl?.startsWith('data:')) continue;
          if (reg.children.find((c) => c.id === stayId)?.photoFileId) continue;
          try {
            await checkinApi.uploadPhoto(reg.id, slot.childPhotoUrl, [stayId]);
          } catch (err) {
            if (err instanceof ApiError && err.code === 'CHILD_PHOTOS_DISABLED') {
              toast({
                title: `${slot.name.trim() || 'The child'}: photo not kept`,
                description: `${err.message} The registration is saved.`,
              });
              continue;
            }
            toast({
              title: `${slot.name.trim() || 'The child'}: photo not saved`,
              description: `${err instanceof Error ? err.message : 'Unknown error'} The registration is saved; take the photo again before pickup.`,
              variant: 'destructive',
            });
          }
        }
      }

      // Each staff-accepted sibling waiver, audited on the platform; the
      // policy is checked again there.
      for (const { slot, covering } of waiversToAudit) {
        await checkinApi.recordWaiver({
          id: gateIdFor(gateWaiverIdsRef.current, slot.id),
          branchId: platformBranchId,
          stationId: station?.stationId ?? null,
          registrationId,
          child: { name: slot.name.trim() || 'Child', ageYears: slotAge(slot) ?? 0, childId: null },
          sibling: { name: covering.name.trim() || 'Sibling', ageYears: slotAge(covering) ?? 0, childId: null },
          waivedRequirement: (reqById.get(slot.id) ?? 'drop_off') as 'drop_off' | 'nanny',
        });
      }
    } catch (err) {
      toast({
        title: "Couldn't register these children",
        description: `${err instanceof Error ? err.message : 'Unknown error'} Nobody has been checked in or charged — the details are still on screen.`,
        variant: 'destructive',
      });
      return false;
    }
    // A Cancel pressed while the registration was being written wins.
    if (saleEpochRef.current !== epoch) return false;

    const sourceIds = new Set(superSlots.map((s) => s.sourceLineId));
    const carryExtras = new Map<string, { socks: number; addOns: SelectedAddOn[] }>();
    for (const l of lines) {
      if (l.dropOff || !sourceIds.has(l.id)) continue;
      if ((plainBySource.get(l.id) ?? 0) === 0 && (l.socks > 0 || l.addOns.length > 0)) {
        carryExtras.set(l.id, { socks: l.socks, addOns: l.addOns });
      }
    }

    const usedCarry = new Set<string>();
    const dropLines: CartLine[] = supervised.map(({ slot, service }, i) => {
      let line = stayLine({
        ci: created[i]!,
        ticket: slot.ticketType,
        tier,
        service,
        lengthChosen: true,
        pricing: dropOffPricing,
      });
      const carry = carryExtras.get(slot.sourceLineId);
      if (carry && !usedCarry.has(slot.sourceLineId)) {
        usedCarry.add(slot.sourceLineId);
        const withExtras = { ...line, socks: carry.socks, addOns: carry.addOns };
        // Must preserve the prepaid food charge — computeLineTotal only sees the
        // ticket + extras; food provision rides on top just like the service fee.
        const foodTHB = line.dropOff?.foodProvision?.paidTHB ?? 0;
        line = {
          ...withExtras,
          lineTotal: computeLineTotal(withExtras) + line.dropOff!.serviceFeeTHB + foodTHB,
        };
      }
      return line;
    });

    const residual: CartLine[] = [];
    for (const l of lines) {
      if (l.dropOff || !sourceIds.has(l.id)) {
        residual.push(l);
        continue;
      }
      const plainCount = plainBySource.get(l.id) ?? 0;
      if (plainCount > 0) {
        const kept = { ...l, kids: plainCount };
        residual.push({ ...kept, lineTotal: computeLineTotal(kept) });
      }
    }
    setLines(normalizeDropOffFees([...residual, ...dropLines], dropOffPricing));
    setSupervisionResolved(true);

    const firstNanny = dropLines.find((d) => d.dropOff!.service === 'nanny' && !isNannyOnShift(nannyRoster, d.dropOff!.nannyId));
    if (firstNanny) {
      setActiveLineId(firstNanny.id);
      setMStep('dropoff-config');
    } else {
      setActiveLineId(null);
      setMStep('review');
    }
    return true;
  };

  const handleDoneAdding = () => {
    dropEmptyActiveLine();
    setActiveLineId(null);

    if (!supervisionResolved && evaluateUnaccompanied()) {
      openSupervisionGate();
      return;
    }
    // Known member or supervision already resolved → skip contact handoff.
    if (member || supervisionResolved) {
      setMStep('review');
    } else {
      // SCRUM-762 — a number the paired display already took is shown, not asked again.
      setHandoffPhoneKept(customerPhone.trim().length > 0);
      setHandoffMode('input');
    }
  };

  /**
   * SCRUM-686 — the number a paired display's identify prompt delivered: the
   * counter's `identifyPhone` (`pages/Till.tsx`) on the phone's own state.
   * A member found takes the sale and resolves the tier for staff to confirm
   * on the tier step; nobody found leaves the number on the sale for the
   * contact point. The phone has no children re-confirm or create-member
   * screens, so neither is offered here. A Cancel pressed while the lookup
   * is out wins (`saleEpochRef`).
   */
  const identifyPhone = (value: string) => {
    const epoch = saleEpochRef.current;
    void (async () => {
      const phone = value.trim();
      try {
        const found = phone ? await lookupMember(phone) : null;
        if (saleEpochRef.current !== epoch) return;
        // SCRUM-858 — every rate was asked for the last visitor, not this one.
        setShowAllTiersFor(null);
        setMember(found);
        if (found) {
          setTier(resolveAutoTier(found));
          if (found.preferredChannel) setCustomerContactChannel(found.preferredChannel);
        }
      } catch (err) {
        if (saleEpochRef.current !== epoch) return;
        toast({
          title: 'Membership lookup failed',
          description: err instanceof Error ? err.message : 'Unknown error',
          variant: 'destructive',
        });
        setMember(null);
      }
      setIdentifyAnswered(true);
    })();
  };

  // A tier verified before the visitor gave their details is saved to their
  // profile here (SCRUM-227) — same path as the counter till. The details
  // come as arguments, as the counter's `finishCustomerContact` takes them,
  // because a paired display delivers them with its answer before this
  // screen's state has caught up (SCRUM-686).
  const finishCustomerContact = (phone: string, nickname: string, channel: ContactChannel) => {
    if (pendingVerification && !member && phone.trim()) {
      const verification = pendingVerification;
      const epoch = saleEpochRef.current;
      void saveDeferredVerification({
        phone,
        nickname,
        channel,
        verification,
      })
        .then((saved) => {
          if (saleEpochRef.current !== epoch) return;
          phoneCreatedMemberIdRef.current = saved.id;
          setMember(saved);
          setPendingVerification(null);
          toast({
            title: `${tierLabel(verification.tier)} rate saved to ${saved.nickname}`,
            description: savedRateSummary(verification),
          });
          // SCRUM-779 — the sale the payment screen already rang up for this order
          // takes the member; the Confirm press closes that sale rather than ringing
          // the order up again under the member and leaving the first one unpaid.
          void saleWriter.attachMember(saved.id).then((outcome) => {
            if (saleEpochRef.current !== epoch || outcome.attached || outcome.reason === 'nothing-rung-up') return;
            toast({
              title: 'This sale stays a walk-in sale',
              description: `${outcome.message ?? (outcome.reason === 'box'
                ? 'It was rung up on the counter box while the connection was down.'
                : 'It is already closed.')} The rate is saved to ${saved.nickname}; take the payment on this sale as it is.`,
            });
          });
        })
        .catch((err: unknown) => {
          if (saleEpochRef.current !== epoch) return;
          toast({
            title: "Couldn't save the verified rate to a profile",
            description: `${err instanceof Error ? err.message : 'Unknown error'} The discount stands on this sale — it is not recorded against a member.`,
            variant: 'destructive',
          });
        });
    }
    setHandoffMode(null);
    setMStep('review');
  };
  const handleCustomerDone = () => finishCustomerContact(customerPhone, customerNickname, customerContactChannel);

  /** Keep the configured method token on the local sale and shared payment flow. */
  const handleMobileSelectMethod = (method: string) => {
    if (paymentStage.locked) return;
    setPendingPaymentMethod(method);
  };

  /**
   * Everything that must be true before this cart becomes a sale — the counter
   * till's `preflightSale`, on the handheld's own steps. It runs when the
   * payment screen opens, because that is where the sale is recorded now
   * (S2-09a), and again at the confirm press.
   */
  const preflightSale = (): boolean => {
    if (!supervisionResolved && evaluateUnaccompanied()) {
      openSupervisionGate();
      return false;
    }
    if (!tier || !operator) return false;

    const dropOffs = lines.filter((l) => l.dropOff);
    const lengthsOk = dropOffs.every((l) => l.dropOff!.lengthChosen);
    const nanniesOk = dropOffs
      .filter((l) => l.dropOff!.service === 'nanny')
      .every((l) => isNannyOnShift(nannyRoster, l.dropOff!.nannyId));
    if (!lengthsOk || !nanniesOk) {
      toast({
        title: 'Finish drop-off setup',
        description:
          'Every drop-off child needs a play-ticket length, and each nanny child needs a nanny assigned.',
        variant: 'destructive',
      });
      setMStep('dropoff-config');
      return false;
    }
    // A tier nobody has priced on this ticket resolves to ฿0 and reads like a
    // free ticket rather than a missing setting — refuse it (SCRUM-228).
    const unpriced = unpricedCartLines(lines);
    if (unpriced.length > 0) {
      toast({
        title: 'This tier has no price',
        description: unpriced.map(unpricedLineReason).join(' · '),
        variant: 'destructive',
      });
      return false;
    }
    if (!station) {
      promptSetupStation(navigate);
      return false;
    }
    return true;
  };

  const handleCompletePayment = () => {
    void paymentStage.submit();
  };

  const commitPayload = (): SaleCartPayload | null => {
    if (!cartIdentity || !cart.quote.satang) return null;
    // SCRUM-401 — with a promo code on the cart the amount due is the
    // platform's quote, which priced the code from the park's own definition
    // (`promoChargeSatang`). The counter till does the same.
    const promoCharge = promoChargeSatang(cart.quote, discounts);
    const payload = buildCartPayload(lines, discounts, manualDiscounts, cartIdentity, cart.quote.satang, {
      mode: cart.quote.pricingMode,
      modeReason: cart.quote.pricingModeReason,
      ...(promoCharge !== undefined ? { expectedTotalSatang: promoCharge } : {}),
    });
    // SCRUM-1077 — the guest's chosen language rides with the sale, never on a quote.
    return withGuestLanguage(payload, guestLanguageFor(guestLanguage, saleKeyRef.current));
  };

  const unwritableReason = (): string =>
    !cartIdentity
      ? 'This device is not on a platform station, so there is nowhere to write the sale.'
      : `This cart could not be priced by the platform's engine: ${cart.quote.reason ?? 'unknown reason'}`;

  const noteSaleLeftBehind = (sale: Pick<ApiSale, 'receiptNumber'> | null, saleId: string) => {
    toast({
      title: 'A sale was saved for the previous visitor',
      description: `This till moved on before it could finish. Sale ${sale?.receiptNumber ?? saleId} is recorded and nothing was printed for it — find it in the sale list.`,
      variant: 'destructive',
    });
  };

  /**
   * Pay records the sale: reaching the payment screen writes the row in
   * `tendering`, with no receipt number. A ฿0 sale stays open until the explicit
   * no-tender close, just like the counter till.
   */
  const preparePaymentSale = async (epoch: number, scope: string): Promise<SaleWriteOutcome> => {
    const refusal = (message: string): SaleWriteOutcome => ({
      ok: false,
      saleId: saleWriter.committed?.id ?? '',
      message,
      retryable: false,
    });
    // SCRUM-774 — a sale taken back from Held sales is the platform's row
    // already: nothing is written again, and the sale in hand is the one the
    // tender closes.
    if (resumed) {
      const held = saleWriter.committed;
      if (held && held.id === resumed.saleId) {
        return { ok: true, written: true, sale: held, replay: true, saleId: held.id };
      }
      return refusal(RESUMED_ORDER_FROZEN);
    }
    if (staffLocked.current || saleEpochRef.current !== epoch || paymentScopeRef.current.scope !== scope) return refusal('This order is locked or changed before it could be saved.');
    const existing = recordedPayments.replay(saleWriter.committed, scope);
    if (existing) return existing;
    if (!preflightSale()) return refusal('Finish the order before taking payment.');
    const payload = commitPayload();
    if (!payload) return refusal(unwritableReason());
    if (saleEpochRef.current !== epoch || paymentScopeRef.current.scope !== scope) {
      return refusal('This till has moved on to another order.');
    }
    const outcome = await recordedPayments.record(scope, () => saleWriter.commit({
      cart: payload,
      finalise: false,
    }));
    return outcome;
  };

  const recordSaleOnPlatform = async (epoch: number): Promise<void> => {
    const scope = paymentScopeRef.current.scope;
    const outcome = await preparePaymentSale(epoch, scope);
    if ((saleEpochRef.current !== epoch || paymentScopeRef.current.scope !== scope) && outcome.ok && outcome.written) {
      noteSaleLeftBehind(outcome.sale, outcome.saleId);
    }
  };

  useEffect(() => {
    // A sale taken back from Held sales is already on the platform.
    if (mStep !== 'payment' || resumed) return;
    void recordSaleOnPlatform(saleEpochRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on reaching the payment step: recordSaleOnPlatform is a new function every render, so listing it would call it again on every render
  }, [mStep]);

  /** Only confirmed completion can check children in or issue this order's paper. */
  const completeSale = (recorded: ApiSale, settlements: readonly PaymentSettlement[]) => {
    if (
      saleEpochRef.current !== paymentEpoch ||
      paymentScopeRef.current.scope !== paymentScope ||
      recorded.status !== 'finalised' ||
      completedPaymentRef.current === recorded.id
    ) return;
    if (checkInBusyRef.current) return;
    const methods = [...new Set(settlements.map((part) => part.method))];
    const method = recorded.totals.grossSatang === 0 ? undefined : methods.length > 1
      ? methods.map((token) => paymentMethodLabel(token)).join(' + ')
      : methods[0] ?? pendingPaymentMethod ?? undefined;
    const epoch = paymentEpoch;
    const scope = paymentScope;
    const finish = () => {
      if (finalizeSale(recorded.id, quotedPricing(cart.quote, recorded), saleNumberOf(recorded), method)) {
        completedPaymentRef.current = recorded.id;
        setCompletionRetry(null);
        // SCRUM-1232 — set on every completion, the retried one included.
        setSaleChange(changeToGive(settlements));
      } else {
        setCompletionRetry({ sale: recorded, settlements, epoch, scope });
      }
    };
    if (!tier || !operator || !station || (!method && recorded.totals.grossSatang !== 0)) {
      setCompletionRetry({ sale: recorded, settlements, epoch, scope });
      return;
    }
    const dropOffLines = lines.filter((l) => l.dropOff);
    if (dropOffLines.some(line => line.recordedBreakdown && line.dropOff?.service === 'nanny' && !line.dropOff.nannyId)) {
      toast({ title: 'Payment recorded', description: 'Assign the nanny and complete check-in from the Drop-Off board.' });
      finish();
      return;
    }
    if (dropOffLines.length === 0) {
      finish();
      return;
    }
    /**
     * The phone checks its drop-off children in with the payment, as the
     * prototype's phone till did (`checkInFamilyWithPayment` +
     * `linkCheckInSaleId`). On the platform that is ONE write after the sale
     * is paid (`POST /checkin/check-in-now`): the children go in the park,
     * the sale is linked to each, their bands are minted and queued. Each
     * entry carries the service its paid line carried. A refusal leaves the
     * payment recorded and the "Complete check-in" retry on screen.
     */
    checkInBusyRef.current = true;
    const booked = dropOffLines.filter(l => l.dropOff!.arrival === 'later');
    const arriving = dropOffLines.filter(l => l.dropOff!.arrival !== 'later');
    const finishAdmissions = async () => {
      if (booked.length) await checkinApi.leaveAsBooked({
        saleId: recorded.id, entries: booked.map(l => ({ checkinId: l.dropOff!.checkInId })),
      });
      if (!arriving.length) return { bands: [], notes: [] };
      return checkinApi.checkInNow({
        saleId: recorded.id,
        entries: arriving.map((l) => {
          const d = l.dropOff!;
          return {
            checkinId: d.checkInId,
            nannyId: d.service === 'nanny' ? (d.nannyId ?? null) : null,
            service: d.service,
          };
        }),
      });
    };
    void finishAdmissions()
      .then((done) => {
        if (saleEpochRef.current !== epoch || paymentScopeRef.current.scope !== scope) return;
        // With the link down the box answers and names each band's short
        // code, so a band that did not print can be read out at the counter.
        const codes = done.bands.map((b) => b.shortCode).filter((c): c is string => !!c);
        if (codes.length > 0 || done.notes.length > 0) {
          toast({
            title: 'Admission wristbands',
            description: [
              `${dropOffLines.map((l) => l.dropOff!.childName).join(', ')} — band(s) issued${codes.length ? `: ${codes.join(', ')}` : ''}.`,
              ...done.notes,
            ].join(' '),
          });
        }
        finish();
      })
      .catch((err: unknown) => {
        if (saleEpochRef.current !== epoch || paymentScopeRef.current.scope !== scope) return;
        toast({
          title: 'Could not check in',
          description: err instanceof Error ? err.message : 'Unknown error',
          variant: 'destructive',
        });
        setCompletionRetry({ sale: recorded, settlements, epoch, scope });
      })
      .finally(() => {
        checkInBusyRef.current = false;
      });
  };

  const handleRetrySaleWrite = () => {
    if (saleWriter.state.kind === 'failed' && saleWriter.state.stage === 'commit') {
      void recordSaleOnPlatform(saleEpochRef.current);
    } else {
      void paymentStage.retry();
    }
  };

  /**
   * Record the sale locally, mint and print, once its drop-off children are
   * checked in on the platform (`completeSale`).
   *
   * `quoted` is the money as the platform charged it, carried onto the sale so
   * nothing downstream re-totals it (S2-09a).
   *
   * `number` is what the platform calls it. It defaults to `unknown` for the
   * paths that never reached the platform, where the confirmation shows no
   * number at all and the notice above it says the sale was not saved there
   * (SCRUM-203).
   */
  const finalizeSale = (
    saleId: string,
    quoted: SaleQuotedPricing,
    number: SaleNumber = { kind: 'unknown' },
    paymentMethod?: string,
  ): boolean => {
    if (!tier || !operator || !station || (!paymentMethod && quoted.total !== 0)) return false;

    // The drop-off children are already checked in on the platform, on this
    // sale (`completeSale`), before this runs.
    const newSale = buildSale({
      id: saleId,
      operatorId: operator.id,
      operatorName: operator.name,
      tier,
      lines,
      discounts,
      manualDiscounts,
      memberId: member?.id,
      customerPhone,
      customerNickname,
      paymentMethod,
      quoted,
    });
    recordSale(newSale);
    // SCRUM-374 — the platform counts a code's uses on its ledger and refuses
    // one past its limit at the quote and at the close, in its own words, which
    // this till shows. So a sale the platform closed is NOT counted again here:
    // a local count drifts (a voided sale stays counted) and refused codes the
    // platform would take. Only a sale the counter's box closed, with the link
    // down, is counted locally — the offline check is the one guard there.
    // SCRUM-897 — where the sale was closed decides, not the lane, as on the
    // counter's till.
    if (closedOnBox(saleId)) {
      discounts.forEach((d) =>
        incrementPromoUsage(d.code, customerPhone || member?.phone || undefined)
      );
    }
    // Walk-in F&B credit: mint ONE QR-keyed wallet per fnb_credit grant at sale time
    // (mirrors Till.tsx). The printed voucher is scannable at F&B immediately.
    newSale.creditGrants.forEach((grant, i) => {
      if (grant.type === 'fnb_credit' && (grant.valueTHB ?? 0) > 0) {
        ensureSaleGrantWallet(newSale.id, i, grant.valueTHB ?? 0, operator.name, grant.gateAccess ?? false);
      }
    });
    // Mint the sale's remaining gate bands (persons without a credit wallet) —
    // mirrors Till.tsx so mobile sales are gate-resolvable.
    issueWalkInBands(newSale);
    setSaleResult(newSale);
    setSaleNumber(number);
    setHandoffMode(null);
    setMStep('done');
    // S2-11 — the platform printed this sale when it closed it; the toast says
    // what it queued and where. The till's own routing stands in only for a
    // deployment whose sale read carries no print jobs. Drop-off children's
    // bands were queued by their check-in, so the stand-in prints the others.
    const nonDropOffKids = lines.filter((l) => !l.dropOff).reduce((s, l) => s + l.kids, 0);
    void announceSalePrinting(saleId, () =>
      dispatchPrintJobs(
        ticketPrintJobs(station, {
          ...newSale,
          bracelets: { children: nonDropOffKids, adults: newSale.bracelets.adults },
        }),
      ),
    );
    return true;
  };

  const paymentEpoch = saleEpochRef.current;
  // SCRUM-867 — the order, not who it is for: a member joining the sale after Pay keeps the tender in progress.
  const paymentScope = JSON.stringify([paymentEpoch, cartBodyIdentity(cartIdentity), lines, discounts, manualDiscounts]);
  const paymentScopeRef = useRef({ epoch: paymentEpoch, scope: paymentScope });
  paymentScopeRef.current = { epoch: paymentEpoch, scope: paymentScope };
  const paymentStage = usePaymentStage({
    scope: paymentScope,
    isCurrentScope: (scope) => !staffLocked.current && scope === paymentScopeRef.current.scope &&
      paymentScopeRef.current.epoch === saleEpochRef.current,
    active: mStep === 'payment' && completionRetry === null,
    paused: locked,
    totalSatang: toSatang(cart.totals.total),
    // SCRUM-774 — a resumed sale: what was already taken on it is read from
    // the platform before anything more is collected — the balance only.
    resumeSaleId: resumed?.saleId ?? recordedPayments.resumeSaleId(saleWriter.committed, paymentScope),
    prepareSale: () => preparePaymentSale(paymentEpoch, paymentScope),
    finaliseSale: saleWriter.finalise,
    onComplete: completeSale,
    onLeftBehind: (saleId) => { if (saleId) noteSaleLeftBehind(null, saleId); },
    onTenderCancelled: () => setPendingPaymentMethod(null),
    // SCRUM-979 — and once a tender ended without money: no "Paying by Card" after a decline.
    onTenderEnded: () => setPendingPaymentMethod(null),
  });
  const paymentDisplay = completionRetry
    ? { ...paymentStage.display, saleId: completionRetry.sale.id, status: 'paid' as const }
    : paymentStage.display;
  const paymentContextLocked = mStep === 'payment' && (paymentStage.locked ||
    paymentStage.state.settlements.length > 0 || completionRetry !== null);
  useEffect(() => {
    setPaymentContextLocked('mobile-till', paymentContextLocked);
    return () => setPaymentContextLocked('mobile-till', false);
  }, [paymentContextLocked]);
  /**
   * SCRUM-774 — TAKE A HELD SALE BACK TO THIS PHONE, after the platform moved
   * it here (`useHeldSaleDesk` → `POST /sales/:id/resume`): read it, rebuild
   * its cart, adopt it and go straight to the payment step, which asks only
   * for the balance. Answers true once it is on the screen; anything else
   * keeps the press, so pressing Resume again opens the same sale.
   */
  const openResumedSale = async (saleId: string, fromHold: ResumedHold): Promise<boolean> => {
    const stationId = station?.stationId;
    if (!stationId || !operator || resumingRef.current || staffLocked.current) return false;
    resumingRef.current = true;
    const epoch = saleEpochRef.current;
    try {
      const detail = await getSale(saleId);
      if (saleEpochRef.current !== epoch) return false;
      const sale = detail.sale;
      if (sale.status !== 'tendering' || sale.stationId !== stationId) {
        toast({
          title: 'That sale is no longer open here',
          description:
            sale.status === 'voided' ? 'It has been voided.'
              : sale.status === 'finalised' || sale.status === 'refunded' ? 'It has been paid — find it in the sale list.'
                : sale.status === 'paid' ? 'Its payment is being recorded on another screen.'
                  : 'It was taken back to another till.',
          variant: 'destructive',
        });
        return false;
      }
      const rebuilt = rebuildResumedSale(detail, {
        ticketTypes: getTicketTypes(),
        addOns: getAddOns(),
        discountByCode: getDiscountByCode,
      });
      if (!rebuilt) {
        toast({
          title: 'That sale is not a ticket sale',
          description: 'It was taken at the restaurant or shop counter and is paid there.',
          variant: 'destructive',
        });
        return false;
      }
      // The family's record, when the sale names one; a lookup that fails
      // leaves the sale a walk-in's on this screen — the platform still has it.
      let found: Member | null = null;
      if (sale.memberId) {
        try {
          found = apiMemberToMember((await membersApi.get(sale.memberId)).member);
        } catch {
          found = null;
        }
      }
      if (saleEpochRef.current !== epoch) return false;
      const adopted: ApiSale = {
        ...sale,
        pricingMode: rebuilt.cart.quote.pricingMode,
        engineVersion: sale.engineVersion ?? rebuilt.cart.quote.engineVersion,
      };
      if (!saleWriter.adopt(adopted)) return false;
      setResumed({ saleId, cart: rebuilt.cart, held: fromHold });
      setTier(rebuilt.tier);
      setLines(rebuilt.lines);
      setDiscounts(rebuilt.discounts);
      setManualDiscounts(rebuilt.manualDiscounts);
      setActiveLineId(null);
      setMember(found);
      if (found) {
        setCustomerPhone(found.phone);
        setCustomerNickname(found.nickname);
        if (found.preferredChannel) setCustomerContactChannel(found.preferredChannel);
      }
      setSupervisionResolved(true);
      setPendingPaymentMethod(null);
      setShowCartSheet(false);
      setMStep('payment');
      if (rebuilt.supervised) {
        toast({
          title: 'Resumed with a supervised child on it',
          description: rebuilt.lines.some(line => line.dropOff)
            ? 'After payment, the handheld completes check-in for the registered child.'
            : 'After payment, check the child in from the Drop-Off board.',
        });
      }
      return true;
    } catch (err) {
      if (saleEpochRef.current !== epoch) return false;
      toast({
        title: 'Could not resume the sale',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'destructive',
      });
      return false;
    } finally {
      resumingRef.current = false;
    }
  };

  /**
   * SCRUM-774 — HOLD SALE AND SAVE AS PARTLY PAID on the phone's payment
   * step, and the branch's Held sales list on its first step: the same desk
   * as the counter's till (`useHeldSaleDesk`), so a sale held at either is
   * resumed at either. Each button that cannot be pressed says why under it.
   */
  const paidOnScreen = paymentStage.state.settlements.reduce((sum, part) => sum + part.amountSatang, 0);
  const holdSaleId = saleWriter.committed?.id ?? paymentStage.state.saleId ?? null;
  const holdReasons = holdButtonReasons({
    saleId: holdSaleId,
    online: paymentStage.online,
    boxLane: lane === 'box',
    boxSale: holdSaleId !== null && laneSale(holdSaleId)?.lane === 'box',
    paymentInProgress:
      paymentStage.busy || paymentStage.locked || completionRetry !== null ||
      paymentStage.state.phase === 'pending' || paymentStage.state.phase === 'manual' ||
      saleWriter.state.kind === 'writing' || saleWriter.state.kind === 'finalising',
    paidSatang: paidOnScreen,
    outstandingSatang: paymentStage.state.outstandingSatang,
    canHold: can('pos:sale:update'),
  });
  const heldDesk = useHeldSaleDesk({
    branchId: apiBranchIdForSlug(branch.id) ?? null,
    enabled: !locked && can('pos:sale:read'),
    can,
    stationId: station?.stationId ?? null,
    boxLane: lane === 'box',
    saleOnScreen: resumed !== null || lines.length > 0 || mStep !== 'tier' || saleWriter.state.kind !== 'idle',
    holdSaleId,
    onHeld: resetSale,
    openResumed: openResumedSale,
  });
  // SCRUM-1225 — the sale on the payment step is the one refused as held.
  const saleHeldHere = holdSaleId !== null && heldDesk.saleHeld?.refusal.saleId === holdSaleId;

  const shownQrAttemptRef = useRef<string | null>(null);
  const retryLocalCompletion = () => {
    if (!completionRetry || completionRetry.epoch !== saleEpochRef.current ||
      completionRetry.scope !== paymentScopeRef.current.scope) return;
    completeSale(completionRetry.sale, completionRetry.settlements);
  };

  // SCRUM-883 — the platform's answer for the finished sale: the phone's
  // confirmation and the customer's screens show the credit it granted.
  const saleIssue = useSaleIssue(saleResult?.id ?? '', undefined, null);
  const shownResult = saleResult
    ? withPlatformCredit(saleResult, saleIssue.grants, !!laneSale(saleResult.id)?.answer?.finalised)
    : null;

  // Build a live, Sale-shaped view model for the customer's screen — the
  // phone's own overlay and a paired display alike. Once the sale is finalized
  // the locked-in result is used so credit grants and ids stay stable.
  const liveSale: Sale =
    shownResult ?? {
      ...buildSale({
        id: 'PREVIEW',
        operatorId: operator?.id ?? '',
        operatorName: operator?.name ?? '',
        tier: tier ?? getDefaultTier().id,
        lines,
        discounts,
        manualDiscounts,
        memberId: member?.id,
        customerPhone,
        customerNickname,
        paymentMethod: pendingPaymentMethod ?? undefined,
      }),
      // What the visitor's screen shows while paying is the quoted figure
      // (S2-09a), not a second computation of it.
      total: cart.totals.total,
    };

  // ── Paired customer display (SCRUM-686) ───────────────────────────────────

  /**
   * THE PHONE TILL DRIVES A PAIRED CUSTOMER DISPLAY as the counter till does
   * (`pages/Till.tsx`): the same lease, the same publisher, the same
   * presentation (`useTicketDisplay`), with the phone's steps said in the
   * counter's numbering (`lib/phoneTillDisplay.ts`). Without this a display
   * paired to the station sat on its idle screen while a phone ran the sale.
   *
   * What the display gets: the identify prompt while staff are on the tier
   * step with nobody on the sale; welcome and the live order with the
   * platform's totals; the contact prompt at the contact point; the payment
   * stage with the QR; the thank-you with the sale's grants. The supervision
   * gate and the consent capture stay on the phone, so their step is
   * published with no prompt and the display shows "follow the staff screen"
   * for it. There is no child-review step on the phone.
   *
   * Paused while locked (`!locked`), like the counter; released on unmount
   * by the hook, and handed to sign-out by `takeTicketDisplayLeaseForSignOut`.
   */
  const displayStage = phoneTillDisplayStage({
    step: mStep,
    handoffMode,
    hasLines: lines.length > 0,
    hasMember: member !== null,
    identifyAnswered,
  });
  // The counter's `displayOnline`, less its offline-unlock flag, which the
  // phone has no equivalent of.
  const displayOnline = (typeof navigator === 'undefined' || navigator.onLine !== false)
    && cart.quote.source === 'platform' && !cart.pending && !cart.error;
  /** SCRUM-1041 — the list of this till's displays, each with its own Remove. */
  const [displaysOpen, setDisplaysOpen] = useState(false);
  const mobileRows = mobileCareRows();
  const mobileChecks = sortedConfirmations(supervisionPolicy).map(item => ({
    id: item.id, text: item.text, translations: item.translations, required: item.required,
    acknowledged: superAcknowledgedConfirmationIds.includes(item.id),
  }));
  const missingFamily = mobileFamilyMissing();
  const mobileForm: ConsentPrompt = {
    kind: 'consent', requestId: 'local-' + formRevision, visitorId: formVisitor, familyStep, familyView,
    guardianName: superParentName, guardianKnown: superGuardianFromProfile, guardianPhone: customerPhone,
    ...(lane !== 'box' || guardianLineId ? { guardianLineId } : {}), contactChannel: customerContactChannel,
    consentRequired: mobileRows.some(row => row.outcome.needsConsent), consentAcknowledged: superConsentAck, confirmations: mobileChecks,
    returningReview: (member?.savedChildren?.length ?? 0) > 0,
    agreementsOnly: superGuardianFromProfile && superSlots.length > 0 && superSlots.every(slot => !!slot.savedChildId),
    slots: mobileRows.map(({slot, outcome}) => {
      const included = formIncludedCreditTHB(slot);
      const extra = extraCreditOfSlot(slot);
      return { id: slot.id, name: slot.name, dateOfBirth: slot.dateOfBirth ?? null, ageYears: slotAge(slot), requirement: outcome.effective,
        allergiesMedical: slot.allergiesMedical, medicalNotes: slot.medicalNotes ?? '', foodRestrictions: slot.foodRestrictions,
        ...(slot.savedChildId ? { saved: true, careShown: outcome.needsConsent } : {}),
        ...(outcome.needsConsent && lane !== 'box' ? { photo: slot.childPhotoUrl ? 'taken' as const : 'needed' as const } : {}),
        ...(outcome.needsConsent && extra !== null ? { extraCreditTHB: extra } : {}),
        ...(outcome.needsConsent && included > 0 ? { includedCreditTHB: included } : {}),
        ...(outcome.needsConsent && lane !== 'box' && asksOrderWithIncluded(slot, included) ? { orderWithIncludedCredit: !!slot.orderWithIncludedCredit } : {}),
      };
    }),
    reportsCamera: true, photoWithStaff: lane === 'box' ? true : undefined, notSaved: familyDoneNotSaved || undefined,
    staffReady: mobileRows.every(({ slot, outcome }) => !outcome.needsConsent || !!slot.childPhotoUrl),
    canContinue: missingFamily.length === 0, completed: gateSaving && missingFamily.length === 0,
  };
  const mobileCare = {
    shown: mobileForm.slots.filter(slot => slot.careShown).map(slot => slot.id),
    profileNote: (slot: SupervisedSlot) => profileCareNote(slot, member?.savedChildren ?? []),
    profileMedical: (slot: SupervisedSlot) => profileMedicalNote(slot, member?.savedChildren ?? []),
  };
  const activeForm = !locked && handoffMode === 'consent' && mStep === 'supervision';
  const currentFormVisitor = useRef<string | null>(null);
  currentFormVisitor.current = activeForm ? formVisitor : null;
  const takeFamilyForm = (action: ConsentAction, remote: boolean) => {
    if (!activeForm || staffLocked.current || currentFormVisitor.current !== action.visitorId || !consentActionAllowed(
      { ...mobileForm, requestId: remote ? action.requestId : mobileForm.requestId }, action)) return false;
    takeConsentAction(action, {
      signature: formVisitor, slots: superSlots, guardianPhone: customerPhone, updateSlot: handleUpdateSlot, care: mobileCare,
      setGuardianName: setSuperParentName, setGuardianPhone: changeFormPhone, setContactChannel: changeFormChannel,
      setLineId: setGuardianLineId, setFamilyStep: value => setFamilyStep(value ?? 'children'), setFamilyView, setConsentAcknowledged: setSuperConsentAck,
      setAcknowledgedConfirmationIds: setSuperAcknowledgedConfirmationIds, contactChannel: customerContactChannel,
      setCompletedSignature: signature => { if (signature && action.action === 'done') handleFamilyDone(); },
      askedForHelp: () => setWindowSale(saleKeyRef.current), answered: () => setFormRevision(revision => revision + 1),
      takePhoto: (slotId, fileId) => {
        if (!station?.stationId) return;
        void collectDisplayConsentPhoto(station.stationId, { visitorId: formVisitor, slotId, fileId }).then(url => {
          if (currentFormVisitor.current === formVisitor) handleUpdateSlot(slotId, { childPhotoUrl: url });
        }, () => undefined);
      },
    });
    return true;
  };
  const linkedDisplay = useTicketDisplay(station?.stationId ?? null, {
    stage: displayStage.stage, step: displayStage.step, sessionKey: `${saleEpochRef.current}`,
    saleKey: saleKeyRef.current,
    tier: tier ?? getDefaultTier().id,
    phone: customerPhone, nickname: customerNickname, contactChannel: customerContactChannel, member,
    sale: { ...liveSale, id: saleWriter.committed?.id ?? liveSale.id }, totals: cart.totals,
    rateMode: cart.quote.pricingMode,
    online: displayOnline,
    quoteRefreshing: cart.pending,
    payment: paymentDisplay, voucherPrize: null, nothingToPay: saleOwesNothing,
    consent: activeForm && ConsentPromptSchema.safeParse(mobileForm).success ? mobileForm : undefined,
    consentRevision: activeForm ? JSON.stringify(mobileForm) : undefined, answerRevision: formRevision,
  }, answer => {
    if (answer.type === 'consent') return takeFamilyForm(answer.payload, true);
    // SCRUM-1077 — the display shows its first screen only once the guest chose a language.
    if ((answer.type === 'identify' || answer.type === 'skip_identify') && displayStage.step === 1) {
      const chosen = guestLanguageChoice(saleKeyRef.current, answer.language);
      if (chosen) setGuestLanguage(chosen);
    }
    if (answer.type === 'identify' && displayStage.step === 1 && answer.phone !== undefined) {
      setCustomerPhone(answer.phone);
      if (answer.nickname !== undefined) setCustomerNickname(answer.nickname);
      if (answer.contactChannel !== undefined) handleCustomerContactChannelChange(answer.contactChannel);
      identifyPhone(answer.phone);
    } else if (answer.type === 'skip_identify' && displayStage.step === 1) {
      // Walk-in: no membership, the tier stays with staff.
      setMember(null);
      setIdentifyAnswered(true);
    } else if (answer.type === 'contact_done' && displayStage.step === 4 && answer.phone !== undefined
      && answer.nickname !== undefined && answer.contactChannel !== undefined) {
      setCustomerPhone(answer.phone);
      setCustomerNickname(answer.nickname);
      handleCustomerContactChannelChange(answer.contactChannel);
      finishCustomerContact(answer.phone, answer.nickname, answer.contactChannel);
    }
  }, !locked);
  /**
   * The phone's own customer screens (the hand-to-customer overlay) step
   * aside while a separate display is connected and can show the stage — the
   * counter's `inlineDisplay` rule. A display that drops, or cannot show a
   * stage (an offline cart, a till-priced payment), hands the part back.
   */
  const inlineDisplay = phoneTillInlineDisplay(linkedDisplay);
  const displayInUse = linkedDisplay.connected.length > 0;
  const windowAvailable = displayInUse && !inlineDisplay && !locked;
  const windowOpen = windowAvailable && windowSale === saleKeyRef.current;
  useEffect(() => { if (!windowAvailable) setWindowSale(null); }, [windowAvailable]);
  useEffect(() => {
    // A visitor may be typing on the separate display while staff are locked.
    // A shell reload would discard the retained prompt before its answer arrives.
    setSaleOpen('mobile-till-display', displayInUse);
    return () => setSaleOpen('mobile-till-display', false);
  }, [displayInUse]);

  useEffect(() => {
    const attemptId = paymentStage.state.attempt?.id;
    const hasQr = paymentStage.display.qrPayload || paymentStage.display.qrImageUrl;
    if (mStep === 'payment' && hasQr && attemptId && shownQrAttemptRef.current !== attemptId) {
      // The QR is on the paired display when one has the payment stage; the
      // attempt is not marked shown, so a display that drops hands it back here.
      if (!inlineDisplay) return;
      shownQrAttemptRef.current = attemptId;
      setHandoffMode('qr');
    } else if (paymentStage.state.phase === 'ready' && handoffMode === 'qr' && !hasQr) {
      setHandoffMode(null);
    }
  }, [mStep, handoffMode, inlineDisplay, paymentStage.state.attempt?.id, paymentStage.state.phase,
    paymentStage.display.qrPayload, paymentStage.display.qrImageUrl]);

  // ── Derived ───────────────────────────────────────────────────────────────

  // The amount due, as the platform quoted it (S2-09a).
  const total = cart.totals.total;
  const dropOffCartLines = lines.filter((l) => l.dropOff);
  const allLengthsChosen = dropOffCartLines.every((l) => l.dropOff!.lengthChosen);
  const nannyDropOffLines = lines.filter((l) => l.dropOff?.service === 'nanny');
  const allNanniesAssigned = nannyDropOffLines.every((l) => isNannyOnShift(nannyRoster, l.dropOff!.nannyId));
  // SCRUM-1048 — extra food credit is sold online only, as on the counter:
  // on the box lane Pay waits, and says why, until the line is removed or the
  // link is back.
  const extraCreditOffline = lane === 'box' && lines.some((l) => l.extraCredit);
  const canPay =
    lines.some((l) => l.kids + l.adults > 0) && allLengthsChosen && allNanniesAssigned && !extraCreditOffline;

  /**
   * THE PLATFORM LOOKED AT THIS CART AND OBJECTED — SCRUM-366, the rule the
   * F&B and shop stations have carried since SCRUM-342/351/352
   * (`pages/OrderStation.tsx`, `pages/MerchStation.tsx`).
   *
   * `useCartQuote` has carried this all along and this screen never read it:
   * driven with a refusal in the platform's own envelope the phone showed no
   * refusal at all — only the amber "Priced on this till", which it shows for
   * every cart the platform did not price, the ordinary ones included — and
   * Pay ฿2,420 invited the press (SCRUM-352's evidence).
   *
   * While a refusal stands Pay is off. The rule that refused the quote is the
   * rule the commit meets, so the press could only carry the family to the
   * payment screen and fail there. It clears the moment a later quote answers
   * — the moved price re-read, the line taken off — and Pay comes back with it.
   *
   * A FAULT IS NOT THAT: the api breaking, or a proxy answering in its place.
   * Neither is a judgement on this cart, so Pay stays on and the phone sells
   * through the outage on this till's own figures — `QuoteFaultNote` says the
   * platform failed and `PriceSourceNote` beneath it says whose figures are on
   * the screen.
   *
   * A cart the platform was never asked about is a third thing and reaches
   * neither note: `quoteCart` answers that one with this till's figures and a
   * reason rather than rejecting (`api/sales.ts`), so `cart.error` is null and
   * only the source note is drawn.
   */
  const quoteError = cart.error;
  const quoteRefusal = quoteError && quoteError.kind === 'refusal' ? quoteError : null;
  const quoteFault = quoteError && quoteError.kind === 'fault' ? quoteError : null;

  /**
   * Whether Pay opens: a cart this till can complete, that the platform has not
   * refused.
   *
   * The counter stations hang the platform's own words on the disabled button
   * as its `title` (`chargeBlockedReason`, `components/fnb/FnbCart.tsx`), and
   * since SCRUM-372 the panel this screen draws with takes the same sentence
   * (`payBlockedReason`, `components/till/OrderSummary.tsx`), so Pay carries
   * its own reason here too. The blocking note directly above the button still
   * carries the platform's sentence on the screen, which is the part a person
   * at the counter reads — a `title` never appears on a phone held in a hand.
   */
  const payEnabled = canPay && !quoteRefusal;
  const payBlockedReason = lines.length > 0 ? quoteRefusal?.message ?? null : null;

  /**
   * The notes under the total: the same three, in the same order, that the
   * counter's F&B and shop panels draw. One node given to both the Review step
   * and the cart sheet, because they are one tap apart and a refusal that
   * showed on one and not the other would read as two different carts
   * (SCRUM-329 settled the same thing for the tier-claim refusal).
   *
   * All three are drawn only with a cart on the screen. The hook stops asking
   * when the last line is removed and keeps the error it last had
   * (`lib/cartQuote.ts`), so an emptied cart would otherwise still be carrying
   * the refusal of a cart that no longer exists; and an empty cart is never
   * sent for pricing at all, so `PriceSourceNote` on it called the platform's
   * silence a refusal — "did not price this cart" under a ฿0 total (SCRUM-437,
   * the counter's `pages/Till.tsx` draws the same rule). Nothing at all, rather
   * than an empty wrapper, so the panel's spacing has nothing to space.
   */
  const priceNotes =
    lines.length > 0 ? (
      <div className="space-y-2">
        <QuoteRefusalNote error={quoteRefusal} blocking />
        <QuoteFaultNote error={quoteFault} />
        <PriceSourceNote quote={cart.quote} pending={cart.pending} />
        {extraCreditOffline && (
          <p className="flex items-start gap-2 text-xs text-amber-300" data-testid="extra-credit-offline">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{EXTRA_CREDIT_NEEDS_INTERNET}</span>
          </p>
        )}
      </div>
    ) : undefined;

  const displayName = customerNickname.trim() || member?.nickname || '';

  // SCRUM-801 — use the counter's sale writer: only its successful void lets
  // the phone forget the order. A refusal keeps the sale available to resolve.
  const handleCancel = async () => {
    if (cancellingRef.current || completionRetry || saleWriter.state.kind === 'finalising' || !paymentStage.canBack) return;
    const epoch = saleEpochRef.current;
    cancellingRef.current = true;
    setCancelling(true);
    setCancelRefusal(null);
    try {
      const cancelled = await saleWriter.cancel(CANCELLED_AT_THE_TILL);
      if (saleEpochRef.current !== epoch) return;
      if (!cancelled.ok) {
        if (cancelled.closed) {
          const outcome = await preparePaymentSale(epoch, paymentScope);
          if (saleEpochRef.current === epoch && outcome.ok && outcome.written) {
            completeSale(outcome.sale, paymentStage.state.settlements);
          }
          return;
        }
        setCancelRefusal(cancelled.message);
        return;
      }
      resetSale();
    } finally {
      cancellingRef.current = false;
      setCancelling(false);
    }
  };

  // Back-nav behaviour per step
  const canGoBack = (
    ['tickets', 'configure', 'dropoff-config', 'supervision', 'review', 'payment'] as MobileStep[]
  ).includes(mStep) && (mStep !== 'payment' || (!completionRetry && ((paymentStage.canBack && !resumed) || paymentStage.canCancel)));

  const handleBack = async () => {
    switch (mStep) {
      case 'tickets': setMStep('tier'); break;
      case 'configure': handleBackToGrid(); break;
      case 'dropoff-config': handleBackToGrid(); break;
      case 'supervision': setMStep('tickets'); break;
      case 'review': setMStep('tickets'); break;
      case 'payment':
        if (completionRetry) return;
        // A pending gateway QR: Back abandons it and stays at the method choice.
        if (paymentStage.canCancel) { void paymentStage.cancel(); return; }
        if (!paymentStage.canBack) return;
        // SCRUM-774 — a resumed sale has no order step behind it.
        if (resumed) {
          toast({ title: 'The order cannot be changed', description: RESUMED_ORDER_FROZEN });
          return;
        }
        {
          const epoch = saleEpochRef.current;
          const cancelled = await saleWriter.cancel(CANCELLED_AT_THE_TILL);
          if (staffLocked.current || saleEpochRef.current !== epoch) return;
          if (!cancelled.ok) { toast({ title: 'Could not leave payment', description: cancelled.message, variant: 'destructive' }); return; }
          if (cancelled.voided) saleWriter.reset();
        }
        setPendingPaymentMethod(null);
        setMStep('review');
        break;
    }
  };

  // Show the compact cart bar only while building the order
  const showCartBar = (
    ['tier', 'tickets', 'configure', 'dropoff-config', 'supervision'] as MobileStep[]
  ).includes(mStep);

  // ── Step renderers ────────────────────────────────────────────────────────

  const activeLine = lines.find((l) => l.id === activeLineId) ?? null;

  const renderStep = () => {
    switch (mStep) {
      case 'tier':
        return (
          <div className="h-full flex flex-col p-4">
            {/* SCRUM-1225 — the branch's Held sales, above the scroll: "Held sales · N"
                opens the list (resume, void a held one, refund a part-paid one). */}
            <div className="mb-3 shrink-0">
              <HeldSalesButton held={heldDesk.held} onOpen={heldDesk.openList} />
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              <StepCustomerType
                member={member}
                selectedTier={tier ?? getDefaultTier().id}
                onPickTier={handlePickTier}
                onRequestVerify={handleRequestVerify}
                showAllTiers={!!member && showAllTiersFor === member.id}
                onShowAllTiers={() => setShowAllTiersFor(member?.id ?? null)}
              />
            </div>
            {lines.length === 0 && (
              <Button
                variant="outline"
                size="lg"
                className="w-full mt-3 h-14 shrink-0 flex items-center justify-center gap-2 border-primary/40 text-primary hover:bg-primary/5 hover:text-primary"
                onClick={() => setShowRedeemModal(true)}
              >
                <QrCodeIcon className="w-5 h-5" />
                Redeem Online Booking
              </Button>
            )}
          </div>
        );

      case 'tickets':
        return (
          <div className="h-full overflow-y-auto p-4">
            <StepAddTicket
              tier={tier!}
              activeLine={null}
              hasLines={lines.length > 0}
              onSelectTicket={handleSelectTicket}
              onUpdateLine={handleUpdateLine}
              onAddDropOff={() => setShowAddDropOff(true)}
              onBackToGrid={handleBackToGrid}
              onDone={handleDoneAdding}
            />
          </div>
        );

      case 'configure':
        return (
          <div className="h-full overflow-y-auto p-4">
            <StepAddTicket
              tier={tier!}
              activeLine={activeLine}
              hasLines={lines.length > 0}
              onSelectTicket={handleSelectTicket}
              onUpdateLine={handleUpdateLine}
              onAddDropOff={() => setShowAddDropOff(true)}
              onBackToGrid={handleBackToGrid}
              onDone={handleDoneAdding}
            />
          </div>
        );

      case 'dropoff-config':
        if (!activeLine?.dropOff) return null;
        return (
          <div className="h-full overflow-y-auto p-4">
            <DropOffLineConfig
              line={activeLine}
              tier={tier!}
              cartNannyLoads={cartNannyLoadsFor(activeLine.id)}
              onUpdate={handleUpdateDropOffLine}
              onUpdateExtras={handleUpdateDropOffExtras}
              onAssignNannyToAll={handleAssignNannyToAll}
              siblingNanny={siblingNannyFor(activeLine.id)}
              onBackToGrid={handleBackToGrid}
              onDone={handleDropOffLineDone}
            />
          </div>
        );

      case 'supervision':
        return (
          <div className="h-full overflow-y-auto p-4">
            <SupervisionGate
              slots={superSlots}
              parentName={superParentName}
              consentAck={superConsentAck}
              policy={supervisionPolicy}
              acknowledgedConfirmationIds={superAcknowledgedConfirmationIds}
              onUpdateSlot={handleUpdateSlot}
              onToggleWaiver={handleToggleWaiver}
              onBack={() => setMStep('tickets')}
              onContinue={handleMobileSupervisionContinue}
              busy={gateSaving}
              // SCRUM-915 — Continue opens the family's form on this phone.
              continueOpensForm
              contactPhoneProblem={mobileContactProblem}
            />
          </div>
        );

      case 'review':
        return (
          <div className="h-full overflow-y-auto p-4">
            <OrderSummary
              tier={tier}
              customerName={displayName}
              lines={lines}
              activeLineId={activeLineId}
              discounts={discounts}
              manualDiscounts={manualDiscounts}
              onUpdateLine={handleUpdateLine}
              onConfigureLine={handleConfigureLine}
              onRemoveLine={handleRemoveLine}
              onRemoveDiscount={handleRemoveDiscount}
              onApplyPromoCode={handleApplyPromoCode}
              promoError={promoError}
              onAddManualDiscount={() => setShowManualDiscountModal(true)}
              onRemoveManualDiscount={handleRemoveManualDiscount}
              // SCRUM-1048 — not offered while the phone works through the counter's box.
              {...(lane === 'box' ? {} : { onAddExtraCredit: handleAddExtraCredit })}
              onPay={() => setMStep('payment')}
              onCancel={() => void handleCancel()}
              canPay={payEnabled}
              payBlockedReason={payBlockedReason}
              totals={cart.totals}
              priceNote={priceNotes}
              tierClaimRefusal={tierClaimRefusal}
            />
          </div>
        );

      case 'payment':
        return (
          <div className="h-full overflow-y-auto p-4">
            {!completionRetry && <StepPayment
              total={total}
              unpriced={unpricedCartLines(lines).length > 0}
              nothingToPay={saleOwesNothing}
              selectedMethod={pendingPaymentMethod}
              onSelectMethod={handleMobileSelectMethod}
              onComplete={handleCompletePayment}
              onBack={handleBack}
              paymentStage={paymentStage}
              holdControls={
                <HoldSaleButtons
                  holdReason={holdReasons.hold}
                  partPaidReason={holdReasons.partPaid}
                  showPartPaid={partPaidShown(paymentStage.state.partial, paidOnScreen)}
                  onHold={() => heldDesk.openHoldDialog('held')}
                  onSavePartPaid={() => heldDesk.openHoldDialog('part_paid')}
                />
              }
              busy={saleWriter.state.kind === 'writing' || saleWriter.state.kind === 'finalising'}
              busyLabel={saleWriter.state.kind === 'finalising' ? 'Recording the payment…' : undefined}
              notice={
                // SCRUM-1225 — a money press refused because this sale is in Held
                // sales: Resume here and Open Held sales, not only the sentence.
                saleHeldHere ? <SaleHeldNotice desk={heldDesk} />
                : saleWriter.state.kind === 'failed' ? <SaleWriteFailure
                  state={saleWriter.state}
                  onRetry={handleRetrySaleWrite}
                  onDismiss={handleBack}
                />
                  : resumed ? (
                    <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm" data-testid="resumed-held-notice">
                      Resumed from Held sales: <span className="font-semibold">{resumed.held.label}</span>
                      {resumed.held.note ? ` — “${resumed.held.note}”` : ''}.{' '}
                      {resumed.held.paidSatang > 0
                        ? `${bahtLabel(resumed.held.paidSatang)} already paid — take the balance. Bands and the receipt are issued when it is paid.`
                        : 'Take the payment, or hold it again.'}
                    </div>
                  )
                  // SCRUM-372 — a refusal that lands after Review is drawn
                  // here too, before the press rather than after the commit.
                  : payBlockedReason ? <div className="mt-6"><QuoteRefusalNote error={quoteRefusal} /></div>
                    : undefined
              }
            />}
            {completionRetry && (
              <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                <p className="text-sm">Payment is recorded. Complete check-in before issuing this order's receipt and bands.</p>
                {(!tier || !operator || !station) && (
                  <p className="mt-2 text-sm">Restore this order's staff, station and ticket setup to continue.</p>
                )}
                <Button className="mt-3 w-full" onClick={retryLocalCompletion}
                  disabled={completionRetry.epoch !== saleEpochRef.current || completionRetry.scope !== paymentScope}>
                  Complete check-in
                </Button>
              </div>
            )}
            {inlineDisplay && (paymentStage.display.qrPayload || paymentStage.display.qrImageUrl) && (
              <Button variant="outline" className="mt-4 w-full" onClick={() => setHandoffMode('qr')}>
                <QrCodeIcon className="mr-2 h-4 w-4" /> Show payment QR
              </Button>
            )}
          </div>
        );

      case 'done':
        return shownResult ? (
          <div className="flex h-full min-h-0 flex-col">
            <SaleNotSavedNotice state={saleWriter.state} />
            <div className="min-h-0 flex-1">
              <MobileConfirmation sale={shownResult} saleNumber={saleNumber} onNewSale={resetSale} change={saleChange} />
            </div>
          </div>
        ) : null;
    }
  };

  // ── Hand-to-customer overlay content ─────────────────────────────────────

  const renderHandoffContent = () => {
    switch (handoffMode) {
      case 'input':
        return (
          <CustomerDisplay
            stage="input"
            sale={liveSale}
            payment={paymentDisplay}
            phone={customerPhone}
            nickname={customerNickname}
            member={member}
            onPhoneChange={setCustomerPhone}
            onNicknameChange={setCustomerNickname}
            onIdentify={() => {}}
            onCustomerDone={handleCustomerDone}
            fixedPhone={handoffPhoneKept ? customerPhone : undefined}
            contactChannel={customerContactChannel}
            onContactChannelChange={handleCustomerContactChannelChange}
          />
        );
      case 'consent':
        return <PublicConsentCapture key={formVisitor} prompt={mobileForm} busy={gateSaving} onAction={action => takeFamilyForm(action, false)}
          localPhoto={{ saved: () => null, picture: superSlots.find(slot => slot.childPhotoUrl)?.childPhotoUrl,
            capture: url => { if (currentFormVisitor.current === formVisitor) mobileForm.slots.filter(slot => slot.photo).forEach(slot => handleUpdateSlot(slot.id, { childPhotoUrl: url })); } }} />;
      case 'qr':
        return (
          <CustomerDisplay
            stage="payment"
            sale={liveSale}
            payment={paymentDisplay}
            phone={customerPhone}
            nickname={customerNickname}
            member={member}
            onPhoneChange={() => {}}
            onNicknameChange={() => {}}
            onIdentify={() => {}}
            onCustomerDone={() => {}}
          />
        );
      default:
        return null;
    }
  };

  // Keep the sale and payment hooks mounted, without staff controls or the
  // overlays and sheets that would otherwise portal over the lock screen.
  if (locked) return null;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="h-full min-w-0 flex flex-col bg-background overflow-hidden" inert={cancelling} aria-busy={cancelling}>

      {/* A paired customer display, named as the counter till names it (SCRUM-686) */}
      {linkedDisplay.connected.length > 0 && (
        <div className="shrink-0 flex items-center gap-2 px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 text-amber-300 text-xs">
          <Monitor className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {`Display connected: ${linkedDisplay.connected.map((display) => display.name).join(', ')}`}
          </span>
          {windowAvailable && <button type="button" className="min-h-11 rounded-xl border px-3" onClick={() => setWindowSale(saleKeyRef.current)}>Customer screen</button>}
          {/* SCRUM-1041 — the displays paired to this till, each with its own Remove. */}
          {!!linkedDisplay.paired?.length && (
            <button type="button" onClick={() => setDisplaysOpen(true)} data-testid="paired-displays-open"
              className="ml-auto shrink-0 rounded px-1.5 py-0.5 font-medium hover:bg-amber-500/20">
              Displays ({linkedDisplay.paired.length})
            </button>
          )}
        </div>
      )}
      <Dialog open={windowOpen} onOpenChange={open => { if (!open) setWindowSale(null); }}>
        <DialogContent className="flex h-[94dvh] w-[96vw] flex-col overflow-hidden p-3">
          <DialogHeader><DialogTitle>Customer screen</DialogTitle><DialogDescription>
            {activeForm ? 'Help with the details. The parent gives the agreements.' : 'The screen the family sees.'}
          </DialogDescription></DialogHeader>
          <div className="min-h-0 flex-1">
            {activeForm ? <PublicConsentCapture prompt={mobileForm} busy={gateSaving} onAction={() => undefined}
              mirror={{ step: familyStep, photos: Object.fromEntries(superSlots.flatMap(slot => slot.childPhotoUrl ? [[slot.id, slot.childPhotoUrl]] : [])) }}
              staffEdit={{ child: (id, before, after) => { handleUpdateSlot(id, staffConsentSlotChange(superSlots, before, after, mobileCare)); setFormRevision(r => r + 1); },
                guardian: setSuperParentName, phone: changeFormPhone, lineId: setGuardianLineId, channel: changeFormChannel }} /> :
            <div className="h-full" inert><CustomerDisplay stage={displayStage.stage as CustomerStage} sale={liveSale}
              phone={customerPhone} nickname={customerNickname} member={member} payment={paymentDisplay} totals={cart.totals}
              contactChannel={customerContactChannel} onPhoneChange={() => undefined} onNicknameChange={() => undefined}
              onCustomerDone={() => undefined} onIdentify={() => undefined} /></div>}
          </div>
          {activeForm && mobileRows.some(row => row.outcome.needsConsent) && <details className="max-h-48 overflow-auto">
            <summary>Child photos</summary>{mobileRows.filter(row => row.outcome.needsConsent).map(({slot}) =>
              <div key={slot.id}>{slot.name}<CameraCapture value={slot.childPhotoUrl} onCapture={url => handleUpdateSlot(slot.id, { childPhotoUrl: url })}
                onClear={() => handleUpdateSlot(slot.id, { childPhotoUrl: undefined })} /></div>)}</details>}
        </DialogContent>
      </Dialog>
      <PairedDisplaysDialog open={displaysOpen} onOpenChange={setDisplaysOpen} displays={linkedDisplay.paired}
        timeZone={branch.timezone} />
      {linkedDisplay.error && (
        <p role="status" className="shrink-0 bg-amber-100 px-3 py-1.5 text-xs text-amber-950">
          Display connection: {linkedDisplay.error} The team can continue using this screen.
        </p>
      )}

      {displayStage.stage === 'identify' && <IdentifyCoach progress={linkedDisplay.identifyProgress} />}

      {/* Step nav bar (hidden on 'done' — the confirmation is full-page) */}
      {mStep !== 'done' && (
        <div className="shrink-0 flex items-center gap-2 px-3 py-2 border-b bg-card/20">
          {canGoBack ? (
            <button
              type="button"
              onClick={handleBack}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-muted-foreground hover:bg-muted transition-colors shrink-0"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          ) : (
            <div className="w-9 shrink-0" />
          )}

          <div className="flex-1 min-w-0">
            <div className="text-sm font-bold leading-tight truncate">
              {STEP_TITLE[mStep]}
            </div>
            {tier && mStep !== 'tier' && (
              <div className="text-[11px] text-muted-foreground leading-tight">
                {tierLabel(tier)}
              </div>
            )}
          </div>

          {mStep !== 'payment' && lines.length > 0 && (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded shrink-0"
            >
              Cancel
            </button>
          )}
        </div>
      )}

      {cancelRefusal && <TillRefusalNotice message={cancelRefusal}
        onDismiss={() => setCancelRefusal(null)} testId="cancel-refusal" />}

      {/* Step content */}
      <div className="flex-1 min-h-0">
        {renderStep()}
      </div>

      {/* Compact cart bar — shows during ticket-building steps */}
      {showCartBar && (
        <MobileCartSheet
          open={showCartSheet}
          onOpenChange={setShowCartSheet}
          tier={tier}
          customerName={displayName}
          lines={lines}
          activeLineId={activeLineId}
          discounts={discounts}
          manualDiscounts={manualDiscounts}
          onUpdateLine={handleUpdateLine}
          onConfigureLine={handleConfigureLine}
          onRemoveLine={handleRemoveLine}
          onRemoveDiscount={handleRemoveDiscount}
          onApplyPromoCode={handleApplyPromoCode}
          promoError={promoError}
          onAddManualDiscount={() => setShowManualDiscountModal(true)}
          onRemoveManualDiscount={handleRemoveManualDiscount}
          // SCRUM-1048 — not offered while the phone works through the counter's box.
          {...(lane === 'box' ? {} : { onAddExtraCredit: handleAddExtraCredit })}
          onPay={() => {
            setShowCartSheet(false);
            handleDoneAdding();
          }}
          onCancel={() => {
            setShowCartSheet(false);
            void handleCancel();
          }}
          canPay={payEnabled}
          payBlockedReason={payBlockedReason}
          tierClaimRefusal={tierClaimRefusal}
          totals={cart.totals}
          priceNote={priceNotes}
        />
      )}

      {/* Hand-to-customer overlay — the phone's own customer screen. With a
          separate display showing the stage it steps aside (`inlineDisplay`),
          except for consent, which stays on the phone (SCRUM-686). */}
      {handoffMode !== null && (inlineDisplay || handoffMode === 'consent' && !ConsentPromptSchema.safeParse(mobileForm).success) && (() => {
        const cfg = getHandoffCfg(t)[handoffMode];
        return (
          <HandToCustomer
            title={cfg.title}
            subtitle={cfg.subtitle}
            handBackLabel={cfg.handBackLabel}
            onDone={() => {
              // QR hand-back returns to staff; the platform confirms the payment.
              // For consent: return to supervision so staff can tap Continue.
              // For input: advance to review.
              if (handoffMode === 'input') {
                setHandoffMode(null);
                setMStep('review');
              } else {
                setHandoffMode(null);
              }
            }}
            onCancel={() => setHandoffMode(null)}
          >
            {renderHandoffContent()}
          </HandToCustomer>
        );
      })()}

      {/* The contact point with the visitor typing on the paired display: the
          counter's step-4 panel, in the overlay's place (SCRUM-686). */}
      {handoffMode === 'input' && !inlineDisplay && (
        <div className="fixed inset-0 z-50 flex flex-col bg-background text-foreground p-4 overflow-y-auto">
          <StepAwaitCustomer
            phone={customerPhone}
            nickname={customerNickname}
            onBack={() => setHandoffMode(null)}
          />
        </div>
      )}

      {/* ── Shared modals (dialogs rendered in portal, work on mobile) ── */}

      {/* SCRUM-774 — whose sale it is, and an optional note, before it is parked. */}
      <HeldSaleDeskDialog
        desk={heldDesk}
        defaultLabel={resumed?.held.label ?? (customerNickname.trim() || member?.nickname || '')}
        paidSatang={paidOnScreen}
        balanceSatang={paymentStage.state.outstandingSatang}
      />
      {/* SCRUM-1225 — the branch's Held sales in a window, and the window a
          money press refused on a held sale opens. */}
      <HeldSalesWindow desk={heldDesk} timeZone={branch.timezone} />
      <SaleHeldWindow desk={heldDesk} timeZone={branch.timezone} />

      {operator && verifyTier && (
        <VerifyTierModal
          open={showVerifyModal}
          onOpenChange={setShowVerifyModal}
          tier={verifyTier}
          member={member}
          operatorId={operator.id}
          operatorName={operator.name}
          onConfirm={handleVerified}
          onConfirmAtTill={handleConfirmedAtTill}
        />
      )}

      {operator && (
        <ManualDiscountModal
          open={showManualDiscountModal}
          onOpenChange={setShowManualDiscountModal}
          subtotal={lines.reduce((acc, l) => acc + l.lineTotal, 0)}
          lines={lines.map((l) => ({
            id: l.id,
            label: l.extraCredit
              ? `Extra food credit · ${kidLabel(l.extraCredit.kidOrdinal)}`
              : `${l.ticketType.name} · ${l.kids + l.adults} ppl`,
            amount: l.lineTotal,
            components: l.dropOff || l.extraCredit ? undefined : lineDiscountComponents(l),
          }))}
          reasons={getDiscountReasons()}
          operatorId={operator.id}
          operatorName={operator.name}
          onApply={handleApplyManualDiscount}
        />
      )}

      <AddDropOffModal
        open={showAddDropOff}
        onOpenChange={setShowAddDropOff}
        attachedCheckInIds={lines.filter((l) => l.dropOff).map((l) => l.dropOff!.checkInId)}
        onAttach={handleAttachDropOff}
      />

      <RedeemBookingModal
        open={showRedeemModal}
        onOpenChange={(next) => {
          setShowRedeemModal(next);
          if (!next) redeemKeyRef.current = null;
          if (!next) setHandedBooking(null);
        }}
        branchId={apiBranchIdForSlug(branch.id)}
        onConfirm={handleRedeemConfirm}
        scannedBooking={handedBooking}
      />

      {/* Drop-off check-in proposal: shown after a booking with drop-off children is redeemed. */}
      <Dialog
        open={pendingDropOffRegistration !== null}
        onOpenChange={(o) => { if (!o) setPendingDropOffRegistration(null); }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Baby className="w-5 h-5 text-primary" />
              Check in drop-off child{pendingDropOffRegistration && pendingDropOffRegistration.childNames.length > 1 ? 'ren' : ''}?
            </DialogTitle>
            <DialogDescription>
              This booking includes a registered drop-off:{' '}
              <span className="font-medium text-foreground">
                {pendingDropOffRegistration?.childNames.join(', ')}
              </span>
              . Payment is complete.{' '}
              {/* SCRUM-1213 — the board is a manager's: reception is told who checks the child in. */}
              {seesCheckIn(operator)
                ? 'Open the Drop-Off board to confirm the visit photo, assign a nanny where needed and check in without paying again.'
                : 'A manager confirms the visit photo, assigns a nanny where needed and checks in on the Check-in board, without paying again.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-3 pt-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => setPendingDropOffRegistration(null)}
            >
              Skip for now
            </Button>
            {/* SCRUM-1213 — the board is a manager's: the press to open it is theirs too. */}
            {seesCheckIn(operator) && <Button
              className="flex-1"
              onClick={() => {
                if (pendingDropOffRegistration) {
                  navigate('/drop-off');
                  setPendingDropOffRegistration(null);
                }
              }}
            >
              Check in now
            </Button>}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
