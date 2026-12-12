import { CustomerDisplayNotice } from '@/components/shared/CustomerDisplayNotice';
import { holdDisplacedTicket, registerSaleAtDisplacement } from '@/station/occupancy';
import { isNannyOnShift, useLiveNannyRoster } from '@/lib/nannyRoster';
import { clearTicketGateDraft, keepDisplacedTicketGateDraft, readTicketGateDraft, writeTicketGateDraft } from '@/lib/ticketGateDraft';
import { useRecordedPaymentScope } from '@/lib/recordedPaymentScope';
import { formatStoredPhone } from '@/lib/phoneUtils';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { lazyScreen } from '@/pwa/lazyScreen';
import { useLocation } from 'wouter';
import { CustomerTier, CartLine, CheckIn, ContactChannel, Discount, ManualDiscount, MerchItem, Sale, SaleQuotedPricing, TicketType, Member, TierVerification, DropOffServiceType, SelectedAddOn } from '@/types';
import type { DiscountComponentOption } from '@/components/shared/ManualDiscountModal';
import { useStation } from '@/station/StationContext';
import { announceSalePrinting, dispatchPlatformPrinting, dispatchPrintJobs, promptSetupStation, ticketPrintJobs } from '@/lib/printRouting';
import { announceBookingRedemption, redeemBookingOnPlatform, redeemedOutcome } from '@/lib/bookingRedemption';
import { takeCorrectedOrder } from '@/lib/correctedOrder';
import { useAddedSaleLink } from '@/lib/orderAddition';
import { takeBookingRedeemHandoff, takeDropOffHandoff } from '@/lib/dropoffHandoff';
import { customerScreenOnDisplay, useCustomerDisplayPref } from '@/lib/customerDisplayPref';
import { childReviewPatch, useChildReviewSave, useTicketDisplay } from '@/lib/displaySession';
import { useDisplayPhoto } from '@/lib/displayPhoto';
import { ChildReviewPromptSchema, childReviewAge, ConsentActionSchema, ConsentPromptSchema, normalizePhone as memberPhone, consentSlotsComplete, consentActionAllowed,
  childPickupReference, nameIsPhoneNumber, newId, SUPERVISION_ADDITION_REFUSALS,
  EAT_AND_PLAY_NO_DISCOUNT_WORDS, isEatAndPlayCreditRule, oneDiscountHeldWords, orderDiscountsOf, type ChildReviewPrompt, type ConsentFormStep, type ConsentAction, type ConsentPrompt } from '@oto/shared';
import { familyReviewChange, familyReviewChangeLine } from '@/lib/familyReviewChange';
import { careShownFor, displayCareLine, profileCareNote, profileMedicalNote } from '@/lib/displayCareNotes';
import { asksOrderWithIncluded, extraCreditOfSlot, includedCreditTHB, includedTicksDropped, includedTicksDroppedNotice, ordersWithIncluded } from '@/lib/dropOffFoodCredit';
import { addedGatePlace, emptyGatePlace, gateTicketLines, savedChildrenOffForm } from '@/lib/editDetails';
import { useCustomerTheme } from '@/lib/themePref';
import { computeLineTotal, computeLineBreakdown, priceForTier, unpricedCartLines } from '@/lib/pricing';
import { branchTradingDate, resolveRateToday, serverTradingDate } from '@/lib/pricingMode';
import { makeDropOffLine, normalizeDropOffFees, resolveDropOffPricing } from '@/lib/dropoff';
import { resolveGroupRequirements, resolveRequirement, resolveSupervisionOutcome, sortedConfirmations } from '@/lib/supervision';
import {
  GROUP_SALE_TIER,
  buildCampaignLine,
  buildGoldenLine,
  buildGroupLine,
  withGoldenCode,
  goldenCampaignSummary,
  goldenGiftItem,
  groupCampaigns,
  isGoldenLine,
  lineTierFor,
  regularTickets,
  setCampaignShopSale,
  unaccompaniedKids,
  type CampaignGroup,
} from '@/lib/campaigns';
import { merchLineTotal } from '@/lib/cartWire';
import { birthdaySale, useBirthdaySale } from '@/components/parties/booking/birthdaySaleStore';
import { useBirthdayDisplay } from '@/components/parties/booking/useBirthdayDisplay';

// SCRUM-1200 — the birthday booking, drawn inside the till; loaded on the first Birthday Sale press.
// A load that fails (its file gone after a new version) says so with Reload, never a blank till.
const BirthdaySaleFlow = lazyScreen(
  () => import('@/components/parties/booking/BirthdaySaleFlow').then((m) => ({ default: m.BirthdaySaleFlow })),
  { surface: 'birthday-booking', onBack: () => birthdaySale.close() },
);
const BirthdayInlineDisplay = lazyScreen(
  () => import('@/components/parties/booking/BirthdayInlineDisplay').then((m) => ({ default: m.BirthdayInlineDisplay })),
  { surface: 'birthday-booking' },
);
import { CampaignsDoor } from '@/components/till/campaigns/CampaignsDoor';
import { gateChildPatch, saveGateChildren, type HeldWriteKey } from '@/lib/gateChildren';
import { confirmHeldVisit } from '@/lib/visitChildren';
import { gateFailureCause, gateFailureDescription, gateOnlineHold, gateSaleFailure } from '@/lib/gateOnline';
import { buildSale } from '@/lib/sale';
import { withPlatformCredit } from '@/lib/saleCredit';
import { dropOrphanedDiscounts } from '@/lib/manualDiscount';
import { extraCreditAfterGate, followTickets, gateExtraCredit, kidLabel, withExtraCredit } from '@/lib/extraCredit';
import { resolveAutoTier, tierLabel } from '@/lib/membership';
import { createMemberForNumber, nameForNewMember, rateStepSkippedFor } from '@/lib/membershipCheck';
import { welcomedMember } from '@/lib/welcomeMember';
import { savedRateSummary } from '@/lib/tierApproval';
import { confirmTierAtTill } from '@/lib/thaiRateConfirmation';
import { saveDeferredVerification } from '@/lib/deferredTierVerification';
import { missingContactDetail, routeToPayment } from '@/lib/customerContact';
import { payPressAt, stepBehindPayment } from '@/lib/payPress';
import { consentFormPhone, staffConsentSlotChange, visitCareNote, messagingPhoneProblem, staffTicksAgreements, takeConsentAction } from '@/lib/consentForm';
import { consentSlotPhoto, photoWithStaffOnly, staffCameraLine } from '@/lib/consentForm';
import {
  agreementsOnlyForm,
  photoReuseFor,
  prefillGate,
  profileGuardianName,
  slotPhotoState,
  ticketKidsDefault,
  waiverCovers,
  type LastPhotoState,
} from '@/lib/returningFamily';
import { useLockedFamilyFormWatch } from '@/lib/lockedFamilyForm';
import { familyDoneDecision } from '@/lib/consentFinish';
import { FamilyFormNotice, familyFormNotice } from '@/components/till/FamilyFormNotice';
import { rungUpSaleOf, setSaleAtStake, setSaleOpen, setSaleRungUp } from '@/pwa/openSale';
import { getAddOns } from '@/store/catalogStore';
import { refreshSellableStock } from '@/api/stock';
import { cartStockShortfalls, socksInStock } from '@/lib/stockPrecheck';
import { getActiveMerchItems, getDiscountReasons, recordSale, getTicketTypes, getDropOffPricing, getDefaultTier, getSupervisionPolicy, getDiscountByCode, incrementPromoUsage, ensureSaleGrantWallet, issueWalkInBands, type CheckInPaymentInput, type NewEventAttendeeInput } from '@/mockApi';
import { useBranch } from '@/branch/BranchContext';
import { apiCheckinToCheckIn, checkinApi, foodProvisionToWire, photoReuseRefused, photoUrlOf, TILL_NOT_LINKED, waitingStaysOf } from '@/api/checkin';
import { validatePromoCode, resolveFreeItem } from '@/lib/promoVoucher';
import { SavedChildrenReview } from '@/components/shared/SavedChildrenReview';
import { LanguageProvider, tFor, useLanguage, type TFunction } from '@/i18n/LanguageContext';
import { slotPatchFromSavedChild } from '@/lib/savedChildren';
import type { SavedChild } from '@/types';
import { AddAttendeeModal } from '@/components/parties/AddAttendeeModal';
import type { OtoEvent, EventAttendee } from '@/types';
import { StationHeader } from '@/components/shared/StationHeader';
import { seesCheckIn } from '@/lib/checkInAccess';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Monitor, User } from 'lucide-react';

import { useOperator } from '@/auth/OperatorContext';
import { toast } from '@/hooks/use-toast';
import { confirmVisitChildren, membersApi } from '@/api/platform';
import { childrenApi, lookupMember } from '@/api/members';
import { ApiError, isMissingRoute } from '@/api/client';
import {
  typedBookingQr,
  readBookingScan,
  type PlatformBooking,
  type ScannedBooking,
  type RedeemOutcome,
} from '@/api/bookings';
import { apiBranchIdForSlug, reloadTicketTypesFromApi } from '@/api/catalogBridge';
import {
  bandLineOf,
  checkInOnPlatform,
  eventWriteBlocker,
  eventsToday,
  printJobsOf,
  sellOnPlatform,
  useEventPasses,
  type EventWriteIds,
} from '@/api/events';
import { boxSaleIssue } from '@/api/boxSales';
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
import { paymentMethodLabel } from '@/lib/payments';
import { useCartQuote } from '@/lib/cartQuote';
import { useSaleWriter, type SaleWriteInput, type SaleWriteOutcome } from '@/lib/saleWriter';
import { usePaymentStage, type PaymentSettlement } from '@/lib/usePaymentStage';
import { changeToGive, type CashChange } from '@/lib/changeToGive';
import { cartBodyIdentity } from '@/lib/paymentScope';
import { readTabScan, readVoucherScan, useStationScans, type StationScanEvent } from '@/lib/scanChannel';
import { ticketTillTabScanWords } from '@/lib/tabScan';
import { usePageScanRoute } from '@/lib/pageScan';
import { vouchersApi } from '@/api/vouchers';
import {
  CANCELLED_AT_THE_TILL,
  VOUCHER_AFTER_SALE,
  VOUCHER_BEING_PRICED,
  VOUCHER_NOT_COMBINABLE,
  ticketTillRefusesVoucher,
  isVoucherWebLink,
  looksLikeVoucherCode,
  ticketTillVoucherBlock,
  useTillVoucher,
  voucherUnpricedReason,
  type HeldVoucher,
} from '@/lib/tillVoucher';
import {
  IssueVoucherEntry,
  LeftBehindSaleNotice,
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
import { GoldenTicketCard } from '@/components/till/GoldenTicketCard';
import {
  buildGiftTicketLine,
  dropGiftTicketMarks,
  giftTicketDropOffMinAge,
  giftTicketPackage,
  giftTicketRequestEntitlement,
  isGiftTicket,
  placeGiftTicketLine,
  type GiftTicketRequest,
} from '@/lib/giftTicket';
import { PriceSourceNote, SaleNotSavedNotice, SaleWriteFailure } from '@/components/till/SaleWriteStatus';
import { partyPageHref, unpaidSaleReasons, useLeftBehindSales } from '@/lib/leftBehindSale';
import { isPartySettlementDetail, payNamesBalance, rebuildResumedSale, resumedPayLabel } from '@/lib/resumeSale';
import { forgetSaleOnScreen, rememberSaleOnScreen } from '@/lib/saleOnScreen';
import { getSale, newActionId, resumeSupervisionAdditionCharge } from '@/api/history';
import { collectDisplayConsentPhoto } from '@/api/consentPhoto';
import { hasBridgeOrigin } from '@/api/bridge';
import { closedOnBox, EXTRA_CREDIT_NEEDS_INTERNET, laneSale } from '@/api/boxSales';
import { EAT_AND_PLAY_DISCOUNT_OFFLINE, tillDiscountReachesEatAndPlay } from '@/lib/eatAndPlayDiscount';
import { HeldSaleDeskDialog, HeldSalesWindow, HoldSaleButtons, SaleHeldNotice, SaleHeldWindow } from '@/components/till/HeldSales';
import { PairedDisplaysDialog } from '@/components/till/PairedDisplays';
import { bahtLabel, holdButtonReasons, partPaidShown, useHeldSaleDesk, type ResumedHold } from '@/lib/heldSales';
import type { CartQuoteState } from '@/lib/cartQuote';
import { formatVoucherStamp } from '@/lib/tillVoucher';
import { apiChildToSavedChild, apiMemberToMember } from '@/api/mappers';
import { VisitChildrenModal } from '@/components/till/VisitChildrenModal';
import { OrderSummary } from '@/components/till/OrderSummary';
import { StepIdentify } from '@/components/till/StepIdentify';
import { StepCustomerType } from '@/components/till/StepCustomerType';
import { StepAddTicket } from '@/components/till/StepAddTicket';
import { DropOffLineConfig, type DropOffLineUpdate } from '@/components/till/DropOffLineConfig';
import { AddDropOffModal } from '@/components/till/AddDropOffModal';
import { StepAwaitCustomer } from '@/components/till/StepAwaitCustomer';
import { StepPayment } from '@/components/till/StepPayment';
import { StepConfirmation, paidLineOf, useSaleIssue, type CheckedInBand } from '@/components/till/StepConfirmation';
import { ManualDiscountModal } from '@/components/shared/ManualDiscountModal';
import { VerifyTierModal } from '@/components/shared/VerifyTierModal';
import { CustomerDisplay, CustomerStage } from '@/components/till/CustomerDisplay';
import { SupervisionGate, slotAge, type SupervisedSlot } from '@/components/till/SupervisionGate';
import { WristbandLookup } from '@/components/till/WristbandLookup';
import { SupervisionAdditionPayment, type AdditionChargeProgress } from '@/components/till/SupervisionAdditionPayment';
import { goldenAnswerLands, type GoldenLandingView } from '@/lib/goldenLanding';
import { additionFormHeading, foundDropOffPayment, takeSupervisionAdditionHandoff, type FoundChargeForm, type FoundChargeOnTill, type SupervisionAdditionHandoff } from '@/lib/supervisionAddition';
import { FoundDropOffForm } from '@/components/till/FoundDropOffForm';
import { handoffBand, type BandRead } from '@/lib/bandHandoff';
import { ChildPickupLookup } from '@/components/till/ChildPickupLookup';
import { ConsentCapture, ConsentTicksStatus } from '@/components/till/ConsentCapture';
import { PublishSavedPhoto, SavedPhotoButtons } from '@/components/till/GuestPhotoChoice';
import { PublicConsentCapture } from '@/components/till/PublicConsentCapture';
import { FormPhotoControls } from '@/components/till/FormPhotoControls';
import { RedeemBookingModal } from '@/components/till/RedeemBookingModal';
import { KioskDeskPanel } from '@/components/till/KioskDeskPanel';
import { DoorCheckInChoiceModal, type DoorCheckInGroup } from '@/components/till/DoorCheckInChoiceModal';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Baby } from 'lucide-react';
import type { Booking } from '@/types';
import { useSaleLane } from '@/lib/lane';
import { useLanguageChoice } from '@/lib/languageChoice';
import type { SupportedLang } from '@/i18n/types';
import { guestLanguageChoice, guestLanguageFor, withGuestLanguage, type GuestLanguageChoice } from '@/lib/guestLanguage';

/** The code on the till's own stock refusal of a cart (`preparePaymentSale`): no sale was written. */
const TILL_STOCK_REFUSED = 'TILL_STOCK_SHORT';

// Break a ticket line into its discountable component rows (kids/adults/socks/
// each add-on) for the manual-discount picker. Mirrors computeLineBreakdown so
// each component's ฿ base matches what the customer sees on that row.
function lineDiscountComponents(line: CartLine): DiscountComponentOption[] {
  return computeLineBreakdown(line).map((item) => ({
    target:
      item.kind === 'addon'
        ? { kind: 'addon', addOnId: item.key }
        : { kind: item.kind },
    label: item.quantity > 1 ? `${item.label} × ${item.quantity}` : item.label,
    amount: item.subtotal,
  }));
}

/** One empty cart, so a resumed sale does not hand a new array to every render. */
const NO_LINES: readonly CartLine[] = [];

function reviewDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export default function Till() {
  const { operator, locked, offlineUnlock, can, sessionEnded, keptResume, takeKeptResume } = useOperator();
  // The customer's half of the counter only: this page's own staff half stays in English.
  const { lang: customerLang, t: customerT } = useLanguage();
  const staffLocked = useRef(locked);
  staffLocked.current = locked;
  const { station } = useStation();
  const { branch } = useBranch();
  const draftScope = operator && station?.stationId ? JSON.stringify([operator.id, station.stationId, branch.id]) : null;
  const [recovered] = useState(() => readTicketGateDraft(draftScope));
  useEffect(() => { clearTicketGateDraft(); }, []);

  /**
   * S2-09a: the sale ledger writer, and the platform's price for this cart.
   * Declared here so `resetSale` can clear the writer and every screen below
   * reads one set of totals.
   */
  const saleWriter = useSaleWriter();
  // SCRUM-1204 — "Add to this order" from History: the next sale this till finishes is linked to that order.
  // SCRUM-1205 — the order rides on the cart, so its one discount counts.
  const [addToSaleId, setAddToSaleId] = useState<string | null>(null);
  const addedSaleLink = useAddedSaleLink(saleWriter.state, toast, (target) => setAddToSaleId(target?.sourceSaleId ?? null));
  const recordedPayments = useRecordedPaymentScope();
  const completedPaymentRef = useRef<string | null>(null);
  const [completionRetry, setCompletionRetry] = useState<{
    sale: ApiSale;
    settlements: readonly PaymentSettlement[];
    epoch: number;
    scope: string;
  } | null>(null);
  /** SCRUM-1232 — the change to hand back from the completed sale's cash, for its paid screen. */
  const [saleChange, setSaleChange] = useState<CashChange | null>(null);
  /**
   * S2-10b (SCRUM-207) — the Lucky Wheel voucher on this cart: looked up and
   * held by the platform, priced by the quote, used up when the sale is paid
   * (`lib/tillVoucher.ts`). Online only: a till with no connection, or one its
   * box unlocked while the cloud was away, says so before asking anything.
   *
   * A free item off the MENU is the restaurant's: the kitchen makes it and the
   * F&B till's order is what sends the kitchen its ticket, which this counter
   * never sends. So this till says where to take it once the lookup has said
   * what it is, and holds nothing (`isMenuItemVoucher`). A shop product or a
   * ticket extra is handed over here.
   *
   * A sale this screen rang up is the writer's to void when the order changes
   * after Pay (`ownsSale`); a sale the platform names that this screen did not
   * ring up is voided only when staff choose the refusal's offer (C1, M12).
   */
  const tillOffline = (): boolean =>
    (typeof navigator !== 'undefined' && navigator.onLine === false) || offlineUnlock !== null;
  const voucher = useTillVoucher({
    isOffline: tillOffline,
    // SCRUM-1203 — a menu item goes to the restaurant till; a Golden Ticket to Campaigns.
    refuseHere: ticketTillRefusesVoucher,
    ownsSale: saleWriter.ownsSale,
  });
  /** The platform's words when the till's Cancel could not void the sale on screen. */
  const [cancelRefusal, setCancelRefusal] = useState<string | null>(null);
  /** The voucher the last sale used up, for its confirmation screen. */
  const [voucherUsed, setVoucherUsed] = useState<HeldVoucher | null>(null);
  /** The voucher's code as the cart carries it, one stable list per voucher. */
  const voucherCodes = useMemo(
    () => (voucher.held ? [voucher.held.code] : []),
    [voucher.held],
  );
  const [location, navigate] = useLocation();
  const fromPhoneCare = location === '/history/childcare';
  const [step, setStep] = useState<number>(recovered ? 7 : 1);
  /**
   * SCRUM-1203 — what the till's first step shows: Park Admission's phone step
   * (the screen the till rests on, the wizard as before), or the Campaigns
   * list opened from its button there. `campaign` is the campaign this sale came
   * in by: sold with no phone number, and its ticket step offers its tickets.
   */
  const [door, setDoor] = useState<'admission' | 'campaigns'>('admission');
  const [campaign, setCampaign] = useState<CampaignGroup | null>(null);
  const [tier, setTier] = useState<CustomerTier | null>(recovered?.tier ?? null);
  const [lines, setLines] = useState<CartLine[]>(recovered?.lines ?? []);
  const [discounts, setDiscounts] = useState<Discount[]>(recovered?.discounts ?? []);
  const [manualDiscounts, setManualDiscounts] = useState<ManualDiscount[]>(recovered?.manualDiscounts ?? []);
  const [customerPhone, setCustomerPhone] = useState<string>(recovered?.phone ?? '');
  const [customerNickname, setCustomerNickname] = useState<string>(recovered?.nickname ?? '');
  const [customerContactChannel, setCustomerContactChannel] = useState<ContactChannel>(recovered?.channel ?? 'whatsapp');
  // SCRUM-1203 — a till locked with no sale under way unlocks on Park Admission,
  // and its display rests on the language screen meanwhile.
  useEffect(() => {
    if (locked && step === 1) setDoor('admission');
  }, [locked, step]);

  // Changing channel mid-flow both updates the live draft AND, if the person is
  // already an identified member, persists the new preference for next visit
  // (same "save per member" behaviour as saved tier / saved children).
  const handleCustomerContactChannelChange = (channel: ContactChannel) => {
    setCustomerContactChannel(channel);
    // Persist the preference on the API-backed member profile (fire and forget).
    if (member) void membersApi.update(member.id, { preferredChannel: channel }).catch(() => {});
  };
  const [activeLineId, setActiveLineId] = useState<string | null>(null);

  const [member, setMember] = useState<Member | null>(recovered?.member ?? null);
  /**
   * SCRUM-208 — the visit the membership check opened for this cart. Confirming
   * children in `VisitChildrenModal` creates a draft visit; its id rides with
   * the sale so band minting names each child (allergies included). Null on a
   * walk-in or before the check, in which case the sale carries no visit. Reset
   * with the sale and cleared whenever the till looks up a different visitor.
   */
  const [confirmedVisitId, setConfirmedVisitId] = useState<string | null>(recovered?.visitId ?? null);
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [verifyTier, setVerifyTier] = useState<CustomerTier | null>(null);
  // A verification taken before the customer gave their details; saved to a
  // profile once they key in phone + nickname at the input step.
  const [pendingVerification, setPendingVerification] = useState<TierVerification | null>(null);
  /**
   * SCRUM-307 — the platform's record of that same document check, by the
   * action id it was recorded under. The cart carries it so the PLATFORM
   * prices at the verified tier: with no member yet there is nothing for it to
   * read a tier from, and a tier sent in the cart is ignored by design, so
   * without this every Expat and Thai walk-in was quoted at the tourist rate
   * and refused at Pay as `SALE_LINE_PRICE_MISMATCH`.
   */
  const [tierClaimActionId, setTierClaimActionId] = useState<string | null>(recovered?.tierClaim ?? null);

  /**
   * SCRUM-311 — why the discounted rate that was on this screen has gone.
   *
   * Held here rather than read straight off the live quote, because acting on
   * the refusal is what makes it disappear: the moment the till forgets the
   * claim, the next quote names none and answers no refusal. Staff would be
   * left with a cart that had silently reverted to the tourist total and
   * nothing on screen to say why. It clears when the sale does, and when a
   * fresh document check is recorded.
   */
  const [tierClaimRefusal, setTierClaimRefusal] = useState<string | null>(null);

  /**
   * SCRUM-858 — the member staff asked every rate for, on this sale. A
   * returning member with a verified rate in date sees that tier's card
   * alone (`StepCustomerType`); "Show all rates" names them here, for this
   * sale only. Keyed by the member rather than a flag, so another member
   * found by any path starts with their own card again; cleared by a new
   * lookup and by `resetSale`. Nothing is written to the member.
   */
  const [showAllTiersFor, setShowAllTiersFor] = useState<string | null>(null);
  /**
   * SCRUM-1019 — the member whose valid Expat rate took this sale straight
   * to tickets (`rateStepSkippedFor`): the order shows the rate with a
   * "change" link back to the rate step while staff are on tickets. Keyed by
   * the member, as `showAllTiersFor` is; set by every lookup, cleared with
   * the sale.
   */
  const [rateSkippedFor, setRateSkippedFor] = useState<string | null>(null);

  /**
   * SCRUM-885 — the member this till created on this sale (the create-member
   * offer of SCRUM-31, or the event pass's name prompt). The customer side's
   * welcome greets them as a first visit, not as a member the check found
   * (`welcomedMember`). Keyed by the member, so one found by any path is
   * welcomed back as before; cleared by `resetSale`.
   */
  const [createdMemberId, setCreatedMemberId] = useState<string | null>(null);

  const [showManualDiscountModal, setShowManualDiscountModal] = useState(false);
  const [showAddDropOff, setShowAddDropOff] = useState(false);
  const [saleResult, setSaleResult] = useState<Sale | null>(null);
  const [promoError, setPromoError] = useState<string>('');

  /**
   * Tell the shell this till is mid-sale, so a new build is not swapped in
   * under the cart (S2-06; read by src/pwa/ServiceWorkerUpdater.tsx). A cart
   * with lines in it, or a finished sale still on screen waiting to be handed
   * over, both count. A retained visitor also blocks a shell update during
   * staff lock. Sign-out or leaving the till clears the flag on unmount.
   */
  const saleOnScreen = lines.length > 0 || saleResult !== null || voucher.held !== null
    || customerPhone !== '' || customerNickname !== '' || member !== null || step !== 1;
  useEffect(() => {
    setSaleOpen('till', saleOnScreen);
    return () => setSaleOpen('till', false);
  }, [saleOnScreen]);

  /**
   * SCRUM-407 — THE COUNTER TILL'S SALE THROUGH A RELOAD. A staff lock keeps
   * this till mounted (`App.tsx`), so the sale survives it. A reload or a
   * closed tab does not: a sale rung up at Pay is held only in this screen's
   * memory. So while one is rung up and unpaid the browser asks before the
   * page goes, and when the till opens it offers any unpaid sale the platform
   * still holds for this station (`useLeftBehindSales`).
   */
  const rungUpUnpaid =
    saleWriter.state.kind === 'writing' ||
    saleWriter.state.kind === 'committed' ||
    saleWriter.state.kind === 'finalising';
  useEffect(() => {
    if (!rungUpUnpaid) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older engines ask for the property as well as the call.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [rungUpUnpaid]);
  // SCRUM-878 — what a staff session's end keeps for the next sign-in here:
  // a sale with something to lose, never a finished sale or a typed number.
  const saleAtStake = saleResult === null && (rungUpUnpaid || lines.length > 0
    || voucher.held !== null || member !== null || tier !== null);
  useEffect(() => {
    setSaleAtStake('till', saleAtStake);
    return () => setSaleAtStake('till', false);
  }, [saleAtStake]);
  // SCRUM-964 — and which sale is rung up on it now, for the kept sale's offer.
  const rungUpNow = rungUpSaleOf(saleWriter.state);
  useEffect(() => {
    setSaleRungUp('till', rungUpNow);
    return () => setSaleRungUp('till', null);
  }, [rungUpNow]);
  /**
   * SCRUM-774 — which way this till is working: Held sales need the platform.
   * SCRUM-897 — the way the sale on screen works: the platform while the
   * drop-off gate's hold is carried to it (SCRUM-887), whatever the lane says.
   */
  const lane = useSaleLane();
  const leftBehind = useLeftBehindSales({
    branchId: apiBranchIdForSlug(branch.id),
    stationId: station?.stationId ?? null,
    stationName: station?.stationName ?? null,
    accountId: operator?.id ?? null,
    enabled: !locked && can('pos:sale:read'),
    ownsSale: saleWriter.ownsSale,
  });

  /**
   * THE SALE THIS SCREEN RESUMED AFTER A RELOAD — the owner's rule: a sale rung
   * up at this till comes back on its payment screen until it is paid, voided
   * or thrown away. Set by `resumeSale` from the platform's read of the sale
   * (`lib/resumeSale.ts`); its `cart` is the sale's own figures, which stand in
   * for the live quote while it is on screen. Only a sale THIS account rang up
   * at THIS station is resumed (`useLeftBehindSales.resumeId`, `resumable`);
   * any other unpaid sale here is offered the void alone, as before. The
   * order of a resumed sale cannot be changed: Pay it, or Cancel voids it.
   */
  /** The till's stock check refused this cart as the payment step opened (shown beside Confirm). */
  const [entryRefusal, setEntryRefusal] = useState<{ scope: string; message: string } | null>(null);
  const [resumed, setResumed] = useState<{
    saleId: string;
    occurredAt: string;
    cart: CartQuoteState;
    eventPass: boolean;
    /** SCRUM-774 — taken back from Held sales rather than after a reload. */
    held?: ResumedHold;
  } | null>(null);
  const resumingRef = useRef(false);
  const RESUMED_ORDER_FROZEN =
    'This sale was rung up before the page reloaded. Take the payment, or Cancel to void it and ring up a new order.';
  /** Says why, and answers true, when the order on screen is a resumed sale's. */
  const orderFrozen = (): boolean => {
    if (!resumed) return false;
    toast({ title: 'The order cannot be changed', description: RESUMED_ORDER_FROZEN });
    return true;
  };

  // Event-pass flow — selling a flat-priced camp/event entry is self-contained
  // (capture → pay → check-in choice) and never touches the tier cart, so it runs
  // through its own modal rather than the wizard step machine.
  const [eventPassFor, setEventPassFor] = useState<OtoEvent | null>(null);
  // The attendee persisted by the sell step, carried into the later check-in choice.
  const [eventPassAttendee, setEventPassAttendee] = useState<EventAttendee | null>(null);
  // Re-derive active passes whenever the till re-renders after a sale closes.
  const [eventPassesTick, setEventPassesTick] = useState(0);
  // S2-20 E1 — `GET /events/passes` for the branch's trading day: each camp
  // running today and each event today or later, at its flat price.
  const activeEventPasses = useEventPasses(branch.id, eventPassesTick);

  // Member identified for the event-pass pre-fill flow (may differ from the
  // main sale member when selling an event at step 1 before the ticket cart opens).
  const [eventPassPrefilledMember, setEventPassPrefilledMember] = useState<Member | null>(null);

  // "Capture guest name" mini-flow: triggered when staff sell an event pass to an
  // unrecognised phone that has no nickname yet. We need at least a name to create
  // the member record so they're remembered next time.
  const [captureNameFor, setCaptureNameFor] = useState<OtoEvent | null>(null);
  const [captureNameInput, setCaptureNameInput] = useState<string>('');

  // S2-20 E2 — the ids one sale of a pass is made under: minted when the pass
  // form is first sent, kept for every retry of a lost answer (the platform
  // then answers what it made), dropped with the form or after a refusal.
  const eventPassIdsRef = useRef<EventWriteIds | null>(null);
  // S2-20 E3 — the check-in id "Check in now" sends, kept while a retry may replay it.
  const eventPassCheckinIdRef = useRef<string | null>(null);

  const closeEventPass = () => {
    setEventPassFor(null);
    setEventPassAttendee(null);
    setEventPassPrefilledMember(null);
    setEventPassesTick((t) => t + 1);
    eventPassIdsRef.current = null;
    eventPassCheckinIdRef.current = null;
  };

  // Step 1 of the pass flow: create + bill the attendee (at payment confirmation).
  // Returns false so the modal stays put if the sale could not be persisted.
  // S2-20 E2 — on the platform (`sellOnPlatform`): the sale and the child in one
  // transaction, so a refusal here has taken nothing.
  const handleEventPassSell = async (result: {
    input: NewEventAttendeeInput;
    registerProperly: boolean;
    paymentMethod?: string;
    savedChildId?: string;
  }): Promise<boolean> => {
    const ev = eventPassFor;
    if (!ev || !operator) return false;
    const ids = (eventPassIdsRef.current ??= { attendeeId: newId(), saleId: newId(), actionId: newId() });
    const sold = await sellOnPlatform({
      event: ev,
      branchSlug: branch.id,
      stationId: station?.stationId,
      input: result.input,
      registerProperly: result.registerProperly,
      paymentMethod: result.paymentMethod,
      doorFeeTHB: resolveRateToday(ev.entryPriceTHB),
      ids,
      memberId: eventPassPrefilledMember?.id ?? null,
      childId: result.savedChildId ?? null,
    });
    if (!sold.ok) {
      if (!sold.retryable) eventPassIdsRef.current = null;
      toast({ title: 'Could not sell pass', description: sold.message, variant: 'destructive' });
      return false;
    }
    setEventPassAttendee(sold.attendee);
    return true;
  };

  // Step 2: resolve the check-in choice for the already-persisted attendee.
  const handleEventPassCheckIn = async (checkInNow: boolean) => {
    const ev = eventPassFor;
    const attendee = eventPassAttendee;
    if (!ev || !attendee || !operator) {
      closeEventPass();
      return;
    }
    // S2-20 E2 — said when the OTO App has not confirmed the child yet; the
    // roster marks them, and the write is retried from the Failures page.
    const notYetInApp = attendee.syncState && attendee.syncState !== 'synced'
      ? ' The OTO App has not confirmed them yet.'
      : '';
    if (checkInNow) {
      // S2-20 E3 — `checkInSoldPass`, on the platform: the child checked in
      // for today, the kid band (and the parent band) minted and printed at
      // this station, the OTO App told. The ids are the pass's own, so a
      // retry through a dropped connection replays rather than bands twice.
      const outcome = await checkInOnPlatform({
        event: ev,
        attendeeId: attendee.id,
        branchSlug: branch.id,
        stationId: station?.stationId,
        ids: { checkinId: (eventPassCheckinIdRef.current ??= newId()), actionId: newId() },
      });
      if (outcome.ok) {
        eventPassCheckinIdRef.current = null;
        const jobs = printJobsOf(outcome.answer);
        if (jobs.length > 0 || outcome.answer.notes.length > 0) dispatchPlatformPrinting(jobs, outcome.answer.notes);
        const printed = jobs.some((j) => j.status === 'queued' || j.status === 'printed');
        toast({
          title: 'Pass sold — checked in',
          description: `${attendee.name} — ${bandLineOf(outcome.answer)}${printed ? '' : ' · no printer — band not printed'}${notYetInApp}`,
        });
      } else {
        if (!outcome.retryable) eventPassCheckinIdRef.current = null;
        toast({
          title: 'Pass sold',
          description: `${attendee.name} is on the ${ev.title} roster. ${outcome.toast.description}${notYetInApp}`,
        });
      }
    } else {
      toast({
        title: 'Pass sold — left as booked',
        description: `${attendee.name} added to ${ev.title}. Check in later from the roster.${notYetInApp}`,
      });
    }
    closeEventPass();
  };

  // Booking redemption flow
  const [showRedeemModal, setShowRedeemModal] = useState(false);
  // S2-12 round 3 — the booking a scanned QR named: the id a box vouched for,
  // or the raw code this device read, which the platform checks before the
  // dialog shows anything.
  const [scannedBooking, setScannedBooking] = useState<ScannedBooking | null>(null);
  const openScannedBooking = (scan: ScannedBooking) => {
    setScannedBooking(scan);
    setShowRedeemModal(true);
  };
  // One idempotency key per booking per open dialog: a retry after a dropped
  // answer replays the platform's stored redemption instead of being told the
  // booking was already redeemed by this very press.
  const redeemKeyRef = useRef<{ bookingId: string; key: string } | null>(null);
  // Holds a booking's registrationId after the regular guest sale is issued,
  // while waiting for the staff to confirm or skip the drop-off check-in.
  const [pendingDropOffRegistration, setPendingDropOffRegistration] = useState<{
    registrationId: string;
    childNames: string[];
  } | null>(null);
  const [showCustomerDisplay, setShowCustomerDisplay] = useCustomerDisplayPref();
  /** SCRUM-1041 — the list of this till's displays, each with its own Remove. */
  const [displaysOpen, setDisplaysOpen] = useState(false);
  const [customerTheme] = useCustomerTheme();
  const [pendingPaymentMethod, setPendingPaymentMethod] = useState<string | null>(null);

  // Post-payment door check-in choice: drop-off / nanny registrations awaiting a
  // "check in now / leave as booked" decision. The booked play-start time chosen
  // at payment is held in a ref so each "leave as booked" entry records it.
  const [pendingCheckInChoices, setPendingCheckInChoices] = useState<DoorCheckInGroup[] | null>(null);
  /** SCRUM-1059 — the bands "Check in now" issued for the sale on Payment Successful, for its bracelet cards. */
  const [checkedInBands, setCheckedInBands] = useState<{ saleId: string; bands: CheckedInBand[] }>({ saleId: '', bands: [] });
  const bookedScheduledForRef = useRef<string>('');

  // Door-flow supervision gate (step 7): when a ticket sale is unaccompanied
  // (no adults + anonymous kids) staff must name + age each child so the policy
  // can resolve who needs a nanny / drop-off, and the parent gives consent on
  // the customer screen. The whole draft is LIFTED here so both screens read it.
  const [superSlots, setSuperSlots] = useState<SupervisedSlot[]>(recovered?.slots ?? []);
  const [visitOnlyContact, setVisitOnlyContact] = useState(false);
  const [guestEdited, setGuestEdited] = useState<('name' | 'phone')[]>(recovered?.guestEdited ?? []);
  const [superParentName, setSuperParentName] = useState<string>(recovered?.parentName ?? '');
  const [guardianLineId, setGuardianLineId] = useState(recovered?.guardianLineId ?? '');
  const [superParentPhone, setSuperParentPhone] = useState<string>(recovered?.parentPhone ?? '');
  const [superParentContactMethod, setSuperParentContactMethod] = useState<ContactChannel>(recovered?.parentChannel ?? 'whatsapp');
  /**
   * SCRUM-1018 — THE NUMBER IS SHOWN, NOT ASKED (the owner's answer of 19
   * November, replacing the family's tick of SCRUM-857 / SCRUM-863). The forms
   * show the number filled in; only staff change it, on the till (Private
   * child details). No confirmation is asked or sent: the registration's
   * `contactConfirmation` is null.
   *
   * The parent's name on the form comes from the family's profile when the
   * membership check found them (`profileGuardianName`): shown to the family,
   * not asked; staff can still correct it on the till.
   */
  const [superGuardianFromProfile, setSuperGuardianFromProfile] = useState(recovered?.guardianFromProfile ?? false);
  /**
   * SCRUM-1018 — the saved children staff ticked as visiting at the membership
   * check, for this visitor: they become the form's children and the ticket's
   * kids count (`prefillGate`, `ticketKidsDefault`). Null when the check was
   * skipped; cleared by a new lookup and by `resetSale`.
   */
  const [visitingChildIds, setVisitingChildIds] = useState<string[] | null>(recovered?.visiting ?? null);
  /**
   * SCRUM-1018 — each saved child's photo from the last visit at this park,
   * read when the gate opens, for staff's "Still matches" or "Take a new one".
   */
  const [lastPhotos, setLastPhotos] = useState<Record<string, LastPhotoState>>({});
  /**
   * SCRUM-857 — the step the family is on, on the paired display, as their
   * last `fill` said: the till's copy of their screen opens on it for staff.
   * Null when the display (or the station between) does not say: the copy
   * then shows every step, one under the other.
   */
  const [consentFamilyView, setConsentFamilyView] = useState<ConsentPrompt['familyView']>(recovered?.familyView ?? null);
  const [consentFamilyStep, setConsentFamilyStep] = useState<ConsentFormStep | null>(recovered?.familyStep ?? 'children');
  /**
   * SCRUM-943 — the paired display said it cannot take the photo it is asked
   * for: it has no camera, or the camera was refused (its last `fill`). Staff
   * are told, and take the photo on the till.
   */
  const [consentDisplayCamera, setConsentDisplayCamera] = useState<'none' | 'refused' | null>(null);
  const [superConsentAck, setSuperConsentAck] = useState<boolean>(recovered?.consentAck ?? false);
  // Confirmations checklist ticked on the customer screen (admin-configurable,
  // policy.confirmations) — required for ANY unaccompanied registration, not
  // just supervised ones (e.g. an all-9+ group still sees + ticks this).
  const [superAcknowledgedConfirmationIds, setSuperAcknowledgedConfirmationIds] = useState<string[]>(recovered?.confirmations ?? []);
  // Slot ids the parent re-confirmed on the saved-children review step (step 8).
  const [confirmedSavedIds, setConfirmedSavedIds] = useState<string[]>(recovered?.confirmed ?? []);
  const [reviewVisitorId, setReviewVisitorId] = useState(() => recovered?.visitorId ?? crypto.randomUUID());
  const [reviewReferenceDate, setReviewReferenceDate] = useState(() => recovered?.referenceDate ?? reviewDate());
  const [reviewRevision, setReviewRevision] = useState(0);
  /**
   * SCRUM-764 — bumped on every answer the till takes from the customer screen
   * that might leave the screen as it was: the station keeps an answer until
   * the till publishes under a new request, and the screen waits while it does.
   */
  const [displayAnswerRevision, setDisplayAnswerRevision] = useState(0);
  const [reviewStaffOnly, setReviewStaffOnly] = useState(false);
  /**
   * SCRUM-1014 — the last change the family made to who is saved on the
   * paired display (a child removed, a new child named), said to the cashier
   * above the review; and the places whose new child the family named there,
   * so the record the gate writes for it says it came from the display.
   */
  const [reviewDisplayChange, setReviewDisplayChange] = useState<string | null>(null);
  const reviewDisplaySlotsRef = useRef(new Set<string>(recovered?.displaySlots));
  const [consentStaffOnly, setConsentStaffOnly] = useState(recovered?.help ?? false);
  const [staffChecksOpen, setStaffChecksOpen] = useState(false);
  /**
   * SCRUM-1020 — reception's "Edit details" on the drop-off form: add a child, correct details, ticks kept.
   * SCRUM-1220 — also the one staff copy of the form: the "Private child details" button opened the same
   * form and is gone (the owner, 10 December); what only it allowed, the agreement ticks given with the
   * family when the paired display cannot show the form, is given here (`staffGivesTicks`).
   */
  const [editDetailsOpen, setEditDetailsOpen] = useState(false);
  const [customerWindowScope, setCustomerWindowScope] = useState<string | null>(null);
  const [pickup, setPickup] = useState<{ saleId: string; scope: string } | null>(null);
  const [wearer, setWearer] = useState<{ scan: BandRead; scope: string } | null>(null);
  useEffect(() => {
    if (locked || step !== 1 || wearer && wearer.scope !== draftScope) setWearer(null);
  }, [locked, step, wearer, draftScope]);
  const pickupBranch = apiBranchIdForSlug(branch.id);
  useEffect(() => {
    if (locked || pickup && pickup.scope !== draftScope) setPickup(null);
  }, [locked, pickup, draftScope]);
  const openPickup = (saleId: string) => {
    setWearer(null);
    if (!locked && draftScope && pickupBranch && can('pos:sale:read')) setPickup({ saleId, scope: draftScope });
  };
  const [consentCompletedScope, setConsentCompletedScope] = useState<string | null>(null);
  /**
   * SCRUM-857 — THE FAMILY'S DONE MOVES THE SALE ON (the owner's ruling of 8
   * November). While the gate writes the registration on the family's Done,
   * the form they finished stays on their screen as it was, saying it is being
   * saved (`finishing`), instead of opening again while the till works; if the
   * write is refused or cannot be made, the reason is kept here for staff and
   * the family's form opens again saying it was not saved (`notSaved`).
   */
  const [consentFinishing, setConsentFinishing] = useState<Omit<ConsentPrompt, 'kind' | 'requestId'> | null>(null);
  const [consentNotSaved, setConsentNotSaved] = useState<string | null>(null);
  // True once the gate has resolved + converted the anonymous kids, so re-pressing
  // Pay (e.g. after assigning a nanny at step 3) doesn't re-open the gate.
  const [supervisionResolved, setSupervisionResolved] = useState<boolean>(false);

  const dropOffPricing = useMemo(() => resolveDropOffPricing(getDropOffPricing()), []);

  /**
   * S2-13 — the park's nanny roster, from the platform (`GET /checkin/config`):
   * the nanny a drop-off line names is a roster row the check-in records and
   * the band prints. Re-read when the gate opens, so who is on shift is now.
   */
  const { roster: nannyRoster, refreshNannyRoster } = useLiveNannyRoster(branch.id, !locked && !!operator && can('pos:checkin:read'));

  /**
   * S2-13 — the ids this gate writes under, minted once per gate (OD-12): the
   * registration, each supervised child's stay (which is also its drop-off
   * line's id, so the sale line names the stay), each waiver and — SCRUM-871 —
   * each child's record on the guardian's profile. A Continue pressed again
   * after a failure re-sends the same ids, and the platform answers with what
   * already exists rather than registering the family, or a child, twice.
   */
  const gateRegistrationIdRef = useRef<string | null>(recovered?.registration ?? null);
  const gateStayIdsRef = useRef(new Map<string, string>(recovered?.stayIds));
  const gateWaiverIdsRef = useRef(new Map<string, string>(recovered?.waiverIds));
  const gateChildIdsRef = useRef(new Map<string, string>(recovered?.childIds));
  // SCRUM-872 — the slots matched to a saved child by name, for the life of the gate.
  const gateMatchedChildrenRef = useRef(new Map<string, string>(recovered?.matched));
  // SCRUM-1053 — the key each change to a child goes under, for the life of the gate (`gateWriteKey`).
  const gateWriteKeysRef = useRef(new Map<string, HeldWriteKey>(recovered?.writeKeys));
  /** SCRUM-1059 — each gate place drawn from a ticket's children: the ticket and the child's place on it. */
  const gateKidPlacesRef = useRef(new Map<string, { lineId: string; ordinal: number }>(recovered?.places));
  // SCRUM-887 — a gate that has written on the platform finishes there (lib/gateOnline).
  const [gateOnline] = useState(() => gateOnlineHold((words) => toast(words), recovered?.startedOnline === true));
  // Carried to the family's sale; released once it is written, and with the till.
  useEffect(() => {
    if (saleWriter.state.kind === 'written' || saleWriter.state.kind === 'unwritten') gateOnline.endSale();
  }, [saleWriter.state.kind, gateOnline]);
  useEffect(() => () => gateOnline.reset(), [gateOnline]);
  const gateIdFor = (ids: Map<string, string>, slotId: string): string => {
    const known = ids.get(slotId);
    if (known) return known;
    const id = checkinApi.newId();
    ids.set(slotId, id);
    return id;
  };
  /** True while a post-payment check-in choice is being written. */
  const checkInChoiceBusy = useRef(false);

  // Consume a "start corrected order" handoff from the History screen (after a
  // refund). Preloads the tier + lines (with fresh ids) and drops staff at the
  // ticket step to review and re-charge. Runs once on mount.
  useEffect(() => {
    const correction = takeCorrectedOrder();
    if (!correction || correction.kind !== 'ticket') return;
    if (correction.branchId && correction.branchId !== branch.apiId) {
      toast({ title: 'Switch to the original park before correcting this sale', variant: 'destructive' });
      return;
    }
    setMember(correction.member ?? null);
    addedSaleLink.arm(correction.addTo);
    if (correction.notice) toast({ title: correction.addTo ? 'Add to this order' : 'Complete the corrected order', description: correction.notice, duration: 20000 });
    setTier(correction.tier);
    setLines(correction.lines.map((l) => ({ ...l, id: Math.random().toString(36).substring(7) })));
    if (correction.customerPhone) setCustomerPhone(correction.customerPhone);
    if (correction.customerNickname) setCustomerNickname(correction.customerNickname);
    setStep(3);
  }, [branch.apiId, addedSaleLink]);

  // Shared helper: load a drop-off registration into the till as drop-off lines.
  // Used by both the handoff useEffect and the booking redemption "Check in now" flow.
  //
  // S2-09b (SCRUM-204): the parent is looked up on the platform — the member
  // the membership check finds — not in this browser's fixtures. A number the
  // platform does not know loads at the default rate with no member, as
  // before; a lookup that fails says so and loads the same way, as
  // `handleIdentify` does. A Cancel pressed while the lookup is out wins
  // (`saleEpochRef`).
  /**
   * S2-13 — a drop-off line under its STAY's id. The prototype named the line
   * `line-<checkInId>`; the platform's sale line carries the cart line id, and
   * finalisation knows a supervised child's band waits for the check-in choice
   * by finding a stay under that id (`services/bands.ts`). A UUID line id goes
   * to the platform unchanged (`platformId`).
   */
  const stayLine = (args: Parameters<typeof makeDropOffLine>[0]): CartLine => ({
    ...makeDropOffLine(args),
    id: args.ci.id,
  });

  const loadDropOffRegistration = async (registrationId: string) => {
    // The registration is the platform's: its waiting, unpaid children are
    // read back (`waitingStaysOf`), never this browser's store.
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
    const defaultTicket = regularTickets(getTicketTypes())[0] ?? getTicketTypes()[0];
    setMember(found);
    if (phone) setCustomerPhone(phone);
    if (found?.nickname) setCustomerNickname(found.nickname);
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
    setStep(2);
  };

  // Consume a "Check in" handoff from the Drop-Off board (Direction 1). Preloads
  // the registration's registered children as drop-off lines, resolves the
  // parent's member tier by phone, and drops staff at the tier step so they
  // confirm the rate before configuring/paying. Runs once on mount.
  useEffect(() => {
    const registrationId = takeDropOffHandoff();
    if (!registrationId) return;
    void loadDropOffRegistration(registrationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * SCRUM-1204 — ADD DROP-OFF TO A CHILD ALREADY INSIDE. History or a scanned
   * wristband hands the child's band here; the till opens the fresh flow's
   * own Drop-Off form for that one child (customer display, consent, photo,
   * age rules), then takes the fee on a separate charge
   * (`SupervisionAdditionPayment`). The one-child cart is never sold.
   */
  const additionRef = useRef<SupervisionAdditionHandoff | null>(null);
  const [additionCharge, setAdditionCharge] = useState<{
    handoff: SupervisionAdditionHandoff; registrationId: string; checkinId: string; childName: string; nannyCare?: boolean;
    /** Its action id and the charge rung up: kept here so a lock never strands the charge. */
    progress?: AdditionChargeProgress;
  } | null>(null);
  const [additionGatePending, setAdditionGatePending] = useState<string | null>(null);
  const openedHistoryCare = useRef(false);
  const startSupervisionAddition = async (handoff: SupervisionAdditionHandoff) => {
    if (tillOffline()) {
      toast({ title: 'Add Drop-Off', description: SUPERVISION_ADDITION_REFUSALS.offline, variant: 'destructive' });
      return false;
    }
    if (handoff.branchId !== branch.apiId) {
      toast({ title: 'Switch to the park where this ticket was sold', variant: 'destructive' });
      return false;
    }
    // Never over a sale in progress on this till: it is finished or cancelled first.
    if (lines.length > 0 || saleWriter.committed) {
      toast({ title: 'Add Drop-Off', description: 'Finish or cancel the sale on this till first, then add the Drop-Off.', variant: 'destructive' });
      return false;
    }
    resetSale();
    // SCRUM-1203 — the Drop-Off form opens over Park Admission, never the Campaigns list.
    setDoor('admission');
    let guardian: Member | null = null;
    if (handoff.memberId) {
      try {
        guardian = apiMemberToMember((await membersApi.get(handoff.memberId)).member);
      } catch {
        guardian = null;
      }
    }
    additionRef.current = handoff;
    const tickets = getTicketTypes();
    const ticket = tickets.find((t) => handoff.stayHours !== null && t.hours === handoff.stayHours) ?? tickets[0];
    if (!ticket) {
      additionRef.current = null;
      toast({ title: 'Add Drop-Off', description: 'No ticket is set up at this park.', variant: 'destructive' });
      return false;
    }
    const line: CartLine = { id: Math.random().toString(36).substring(7), ticketType: ticket, tier: handoff.tier,
      kids: 1, adults: 0, socks: 0, addOns: [], lineTotal: 0 };
    setMember(guardian);
    setTier(handoff.tier);
    const phone = handoff.customerPhone ?? guardian?.phone ?? '';
    if (phone) setCustomerPhone(phone);
    setLines([line]);
    setActiveLineId(null);
    setSupervisionResolved(false);
    setAdditionGatePending(line.id);
    return true;
  };
  // The form opens on the render that holds the family and the child's place.
  useEffect(() => {
    if (!additionGatePending || !additionRef.current) return;
    const line = lines.find((l) => l.id === additionGatePending);
    if (!line || !tier) return;
    setAdditionGatePending(null);
    openSupervisionGate({ lines, lineId: line.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [additionGatePending, lines, tier]);
  useEffect(() => {
    const handoff = takeSupervisionAdditionHandoff();
    if (handoff) {
      openedHistoryCare.current = true;
      void startSupervisionAddition(handoff).then(opened => {
        if (!opened && fromPhoneCare) navigate('/history');
      });
    } else if (fromPhoneCare && !openedHistoryCare.current) navigate('/history', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // SCRUM-730 — the board's "Check in" for a family who paid online: their
  // booking's redeem dialog, with nothing to charge.
  useEffect(() => {
    const bookingId = takeBookingRedeemHandoff();
    if (bookingId) openScannedBooking({ bookingId });
  }, []);

  /**
   * Which sale the till is on. Bumped by every reset, and captured by anything
   * that goes away and comes back.
   *
   * Saving a tier verified before we knew who the visitor was takes three
   * round trips — look them up, create them, record the evidence — and it was
   * made asynchronous in the same change that made it real. A reviewer found
   * what that opened: staff hand over the display, the visitor keys their
   * number and presses Done, the visitor changes their mind, staff press
   * Cancel and start the next person, and the in-flight promise resolves onto
   * a blank till and sets `member`. The next sale is then built with
   * `memberId: member?.id` and the wallet grant follows that id — the previous
   * visitor's name on this visitor's sale. The price is right, because the
   * tier is re-resolved; the person on the record is wrong.
   */
  const saleEpochRef = useRef(0);
  /**
   * SCRUM-763 — THIS SALE'S NAME ON THE PAIRED DISPLAY. New with every sale
   * (`resetSale`) and with every load of the till, so a cancelled sale on its
   * first screen still reads as the next guest there, and Back to the first
   * screen inside a sale does not. Never the epoch: it starts at 0 on a reload.
   */
  const [firstSaleKey] = useState(() => recovered?.saleKey ?? crypto.randomUUID());
  const saleKeyRef = useRef(firstSaleKey);
  /**
   * SCRUM-1077 — the language the guest chose in this sale, on this till's own
   * customer half or on a paired display, under this sale's name. Saved with
   * the sale for the gate's messages; never the till's own customer language,
   * which carries the staff account's and the last guest's (`lib/guestLanguage.ts`).
   */
  const [guestLanguage, setGuestLanguage] = useState<GuestLanguageChoice | null>(recovered?.guestLanguage ?? null);

  /**
   * WHO THIS CART BELONGS TO, in the platform's own ids — S2-09a (SCRUM-203).
   *
   * Null when this deployment has no platform station or no platform branch for
   * the one on screen (a device still on the prototype's own station setup,
   * which is what a deployment without the fleet routes leaves it on). A sale
   * then cannot be written, and the till says so on the confirmation screen
   * rather than showing a saved-looking sale that only exists in this browser.
   */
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
      customerPhone: customerPhone || member?.phone || null,
      customerNickname: customerNickname || member?.nickname || null,
      accountId: operator.id,
      accountName: operator.name,
      ...(addToSaleId ? { addToSaleId } : {}),
    };
  }, [
    branch.id,
    station?.stationId,
    operator,
    tier,
    tierClaimActionId,
    member,
    customerPhone,
    customerNickname,
    addToSaleId,
  ]);

  /**
   * THE PRICE THE PLATFORM QUOTES FOR THIS CART. Every figure the staff panel,
   * the customer display and the payment screen show comes from here; where the
   * platform could not be asked, `quote.source` says so and the note beside the
   * total says it on the screen.
   *
   * Switched off once the sale is committed: from step 6 the sale's own frozen
   * figures stand, and re-quoting a finished sale could only disagree with the
   * receipt in the visitor's hand.
   */
  const liveCart = useCartQuote({
    // A resumed sale is never re-quoted: the platform's own figures stand
    // (`resumed.cart`), so the quote is asked about nothing while it is on screen.
    lines: resumed ? NO_LINES : lines,
    discounts,
    manualDiscounts,
    identity: cartIdentity,
    enabled: !locked && saleResult === null,
    // S2-10b — the held voucher rides by its code; the platform prices it.
    promoCodes: voucherCodes,
  });
  const cart: CartQuoteState = resumed?.cart ?? liveCart;
  // SCRUM-807: a converted drop-off line needs a fresh platform voucher price.
  // The local estimate cannot be offered as money to take while it is pending.
  const voucherPricePending = voucher.held !== null && cart.quote.source !== 'platform';

  /**
   * L38 — THIS SALE OWES NOTHING: a voucher took it to ฿0, a hand-over prize or
   * a free item is on its own, or a discount covered it. The payment screen
   * then asks for no method ("No payment needed", `StepPayment`), the customer
   * display asks for no money, and the sale is closed with no tender. Read off
   * the figure on screen — the platform's quote, which is what the commit
   * carries as the amount the sale must come to — and never for an unpriced
   * cart, whose ฿0 stands in for a missing price.
   */
  const saleOwesNothing =
    (lines.length > 0 || voucher.held !== null) &&
    cart.totals.total === 0 &&
    unpricedCartLines(lines).length === 0;

  const resetSale = () => {
    saleEpochRef.current += 1;
    saleWriter.reset();
    setResumed(null);
    if (station?.stationId) forgetSaleOnScreen(station.stationId);
    gateOnline.reset();
    // SCRUM-1204 — an "Add to this order" cart that is cancelled links nothing.
    addedSaleLink.clear();
    // SCRUM-1204 — a Drop-Off form for a child already inside never outlives its sale.
    additionRef.current = null;
    saleKeyRef.current = crypto.randomUUID();
    // SCRUM-1077 — the next guest chooses their own; the new name alone would already tell them apart.
    setGuestLanguage(null);
    setCompletionRetry(null);
    setSaleChange(null);
    voucher.reset();
    setVoucherUsed(null);
    setCancelRefusal(null);
    setStep(1);
    // SCRUM-1203 — every new sale starts on Park Admission, the till's resting screen.
    setDoor('admission');
    setCampaign(null);
    setTier(null);
    setLines([]);
    setDiscounts([]);
    setManualDiscounts([]);
    setCustomerPhone('');
    setCustomerNickname('');
    setCustomerContactChannel('whatsapp');
    setActiveLineId(null);
    setSaleResult(null);
    setPendingPaymentMethod(null);
    setPendingCheckInChoices(null);
    setMember(null);
    setCreatedMemberId(null);
    setConfirmedVisitId(null);
    setShowVerifyModal(false);
    setVerifyTier(null);
    setPendingVerification(null);
    // The next visitor is not the one whose document was checked (SCRUM-307).
    setTierClaimActionId(null);
    setTierClaimRefusal(null);
    setShowAllTiersFor(null);
    setSuperSlots([]);
    setVisitOnlyContact(false);
    setGuestEdited([]);
    setSuperParentName('');
    setSuperGuardianFromProfile(false);
    setVisitingChildIds(null);
    setLastPhotos({});
    setSuperConsentAck(false);
    setSuperAcknowledgedConfirmationIds([]);
    setConfirmedSavedIds([]);
    setReviewVisitorId(crypto.randomUUID());
    setReviewReferenceDate(reviewDate());
    setReviewRevision(0);
    setReviewStaffOnly(false);
    setReviewDisplayChange(null);
    reviewDisplaySlotsRef.current = new Set();
    setConsentStaffOnly(false);
    setStaffChecksOpen(false);
    setEditDetailsOpen(false);
    setConsentCompletedScope(null);
    setConsentFinishing(null);
    setConsentNotSaved(null);
    setSupervisionResolved(false);
    // SCRUM-1019 — the next visitor's rate step is theirs to skip or not.
    setRateSkippedFor(null);
  };

  /**
   * RESUME A SALE RUNG UP AT THIS TILL BEFORE THE PAGE RELOADED.
   *
   * The platform's read of the sale (`GET /sales/:id`) is the whole of it:
   * the lines are rebuilt from the ledger rows, the figures are the sale's
   * own, the money already taken on it is read by the payment stage
   * (`resumeSaleId`), and the writer takes the sale over (`saleWriter.adopt`)
   * so Confirm closes it and Cancel voids it exactly as before the reload.
   * The till then goes straight to the payment screen. A sale no longer open
   * — paid or voided since — is not resumed, and the card for it goes.
   * Answers true once the sale is on the payment screen (SCRUM-774: a resume
   * from Held sales keeps its press until it is).
   */
  const resumeSale = async (saleId: string, fromHold?: ResumedHold): Promise<boolean> => {
    const stationId = station?.stationId;
    if (!stationId || !operator || resumingRef.current || locked) return false;
    resumingRef.current = true;
    const epoch = saleEpochRef.current;
    try {
      const detail = await getSale(saleId);
      if (saleEpochRef.current !== epoch) return false;
      const sale = detail.sale;
      if (sale.status !== 'tendering' || sale.stationId !== stationId) {
        leftBehind.dismiss(saleId);
        forgetSaleOnScreen(stationId);
        toast({
          title: 'That sale is no longer open here',
          description:
            sale.status === 'voided' ? 'It has been voided.'
              : sale.status === 'finalised' || sale.status === 'refunded' ? 'It has been paid — find it in the sale list.'
                : sale.status === 'paid' ? 'Its payment is being recorded on another screen.'
                  : 'It was rung up at another till.',
          variant: 'destructive',
        });
        return false;
      }
      // SCRUM-889 — a party's settlement is finished on the party page, never here.
      if (isPartySettlementDetail(detail)) {
        leftBehind.dismiss(saleId);
        toast({ title: 'That sale is a party settlement', description: 'Resume it on the party page.', variant: 'destructive' });
        return false;
      }
      const rebuilt = rebuildResumedSale(detail, {
        ticketTypes: getTicketTypes(),
        addOns: getAddOns(),
        discountByCode: getDiscountByCode,
      });
      if (!rebuilt) {
        leftBehind.dismiss(saleId);
        toast({
          title: 'That sale is not a ticket sale',
          description: 'It was taken at the restaurant or shop counter and is resumed there.',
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
      setResumed({ saleId, occurredAt: sale.occurredAt, cart: rebuilt.cart, eventPass: rebuilt.eventPass, ...(fromHold ? { held: fromHold } : {}) });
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
      setConfirmedVisitId(sale.visitId ?? null);
      setSupervisionResolved(true);
      setPendingPaymentMethod(null);
      setCancelRefusal(null);
      setStep(5);
      leftBehind.dismiss(saleId);
      rememberSaleOnScreen(stationId, saleId);
      if (rebuilt.supervised) {
        toast({
          title: 'Resumed with a supervised child on it',
          description: rebuilt.lines.some(line => line.dropOff)
            ? 'After payment, choose Check in now or Leave as booked.'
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
   * SCRUM-1204 — RESUME, on an Add Drop-Off charge a reload left unpaid here.
   * Any staff member at this till who may add a Drop-Off resumes it, not only
   * the one who rang it up. The charge is read again (the platform says
   * whether it may be resumed now) and goes on from where it stopped, on the
   * SAME charge, with what is already recorded on it counted; nothing new is
   * rung up. Its form saved whole: the add's own payment window. Its photo
   * did not save: the same form asks the photo first (`FoundDropOffForm`),
   * saves it on that form, and only then opens the payment window. A refusal
   * stays on the card in plain words, beside Cancel.
   */
  const [foundChargePaying, setFoundChargePaying] = useState<string | null>(null);
  const [foundChargeRefusal, setFoundChargeRefusal] = useState<{ saleId: string; message: string } | null>(null);
  const [foundChargeForm, setFoundChargeForm] = useState<{ saleId: string; charge: FoundChargeOnTill; form: FoundChargeForm } | null>(null);
  const foundChargeAt = () => ({ branchId: branch.apiId ?? null, stationId: station?.stationId ?? null });
  const resumeFoundDropOffCharge = async (saleId: string) => {
    if (foundChargePaying || additionCharge || foundChargeForm || locked) return;
    const refuse = (message: string) => setFoundChargeRefusal({ saleId, message });
    if (tillOffline()) { refuse('Resuming a Drop-Off needs a connection. Try again when the till is back online.'); return; }
    if (lines.length > 0 || saleWriter.committed) { refuse('Finish or cancel the sale on this till first, then resume the Drop-Off.'); return; }
    setFoundChargePaying(saleId);
    setFoundChargeRefusal(null);
    try {
      const plan = foundDropOffPayment(await getSale(saleId), foundChargeAt());
      if (!plan.ok) { refuse(plan.message); return; }
      if (!station?.stationId) { refuse('Choose this counter, then resume the Drop-Off.'); return; }
      // The platform checks who may resume it and records who did; its refusal stays on the card.
      await resumeSupervisionAdditionCharge(saleId, { actionId: newActionId(), stationId: station.stationId });
      if (plan.form) { setFoundChargeForm({ saleId, charge: plan.charge, form: plan.form }); return; }
      leftBehind.dismiss(saleId);
      setAdditionCharge(plan.charge);
    } catch (err) {
      refuse(err instanceof Error ? err.message : 'The Drop-Off charge could not be read. Try again.');
    } finally {
      setFoundChargePaying(null);
    }
  };
  /** The photo is saved on the SAME form, the charge read again, and only a payable charge opens the payment window. */
  const saveFoundChargePhoto = async (photo: string): Promise<string | null> => {
    const open = foundChargeForm;
    if (!open) return null;
    if (tillOffline()) return 'Saving the photo needs a connection. Try again when the till is back online.';
    try {
      await checkinApi.uploadPhoto(open.charge.registrationId, photo, [open.charge.checkinId]);
      const plan = foundDropOffPayment(await getSale(open.saleId), foundChargeAt());
      if (!plan.ok) {
        setFoundChargeForm(null);
        setFoundChargeRefusal({ saleId: open.saleId, message: plan.message });
        return null;
      }
      if (plan.form) return 'The photo is not on file yet, so the payment cannot be taken. Press Save again in a moment.';
      setFoundChargeForm(null);
      leftBehind.dismiss(open.saleId);
      setAdditionCharge(plan.charge);
      return null;
    } catch (err) {
      return err instanceof Error ? `The photo was not saved: ${err.message}` : 'The photo was not saved. Try again.';
    }
  };

  // The till opened on an unpaid sale this account rang up here: back to its
  // payment screen, while nothing else has been started on this screen.
  useEffect(() => {
    const saleId = leftBehind.resumeId;
    if (!saleId || locked || resumed || step !== 1 || lines.length > 0 || saleWriter.state.kind !== 'idle') return;
    void resumeSale(saleId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per sale the platform names; resumeSale is redefined every render
  }, [leftBehind.resumeId, locked]);
  // SCRUM-964 — a kept sale carried on after this tab reloaded at the sign-in
  // form: no screen held it, so it is opened again from the platform, as above.
  useEffect(() => {
    if (!keptResume || locked || resumed || step !== 1 || lines.length > 0 || saleWriter.state.kind !== 'idle') return;
    takeKeptResume();
    void resumeSale(keptResume);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per kept sale; resumeSale is redefined every render
  }, [keptResume, locked]);

  // Which sale is on this screen's payment step, for the reload that may come:
  // remembered while it is rung up and unpaid, forgotten once it is closed
  // (`resetSale` forgets it when the sale is voided or thrown away). An idle
  // writer forgets nothing: the till opens idle, and what it remembered then
  // is exactly what `useLeftBehindSales` is about to read.
  const rungUpSaleId = saleWriter.state.kind === 'committed' ? saleWriter.state.saleId : null;
  useEffect(() => {
    const stationId = station?.stationId;
    if (!stationId) return;
    if (rungUpSaleId && step === 5) rememberSaleOnScreen(stationId, rungUpSaleId);
    else if (saleWriter.state.kind === 'written') forgetSaleOnScreen(stationId);
  }, [rungUpSaleId, saleWriter.state.kind, step, station?.stationId]);

  // Both the inline harness and a paired display use the same lookup. The
  // separate screen delivers its phone through the station document, with the
  // nickname and channel the family gave beside it (`given`): this screen's
  // own state has not caught up with that answer yet when the lookup runs.
  const identifyPhone = (value: string, given?: { nickname?: string; channel?: ContactChannel }) => {
    const epoch = saleEpochRef.current;
    const nickname = given?.nickname ?? customerNickname;
    const channel = given?.channel ?? customerContactChannel;
    void (async () => {
      const phone = value.trim();
      /** SCRUM-1019 — the member's own document answers the rate step. */
      let skipTier: CustomerTier | null = null;
      try {
        const found = phone ? (await membersApi.lookup(phone)).member : null;
        if (saleEpochRef.current !== epoch) return;
        let mapped = found ? apiMemberToMember(found) : null;
        /**
         * SCRUM-1019 — A NUMBER THE SYSTEM DOES NOT KNOW CREATES THE CUSTOMER
         * BY ITSELF (the owner's answer of 19 November), with the name the
         * family gave on the first screen; staff are not asked whether to
         * create one. With no name given, the number itself is the name until
         * one is given (R1, `nameForNewMember`), so no new-member box is
         * opened for it either. A create that fails says why and leaves that
         * box open, so staff can try again or go on as a walk-in. A sale with
         * no number at all stays a walk-in, exactly as before.
         */
        let createdHere = false;
        const name = !mapped && phone ? nameForNewMember(nickname, phone) : null;
        if (name) {
          try {
            mapped = await createMemberForNumber({ phone, name, channel });
            createdHere = true;
          } catch (err) {
            if (saleEpochRef.current !== epoch) return;
            toast({
              title: "Couldn't create the member",
              description: err instanceof Error ? err.message : 'Unknown error',
              variant: 'destructive',
            });
          }
          if (saleEpochRef.current !== epoch) return;
        }
        // SCRUM-1018 — the children ticked for the last visitor are not this one's.
        setVisitingChildIds(null);
        // A new lookup is a new (or no) visit: the last check's visit must not
        // ride onto this visitor's sale.
        setConfirmedVisitId(null);
        // SCRUM-858 — every rate was asked for the last visitor, not this one.
        setShowAllTiersFor(null);
        setMember(mapped);
        if (mapped && createdHere) {
          // SCRUM-885 — greeted as a first visit, as one staff create is.
          setCreatedMemberId(mapped.id);
          setCustomerPhone(mapped.phone);
          // R1 — a member named by their number is said once, as the number.
          toast({ title: 'Member created',
            description: nameIsPhoneNumber(mapped.nickname) ? mapped.nickname : `${mapped.nickname} · ${mapped.phone}` });
        }
        if (mapped) {
          setTier(resolveAutoTier(mapped));
          if (mapped.preferredChannel) setCustomerContactChannel(mapped.preferredChannel);
          if ((mapped.savedChildren?.length ?? 0) > 0) setShowVisitChildren(true);
          skipTier = rateStepSkippedFor(mapped);
        } else if (phone) {
          // SCRUM-31: nobody found and the create above failed (or the number
          // does not read as one) → the create-member path, as before.
          setOfferCreateMember(true);
        }
        if (skipTier) {
          // SCRUM-1019 — as if staff had pressed the member's one card.
          setTier(skipTier);
          restateLinesToTier(skipTier);
        }
        setRateSkippedFor(skipTier && mapped ? mapped.id : null);
      } catch (err) {
        if (saleEpochRef.current !== epoch) return;
        toast({
          title: 'Membership lookup failed',
          description: err instanceof Error ? err.message : 'Unknown error',
          variant: 'destructive',
        });
        setMember(null);
        setRateSkippedFor(null);
      }
      setStep(skipTier ? 3 : 2);
    })();
  };
  const handleIdentify = () => identifyPhone(customerPhone);
  // SCRUM-762 — there is no walk-in skip here any more: the number is
  // required, for the child's safety, and a family who is not a member goes on
  // at the default rate, exactly as an unknown number always has
  // (`identifyPhone`). The cart carries the number; the platform keeps it on
  // the sale (`pos.sale.customer_phone`) and prints it on the child's band
  // when an adult stays.

  // SCRUM-32 — children re-confirm modal state (opens after a lookup finds
  // saved children); SCRUM-31 — create-member offer when lookup finds nobody.
  const [showVisitChildren, setShowVisitChildren] = useState(false);
  const [offerCreateMember, setOfferCreateMember] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);

  const handleCreateMember = () => {
    const phone = customerPhone.trim();
    const nickname = customerNickname.trim();
    if (!phone || !nickname || createBusy) return;
    setCreateBusy(true);
    void membersApi
      .create({ phone, nickname, preferredChannel: customerContactChannel })
      .then((res) => {
        const mapped = apiMemberToMember(res.member);
        setMember(mapped);
        setCreatedMemberId(mapped.id);
        setCustomerPhone(mapped.phone);
        setTier(resolveAutoTier(mapped));
        setOfferCreateMember(false);
        toast({ title: 'Member created', description: `${mapped.nickname} · ${mapped.phone}` });
      })
      .catch((err) => {
        toast({
          title: "Couldn't create the member",
          description: err instanceof Error ? err.message : 'Unknown error',
          variant: 'destructive',
        });
      })
      .finally(() => setCreateBusy(false));
  };

  /**
   * Sell an event pass from the identify step. We try to identify the customer
   * first so the attendee form can be pre-filled for returning customers:
   *
   *  - Known phone   → member found; carry it into AddAttendeeModal pre-fill.
   *  - Unknown phone + nickname available → create member on the spot, then pre-fill.
   *  - Unknown phone + no nickname yet    → show a mini "enter your name" dialog,
   *                                        then create the member and open the modal.
   *  - No phone at all → open the modal cold (walk-in, no pre-fill).
   */
  const handleSellEventPassFromStep1 = (event: OtoEvent) => {
    // S2-20 E2: what the till can know before the form opens — no platform
    // branch, no connection, no entry price, not a ticket till — is said here,
    // before anybody is asked for a name or a payment (E1 review, finding 2).
    const blocked = eventWriteBlocker(event, {
      branchSlug: branch.id,
      stationId: station?.stationId,
      capabilities: station?.capabilities,
      today: eventsToday(),
    });
    if (blocked) {
      toast(blocked);
      return;
    }
    const phone = customerPhone.trim();
    if (!phone) {
      // No phone entered — open cold.
      setEventPassPrefilledMember(null);
      setEventPassFor(event);
      return;
    }

    // SCRUM-233: asked of the member API, not of this browser's copy of the
    // member list. The in-memory store holds the prototype's six demo
    // families and nobody else, so a real member standing at the counter was
    // answered "not recognised" here and offered registration they already
    // have — while the membership check one step away finds them.
    void (async () => {
      let found: Member | null = null;
      try {
        const res = await membersApi.lookup(phone);
        found = res.member ? apiMemberToMember(res.member) : null;
      } catch (err) {
        toast({
          title: 'Membership lookup failed',
          description: err instanceof Error ? err.message : 'Unknown error',
          variant: 'destructive',
        });
        return;
      }

      if (found) {
        // Recognised member — carry into pre-fill.
        setMember(found);
        setCustomerPhone(found.phone);
        if (found.nickname) setCustomerNickname(found.nickname);
        setEventPassPrefilledMember(found);
        setEventPassFor(event);
        return;
      }

      // Unknown phone — need a name to create the member record.
      const name = customerNickname.trim();
      if (!name) {
        // No nickname yet — prompt staff for it.
        setCaptureNameInput('');
        setCaptureNameFor(event);
        return;
      }
      try {
        const created = apiMemberToMember((await membersApi.create({ phone, nickname: name })).member);
        setMember(created);
        setCreatedMemberId(created.id);
        setCustomerPhone(created.phone);
        setEventPassPrefilledMember(created);
        setEventPassFor(event);
      } catch (err) {
        toast({
          title: "Couldn't create the member",
          description: err instanceof Error ? err.message : 'Unknown error',
          variant: 'destructive',
        });
      }
    })();
  };

  /**
   * Register the guest whose name staff just typed, then open the pass form.
   *
   * SCRUM-233: the same `POST /members` the membership check makes. The
   * prototype wrote this one into browser memory, so "so they're remembered
   * next time" — what the dialog promises — lasted until the page reloaded.
   * A failure says so and keeps the dialog open with the name still in it.
   */
  const [captureNameBusy, setCaptureNameBusy] = useState(false);

  const registerEventPassGuest = () => {
    const event = captureNameFor;
    const name = captureNameInput.trim();
    if (!event || !name || captureNameBusy) return;
    setCaptureNameBusy(true);
    void membersApi
      .create({ phone: customerPhone.trim(), nickname: name, preferredChannel: customerContactChannel })
      .then((res) => {
        const created = apiMemberToMember(res.member);
        setMember(created);
        setCreatedMemberId(created.id);
        setCustomerPhone(created.phone);
        setCustomerNickname(name);
        setEventPassPrefilledMember(created);
        setEventPassFor(event);
        setCaptureNameFor(null);
        setCaptureNameInput('');
      })
      .catch((err: unknown) => {
        toast({
          title: "Couldn't register this guest",
          description: err instanceof Error ? err.message : 'Unknown error',
          variant: 'destructive',
        });
      })
      .finally(() => setCaptureNameBusy(false));
  };

  // Staff confirmed a paid booking in the RedeemBookingModal. The platform
  // does the rest in ONE transaction (S2-12 round 3, `POST /bookings/:id/
  // redeem`): claims the booking, records the regular-guest sale from what the
  // family PAID (drop-off lines are excluded — they get their own check-in
  // flow) with the booking's paid-online tender, mints the wristbands and queues
  // the print jobs. The till then announces the paper exactly as a walk-in sale
  // does, and offers to check in any drop-off children via the existing
  // registration flow.
  //
  // THE CLAIM COMES FIRST, on the server — SCRUM-234. The prototype minted the
  // bands and then asked its in-memory store whether the booking was still
  // unredeemed, which left a losing race holding printed wristbands. The second
  // counter to confirm the same booking is told who redeemed it and when, and
  // nothing has been issued for it.
  //
  // The phone till redeems through the same helpers (`lib/bookingRedemption`).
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

    // The visit reception confirmed for this family names the children on the
    // kids' bands, allergy line included — exactly as a walk-in sale's does.
    const visitId =
      confirmedVisitId && platform.memberId && member?.id === platform.memberId ? confirmedVisitId : undefined;

    // Only a lost answer is retried under the same key; a definite refusal
    // leaves the next press free to ask again fresh.
    const claimed = await redeemBookingOnPlatform(
      platform.id,
      { ...(station?.stationId ? { stationId: station.stationId } : {}), ...(visitId ? { visitId } : {}) },
      redeemKeyRef,
    );
    if (!claimed.ok) return claimed;
    const redeemed = claimed.redeemed;

    // The platform printed the sale when it closed it — the receipt and the
    // signed bands — so the till announces what was queued and where, and what
    // was not printed, as it does for a walk-in sale. S2-12 round 5 — redeemed
    // by this counter's box with the link down: the box printed from its own
    // queue, so only what did not print is said.
    announceBookingRedemption(booking.reference, redeemed);

    // Event passes sold online are checked into their events by the platform's
    // redemption itself (S2-20 E5), with NO re-payment — a child already in is
    // skipped — and `announceBookingRedemption` above said what was checked in
    // and dispatched the bracelets' paper.

    // If the booking has drop-off children, prompt staff to check them in now.
    if (booking.registrationId) {
      const dropOffNames = booking.lines.flatMap((l) => l.dropOff ? [l.dropOff.childName] : []);
      setPendingDropOffRegistration({ registrationId: booking.registrationId, childNames: dropOffNames });
    }

    // On the box lane the dialog stays open on the codes, for reading aloud
    // should a band not print — as an offline sale's confirmation does.
    return redeemedOutcome(redeemed);
  };

  // Re-price every line to a newly-picked tier. Normal lines recompute via
  // computeLineTotal; drop-off lines keep their (tier-independent) service fee
  // but re-price the play ticket. Keeps each line's stamped tier in sync.
  const restateLinesToTier = (t: CustomerTier) => {
    setLines((prev) =>
      normalizeDropOffFees(
        prev.map((l) => {
          // SCRUM-1203 — a campaign ticket with a fixed rate keeps it; every other line as before.
          const lineTier = lineTierFor(l.ticketType, t);
          return {
            ...l,
            tier: lineTier,
            // Drop-off lineTotals are re-derived by normalizeDropOffFees below;
            // an extra food credit line's total is its amount (SCRUM-1048).
            lineTotal: l.dropOff || l.extraCredit ? l.lineTotal : computeLineTotal({ ...l, tier: lineTier }),
          };
        }),
        dropOffPricing,
      ),
    );
  };

  // Pick a tier allowed without fresh proof (tourist or already-verified).
  const handlePickTier = (t: CustomerTier) => {
    setTier(t);
    restateLinesToTier(t);
    setStep(3);
  };

  // Discounted tier with no verification yet — open the proof modal.
  const handleRequestVerify = (t: CustomerTier) => {
    setVerifyTier(t);
    setShowVerifyModal(true);
  };

  // Proof confirmed: apply the tier and advance to ticketing. For an existing
  // member the verification was already stamped in the modal; for a new customer
  // we hold it until they enter their details at the input step.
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
     * fired off — a cart quoted before it lands is quoted at the tourist rate.
     *
     * A refusal stops here with the reason on screen, because a discounted
     * rate the platform has not recorded is one it will not let anybody
     * charge. A deployment with no such route is the exception: there the till
     * prices the cart itself and already says so on the confirmation screen.
     */
    const apiBranchId = apiBranchIdForSlug(branch.id);
    // The sale this check belongs to (SCRUM-313). The modal closes before the
    // claim lands and the order panel's Cancel is live for the round trip; a
    // handler resuming onto a fresh sale would set the tier and the claim id
    // on a family that showed no document. Same guard as handleCustomerDone.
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
    setStep(3);
  };

  /**
   * SCRUM-772 — CONFIRM THAI RATE, with no document (the owner's rule of
   * 6 November 2026: two buttons, and the staff log is the record).
   *
   * One press records the sale's claim — who, the branch, the till and the
   * time from the session — and saves the rate to the member as a document
   * check did: a member now, a walk-in once they give their details
   * (SCRUM-227), which joins the sale already rung up (SCRUM-779). A member
   * who already holds the rate never reaches this step (`StepCustomerType`).
   * `confirmTierAtTill` says why a member's rate is saved through the box
   * when the platform is out of reach and a walk-in's is not.
   *
   * There is no local fallback for a walk-in: a rate the platform has not
   * recorded is one nobody can charge, so a refusal throws back to the modal,
   * which stays open with the reason.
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
    setStep(3);
  };

  /**
   * THE DOCUMENT CHECK BEHIND THIS CART HAS ALREADY PAID FOR A SALE — SCRUM-311.
   *
   * The platform made a claim single-use: it prices one sale, and a second
   * cart naming it is answered with the default tier and a refusal beside the
   * quote. Until this, the till did nothing with that refusal. The screen went
   * on saying EXPAT in the corner and showing the expat prices it had worked
   * out itself, the platform's total quietly landed at the tourist figure, and
   * the first anyone knew was a 409 at Pay with the family already at the
   * counter — the exact shape of the bug SCRUM-307 was raised for, one layer
   * further in.
   *
   * So the till follows the platform: it stops naming a claim that prices
   * nothing, puts the tier back where the platform has it, restates the lines
   * at that rate so the panel's figures and the platform's agree again, and
   * leaves the reason on the panel. What it does NOT do is guess that the
   * document is still good — re-checking it is a decision for the person
   * holding it, and the modal is one press away.
   *
   * `getDefaultTier()` rather than the tier code on the answer: the lines have
   * to be re-priced from the catalogue this device holds, so the tier that
   * does it must be one that catalogue knows. `tierSource === 'default'` is
   * what the platform says it fell back to.
   *
   * WHAT STILL STANDS BETWEEN THIS AND THE COUNTER. The platform only reaches
   * the refusal (`priceCart`, sale.ts:748) if it gets past its line-price
   * reconciliation (sale.ts:682), and it cannot: a till holding the expat rate
   * necessarily disagrees with a platform that has just fallen back to the
   * default one, so the quote is refused 409 SALE_LINE_PRICE_MISMATCH and the
   * answer this reads never arrives. `lineTotalSatang` is optional in the API
   * and omitting it produces the refusal, but `buildCartPayload` always sends
   * it — rightly, it is what stops a stale price being charged. So this
   * handler is correct and driven (see the Jira evidence, which omits that one
   * optional field), and it is not yet what staff meet: until the platform
   * answers a spent claim ahead of the mismatch it raises, the counter keeps
   * the Expat chip and the expat figures, is told only "Priced on this till.
   * The platform did not price this cart.", and meets the 409 at Pay.
   */
  useEffect(() => {
    const refusal = cart.quote.tierClaimRefusal;
    // No claim on this cart means nothing was refused for it — and the guard
    // is also what stops this from running a second time, because forgetting
    // the claim is the first thing it does.
    // SCRUM-865 — for every tier source: a member's own rate still prices the
    // cart, but the commit refuses a cart naming a refused claim, so the claim
    // is forgotten and the reason shown here rather than at Pay. The lines are
    // restated only when the platform fell back to the default rate.
    if (!refusal || !tierClaimActionId) return;
    const fallback = getDefaultTier().id;
    setTierClaimActionId(null);
    setTierClaimRefusal(refusal.message);
    if (cart.quote.tierSource === 'default' && tier && tier !== fallback) {
      setTier(fallback);
      restateLinesToTier(fallback);
    }
    // `restateLinesToTier` closes over the cart it restates and is redefined
    // every render; listing it would re-run this on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.quote.tierClaimRefusal, cart.quote.tierSource, tierClaimActionId, tier]);

  const handleRemoveLine = (id: string) => {
    if (orderFrozen()) return;
    // Removing a line changes the cart composition — re-run supervision if needed.
    setSupervisionResolved(false);
    // Re-normalize after removal: if the removed line was a nanny group's fee
    // owner, the shared fee must re-attach to a surviving sibling (or vanish if
    // the group is now empty) — never silently dropped.
    setLines(prev => {
      const next = normalizeDropOffFees(
        prev.filter(l => l.id !== id),
        dropOffPricing,
      );
      // Drop any manual discounts orphaned by the removal.
      setManualDiscounts(mds => dropOrphanedDiscounts(mds, next));
      return next;
    });
    setActiveLineId(prev => (prev === id ? null : prev));
  };

  /**
   * SCRUM-1048 — staff add extra food credit for one child on an ordinary
   * ticket: its own line on the order, after that ticket (`lib/extraCredit`).
   * The same child again sets the amount; the card's own remove (the corner
   * trash every order card has, `handleRemoveLine`) takes it off, on any lane.
   */
  const handleAddExtraCredit = (ticketLineId: string, kidOrdinal: number, amountTHB: number) => {
    if (orderFrozen()) return;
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

  /**
   * SCRUM-1205 — ONE DISCOUNT PER ORDER, said here before a second one is
   * taken, so a till with no internet never queues a sale the platform would
   * refuse. The list is the platform's (`orderDiscountsOf`); a Golden Ticket or
   * a hand-over voucher is not a discount. And Eat & Play takes none: a
   * discount on the whole order, or on the pass itself, is refused while the
   * order holds one; a line discount on another ticket stands.
   */
  const cartDiscounts = orderDiscountsOf({
    manualDiscounts,
    promoCodes: discounts.map((d) => d.code),
    voucher: voucher.held ? { effectType: voucher.held.view.effect?.type } : null,
  });
  const oneDiscountNote = oneDiscountHeldWords(cartDiscounts);
  const eatAndPlayLineIds = new Set(
    lines.filter((l) => !l.promoItem && l.kids + l.adults > 0 && isEatAndPlayCreditRule(l.ticketType?.creditRule)).map((l) => l.id),
  );

  const handleApplyManualDiscount = (md: ManualDiscount) => {
    if (orderFrozen()) return;
    if (oneDiscountNote) {
      toast({ title: 'One discount per order', description: oneDiscountNote, variant: 'destructive' });
      return;
    }
    if (eatAndPlayLineIds.size > 0 && (md.scope !== 'line' || !md.targetLineId || eatAndPlayLineIds.has(md.targetLineId))) {
      toast({ title: 'Eat & Play takes no discount', description: EAT_AND_PLAY_NO_DISCOUNT_WORDS.replace(' Nothing was saved.', ''), variant: 'destructive' });
      return;
    }
    setManualDiscounts(prev => [...prev, md]);
  };

  const handleRemoveManualDiscount = (id: string) => {
    if (orderFrozen()) return;
    setManualDiscounts(prev => prev.filter(md => md.id !== id));
  };

  /**
   * Validate and apply a promo code entered at the order summary. Rejects with
   * a specific reason (shown inline) if the code is unknown, expired, over limit,
   * inactive, or doesn't apply to anything in the current cart.
   */
  const handleApplyPromoCode = (code: string) => {
    if (orderFrozen()) return;
    // S2-10b — no promo code beside a voucher: the platform's own rule, said
    // here before the code is taken rather than at Pay.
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
    // SCRUM-1205 — a code on an order holding Eat & Play would come off the pass.
    if (promo && promo.type !== 'free_item' && eatAndPlayLineIds.size > 0) {
      setPromoError(EAT_AND_PLAY_NO_DISCOUNT_WORDS.replace(' Nothing was saved.', ''));
      return;
    }
    if (!promo) {
      // A Lucky Wheel voucher typed or scanned into the promo box is never
      // taken as a discount code: its value is the platform's, and it goes on
      // the sale through Redeem voucher.
      setPromoError(
        looksLikeVoucherCode(code)
          ? `"${code.toUpperCase()}" is a Lucky Wheel voucher, not a promo code — use Redeem voucher`
          : `Code "${code.toUpperCase()}" was not found.`,
      );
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
      // Inject the item as a synthetic CartLine at its shelf price so that:
      //  subtotal  = ticket total + item.priceTHB
      //  discount  = item.priceTHB  (pre-resolved into discount.value)
      //  grandTotal = ticket total  (unchanged for the customer)
      // EOD markdown reporting records discountAmount = item.priceTHB.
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
    if (orderFrozen()) return;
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

  /**
   * S2-10b — A VOUCHER CODE, HOWEVER IT ARRIVED: the box's scanner through the
   * station channel, a USB scanner typing into this page, or Redeem voucher.
   * What the till knows before asking is said here, in one sentence; every
   * other answer is the platform's (`lib/tillVoucher.ts`).
   */
  const redeemVoucher = (raw: string): Promise<boolean> => {
    const typed = raw.trim().toUpperCase();
    // One of the park's own discount codes — some have a booth code's shape
    // (SONGKRAN25) — belongs in the promo box, and asking the platform about it
    // as a voucher would count a wrong code against this till.
    // Staging F6 — and a cart with no customer type cannot be priced, so a
    // voucher is refused until one is chosen rather than held on it.
    const blockedBy = ticketTillVoucherBlock({
      typed,
      isPromoCode: Boolean(getDiscountByCode(typed)),
      afterPay: step === 5,
      hasDiscounts: discounts.length > 0,
      tierChosen: tier !== null,
    });
    return voucher.redeem(typed, blockedBy);
  };

  /** A scan — from the box, or from a USB scanner on this computer. */
  const redeemScannedVoucher = (code: string) => {
    if (step === 6) {
      // The finished sale's screen has no cart to put it on.
      toast({ title: VOUCHER_AFTER_SALE, description: isVoucherWebLink(code) ? undefined : code, variant: 'destructive' });
      return;
    }
    void redeemVoucher(code).then((held) => {
      // The order panel is not on screen during the supervision gate.
      if (held && (step === 7 || step === 8)) {
        toast({ title: 'Voucher added to this sale', description: code });
      }
    });
  };
  const handleTicketTabScan = (scan: NonNullable<ReturnType<typeof readTabScan>>) => {
    if (step === 1 && scan.ok && scan.what === 'band' && draftScope && pickupBranch && station?.stationId && !locked) {
      setPickup(null);
      setWearer({ scan, scope: draftScope });
    } else toast(ticketTillTabScanWords(scan));
  };
  useStationScans(locked ? undefined : station?.stationId, (event: StationScanEvent) => {
    if (event.handler === 'child-pickup' && event.codeKind === 'child_pickup' && event.outcome === 'handled'
      && typeof event.detail?.saleId === 'string' && childPickupReference(event.detail.saleId)) {
      openPickup(event.detail.saleId);
      return;
    }
    const code = readVoucherScan(event);
    if (code) redeemScannedVoucher(code);
    // S2-12 round 3 — a family's booking QR, checked on the box: open the
    // redeem flow on that booking. A QR the box refused says why.
    const bookingScan = readBookingScan(event);
    if (bookingScan && 'bookingId' in bookingScan) openScannedBooking({ bookingId: bookingScan.bookingId });
    else if (bookingScan) {
      toast({ title: 'Booking QR not accepted', description: bookingScan.refused, variant: 'destructive' });
    }
    // SCRUM-731 — a wristband or a credit voucher means nothing to this sale, and says so.
    const tabScan = readTabScan(event);
    if (tabScan) handleTicketTabScan(tabScan);
  });
  // SCRUM-766 — a scanner on this device rather than the box's, heard anywhere
  // on the till by the shell's one listener (`lib/pageScan.ts`): a voucher and a
  // booking QR as before, and a wristband or a credit voucher says where it
  // opens, as the box's scan of it does.
  usePageScanRoute(
    {
      childPickup: openPickup,
      tab: handleTicketTabScan,
      voucher: redeemScannedVoucher,
      booking: showRedeemModal
        ? undefined
        : (code) => {
            // Sent whole: only the platform can check this code's signature.
            const qr = typedBookingQr(code);
            if (qr) openScannedBooking({ qr });
          },
    },
    !locked,
  );

  /**
   * S2-10b — THE ORDER PANEL'S CANCEL.
   *
   * A SALE THIS TILL RANG UP THAT TOOK NO MONEY IS VOIDED, voucher or not and ฿0
   * included, with the reason "Cancelled at the till" (`saleWriter.cancel`): it
   * can never be paid, and a voucher it held is free again for the family's
   * next sale. Pay only rings a sale up — nothing is closed or used up until
   * Confirm Payment Received — so on the payment screen this is always a void,
   * never a sale thrown away after it was finished.
   *
   * A void the platform refuses — money taken, which is refunded (later), not
   * voided; a card still on the terminal — leaves the sale on screen with the
   * platform's words: throwing the cart away would leave a sale, and perhaps a
   * voucher, pinned to a screen that no longer mentions it. A sale that turns
   * out to be closed already (its confirm's answer was lost on the way back)
   * goes to its confirmation instead, the way Confirm would have taken it.
   *
   * A cart not rung up lets its voucher go (`DELETE`). Best effort: a hold this
   * till cannot release lapses, and this till takes it over on its next cart.
   * A void also leaves the sale's document check spent (sale-tier.ts), which
   * the next cart's quote says in its own words.
   */
  const handleCancel = async () => {
    // The money is being recorded: its answer decides what shows next.
    if (completionRetry || saleWriter.state.kind === 'finalising' || !paymentStage.canBack) return;
    const epoch = saleEpochRef.current;
    setCancelRefusal(null);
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
    // A voucher still held for a cart that was never rung up is let go; one
    // the void has just freed answers that it is no longer held for it.
    if (voucher.current()) await voucher.release();
    resetSale();
  };

  /**
   * S2-10b — leaving the till with a voucher on a cart that was not rung up lets
   * it go, so a family's voucher is not left "in use" at a screen nobody is
   * looking at. A sale rung up with it keeps it until it is paid or voided.
   */
  const leaveTill = useRef<() => void>(() => undefined);
  leaveTill.current = () => {
    const held = voucher.current();
    if (!held || saleWriter.committed?.id === held.saleId) return;
    void vouchersApi.release(held.saleId, held.view.id).catch(() => undefined);
  };
  useEffect(() => () => leaveTill.current(), []);

  const handleSelectTicket = (ticket: TicketType, options?: { voucherCollected?: boolean }) => {
    if (!tier) return;
    const id = Math.random().toString(36).substring(7);
    // SCRUM-1018 — the kids staff ticked as visiting are the ticket's count.
    // SCRUM-1203 — a campaign ticket at its fixed rate, with its voucher tick;
    // a regular ticket's line is built exactly as before.
    const line: CartLine = ticket.campaign
      ? buildCampaignLine(ticket, tier, { kids: ticketKidsDefault(lines, visitingChildIds), adults: 1 }, id,
        options?.voucherCollected === true)
      : (() => {
          const base = { ticketType: ticket, tier, kids: ticketKidsDefault(lines, visitingChildIds), adults: 1, socks: 0, addOns: [] };
          return { id, ...base, lineTotal: computeLineTotal(base) };
        })();
    setLines(prev => [...prev, line]);
    setActiveLineId(id);
    // The anonymous-kid composition changed — any prior supervision resolution
    // is stale and must re-run before payment.
    setSupervisionResolved(false);
  };

  /**
   * SCRUM-1203 — THE CAMPAIGNS DOOR. A standard campaign goes on to the rate
   * step (or, when its tickets carry a fixed rate, straight to its tickets at
   * the default rate for anything else on the order); a group sale is rung up
   * and taken to payment; Golden Ticket Entry is rung up, and its drop-off opens
   * the Drop-Off form for that child as the Golden Ticket voucher's does.
   */
  const campaignLineId = () => Math.random().toString(36).substring(7);
  // The Campaigns list re-reads the tickets as it opens: a campaign switched off in the Console leaves it at once.
  const [, setCampaignsRead] = useState(0);
  const openCampaignsDoor = () => {
    setDoor('campaigns');
    void reloadTicketTypesFromApi(branch.id).then((read) => { if (read) setCampaignsRead((n) => n + 1); });
  };
  const handleCampaignStandard = (group: CampaignGroup) => {
    setCampaign(group);
    setLines([]);
    setActiveLineId(null);
    setSupervisionResolved(false);
    if (group.fixedTier) {
      setTier(getDefaultTier().id);
      setStep(3);
    } else {
      setStep(2);
    }
  };
  const handleCampaignGroupSale = (group: CampaignGroup, ticket: TicketType, kids: number, voucherCollected: boolean, adults = 0, adultsPay = false) => {
    if (!ticket.campaign) return;
    setCampaign(group);
    setTier(GROUP_SALE_TIER);
    setLines([buildGroupLine(ticket, kids, campaignLineId(), voucherCollected, adults, adultsPay)]);
    setActiveLineId(null);
    setSupervisionResolved(false);
    setStep(5);
  };
  // SCRUM-1203 — where the till is now, for a Golden redeem's late answer.
  const goldenViewRef = useRef<GoldenLandingView | null>(null);
  goldenViewRef.current = { sale: saleEpochRef.current, door, step, lines: lines.length, member, campaign };
  const handleCampaignGolden = (
    group: CampaignGroup,
    ticket: TicketType,
    childAgeYears: number | null,
    /** Sell and enter now: the Golden Ticket itself, rung up on this sale at its price. */
    soldNow: { item: MerchItem; unitTHB: number } | null = null,
    /** SCRUM-1203 — redeemed on the ticket's code: held for this sale, used up when it closes. */
    code: string | null = null,
    /** The code once it is held for this sale: the entry goes on the cart only then. */
    heldCode: string | null = null,
  ) => {
    if (!ticket.campaign) return;
    if (code && !soldNow && !heldCode) {
      const pressed = goldenViewRef.current!;
      void voucher.redeem(code, null, { goldenFromCampaigns: true }).then((held) => {
        if (!held) return;
        // Staff moved on before the platform answered: let the hold go, add nothing.
        const now = { ...goldenViewRef.current!, sale: saleEpochRef.current };
        if (!goldenAnswerLands(pressed, now)) {
          void voucher.release();
          return;
        }
        handleCampaignGolden(group, ticket, childAgeYears, null, null, code);
      });
      return;
    }
    const option = ticket.campaign.goldenOption;
    // A child whose age needs a Nanny goes on: the Drop-Off form gives the
    // child the Nanny Service, included in the ticket.
    const orderTier = tier ?? getDefaultTier().id;
    // Free socks only as far as the shelf holds them: an empty shelf never blocks the entry.
    const built = buildGoldenLine(ticket, orderTier, campaignLineId(), soldNow, socksInStock(getAddOns()));
    const line = heldCode ? withGoldenCode(built) : built;
    const next = [line];
    setCampaign(group);
    setTier(orderTier);
    setLines(next);
    setActiveLineId(null);
    setSupervisionResolved(false);
    setStep(3);
    if (option === 'child_dropoff') {
      openSupervisionGate({ lines: next, lineId: line.id, age: childAgeYears ?? 0 });
    }
  };

  /**
   * SCRUM-1203 — SELL A GOLDEN TICKET from the Campaigns door: the Shop's own
   * sale of the gift item. The item and how many are handed to the Shop, which
   * puts them on a guest sale (no phone, no visit, no wristbands) and takes it
   * to its payment exactly as from its grid: the same price, the same voucher
   * minted and printed, the same revenue line.
   */
  const handleGoldenGiftSale = (item: MerchItem, quantity: number) => {
    setCampaignShopSale({ branchId: apiBranchIdForSlug(branch.id) ?? undefined, item, quantity });
    setDoor('admission');
    navigate('/merch-station');
  };

  /**
   * SCRUM-798 — RING UP THE GOLDEN TICKET the family's way: one Full Day Pass
   * child, the parent on the line when they stay, socks when asked for. A
   * drop-off (a child of 5 or over only) opens the Drop-Off form on the
   * customer display for that child, exactly as a paid drop-off does; the
   * platform prices it all at ฿0 from the voucher.
   */
  const handleRingUpGiftTicket = (request: GiftTicketRequest) => {
    const pkg = giftTicketPackage(voucher.held, getTicketTypes());
    if (!tier || !pkg) return;
    const entitled = giftTicketRequestEntitlement(request, giftTicketDropOffMinAge(voucher.held));
    if (!entitled.ok) {
      toast({ title: 'Golden Ticket', description: entitled.reason, variant: 'destructive' });
      return;
    }
    const existing = lines.find((l) => l.voucherGift && !l.dropOff);
    const giftLine = buildGiftTicketLine(pkg, tier, request, existing?.id ?? Math.random().toString(36).substring(7));
    const next = placeGiftTicketLine(lines, giftLine);
    setLines(next);
    setManualDiscounts((mds) => dropOrphanedDiscounts(mds, next));
    setActiveLineId(null);
    setSupervisionResolved(false);
    if (entitled.dropOff) {
      openSupervisionGate({ lines: next, lineId: giftLine.id, age: request.childAgeYears ?? 0 });
    }
  };

  // SCRUM-798 — the Golden Ticket left the cart: its line is an ordinary one again.
  useEffect(() => {
    if (voucher.held || !lines.some((l) => l.voucherGift)) return;
    setLines((prev) => dropGiftTicketMarks(prev));
  }, [voucher.held, lines]);

  // Attach registered children (from the Add-drop-off picker) as drop-off lines,
  // skipping any already in the cart. New siblings inherit length + service from
  // the first already-configured drop-off child (editable); if none is configured
  // yet they start unconfigured so staff pick a length. `serviceOverride` lets the
  // add-sibling toggle force Drop-off vs Nanny for a freshly-added child.
  const handleAttachDropOff = (
    children: CheckIn[],
    serviceOverride?: DropOffServiceType,
  ) => {
    const activeTier = tier ?? getDefaultTier().id;
    if (!tier) setTier(activeTier);
    // SCRUM-1203 — a regular ticket, never a campaign's option, when the catalogue has one.
    const defaultTicket = regularTickets(getTicketTypes())[0] ?? getTicketTypes()[0];
    setLines((prev) => {
      const present = new Set(
        prev.filter((l) => l.dropOff).map((l) => l.dropOff!.checkInId),
      );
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
    setStep(3);
  };

  // Other drop-off nanny lines in THIS cart per nannyId (excludes the given line)
  // — feeds the picker's load badges. The 1:1 ratio is relaxed, so this is for
  // display/soft-warning only, never a hard block.
  const cartNannyLoadsFor = (lineId: string): Record<string, number> => {
    const loads: Record<string, number> = {};
    for (const l of lines) {
      if (l.id === lineId) continue;
      const nid = l.dropOff?.service === 'nanny' ? l.dropOff.nannyId : undefined;
      if (nid) loads[nid] = (loads[nid] ?? 0) + 1;
    }
    return loads;
  };

  // "Same nanny for all": assign the chosen nanny to every nanny drop-off line.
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

  // Apply a semantic config change to a drop-off line, then re-derive every
  // drop-off line's shared fee + total across the cart. Picking a ticket marks
  // the length chosen; switching to plain drop-off releases any chosen nanny.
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

  // A drop-off child's extras (socks / add-ons) change. Re-run normalizeDropOffFees
  // (not the plain per-line path) so the nested drop-off service fee is preserved
  // and re-priced into lineTotal alongside the new socks/add-ons.
  const handleUpdateDropOffExtras = (
    id: string,
    updates: { socks?: number; addOns?: SelectedAddOn[] }
  ) => {
    setLines((prev) =>
      normalizeDropOffFees(
        prev.map((l) => (l.id === id && l.dropOff ? { ...l, ...updates } : l)),
        dropOffPricing,
      ),
    );
  };

  const handleConfigureLine = (id: string) => {
    if (orderFrozen()) return;
    setActiveLineId(id);
    setStep(3);
  };

  // The nanny already assigned to another drop-off child in the cart (if any) —
  // lets DropOffLineConfig offer a one-tap "same nanny as the others" for a sibling.
  const siblingNannyFor = (lineId: string): { id: string; name: string } | undefined => {
    for (const l of lines) {
      if (l.id === lineId) continue;
      if (l.dropOff?.service === 'nanny' && l.dropOff.nannyId) {
        return { id: l.dropOff.nannyId, name: l.dropOff.nannyName ?? '' };
      }
    }
    return undefined;
  };

  // Finishing one drop-off child should flow straight into the next sibling that
  // still needs configuring (length not set, or nanny service without a nanny).
  // Once every drop-off child is configured, fall back to the ticket grid.
  const handleDropOffLineDone = () => {
    const nextUnconfigured = lines.find(
      (l) =>
        l.id !== activeLineId &&
        l.dropOff &&
        (!l.dropOff.lengthChosen ||
          (l.dropOff.service === 'nanny' && !isNannyOnShift(nannyRoster, l.dropOff.nannyId))),
    );
    if (nextUnconfigured) {
      setActiveLineId(nextUnconfigured.id);
      return;
    }
    handleBackToGrid();
  };

  const handleUpdateLine = (
    id: string,
    updates: Partial<Pick<CartLine, 'kids' | 'adults' | 'socks' | 'addOns'>>
  ) => {
    if (orderFrozen()) return;
    // Editing participants changes the cart composition — re-run supervision.
    setSupervisionResolved(false);
    setLines(prev => {
      const next = prev.flatMap(l => {
        if (l.id !== id) return [l];
        // SCRUM-1203 — a group admission's adults are its accompanying adults,
        // at ฿0; Golden Ticket Entry is one child (and one adult) whatever is
        // pressed. Other lines as before.
        const fixedPeople = !l.dropOff && isGoldenLine(l)
          ? { kids: l.kids, adults: l.adults }
          : {};
        const merged = { ...l, ...updates, ...fixedPeople };
        // A line with no participants is invalid — drop it.
        if (merged.kids + merged.adults === 0) return [];
        return [{ ...merged, lineTotal: computeLineTotal(merged) }];
      });
      // Drop manual discounts orphaned by this edit (removed line, or a
      // component-scoped discount whose component dropped to 0).
      setManualDiscounts(mds => dropOrphanedDiscounts(mds, next));
      return next;
    });
    setActiveLineId(prev => {
      if (prev !== id) return prev;
      const target = lines.find(l => l.id === id);
      if (!target) return prev;
      const kids = updates.kids ?? target.kids;
      const adults = updates.adults ?? target.adults;
      return kids + adults === 0 ? null : prev;
    });
  };

  const dropEmptyActiveLine = () => {
    setLines(prev => {
      const next = prev.filter(l => l.id !== activeLineId || l.kids + l.adults > 0);
      setManualDiscounts(mds => dropOrphanedDiscounts(mds, next));
      return next;
    });
  };

  const handleBackToGrid = () => {
    dropEmptyActiveLine();
    setActiveLineId(null);
  };

  // An unaccompanied ticket sale = no adults but at least one anonymous kid on a
  // regular (non-drop-off) line. Those kids haven't been age-checked, so the
  // supervision policy can't yet say who needs a nanny / drop-off.
  // SCRUM-1203 — a group admission's children (School, International) need no
  // adult and no form, and are left out (`lib/campaigns` unaccompaniedKids).
  const evaluateUnaccompanied = () => unaccompaniedKids(lines);

  // Open the door-flow supervision gate: one editable slot per anonymous kid,
  // remembering which cart line (and ticket) it came from for the conversion.
  // SCRUM-798 — a Golden Ticket's drop-off opens it for the gift's child alone
  // (`only`), on the cart just rung up, with the age staff already asked.
  const openSupervisionGate = (only?: { lines: CartLine[]; lineId: string; age?: number }) => {
    // SCRUM-857 — never while a run of the gate is still writing (the family's
    // Done, or a Continue retried online under SCRUM-887) and staff went Back:
    // opening it again would clear the ids and the online hold that run writes
    // with. Once it lands the sale carries the children and is not gated again.
    if (gateRunningRef.current) {
      toast({
        title: 'Still registering the children',
        description: 'The drop-off form is being saved. Wait a moment, then press again.',
      });
      return;
    }
    const slots: SupervisedSlot[] = [];
    const places = new Map<string, { lineId: string; ordinal: number }>();
    for (const l of only?.lines ?? lines) {
      if (l.dropOff) continue;
      // SCRUM-1203 — a group admission's children are never on the form (`lib/campaigns` isGroupLine).
      if (l.ticketType.campaign?.mode === 'group') continue;
      if (only && l.id !== only.lineId) continue;
      // One place per kid, the full drop-off safety flow for each (the place
      // itself, and why, is `lib/editDetails` emptyGatePlace: SCRUM-1020's
      // "Edit details" adds the same place to an open form).
      for (let i = 0; i < l.kids; i++) {
        slots.push(emptyGatePlace(l, { age: only?.age !== undefined ? String(only.age) : '' }));
        // SCRUM-1059 — extra credit staff added for this child opens their form as already chosen.
        const place = slots[slots.length - 1]!;
        places.set(place.id, { lineId: l.id, ordinal: i });
        const carried = gateExtraCredit(only?.lines ?? lines, l.id, i);
        if (carried) slots[slots.length - 1] = { ...place, ...carried };
      }
    }
    gateKidPlacesRef.current = places;
    // SCRUM-1018 — the parent's name comes from the family's profile when the
    // membership check found them; a first visit is asked it on the form, as
    // before (the prototype started it empty at every gate).
    const profileName = profileGuardianName(member, createdMemberId);
    setVisitOnlyContact(false);
    setGuestEdited([]);
    setSuperParentName(profileName ?? '');
    setSuperGuardianFromProfile(profileName !== null);
    // SCRUM-762 — the drop-off and nanny forms start from the number and the
    // channel given at the start (or the member's own number); that is the
    // registration's contact, never the sale's own number. SCRUM-1018 — the
    // forms show it filled in and only staff change it, on the till.
    setGuardianLineId('');
    setSuperParentPhone(customerPhone.trim() || member?.phone || '');
    setSuperParentContactMethod(customerContactChannel);
    setConsentFamilyView(null);
    setConsentFamilyStep('children');
    setConsentDisplayCamera(null);
    gateRegistrationIdRef.current = null;
    gateStayIdsRef.current = new Map();
    gateWaiverIdsRef.current = new Map();
    gateChildIdsRef.current = new Map();
    gateMatchedChildrenRef.current = new Map();
    gateWriteKeysRef.current = new Map();
    gateOnline.reset();
    refreshNannyRoster();
    setSuperConsentAck(false);
    setSuperAcknowledgedConfirmationIds([]);
    setConfirmedSavedIds([]);
    setReviewVisitorId(crypto.randomUUID());
    setReviewReferenceDate(reviewDate());
    setReviewRevision(0);
    setReviewStaffOnly(false);
    setReviewDisplayChange(null);
    reviewDisplaySlotsRef.current = new Set();
    setConsentStaffOnly(false);
    setStaffChecksOpen(false);
    setEditDetailsOpen(false);
    setConsentCompletedScope(null);
    setConsentFinishing(null);
    setConsentNotSaved(null);
    // The family reviews the prefilled places on the drop-off form itself.
    const saved = member?.savedChildren ?? [];
    const prefill = prefillGate(slots, saved, visitingChildIds);
    setSuperSlots(prefill.slots);
    setConfirmedSavedIds(prefill.confirmedIds);
    setStep(7);
    // SCRUM-1018 — the last photo of each saved child on the form, for staff
    // to compare (a child swapped in at the review is read when it ends).
    setLastPhotos({});
    readLastPhotos(prefill.slots.flatMap((slot) => (slot.savedChildId ? [slot.savedChildId] : [])), {});
  };

  /**
   * SCRUM-1018 — THE LAST VISIT'S PHOTO OF EACH SAVED CHILD, for staff to
   * compare with the child and guardian at the counter ("Still matches" or
   * "Take a new one", on the gate). Read from this park's stays through the
   * same permission check and access log as every stay photo. Online only:
   * offline, or when it cannot be read, the photo is taken as before. A read
   * that lands after the sale moved on is dropped. Only the children on the
   * form are read: every read of a stay photo is access-logged.
   */
  const readLastPhotos = (childIds: readonly string[], known: Readonly<Record<string, LastPhotoState>>) => {
    const platformBranchId = apiBranchIdForSlug(branch.id);
    const epoch = saleEpochRef.current;
    const toRead = [...new Set(childIds)].filter((id) => !known[id]);
    if (!platformBranchId || toRead.length === 0 || tillOffline()) return;
    setLastPhotos((previous) => ({ ...previous,
      ...Object.fromEntries(toRead.map((id) => [id, { status: 'loading' } as LastPhotoState])) }));
    for (const childId of toRead) {
      void (async (): Promise<LastPhotoState> => {
        const { photo } = await checkinApi.lastChildPhoto(childId, platformBranchId);
        if (!photo) return { status: 'none' };
        const url = await photoUrlOf(photo.fileId);
        return url ? { status: 'found', checkinId: photo.checkinId, fileId: photo.fileId, takenAt: photo.takenAt, url } : { status: 'none' };
      })().catch((): LastPhotoState => ({ status: 'none' })).then((state) => {
        if (epoch !== saleEpochRef.current) return;
        setLastPhotos((previous) => (previous[childId] ? { ...previous, [childId]: state } : previous));
      });
    }
  };

  /**
   * SCRUM-1018 — staff's answer on a saved child's last photo: it still
   * matches (the stay reuses that stored photo, by reference, once the
   * registration is written) or a new one is taken today (the capture as
   * before: the family on the display, or staff in Edit details).
   */
  const handlePhotoChoice = (slotId: string, choice: 'matches' | 'new') =>
    setSuperSlots((prev) => prev.map((slot) => {
      const childId = slot.savedChildId;
      const last = childId ? lastPhotos[childId] : undefined;
      if (slot.id !== slotId || !childId || last?.status !== 'found') return slot;
      const lastPhotoChoice = { childId, fromCheckinId: last.checkinId, choice };
      if (choice === 'matches') return { ...slot, childPhotoUrl: last.url, lastPhotoChoice };
      // A photo taken today stays; the reused one is let go.
      const today = slot.childPhotoUrl?.startsWith('data:') ? slot.childPhotoUrl : undefined;
      return { ...slot, childPhotoUrl: today, lastPhotoChoice };
    }));

  const handleUpdateSlot = (id: string, patch: Partial<SupervisedSlot>) =>
    setSuperSlots((prev) => {
      // SCRUM-1020 — a care note changed anywhere but the family's display
      // (staff, or the till's own customer half) is the till's change: the
      // family's mark and their "no allergies" go with it.
      const own = ('allergiesMedical' in patch || 'medicalNotes' in patch) && !('careSource' in patch)
        ? { ...patch, careSource: undefined, careNoneConfirmed: undefined } : patch;
      const next = prev.map((s) => (s.id === id ? { ...s, ...own } : s));
      // A waiver only holds while the child stays waiver-eligible. An age edit
      // (e.g. 6 → 3, which makes the child nanny-required) or losing the covering
      // sibling must auto-clear a now-stale waiver, or effectiveRequirement would
      // silently downgrade a mandatory requirement to 'none'.
      const resolved = resolveGroupRequirements(
        next
          .filter((s) => slotAge(s) !== null)
          .map((s) => ({ id: s.id, age: slotAge(s)! })),
        getSupervisionPolicy(),
      );
      const eligibleById = new Map(resolved.map((r) => [r.id, r.waiverEligible]));
      return next.map((s) =>
        s.waived && !eligibleById.get(s.id) ? { ...s, waived: false } : s,
      );
    });

  // SCRUM-1052 — after a waiver the covering sibling stays on the form,
  // registered at no fee (`optIn`), as the counter did before 19 November:
  // the sale then names a registration and the platform takes it.
  const handleToggleWaiver = (id: string) =>
    setSuperSlots((prev) => prev.map((s) => (s.id === id ? { ...s, waived: !s.waived } : s)));

  /**
   * SCRUM-1020 — "EDIT DETAILS": A CHILD ADDED WHERE THE FORM STANDS (the
   * owner's answer of 19 November). One more place on the open form and one
   * more kid on the ticket line it came from, priced as the ticket grid
   * prices it. Nothing else moves: the places, the family's agreement ticks,
   * their consent and the photos stay (`lib/editDetails`); Back still
   * returns to the cart as before. A saved child only of the family
   * identified here, and only once on the form. Never while the form is
   * being written.
   */
  const handleAddGateChild = (lineId: string, saved?: SavedChild) => {
    if (gateRunningRef.current || orderFrozen()) return;
    const line = gateTicketLines(lines, superSlots).find((l) => l.id === lineId);
    if (!line) return;
    if (saved && (!member?.savedChildren?.some((c) => c.id === saved.id)
      || superSlots.some((s) => s.savedChildId === saved.id))) return;
    handleUpdateLine(line.id, { kids: line.kids + 1 });
    setSuperSlots((prev) => [...prev, addedGatePlace(line, saved)]);
    // As the form's own saved children: staff compare the last visit's photo.
    if (saved) readLastPhotos([saved.id], lastPhotos);
  };

  const handleSupervisionBack = () => {
    if (reviewSave.save.status !== 'idle') return;
    // SCRUM-1204 — leaving the form of a child already inside leaves nothing to sell.
    if (additionRef.current) {
      additionRef.current = null;
      resetSale();
      if (fromPhoneCare) navigate('/history');
      return;
    }
    // Return to the ticket grid to edit the cart; the draft stays in memory and
    // is rebuilt fresh next time the gate opens (supervisionResolved is false).
    setStep(3);
  };

  // --- Saved-children review (step 8) handlers ------------------------------
  // Editing name/age un-confirms the slot so the parent re-confirms the change.
  const handleReviewUpdateSlot = (id: string, patch: Partial<SupervisedSlot>) => {
    if (reviewSave.save.status !== 'idle') return;
    handleUpdateSlot(id, patch);
    setConfirmedSavedIds((prev) => prev.filter((x) => x !== id));
    setReviewRevision(previous => previous + 1);
  };

  /**
   * SCRUM-233 — A CHILD AT THIS GATE IS THE MEMBER'S RECORD, NOT A DRAFT:
   * the gate writes through the member API, as the membership check does.
   * The record it sends, the patch of what changed and the loop that writes
   * each child once live in `lib/gateChildren` (SCRUM-871 / SCRUM-872).
   */

  /** Put a child the API has just answered with back onto the member in hand. */
  const applySavedChild = (child: SavedChild, memberId = member?.id) =>
    setMember((m) => {
      if (!m || m.id !== memberId) return m;
      const children = m.savedChildren ?? [];
      return {
        ...m,
        savedChildren: children.some((c) => c.id === child.id)
          ? children.map((c) => (c.id === child.id ? child : c))
          : [...children, child],
      };
    });

  const reviewOnline = !tillOffline();
  const reviewEpoch = saleEpochRef.current;
  const reviewScope = `${reviewEpoch}:${branch.id}:${station?.stationId ?? ''}:${operator?.id ?? ''}:${member?.id ?? ''}:${reviewVisitorId}`;
  const reviewContext = useRef({ scope: reviewScope, member, slots: superSlots, visitorId: reviewVisitorId, step, online: reviewOnline, staffOnly: reviewStaffOnly, eligible: false });
  reviewContext.current = { scope: reviewScope, member, slots: superSlots, visitorId: reviewVisitorId, step, online: reviewOnline, staffOnly: reviewStaffOnly, eligible: false };
  const reviewSave = useChildReviewSave({
    scope: reviewScope, paused: locked || !reviewOnline,
    isCurrent: (scope, slotId, childId) => {
      const current = reviewContext.current;
      return reviewEpoch === saleEpochRef.current && current.scope === scope && current.step === 8
        && current.slots.some(slot => slot.id === slotId && slot.savedChildId === childId)
        && !!current.member?.savedChildren?.some(child => child.id === childId);
    },
    onSaved: (slotId, child) => {
      if (child) {
        applySavedChild(apiChildToSavedChild(child), reviewContext.current.member?.id);
        const age = child.dateOfBirth ? childReviewAge(child.dateOfBirth, reviewReferenceDate) : child.ageYears;
        handleUpdateSlot(slotId, { name: child.name, dateOfBirth: child.dateOfBirth ?? undefined,
          age: age === null ? '' : String(age) });
      }
      setConfirmedSavedIds(previous => previous.includes(slotId) ? previous : [...previous, slotId]);
      setReviewRevision(previous => previous + 1);
    },
  });

  // "Still correct?" → write any edits back to the saved profile and mark done.
  // The profile is the member's record on the platform; a correction here is
  // the same audited PATCH the membership check makes. A slot nobody edited
  // sends nothing. A failed write leaves the slot UNCONFIRMED and says why —
  // a green tick over a correction that did not land is the fake success this
  // ticket exists to remove.
  const handleConfirmSlot = async (id: string) => {
    if (staffLocked.current || reviewSave.save.status !== 'idle') return false;
    const slot = superSlots.find((s) => s.id === id);
    const age = slot ? slotAge(slot) : null;
    const saved = slot?.savedChildId
      ? member?.savedChildren?.find((c) => c.id === slot.savedChildId)
      : undefined;
    if (!slot?.savedChildId || !saved || age === null || age > 17 || !slot.name.trim()) return false;
    return reviewSave.confirm(id, slot.savedChildId, gateChildPatch(slot, age, saved) ?? {}, crypto.randomUUID());
  };

  // Swap a different saved child into this slot (pre-fill, must re-confirm).
  const handleAssignSaved = (slotId: string, child: SavedChild) => {
    if (reviewSave.save.status !== 'idle') return;
    if (superSlots.some(slot => slot.id !== slotId && slot.savedChildId === child.id)) return;
    handleUpdateSlot(slotId, slotPatchFromSavedChild(child));
    setConfirmedSavedIds((prev) => prev.filter((x) => x !== slotId));
    setReviewRevision(previous => previous + 1);
  };

  // Drop the saved-profile link and blank the slot — entered fresh as a new child.
  const markSlotNew = (slotId: string) => {
    setReviewRevision(previous => previous + 1);
    handleUpdateSlot(slotId, {
      savedChildId: undefined,
      name: '',
      age: '',
      dateOfBirth: undefined,
      allergiesMedical: '',
      foodRestrictions: '',
      // SCRUM-1018 — the last photo was the saved child's, not the new one's.
      lastPhotoChoice: undefined,
    });
    setConfirmedSavedIds((prev) => prev.filter((x) => x !== slotId));
  };
  // Pressed here, on the till: staff take the review over from the display.
  const handleMarkNew = (slotId: string) => {
    if (reviewSave.save.status !== 'idle') return;
    setReviewStaffOnly(true);
    markSlotNew(slotId);
  };

  /**
   * SCRUM-337 — "Remove from saved" takes the child off the member's record.
   *
   * It used to call the prototype's in-memory removal and then re-read the
   * member from that same copy. For a member the API answered with, that copy
   * holds nothing: the read came back undefined, the till lost the member it
   * was holding mid-visit, and the child was never removed from anything. The
   * button said "removed" and the next lookup found the child still there.
   *
   * This is the audited archive route instead, and the member stays in hand
   * the way `handleConfirmSlot` keeps it — the child is dropped from the copy
   * on screen rather than re-fetched from a store that does not have it.
   *
   * A failed call changes nothing: the child stays in the list and in its
   * slot, and the toast says so. Blanking the slot over a removal that did not
   * land is the same fake success the Confirm button was fixed for.
   */
  const handleRemoveSaved = (slotId: string, childId: string) => {
    if (reviewSave.save.status !== 'idle') return;
    const scope = reviewContext.current.scope;
    const memberId = reviewContext.current.member?.id;
    const currentRemoval = () => reviewEpoch === saleEpochRef.current && reviewContext.current.scope === scope
      && reviewContext.current.member?.id === memberId
      && reviewContext.current.slots.some(slot => slot.id === slotId && slot.savedChildId === childId);
    if (!memberId || !currentRemoval()) return;
    void childrenApi
      .archive(childId)
      .then(() => {
        if (!currentRemoval()) return;
        setMember((m) =>
          m?.id === memberId
            ? { ...m, savedChildren: (m.savedChildren ?? []).filter((c) => c.id !== childId) }
            : m,
        );
        handleMarkNew(slotId);
      })
      .catch((err: unknown) => {
        if (!currentRemoval()) return;
        toast({
          title: "Couldn't remove this child",
          description: `${err instanceof Error ? err.message : 'Unknown error'} They are still on the member's saved list.`,
          variant: 'destructive',
        });
      });
  };

  /**
   * SCRUM-1014 — THE FAMILY'S OWN "REMOVE FROM SAVED", PRESSED ON THE PAIRED
   * CUSTOMER DISPLAY (the owner's ruling of 19 November). As the prototype's
   * customer screen does it: the saved child comes off the family's record
   * and the place is emptied for a new child. Carried out here, by the same
   * audited archive as the button above, with the audit row naming the
   * customer display of this station; the cashier is told on this screen.
   * A removal that did not land changes nothing: the child stays, the toast
   * says so, and the review comes back to staff (the display then asks the
   * family to follow the staff screen).
   */
  const removeSavedFromDisplay = async (slotId: string, saved: SavedChild): Promise<boolean> => {
    const scope = reviewContext.current.scope;
    const memberId = reviewContext.current.member?.id;
    const currentRemoval = () => reviewEpoch === saleEpochRef.current && reviewContext.current.scope === scope
      && reviewContext.current.member?.id === memberId
      && reviewContext.current.slots.some(slot => slot.id === slotId && slot.savedChildId === saved.id);
    if (!memberId || !currentRemoval()) return false;
    try {
      await childrenApi.archive(saved.id, { fromDisplay: true });
    } catch (err) {
      if (!currentRemoval()) return false;
      toast({
        title: "Couldn't remove this child",
        description: `${err instanceof Error ? err.message : 'Unknown error'} The family asked on the customer display; ${saved.childName} is still on the member's saved list. Finish the review here.`,
        variant: 'destructive',
      });
      setReviewStaffOnly(true);
      setReviewRevision(previous => previous + 1);
      return false;
    }
    if (!currentRemoval()) return false;
    setMember((m) => m?.id === memberId
      ? { ...m, savedChildren: (m.savedChildren ?? []).filter((c) => c.id !== saved.id) } : m);
    markSlotNew(slotId);
    return true;
  };

  // Every slot must be named + aged; every still-linked saved child re-confirmed.
  const reviewCanContinue =
    reviewSave.save.status === 'idle' &&
    superSlots.length > 0 &&
    superSlots.every(
      (s) =>
        s.name.trim().length > 0 &&
        slotAge(s) !== null &&
        (!s.savedChildId || confirmedSavedIds.includes(s.id)),
    );
  const finishReview = () => {
    if (!reviewCanContinue || staffLocked.current) return;
    // SCRUM-1018 — a saved child chosen at the review: its last photo too.
    readLastPhotos(superSlots.flatMap((slot) => (slot.savedChildId ? [slot.savedChildId] : [])), lastPhotos);
    setStep(7);
  };
  const reviewSaveNotice = (t: TFunction) => reviewSave.save.status === 'idle' ? null : (
    <div className="mx-6 my-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4" role="status">
      <p>{reviewSave.save.status === 'saving' ? t('childReview.savingOne') : t('childReview.saveReplyFailed')}</p>
      {reviewSave.save.status === 'failed' && <Button className="mt-3" onClick={() => {
        const { slotId, actionId } = reviewSave.save;
        if (slotId && actionId) void reviewSave.retry(slotId, actionId);
      }}>{t('childReview.retrySave')}</Button>}
    </div>
  );

  // Resolve the gate: convert each supervised kid into a drop-off line + walk-in
  // check-in, leave 'none'/waived kids as plain tickets, audit each waiver, then
  // route to nanny assignment (step 3) or straight to payment.
  const handleToggleConfirmation = (id: string) =>
    setSuperAcknowledgedConfirmationIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  /** True while the gate's children are being written to the member's record. */
  const [gateSaving, setGateSaving] = useState(false);
  useEffect(() => {
    if (!recovered) return;
    readLastPhotos(recovered.slots.flatMap(slot => slot.savedChildId ? [slot.savedChildId] : []), {});
    toast({ title: 'Drop-off form restored', description: recovered.needsPhoto
      ? 'The family can continue. Take the child photo again before finishing.'
      : 'The family can continue on the same screen.' });
    // This is the one-time recovery of the authenticated, mounted till.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recovered]);

  // A child photo and its private image link never enter browser storage.
  // The registration, child and waiver retry identities stay with the visit.
  const keepGateBeforeReload = useRef<() => void>(() => {});
  keepGateBeforeReload.current = () => {
    if (step !== 7 || !draftScope || !tier || sessionEnded || voucher.held) { clearTicketGateDraft(); return; }
    writeTicketGateDraft({ scope: draftScope, saleKey: saleKeyRef.current, visitorId: reviewVisitorId, referenceDate: reviewReferenceDate,
      tier, lines: lines.map(line => line.dropOff ? { ...line, dropOff: { ...line.dropOff, childPhotoUrl: undefined } } : line),
      discounts, manualDiscounts, phone: customerPhone, nickname: customerNickname, channel: customerContactChannel,
      member, visitId: confirmedVisitId, tierClaim: tierClaimActionId, guestLanguage,
      slots: superSlots.map(slot => ({ ...slot, childPhotoUrl: undefined, lastPhotoChoice: undefined })),
      guestEdited, guardianLineId, parentName: superParentName, parentPhone: superParentPhone, parentChannel: superParentContactMethod,
      guardianFromProfile: superGuardianFromProfile, visiting: visitingChildIds, confirmed: confirmedSavedIds,
      familyView: consentFamilyView, familyStep: consentFamilyStep, consentAck: superConsentAck,
      confirmations: superAcknowledgedConfirmationIds, help: consentStaffOnly,
      startedOnline: gateOnline.startedOnline, registration: gateRegistrationIdRef.current, stayIds: [...gateStayIdsRef.current], waiverIds: [...gateWaiverIdsRef.current],
      childIds: [...gateChildIdsRef.current], matched: [...gateMatchedChildrenRef.current], writeKeys: [...gateWriteKeysRef.current],
      places: [...gateKidPlacesRef.current], displaySlots: [...reviewDisplaySlotsRef.current],
      needsPhoto: superSlots.some(slot => !!slot.childPhotoUrl),
    });
  };
  useEffect(() => {
    if (step !== 7) return;
    const save = () => keepGateBeforeReload.current();
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', save);
    return () => { window.removeEventListener('beforeunload', warn); window.removeEventListener('pagehide', save); };
  }, [step]);


  /**
   * SCRUM-857 — what became of one run of the gate: it is run by the staff's
   * Continue and by the family's Done, and the family's screen is told when a
   * Done they pressed could not be saved.
   */
  type GateOutcome = { ok: true } | { ok: false; message: string };
  const SALE_MOVED_ON = 'The sale changed while the children were being registered.';
  const resolveSupervisionGate = async (): Promise<GateOutcome> => {
    if (!tier || !operator) return { ok: false, message: 'The till is not ready to register children yet.' };
    // SCRUM-887 — once a write of this gate is answered on the platform, the
    // rest of it is held there: a dropped link is retried online, never handed
    // to a box that has not pulled the family yet. Released when the press ends
    // (the staff's Continue and the family's Done alike, `runSupervisionGate`).
    gateOnline.beginPress();
    // SCRUM-857 — the sale this run belongs to: a run that outlives it (the
    // sale was abandoned or another started) changes nothing on the till.
    // Every setter after an await asks `ownSale()` first: staff may go Back
    // and Cancel while the family's Done is being saved, and the next sale
    // must never carry this family's member, visit or children.
    const gateEpoch = saleEpochRef.current;
    const ownSale = () => gateEpoch === saleEpochRef.current;
    const policy = getSupervisionPolicy();
    const resolved = resolveGroupRequirements(
      superSlots.map((s) => ({ id: s.id, age: slotAge(s) ?? -1 })),
      policy,
    );
    const reqById = new Map(resolved.map((r) => [r.id, r.requirement]));

    // Partition: supervised kids (nanny/drop-off) vs plain kids (none/waived).
    const supervised: { slot: SupervisedSlot; service: DropOffServiceType }[] = [];
    const plainBySource = new Map<string, number>();
    const waiversToAudit: { slot: SupervisedSlot; covering: SupervisedSlot }[] = [];

    // The covering sibling = the oldest OTHER child old enough to guardian
    // (`waiverCovers`). SCRUM-1052 — that sibling is registered at no fee
    // (their `optIn`), so the waiver names the registration and the sale
    // carries it, as before 19 November.
    const covers = waiverCovers(superSlots, policy);
    for (const slot of superSlots) {
      const base = reqById.get(slot.id) ?? 'none';
      const outcome = resolveSupervisionOutcome(base, slot.waived, slot.optIn);
      const covering = covers.get(slot.id);
      if (covering) waiversToAudit.push({ slot, covering });
      // outcome.service is 'nanny'/'drop_off' (mandatory) or 'none' (no-fee
      // opt-in) when the child should run the full flow, null when they stay a
      // plain ticket (unaffected 'none' or waived-down mandatory).
      if (outcome.service !== null) {
        supervised.push({ slot, service: outcome.service });
      } else {
        plainBySource.set(slot.sourceLineId, (plainBySource.get(slot.sourceLineId) ?? 0) + 1);
      }
    }
    // SCRUM-1204 — a child already inside whose age needs no Drop-Off or
    // Nanny: said, and nothing is written or charged.
    if (additionRef.current?.nannyHours !== undefined && !supervised.some(({ service }) => service === 'nanny')) {
      return { ok: false, message: 'This child’s age and care selection do not qualify for nanny care under the park’s rules. Check the details or go back to the order.' };
    }
    if (additionRef.current && !supervised.some(({ service }) => service !== 'none')) {
      toast({ title: 'No Drop-Off needed', description: SUPERVISION_ADDITION_REFUSALS.noService });
      additionRef.current = null;
      resetSale();
      return { ok: true };
    }

    // SCRUM-1203 — a Golden Ticket Entry child on the Nanny Service goes on
    // as any child does, the Nanny included at ฿0 (`lib/dropoff`).

    /**
     * THE PARK, IN THE PLATFORM'S ID (round-1 fix, finding R1). `branch.id`
     * is the catalogue slug; the registration and the waivers name the
     * platform's branch row, as the cart identity does. A till with no
     * platform branch is refused HERE, before a single child is written
     * anywhere — not after the children have been saved to the member and the
     * registration is then refused as a validation error.
     */
    const platformBranchId = apiBranchIdForSlug(branch.id) ?? '';
    if (!platformBranchId && (supervised.length > 0 || waiversToAudit.length > 0)) {
      toast({
        title: "Couldn't register these children",
        description: `${TILL_NOT_LINKED} Nobody has been checked in or charged — the details are still on screen.`,
        variant: 'destructive',
      });
      return { ok: false, message: TILL_NOT_LINKED };
    }

    /**
     * SCRUM-233 — THE CHILDREN ARE SAVED BEFORE ANYTHING ELSE HAPPENS HERE.
     *
     * These are the records carrying the allergies and the medical notes for
     * children about to be left in the park's care, so they go to the member
     * API — the same `POST /members/:id/children` / `PATCH` the membership
     * check makes, both audited server-side — and they go FIRST: a failure
     * leaves the gate exactly as it was, with the form filled in, and nothing
     * registered, converted or charged behind a save that did not happen.
     *
     * A walk-in with no member yet is registered the way the deferred tier
     * verification registers one (lib/deferredTierVerification): find the
     * parent's number, or create the member from the number and the name the
     * consent form already required, then write the children against it. With
     * no phone on the consent form there is nothing to key a record against —
     * nothing is written and nothing is claimed.
     *
     * A failure part-way through a group leaves the children already written
     * standing: they are records on the member, each one audited, and the
     * retry finds them by their slot's `savedChildId` and corrects them rather
     * than entering them twice.
     */
    let guardian = member;
    /** The saved record each supervised slot became, for the registration. */
    const childIdBySlot = new Map<string, string>();
    let gateVisitId: string | null = null;
    try {
      const parentPhone = superParentPhone.trim();
      if (!guardian && parentPhone && memberPhone(parentPhone) && supervised.length > 0) {
        // A changed visit number alone cannot identify the family whose children are here.
        guardian = await findOrCreateGateMember(parentPhone, superParentName.trim(), guestEdited.includes('phone'));
        if (guardian && ownSale()) setMember(guardian);
      }
      if (guardian) {
        // SCRUM-871 / SCRUM-872 — each child once, however many times Continue
        // is pressed and whoever the guardian turns out to be (lib/gateChildren):
        // one child id per slot, a typed child matched to the guardian's saved
        // child of the same name and date of birth (or age), and every record
        // written put straight onto the guardian in hand — never onto whatever
        // `member` this render happened to close over.
        const written = await saveGateChildren({
          guardian,
          slots: supervised.flatMap(({ slot }) => {
            const age = slotAge(slot);
            return age === null ? [] : [{ slot, age }];
          }),
          childIdFor: (slotId) => gateIdFor(gateChildIdsRef.current, slotId),
          matchedSlots: gateMatchedChildrenRef.current,
          // SCRUM-1053 — each change goes under the key held for it: a press
          // again after a lost reply is answered from the first write.
          writeKeys: gateWriteKeysRef.current,
          // SCRUM-1014 — a new child the family named on the customer display is
          // written with that source, so its audit row names the display.
          addChild: (memberId, body, id) => membersApi.addChild(memberId, body, id,
            [...reviewDisplaySlotsRef.current].some((slotId) => gateChildIdsRef.current.get(slotId) === id)),
          updateChild: (childId, patch, key) => membersApi.updateChild(childId, patch, key),
          // SCRUM-1020 — a saved child's care notes the family changed on the
          // customer display go on their own, so the audit row names it.
          updateChildCareFromDisplay: (childId, care, memberId, key) =>
            membersApi.updateChildCareFromDisplay(childId, { ...care, memberId }, key),
          onSaved: (slotId, child, guardianId) => {
            if (!ownSale()) return;
            gateOnline.noteWrite();
            applySavedChild(child, guardianId);
            // Linked to the record it just became, one child at a time: if the
            // next child's write fails, pressing Continue again corrects this
            // one instead of entering them a second time.
            setSuperSlots((prev) =>
              prev.map((s) => (s.id === slotId ? { ...s, savedChildId: child.id } : s)),
            );
          },
        });
        guardian = written.guardian;
        for (const [slotId, childId] of written.childIdBySlot) childIdBySlot.set(slotId, childId);
        const confirmedChildIds = written.confirmedChildIds;
        // The visit is what stamps each child as confirmed today — the same
        // step the membership check takes once its edits have landed.
        //
        // SCRUM-339 — and it is the family's ONE visit: when the membership
        // check already opened one for this member, the gate's children join
        // it, and a visit the gate opens becomes the one the sale carries, so
        // a child confirmed only here is on the sale's visit (and its band).
        if (confirmedChildIds.length > 0) {
          const openVisitId = member && member.id === guardian.id ? confirmedVisitId : null;
          // SCRUM-1060 — under the identity this gate holds for these
          // children: Continue pressed again after a lost reply replays the
          // visit already opened rather than opening a second one, and after
          // a later step failed sends the same children to it no second time.
          const visit = { memberId: guardian.id, childIds: confirmedChildIds };
          gateVisitId = await confirmHeldVisit(gateWriteKeysRef.current, openVisitId, visit, confirmVisitChildren);
          if (ownSale()) gateOnline.noteWrite();
          if (ownSale()) setConfirmedVisitId(gateVisitId);
        }
      }
    } catch (err) {
      if (!ownSale()) return { ok: false, message: SALE_MOVED_ON };
      toast({
        title: "Couldn't save these children",
        description: gateFailureDescription(err, gateOnline.startedOnline),
        variant: 'destructive',
      });
      return { ok: false, message: gateFailureCause(err, gateOnline.startedOnline) };
    }

    /**
     * S2-13 — THE REGISTRATION AND THE WAIVERS, ON THE PLATFORM.
     *
     * The prototype's `registerWalkInChildren` minted one registration the
     * siblings share and stamped the consent on it, and `recordSupervisionWaiver`
     * kept the staff-accepted waivers in memory. Both are platform writes now,
     * made BEFORE the cart changes: a refusal (an age the policy disagrees
     * with, a waiver the policy will not allow, consent not finished) leaves
     * the gate exactly as it was, with nothing charged. The platform resolves
     * every child's service again from the age, so what it accepts is what the
     * policy says, not what this screen happened to compute.
     *
     * SCRUM-857 — never for a sale that is gone: the children saved above
     * stay on the member, audited, but a sale cancelled while they were
     * being saved registers nobody, and the next gate's ids stay its own.
     */
    if (!ownSale()) return { ok: false, message: SALE_MOVED_ON };
    let created: CheckIn[] = [];
    let registrationId: string | null = null;
    try {
      if (supervised.length > 0) {
        const regId = gateRegistrationIdRef.current ?? checkinApi.newId();
        gateRegistrationIdRef.current = regId;
        const stayIds = supervised.map(({ slot }) => gateIdFor(gateStayIdsRef.current, slot.id));
        // SCRUM-1018 — a returning child whose last photo staff said still
        // matches: the new stay points at that stored photo, by reference, in
        // the registration's own write (`photoReuse`). Only for the child the
        // answer was given for (`photoReuseFor`). Refused (or asked on the
        // counter box), nothing is written: the old photo is let go below and
        // a new one is taken before Continue opens again.
        const reuses = supervised.flatMap(({ slot }, i) => {
          const from = photoReuseFor(slot, childIdBySlot.get(slot.id));
          return from ? [{ checkinId: stayIds[i]!, fromCheckinId: from, slotId: slot.id }] : [];
        });
        const reg = await checkinApi.createRegistration({
          id: regId,
          branchId: platformBranchId,
          stationId: station?.stationId ?? null,
          memberId: guardian?.id ?? null,
          visitId: gateVisitId,
          guardianName: superParentName.trim(),
          ...(superParentContactMethod === 'line' && guardianLineId.trim() ? { guardianLineId: guardianLineId.trim() } : {}),
          guardianPhone: superParentPhone.trim() || null,
          ...(guestEdited.length ? { guestEdited } : {}),
          contactChannel: superParentContactMethod,
          consentAcknowledged: superConsentAck,
          acknowledgedConfirmationIds: superAcknowledgedConfirmationIds,
          // SCRUM-1018 — the number is shown, not asked: no confirmation is
          // taken (the owner's answer of 19 November replaced SCRUM-857's tick).
          contactConfirmation: null,
          children: supervised.map(({ slot, service }, i) => ({
            checkinId: stayIds[i]!,
            childId: guardian ? (childIdBySlot.get(slot.id) ?? null) : null,
            name: slot.name.trim(),
            ageYears: slotAge(slot) ?? 0,
            dateOfBirth: slot.dateOfBirth ?? null,
            service,
            allergies: visitCareNote(slot),
            foodRestrictions: slot.foodRestrictions.trim() || null,
            foodProvision: foodProvisionToWire(slot.foodProvision),
            // SCRUM-1054 — the parent's tick: may order food with the ticket's included credit.
            ...(ordersWithIncluded(slot, slotIncludedCreditTHB(slot)) ? { orderWithIncludedCredit: true } : {}),
          })),
          ...(reuses.length > 0
            ? { photoReuse: reuses.map(({ checkinId, fromCheckinId }) => ({ checkinId, fromCheckinId })) }
            : {}),
        }).catch((err: unknown) => {
          // Refused, nothing was written: the old photo is let go for these
          // children and not offered again this sale, so the photo check
          // holds Continue until a new one is taken (the family on the
          // display, or staff in Edit details). The failure is then
          // said as any other, below.
          if (photoReuseRefused(err) && reuses.length > 0 && ownSale()) {
            const refused = new Set(reuses.map((item) => item.slotId));
            const childIds = superSlots.flatMap((slot) => (refused.has(slot.id) && slot.savedChildId ? [slot.savedChildId] : []));
            setLastPhotos((previous) => ({ ...previous,
              ...Object.fromEntries(childIds.map((id) => [id, { status: 'none' } as LastPhotoState])) }));
            setSuperSlots((previous) => previous.map((slot) => (refused.has(slot.id)
              ? { ...slot, childPhotoUrl: undefined, lastPhotoChoice: undefined } : slot)));
          }
          throw err;
        });
        registrationId = reg.id;
        if (reg.guestContact && ownSale()) {
          if (reg.guestContact.visitOnly) {
            setVisitOnlyContact(true);
          } else if (guardian) {
            const corrected = { ...guardian, ...(guestEdited.includes('name') ? { nickname: superParentName.trim() } : {}),
              ...(guestEdited.includes('phone') ? { phone: consentFormPhone(superParentPhone) } : {}) };
            setMember(corrected);
            if (guestEdited.includes('phone')) setCustomerPhone(consentFormPhone(superParentPhone));
            if (guestEdited.includes('name')) setCustomerNickname(corrected.nickname);
          }
        }
        if (ownSale()) gateOnline.noteWrite();
        // SCRUM-1054 — a registration that went to the counter box after the
        // parent ticked has the child as "no food" (its lane does not carry
        // the tick): staff are told, so nobody is surprised at the counter.
        const ticksDropped = includedTicksDropped(supervised.map(({ slot }, i) => ({ checkinId: stayIds[i]!,
          name: slot.name.trim(), orderWithIncludedCredit: ordersWithIncluded(slot, slotIncludedCreditTHB(slot)) })), reg.children);
        if (ticksDropped.length > 0 && ownSale()) toast(includedTicksDroppedNotice(ticksDropped));
        created = supervised.map(({ slot }, i) => {
          const stay = reg.children.find((c) => c.id === stayIds[i]);
          if (!stay) throw new Error(`${slot.name.trim() || 'A child'} is missing from the registration — press Continue again.`);
          return apiCheckinToCheckIn(stay, reg, { childPhotoUrl: slot.childPhotoUrl });
        });
        // The consent photo (child with guardian) goes to file storage under
        // the registration. A photo that does not upload does not undo the
        // registration — it is said, so staff can retake it before pickup.
        for (const [i, { slot }] of supervised.entries()) {
          const stayId = stayIds[i]!;
          if (!slot.childPhotoUrl?.startsWith('data:')) continue;
          if (reg.children.find((c) => c.id === stayId)?.photoFileId) continue;
          try {
            await checkinApi.uploadPhoto(reg.id, slot.childPhotoUrl, [stayId]);
          } catch (err) {
            // The box with CHILD_PHOTOS_ENABLED off keeps no photo at all and
            // says so (gate r4, finding 2): there is nothing to take again.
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

      // Each staff-accepted sibling waiver, audited on the platform. Only
      // signed-in staff reach the route (OD-C3), and the policy is checked
      // again there: a waiver the age no longer allows is refused, not kept.
      for (const { slot, covering } of waiversToAudit) {
        await checkinApi.recordWaiver({
          id: gateIdFor(gateWaiverIdsRef.current, slot.id),
          branchId: platformBranchId,
          stationId: station?.stationId ?? null,
          registrationId,
          child: {
            name: slot.name.trim() || 'Child',
            ageYears: slotAge(slot) ?? 0,
            childId: guardian ? (slot.savedChildId ?? null) : null,
          },
          sibling: {
            name: covering.name.trim() || 'Sibling',
            ageYears: slotAge(covering) ?? 0,
            childId: guardian ? (covering.savedChildId ?? null) : null,
          },
          waivedRequirement: (reqById.get(slot.id) ?? 'drop_off') as 'drop_off' | 'nanny',
        });
      }
    } catch (err) {
      if (!ownSale()) return { ok: false, message: SALE_MOVED_ON };
      toast({
        title: "Couldn't register these children",
        description: gateFailureDescription(err, gateOnline.startedOnline),
        variant: 'destructive',
      });
      return { ok: false, message: gateFailureCause(err, gateOnline.startedOnline) };
    }

    // SCRUM-857 — the sale moved on while the children were written (it was
    // abandoned, or another began): what was written stays, audited, and this
    // till's new sale is not touched.
    if (!ownSale()) return { ok: false, message: SALE_MOVED_ON };

    // SCRUM-1204 — a child already inside: the form is written, so the cart
    // (one child, no ticket to sell) goes, and the Drop-Off fee is taken on its
    // own charge linked to the admission. Nothing here sells a second ticket.
    if (additionRef.current) {
      const handoff = additionRef.current;
      const stay = created[0];
      if (!registrationId || !stay || created.length !== 1) {
        return { ok: false, message: 'The Drop-Off form did not register the child. Press Continue again.' };
      }
      additionRef.current = null;
      setAdditionCharge({ handoff, registrationId, checkinId: stay.id, childName: stay.childName, nannyCare: stay.serviceType === 'nanny' });
      resetSale();
      return { ok: true };
    }

    // A source line fully converts when no plain kid remains on it. Its socks /
    // add-ons must not be silently dropped, so carry them onto the FIRST drop-off
    // line built from that source. (Residual plain lines keep their own extras.)
    const sourceIds = new Set(superSlots.map((s) => s.sourceLineId));
    const carryExtras = new Map<string, { socks: number; addOns: SelectedAddOn[] }>();
    for (const l of lines) {
      if (l.dropOff || !sourceIds.has(l.id)) continue;
      if ((plainBySource.get(l.id) ?? 0) === 0 && (l.socks > 0 || l.addOns.length > 0)) {
        carryExtras.set(l.id, { socks: l.socks, addOns: l.addOns });
      }
    }

    const usedCarry = new Set<string>();
    const giftSourceIds = new Set(lines.filter((l) => l.voucherGift && !l.dropOff).map((l) => l.id));
    // SCRUM-1203 — a campaign line's collected voucher stays with its child once dropped off.
    const collectedSourceIds = new Set(lines.filter((l) => l.voucherCollected && !l.dropOff).map((l) => l.id));
    // SCRUM-1203 — a Golden Ticket sold and entered on at once stays so once dropped off (its add-on carries above).
    const soldNowSourceIds = new Set(lines.filter((l) => l.goldenSoldNow && !l.dropOff).map((l) => l.id));
    const dropLines: CartLine[] = supervised.map(({ slot, service }, i) => {
      let line = stayLine({
        ci: created[i],
        ticket: slot.ticketType,
        // SCRUM-1203 — a campaign ticket with a fixed rate keeps it; any other is the order's, as before.
        tier: lineTierFor(slot.ticketType, tier),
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
        line = { ...withExtras, lineTotal: computeLineTotal(withExtras) + line.dropOff!.serviceFeeTHB + foodTHB };
      }
      // SCRUM-798 — the Golden Ticket's child stays the gift's line once dropped off.
      if (giftSourceIds.has(slot.sourceLineId)) line = { ...line, voucherGift: true };
      if (collectedSourceIds.has(slot.sourceLineId)) line = { ...line, voucherCollected: true };
      if (soldNowSourceIds.has(slot.sourceLineId)) line = { ...line, goldenSoldNow: true };
      return line;
    });

    // Rebuild the cart: pass through untouched lines, shrink source lines to their
    // residual plain kids (re-priced), drop fully-converted sources, append the
    // new drop-off lines, then re-derive shared nanny fees.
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
    // SCRUM-1059 — staff's extra credit: a child in care had it carried into their form (one
    // source, the form's); a child who stayed a plain ticket keeps theirs, at their new place.
    const careIds = new Set(supervised.map(({ slot }) => slot.id));
    const inCare = new Map<string, boolean[]>();
    for (const slot of superSlots) {
      const place = gateKidPlacesRef.current.get(slot.id);
      if (!place) continue;
      const row = inCare.get(place.lineId) ?? [];
      row[place.ordinal] = careIds.has(slot.id);
      inCare.set(place.lineId, row);
    }
    setLines(normalizeDropOffFees([...extraCreditAfterGate(residual, inCare), ...dropLines], dropOffPricing));
    setSupervisionResolved(true);
    gateOnline.carryToSale();
    // SCRUM-857 — the till moves on only from the form: staff who went back
    // while the children were written stay where they went (the sale already
    // carries the children, so the gate is not asked again). The online hold
    // is carried to the sale above wherever staff are (SCRUM-887).
    if (consentContext.current.step !== 7) return { ok: true };

    // Nanny kids still need a nanny — reuse the existing step-3 config. Otherwise
    // go straight to payment (consent already replaces the customer input step).
    const firstNanny = dropLines.find((d) => d.dropOff!.service === 'nanny' && !isNannyOnShift(nannyRoster, d.dropOff!.nannyId));
    if (firstNanny) {
      setActiveLineId(firstNanny.id);
      setStep(3);
    } else {
      setActiveLineId(null);
      setStep(5);
    }
    return { ok: true };
  };

  // Resolving the gate now writes to the member API, so it is asynchronous and
  // can be pressed only once at a time; `gateSaving` also parks the Continue
  // button while the children are being saved.
  //
  // SCRUM-857 — the family's Done runs the very same gate (`runSupervisionGate`
  // with `family`): one run at a time, whoever starts it (`gateRunningRef`
  // holds it between the press and the render that shows `gateSaving`), and
  // the registration's client-minted ids make a second run answer with the
  // registration the first one wrote. A family's run that cannot be saved
  // opens their form again, saying so, and tells staff why.
  const gateRunningRef = useRef(false);
  const runSupervisionGate = (source: 'staff' | 'family', finishing: Omit<ConsentPrompt, 'kind' | 'requestId'> | null = null) => {
    if (gateRunningRef.current) return;
    gateRunningRef.current = true;
    const epoch = saleEpochRef.current;
    setGateSaving(true);
    setConsentNotSaved(null);
    setConsentFinishing(finishing);
    const settle = (outcome: GateOutcome) => {
      if (source !== 'family' || outcome.ok || epoch !== saleEpochRef.current) return;
      setConsentCompletedScope(null);
      setConsentNotSaved(outcome.message);
    };
    // The press ends first, whatever its outcome and whoever started it
    // (SCRUM-887: `endPress()` releases the gate's online hold unless it was
    // carried to the sale), then the family hears the outcome.
    void resolveSupervisionGate().finally(() => {
      gateOnline.endPress();
      gateRunningRef.current = false;
      setGateSaving(false);
      setConsentFinishing(null);
    }).then(settle, (err: unknown) => settle({ ok: false, message: err instanceof Error ? err.message : 'Unknown error' }));
  };
  const handleSupervisionContinue = () => {
    if (gateSaving) return;
    runSupervisionGate('staff');
  };

  /**
   * The parent's own record, found by their number or created from it.
   *
   * The same two steps `saveDeferredVerification` takes, and for the same
   * reason: a child's record has to belong to somebody, and the number on the
   * consent form is who. A create that races another counter comes back
   * naming the member that already exists, so the children still land on the
   * right profile rather than failing the gate.
   */
  const findOrCreateGateMember = async (phone: string, name: string, visitOnlyIfTaken: boolean): Promise<Member | null> => {
    // SCRUM-857 — the gate's own sale: a member created after it was cancelled
    // does not mark the next sale's gate as started online (SCRUM-887).
    const epoch = saleEpochRef.current;
    const found = (await membersApi.lookup(phone)).member;
    if (found) return visitOnlyIfTaken ? null : apiMemberToMember(found);
    if (!name) {
      throw new Error("Add the parent's name — a child's record has to belong to somebody.");
    }
    try {
      const created = await membersApi.create({
        phone,
        nickname: name,
        preferredChannel: superParentContactMethod,
      });
      if (epoch === saleEpochRef.current) gateOnline.noteWrite();
      return apiMemberToMember(created.member);
    } catch (err) {
      if (visitOnlyIfTaken && err instanceof ApiError && err.code === 'MEMBER_PHONE_EXISTS') return null;
      const existingId =
        err instanceof ApiError && err.code === 'MEMBER_PHONE_EXISTS'
          ? (err.details as { memberId?: string } | undefined)?.memberId
          : undefined;
      if (!existingId) throw err;
      return apiMemberToMember((await membersApi.get(existingId)).member);
    }
  };

  const handleDoneAdding = () => {
    dropEmptyActiveLine();
    setActiveLineId(null);
    if (!supervisionResolved && evaluateUnaccompanied()) {
      openSupervisionGate();
      return;
    }
    proceedToPayment();
  };

  // SCRUM-1241 — Pay moves the sale on from every step that shows it, the
  // details step included (once what it waits for is in). Where it may not,
  // it is not lit and the order column says why (`payPress`, below).
  const handlePay = () => {
    if (payPress.kind !== 'go') return;
    if (!supervisionResolved && evaluateUnaccompanied()) {
      openSupervisionGate();
      return;
    }
    proceedToPayment();
  };

  /**
   * SCRUM-762 — THE CUSTOMER'S DETAILS STEP IS ASKED ONLY FOR WHAT IS MISSING.
   *
   * A known member, or a resolved supervision flow, goes straight to payment
   * as before. So does a family who gave their number on the first screen:
   * that number is the one the sale carries, and they are not asked for it
   * again. The details screen still appears for the two things it is the only
   * place to collect — a number that was never given (an order loaded from
   * elsewhere), or the name a discounted rate needs before it can be saved to
   * a new profile (SCRUM-227) — and then shows the kept number rather than
   * asking for it.
   */
  const proceedToPayment = () => {
    // SCRUM-1203 — a campaign sale is sold without a phone number: no details
    // step, straight to payment. Park Admission is routed as before.
    if (campaign) {
      setStep(5);
      return;
    }
    // SCRUM-1203 + SCRUM-1204 — "Add to this order" on an order sold without a
    // phone number (a campaign sale) is added the same way: no details step.
    if (addedSaleLink.current() && !customerPhone.trim() && member === null && pendingVerification === null) {
      setStep(5);
      return;
    }
    const phone = customerPhone.trim();
    const route = routeToPayment({
      hasMember: member !== null,
      supervisionResolved,
      phone,
      nickname: customerNickname,
      verificationPending: pendingVerification !== null,
    });
    if (route === 'payment') {
      setStep(5);
    } else if (route === 'contact_known') {
      finishCustomerContact(phone, customerNickname, customerContactChannel);
    } else {
      setInputPhoneKept(phone.length > 0);
      setStep(4);
    }
  };

  // Customer finished entering their details — control returns to staff for payment.
  // A tier verified before we knew who they are is saved to their profile now
  // (SCRUM-227): find or create the member through the API, then record the
  // evidence against them. Staff carry on to payment while that lands; a
  // failure says so and leaves the verification pending, so Done retries it.
  const finishCustomerContact = (phone: string, nickname: string, channel: ContactChannel) => {
    // SCRUM-1241 — one save at a time for this sale: staff who go Back from
    // payment and press Pay while it is still landing go on to payment, and
    // the rate is not recorded twice. A save that failed leaves the next press
    // free to try again.
    if (pendingVerification && !member && phone.trim() && deferredSaveRef.current !== saleEpochRef.current) {
      const verification = pendingVerification;
      // The sale this belongs to. If the till has moved on by the time the
      // three round trips finish, the record was still written against the
      // right member — it is only this screen that must not be touched.
      const epoch = saleEpochRef.current;
      deferredSaveRef.current = epoch;
      void saveDeferredVerification({
        phone,
        nickname,
        channel,
        verification,
      })
        .then((saved) => {
          if (saleEpochRef.current !== epoch) return;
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
        })
        .finally(() => {
          if (deferredSaveRef.current === epoch) deferredSaveRef.current = null;
        });
    }
    setStep(5);
  };
  /** SCRUM-1241 — the sale (its epoch) whose verified rate is being saved to a profile now. */
  const deferredSaveRef = useRef<number | null>(null);
  const handleCustomerDone = () => finishCustomerContact(customerPhone, customerNickname, customerContactChannel);
  /** SCRUM-762 — the details step opened with the number already given: it is shown, not asked. */
  const [inputPhoneKept, setInputPhoneKept] = useState(false);

  /**
   * EVERYTHING THAT MUST BE TRUE BEFORE THIS CART BECOMES A SALE.
   *
   * Split out of the payment handler because the sale is now recorded when the
   * payment screen OPENS, not when the money is confirmed (S2-09a): a cart that
   * may not be sold must be refused before it is written, not after. Each
   * refusal says what to fix and, where there is somewhere to fix it, goes
   * there. Run again at the confirm press, because the order panel is still
   * live on the payment screen and the cart can change under it.
   */
  const preflightSale = (): boolean => {
    // Hard re-gate: if the cart was edited back into an unaccompanied state after
    // the supervision gate resolved (cart mutations clear supervisionResolved),
    // force it through step 7 again before any charge — never finalize an
    // age-unchecked kids-only sale via this back door.
    if (!supervisionResolved && evaluateUnaccompanied()) {
      openSupervisionGate();
      return false;
    }
    if (!tier || !operator) return false;
    // Hard preflight: never finalize while a drop-off child has no chosen play
    // length or a nanny child has no nanny — those would check in free/under-priced
    // (unconfigured lines carry lineTotal 0). The Pay button is already gated on
    // this, but back-door paths (e.g. "Done adding" → checkout) must not slip past.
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
      setStep(3);
      return false;
    }
    // Hard preflight: a tier nobody has priced on this ticket resolves to ฿0
    // and reads like a free ticket rather than a missing setting (SCRUM-228).
    // Refuse the sale and name what is unpriced, so it gets fixed in Admin →
    // Tickets rather than given away at the counter.
    const unpriced = unpricedCartLines(lines);
    if (unpriced.length > 0) {
      toast({
        title: 'This tier has no price',
        description: `${unpriced
          .map(
            (u) =>
              `${u.ticketName} has no ${tierLabel(u.tier)} ${u.what === 'adult' ? 'adult' : ''} price`,
          )
          .join(' · ')}. Set it in Admin → Tickets before selling at this tier.`,
        variant: 'destructive',
      });
      return false;
    }
    // Can't issue bracelets/receipts until this iPad knows which devices it drives.
    if (!station) {
      promptSetupStation(navigate);
      return false;
    }

    // Pre-checkout stock guard: aggregate all stocked items in the cart and
    // compare against what the platform says the branch holds (S2-14b,
    // `api/stock.ts`) so an edge-case UI race can't oversell. It is the
    // platform's own rule, read early: the commit refuses the same cart in the
    // same words, and a race this cannot see is recorded at finalise. The
    // socks counter, Regular Socks and an add-on taking stock from its shelf
    // (Free Socks, SCRUM-799) add up on one shelf (`lib/stockPrecheck.ts`).
    {
      const stockViolations = cartStockShortfalls(lines, getAddOns());
      if (stockViolations.length > 0) {
        toast({
          title: 'Insufficient stock',
          description: `Cannot complete sale — stock too low: ${stockViolations.join(' · ')}`,
          variant: 'destructive',
        });
        return false;
      }
    }
    return true;
  };

  const handleCompletePayment = () => {
    void paymentStage.submit();
  };

  /**
   * The cart as the platform receives it, or null when there is nothing to send
   * it to — no platform station for this device, or a cart the engine will not
   * price.
   */
  const commitPayload = (): SaleCartPayload | null => {
    if (!cartIdentity || !cart.quote.satang) return null;
    const held = voucher.held;
    // SCRUM-401 — a promo code is priced by the platform from the park's own
    // definition, so with a code on the cart the amount due is the platform's
    // quote too, whenever it gave one (`promoChargeSatang`).
    const promoCharge = held ? undefined : promoChargeSatang(cart.quote, discounts);
    const payload = buildCartPayload(lines, discounts, manualDiscounts, cartIdentity, cart.quote.satang, {
      mode: cart.quote.pricingMode,
      modeReason: cart.quote.pricingModeReason,
      // S2-10b — the voucher rides by its code, and the amount due is the
      // platform's quote: only the platform knows what a voucher takes off, so
      // the figure on screen with one on the cart is its figure, not this till's.
      ...(held ? { promoCodes: [held.code], expectedTotalSatang: toSatang(cart.totals.total) } : {}),
      ...(promoCharge !== undefined ? { expectedTotalSatang: promoCharge } : {}),
    });
    // SCRUM-1077 — the guest's chosen language rides with the sale, on the
    // platform and the box lane alike; never on a quote, so choosing it re-prices nothing.
    return withGuestLanguage(payload, guestLanguageFor(guestLanguage, saleKeyRef.current));
  };

  /**
   * S2-10b — the sale with the voucher on it, written only against the
   * platform's own price, and only under the id the voucher is held for.
   *
   * The id is decided first (`saleWriter.prepare`): a new cart takes the one
   * the voucher was held for, and one that cannot — its key spent on a refused
   * attempt — takes a fresh one, and the voucher is moved to it before the
   * commit goes out. False, with the reason on the voucher's card, when the
   * sale must not be written.
   */
  const voucherReadyFor = async (input: SaleWriteInput): Promise<boolean> => {
    if (!voucher.held) return true;
    if (cart.quote.source !== 'platform') {
      // Why, in the platform's words where it gave some — the card says the same.
      voucher.refuse(
        voucherUnpriced ?? VOUCHER_BEING_PRICED,
        voucher.held.code,
        cart.error?.code ?? 'VOUCHER_NOT_PRICED',
      );
      return false;
    }
    return voucher.moveTo(saleWriter.prepare(input));
  };

  /**
   * The commit's input, with the voucher's sale id when one is held.
   *
   * NEVER CLOSED AT PAY, ฿0 INCLUDED (S2-10b). Pay rings the sale up and opens
   * the payment screen; Confirm Payment Received closes it (`completeSale`),
   * through the finalise that takes no tender when nothing is owed. A ฿0 sale
   * closed at Pay was finished — its voucher used up — while the screen still
   * offered Cancel, and Cancel then threw the finished sale away.
   */
  const writeInput = (payload: SaleCartPayload): SaleWriteInput => ({
    cart: payload,
    finalise: false,
    // SCRUM-208 — the membership check's visit rides with the sale so band
    // minting names the children; a walk-in cart carries none.
    ...(confirmedVisitId ? { visitId: confirmedVisitId } : {}),
    ...(voucher.held ? { preferSaleId: voucher.held.saleId } : {}),
  });

  /** Why this sale cannot be offered to the ledger at all. */
  const unwritableReason = (): string =>
    !cartIdentity
      ? 'This device is not on a platform station, so there is nowhere to write the sale.'
      : `This cart could not be priced by the platform's engine: ${cart.quote.reason ?? 'unknown reason'}`;

  /** A sale finished after this till had moved on to somebody else. */
  const noteSaleLeftBehind = (sale: Pick<ApiSale, 'receiptNumber'> | null, saleId: string) => {
    toast({
      title: 'A sale was saved for the previous visitor',
      description: `This till moved on before it could finish. Sale ${sale?.receiptNumber ?? saleId} is recorded and nothing was printed for it — find it in the sale list.`,
      variant: 'destructive',
    });
  };

  /**
   * PAY RECORDS THE SALE. Reaching the payment screen writes the row — its
   * lines, its discounts, the tier, the trading day — in `tendering`, with no
   * receipt number, because no money has arrived yet. The screen then shows the
   * amount due for a sale the platform already holds.
   *
   * A ฿0 sale is no exception (S2-10b): it has nothing to tender, but it is
   * still only rung up here and closed by Confirm Payment Received, so the
   * screen's Cancel can void it and a voucher on it stays the family's until
   * then.
   *
   * Editing the order after this and paying commits the corrected cart as its
   * own sale; the one written here stays on the platform, unpaid and unnumbered
   * — which is what an order that was rung up and not paid for is. Voiding it
   * is S2-11.
   */
  const preparePaymentSale = async (epoch: number, scope: string): Promise<SaleWriteOutcome> => {
    const refusal = (message: string, code?: string): SaleWriteOutcome => ({
      ok: false,
      saleId: saleWriter.committed?.id ?? '',
      message,
      retryable: false,
      ...(code ? { code } : {}),
    });
    // A resumed sale is the platform's row already: nothing is written again,
    // and the sale in hand is the one the tender closes.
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
    const stockViolations = cartStockShortfalls(lines, getAddOns());
    if (stockViolations.length > 0) {
      return refusal(`Cannot complete sale — stock too low: ${stockViolations.join(' · ')}`, TILL_STOCK_REFUSED);
    }
    // The shelf now holds the cart (stock came in since the step opened): an earlier refusal no longer stands.
    setEntryRefusal((shown) => (shown?.scope === scope ? null : shown));
    if (!preflightSale()) return refusal('Finish the order before taking payment.');
    const payload = commitPayload();
    if (!payload) return refusal(unwritableReason());
    const input = writeInput(payload);
    if (!(await voucherReadyFor(input))) return refusal('Resolve the voucher before taking payment.');
    if (saleEpochRef.current !== epoch || paymentScopeRef.current.scope !== scope) {
      return refusal('This till has moved on to another order.');
    }
    const outcome = await recordedPayments.record(scope, () => saleWriter.commit(input));
    return outcome;
  };

  const recordSaleOnPlatform = async (epoch: number): Promise<void> => {
    const scope = paymentScopeRef.current.scope;
    const outcome = await preparePaymentSale(epoch, scope);
    // The till's stock check refused the cart as the step opened: said beside Confirm at once.
    if (!outcome.ok && outcome.code === TILL_STOCK_REFUSED && saleEpochRef.current === epoch && paymentScopeRef.current.scope === scope) {
      setEntryRefusal({ scope, message: outcome.message });
    }
    if ((saleEpochRef.current !== epoch || paymentScopeRef.current.scope !== scope) && outcome.ok && outcome.written) {
      noteSaleLeftBehind(outcome.sale, outcome.saleId);
    }
  };

  // Entering the payment screen is the Pay press. Every route into it — a known
  // member, the customer-details handoff, the supervision gate — arrives here.
  useEffect(() => {
    // A resumed sale was rung up before the reload: the platform holds it.
    if (locked || step !== 5 || resumed) return;
    if (voucherPricePending) return;
    void recordSaleOnPlatform(saleEpochRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- enter once the voucher price is ready; the callback changes on every render
  }, [step, locked, voucherPricePending]);

  /** Only a finalised platform sale can issue this order's receipt and bands. */
  const completeSale = (recorded: ApiSale, settlements: readonly PaymentSettlement[]) => {
    if (
      staffLocked.current || saleEpochRef.current !== paymentEpoch ||
      paymentScopeRef.current.scope !== paymentScope ||
      recorded.status !== 'finalised' ||
      completedPaymentRef.current === recorded.id
    ) return;
    /**
     * S2-10b — THE VOUCHER IS USED UP. A sale closed under the id the voucher
     * is held for, with its code on the cart, used it: the platform does that
     * in the transaction that closes the sale — this press's finalise, with the
     * tender, or with none for a sale the voucher took to ฿0 — and refuses the
     * close when it cannot (`consumeSaleVouchers`). From here it is the
     * confirmation's, and nothing may release it.
     */
    const methods = [...new Set(settlements.map((part) => part.method))];
    const method = recorded.totals.grossSatang === 0 ? undefined : methods.length > 1
      ? methods.map((token) => paymentMethodLabel(token)).join(' + ')
      : methods[0] ?? pendingPaymentMethod ?? undefined;
    if (finalizeSale(recorded.id, quotedPricing(cart.quote, recorded), method)) {
      completedPaymentRef.current = recorded.id;
      setCompletionRetry(null);
      // SCRUM-1232 — set on every completion, the retried one included, from the settlements it closed with.
      setSaleChange(changeToGive(settlements));
      const held = voucher.current();
      if (held && recorded.id === held.saleId) {
        setVoucherUsed(held);
        voucher.reset();
      }
    } else {
      setCompletionRetry({ sale: recorded, settlements, epoch: paymentEpoch, scope: paymentScope });
    }
  };

  /**
   * Try again after a refusal. The same sale where the same cart is still on
   * screen; a new number where the cart was corrected, or where the platform
   * says this sale's number was already spent on a different body.
   */
  const handleRetrySaleWrite = () => {
    if (saleWriter.state.kind === 'failed' && saleWriter.state.stage === 'commit') {
      void recordSaleOnPlatform(saleEpochRef.current);
    } else {
      void paymentStage.retry();
    }
  };

  /**
   * Everything a finished sale does: the local record the prototype's History,
   * Today and reporting screens still read (S2-11 moves them onto the API),
   * promo counters, wallets, bands and paper.
   *
   * `saleId` is the platform's own id for this sale, so the row in the ledger
   * and the record on this till are the same sale by number.
   *
   * `quoted` is the money, carried rather than recomputed: what the platform
   * charged is what the confirmation screen, the receipt lines and the history
   * detail read (S2-09a).
   */
  const finalizeSale = (saleId: string, quoted: SaleQuotedPricing, paymentMethod?: string): boolean => {
    if (!tier || !operator || !station) return false;
    // A sale that owed nothing was closed with no method, and its record names
    // none (L38); every other sale was closed by the method chosen.
    if (!paymentMethod && quoted.total !== 0) return false;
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
    // S2-14b — the platform took the add-ons' stock when it closed the sale;
    // read what is left so the next guest's grid and guard are current.
    void refreshSellableStock();
    // SCRUM-374 — the platform counts a code's uses on its ledger and refuses
    // one past its limit at the quote and at the close, in its own words, which
    // this till shows. So a sale the platform closed is NOT counted again here:
    // a local count drifts (a voided sale stays counted) and refused codes the
    // platform would take. Only a sale the counter's box closed, with the link
    // down, is counted locally — the offline check is the one guard there.
    // SCRUM-897 — where the sale was closed decides, not the lane: a drop-off
    // family's sale finished online while the lane still says box is counted
    // once, by the platform.
    if (closedOnBox(saleId)) {
      discounts.forEach((d) =>
        incrementPromoUsage(d.code, customerPhone || member?.phone || undefined)
      );
    }
    setSaleResult(newSale);
    setStep(6);

    // Finalization print: receipt + credit grants + adult bracelets + NON-drop-off kid
    // bracelets. Drop-off children's bands wait for the per-registration choice, so
    // exclude their kid count here (a mixed sale still issues the adult's band now).
    //
    // Walk-in F&B credit: mint ONE QR-keyed wallet per fnb_credit grant at sale time
    // so the printed voucher is scannable immediately at the F&B station. This is the
    // ONLY digital record for the grant — checkInFamilyWithPayment only creates child
    // food-provision bands, so no second balance-bearing wristband is created later.
    newSale.creditGrants.forEach((grant, i) => {
      if (grant.type === 'fnb_credit' && (grant.valueTHB ?? 0) > 0) {
        ensureSaleGrantWallet(newSale.id, i, grant.valueTHB ?? 0, operator.name, grant.gateAccess ?? false);
      }
    });
    // Mint the sale's remaining gate bands (persons without a credit wallet:
    // plain adults get their ticket's gate access, non-drop-off kids get a
    // no-gate band). Drop-off children's bands are minted at check-in instead.
    // SCRUM-1203 — a group admission's children and accompanying adults
    // (School, International) get their bands like any ticket's.
    const bandLines = lines;
    issueWalkInBands(bandLines.length === lines.length ? newSale : { ...newSale, lines: bandLines });
    // Non-drop-off kids get their bracelet printed now; drop-off children's bands
    // wait for the per-registration check-in choice below.
    const nonDropOffKids = bandLines
      .filter((l) => !l.dropOff)
      .reduce((s, l) => s + l.kids, 0);
    // S2-11 — the platform printed this sale when it closed it (the receipt,
    // the signed bands, the item vouchers); the toast says what it queued and
    // where. The till's own routing is only the stand-in for a deployment
    // whose sale read carries no print jobs.
    void announceSalePrinting(saleId, () =>
      dispatchPrintJobs(
        ticketPrintJobs(station, {
          ...newSale,
          bracelets: { children: nonDropOffKids, adults: newSale.bracelets.adults },
        }),
      ),
    );

    // If the sale carries drop-off / nanny children, present the post-payment
    // check-in choice grouped per registration. The modal commits each group's
    // decision; nothing is checked in until staff choose.
    const dropOffLines = lines.filter((l) => l.dropOff);
    if (dropOffLines.length > 0) {
      const nowISO = new Date().toISOString();
      const byReg = new Map<string, DoorCheckInGroup>();
      for (const l of dropOffLines) {
        const d = l.dropOff!;
        // Supervised span always follows the chosen play ticket length.
        const durationHours = d.hours;
        const input: CheckInPaymentInput = {
          ticketTypeId: l.ticketType.id,
          ticketName: l.ticketType.name,
          tier,
          ticketPriceTHB: priceForTier(l.ticketType, tier),
          serviceType: d.service,
          serviceFeeTHB: d.serviceFeeTHB,
          durationHours,
          totalTHB: l.lineTotal,
          // No method for a sale that owed nothing (L38): an empty token, not a tender.
          paymentMethod: paymentMethod ?? '',
          nannyId: d.service === 'nanny' ? d.nannyId : undefined,
          foodProvision: d.foodProvision,
        };
        let g = byReg.get(d.registrationId);
        if (!g) {
          g = { registrationId: d.registrationId, entries: [] };
          byReg.set(d.registrationId, g);
        }
        g.entries.push({
          checkInId: d.checkInId,
          childName: d.childName,
          arrival: d.arrival,
          service: d.service,
          input,
        });
      }
      // Booked play-start time for the "leave as booked" path: now (the booking
      // moment), surfaced on the drop-off board's Schedule list.
      bookedScheduledForRef.current = nowISO;
      const groups = [...byReg.values()];
      const arriving = new Map(dropOffLines.flatMap(({ dropOff }) =>
        dropOff?.arrival === 'now' ? [[dropOff.checkInId, dropOff.childName] as const] : []));
      if (arriving.size === 0) setPendingCheckInChoices(groups);
      else void (closedOnBox(saleId) ? Promise.resolve(boxSaleIssue(saleId)) : getSale(saleId)).then(detail => {
        if (completedPaymentRef.current !== saleId || staffLocked.current) return;
        if (!detail) { setPendingCheckInChoices(groups); return; }
        const childByLine = new Map(detail.lines.filter(l => arriving.has(l.cartLineId)).map(l => [l.id, l.cartLineId]));
        const bands = (detail.bands ?? []).flatMap(b => {
          const checkinId = b.saleLineId && childByLine.get(b.saleLineId);
          if (!checkinId || b.kind !== 'kid' || b.status !== 'active' || !b.printedJobId) return [];
          return [{ id: b.id, checkinId, childName: b.childName ?? arriving.get(checkinId) ?? '', shortCode: b.shortCode }];
        });
        const issued = new Set(bands.map(b => b.checkinId));
        setCheckedInBands({ saleId, bands });
        const pending = groups.map(g => ({ ...g, entries: g.entries.filter(e => !issued.has(e.checkInId)) })).filter(g => g.entries.length);
        setPendingCheckInChoices(pending.length ? pending : null);
      }).catch(() => {
        if (completedPaymentRef.current === saleId && !staffLocked.current) setPendingCheckInChoices(groups);
      });
    }
    return true;
  };

  const paymentEpoch = saleEpochRef.current;
  // SCRUM-867 — the order, not who it is for: a member joining the sale after Pay keeps the tender in progress.
  const paymentScope = JSON.stringify([paymentEpoch, cartBodyIdentity(cartIdentity), lines, discounts, manualDiscounts, voucherCodes]);
  const paymentScopeRef = useRef({ epoch: paymentEpoch, scope: paymentScope });
  paymentScopeRef.current = { epoch: paymentEpoch, scope: paymentScope };
  const paymentStage = usePaymentStage({
    scope: paymentScope,
    isCurrentScope: (scope) => !staffLocked.current && scope === paymentScopeRef.current.scope &&
      paymentScopeRef.current.epoch === saleEpochRef.current,
    active: step === 5 && completionRetry === null && !voucherPricePending,
    paused: locked,
    totalSatang: toSatang(cart.totals.total),
    // A resumed sale: the money already taken on it is read from the platform
    // before anything more is collected, as a lost-reply retry reads it.
    resumeSaleId: resumed?.saleId ?? recordedPayments.resumeSaleId(saleWriter.committed, paymentScope),
    // SCRUM-732 — a pass left behind brings its door with it: a child waits on this sale.
    prepareSale: () => preparePaymentSale(paymentEpoch, paymentScope),
    finaliseSale: saleWriter.finalise,
    onComplete: completeSale,
    onLeftBehind: (saleId) => { if (saleId) noteSaleLeftBehind(null, saleId); },
    // The customer display reads the chosen method off the preview sale: once
    // the QR is cancelled it goes back to the amount, not "Scan to Pay".
    onTenderCancelled: () => setPendingPaymentMethod(null),
    // SCRUM-979 — and once a tender ended without money: no "Paying by Card" after a decline.
    onTenderEnded: () => setPendingPaymentMethod(null),
  });
  const paymentDisplay = completionRetry
    ? { ...paymentStage.display, saleId: completionRetry.sale.id, status: 'paid' as const }
    : paymentStage.display;

  /**
   * SCRUM-774 — HOLD SALE AND SAVE AS PARTLY PAID, the payment step's two
   * buttons, and the branch's Held sales list in the order panel.
   *
   * Holding parks the sale the platform already holds — nothing is written
   * again and nothing is issued — under the customer's name or band, and this
   * screen moves on to the next visitor. Every till at the branch lists it
   * (`useHeldSales`); Resume takes it back to this till (the platform moves
   * the sale here, so its receipt and bands print here) and then opens it on
   * the payment screen exactly as a reloaded sale is opened (`resumeSale`),
   * so only the balance is asked for and the bands come when it reaches zero.
   * Each button that cannot be pressed says why underneath it, and each
   * refusal is the platform's sentence.
   */
  const paidOnScreen = paymentStage.state.settlements.reduce((sum, part) => sum + part.amountSatang, 0);
  const holdSaleId = saleWriter.committed?.id ?? paymentStage.state.saleId ?? null;
  // The cart as it stands was refused before any sale was written (as the step opened, or on Confirm).
  const saveRefusal = entryRefusal?.scope === paymentScope ? entryRefusal.message : null;
  const saleNotSaved = holdSaleId === null && (saveRefusal !== null ||
    (paymentStage.state.phase === 'failed' && paymentStage.state.error !== null && saleWriter.state.kind !== 'failed'));
  const holdReasons = holdButtonReasons({
    saleId: holdSaleId,
    online: paymentStage.online,
    // The lane arbiter, not the browser: on the box lane the counter's network
    // is up and the platform is not, and a box-lane sale is not on it yet.
    boxLane: lane === 'box',
    boxSale: holdSaleId !== null && laneSale(holdSaleId)?.lane === 'box',
    paymentInProgress:
      // `locked`, not `canBack`: a recorded part payment shuts Back for good,
      // and that is exactly when Save as partly paid is pressed.
      paymentStage.busy || paymentStage.locked || completionRetry !== null ||
      paymentStage.state.phase === 'pending' || paymentStage.state.phase === 'manual' ||
      saleWriter.state.kind === 'writing' || saleWriter.state.kind === 'finalising',
    paidSatang: paidOnScreen,
    outstandingSatang: paymentStage.state.outstandingSatang,
    canHold: can('pos:sale:update'),
    // The cart was refused before any sale was written: nothing is being saved.
    notSaved: saleNotSaved,
    // SCRUM-853 — no sale is written while the voucher price is not in.
    awaitingPrice: voucherPricePending,
  });
  useEffect(() => registerSaleAtDisplacement(async () => {
    if (!holdSaleId && !lines.length) return '';
    const partPaid = paidOnScreen > 0;
    if (!holdSaleId) {
      if (keepDisplacedTicketGateDraft(draftScope)) return 'The visit draft is saved on this screen. Reopen it at this station.';
      if (saleWriter.state.kind === 'writing' || paymentStage.busy) {
        return 'The sale may have reached the platform. Check History before taking payment.';
      }
      const items = lines.map((line) => `${line.ticketType.name} (${line.kids} children, ${line.adults} adults)`);
      return `The cart was not rung up. Items to re-enter: ${items.join(', ')}.`;
    }
    if ((partPaid ? holdReasons.partPaid : holdReasons.hold) !== null) {
      return 'The sale could not be held. Check its current payment in History before taking payment.';
    }
    return holdDisplacedTicket(holdSaleId, partPaid);
  }), [holdSaleId, lines, paidOnScreen, holdReasons.hold, holdReasons.partPaid, draftScope, saleWriter.state.kind, paymentStage.busy]);
  const holdDefaultLabel =
    resumed?.held?.label ?? (customerNickname.trim() || member?.nickname || '');
  const heldDesk = useHeldSaleDesk({
    branchId: apiBranchIdForSlug(branch.id) ?? null,
    enabled: !locked && can('pos:sale:read'),
    can,
    stationId: station?.stationId ?? null,
    boxLane: lane === 'box',
    saleOnScreen: resumed !== null || lines.length > 0 || step !== 1 || saleWriter.state.kind !== 'idle',
    holdSaleId,
    onHeld: resetSale,
    openResumed: resumeSale,
  });
  // SCRUM-1225 — the sale on the payment step is the one refused as held.
  const saleHeldHere = holdSaleId !== null && heldDesk.saleHeld?.refusal.saleId === holdSaleId;

  const handleSelectPaymentMethod = (method: string) => {
    if (paymentStage.locked) return;
    setPendingPaymentMethod(method);
  };

  const retryLocalCompletion = () => {
    if (!completionRetry || completionRetry.epoch !== saleEpochRef.current ||
      completionRetry.scope !== paymentScopeRef.current.scope) return;
    completeSale(completionRetry.sale, completionRetry.settlements);
  };

  /**
   * "Check in now" — S2-13: ONE platform transaction puts the registration's
   * children in the park, links this sale, mints their bands on their own
   * lines and queues them for print (`POST /checkin/check-in-now`). The
   * prototype's `checkInFamilyWithPayment` + `linkCheckInSaleId` +
   * `braceletPrintJobs` were three steps on this screen; a refusal now leaves
   * nothing half done, and the group stays open to retry or leave as booked.
   */
  const handleCheckInGroupNow = (group: DoorCheckInGroup) => {
    if (!operator || !station || !saleResult || checkInChoiceBusy.current) return;
    const checkedInSaleId = saleResult.id;
    checkInChoiceBusy.current = true;
    // SCRUM-887 — a family the gate wrote and sold online is checked in online.
    gateOnline.beginDoor();
    void checkinApi
      .checkInNow({
        saleId: saleResult.id,
        entries: group.entries.map((e) => ({
          checkinId: e.checkInId,
          nannyId: e.input.serviceType === 'nanny' ? (e.input.nannyId ?? null) : null,
          // The Drop-Off / Nanny switch as the paid line carried it: the
          // platform applies it to the stay and checks the nanny against it.
          service: e.input.serviceType,
        })),
      })
      .then((done) => {
        // S2-13 round 4 — with the link down the BOX answers (`checkinApi`
        // runs on the lane the arbiter says): it mints and prints the bands
        // itself and names each band's short code, so a band that did not
        // print can be read out at the counter, as an offline sale's can.
        const codes = done.bands.map((b) => b.shortCode).filter((c): c is string => !!c);
        toast({
          title: 'Checked in',
          description: [
            `${group.entries.map((e) => e.childName).join(', ')} — band(s) issued${codes.length ? `: ${codes.join(', ')}` : ''}.`,
            ...done.notes,
          ].join(' '),
        });
        // SCRUM-1059 — the child's bracelet card shows the band issued, not "Prints at check-in".
        setCheckedInBands((prev) => ({ saleId: checkedInSaleId,
          bands: [...(prev.saleId === checkedInSaleId ? prev.bands : []), ...done.bands] }));
        resolveCheckInGroup(group.registrationId);
      })
      .catch((err: unknown) => {
        // Keep the group open so staff can retry or leave the children as booked.
        toast({
          title: 'Could not check in',
          description: err instanceof Error ? err.message : 'Unknown error',
          variant: 'destructive',
        });
      })
      .finally(() => {
        gateOnline.endDoor();
        checkInChoiceBusy.current = false;
      });
  };

  /**
   * "Leave as booked" — the children stay registered with the booked start and
   * length and this sale linked; no band, no timer (`POST
   * /checkin/leave-as-booked`, the prototype's `markCheckInsBooked`).
   */
  const handleLeaveGroupBooked = (group: DoorCheckInGroup) => {
    if (!operator || !saleResult || checkInChoiceBusy.current) return;
    checkInChoiceBusy.current = true;
    gateOnline.beginDoor();
    void checkinApi
      .leaveAsBooked({
        saleId: saleResult.id,
        ...(bookedScheduledForRef.current ? { scheduledFor: bookedScheduledForRef.current } : {}),
        entries: group.entries.map((e) => ({ checkinId: e.checkInId })),
      })
      .then(() => {
        toast({
          title: 'Left as booked',
          description: `${group.entries.map((e) => e.childName).join(', ')} — checkable later from the Drop-Off board.`,
        });
        resolveCheckInGroup(group.registrationId);
      })
      .catch((err: unknown) => {
        toast({
          title: 'Could not leave as booked',
          description: err instanceof Error ? err.message : 'Unknown error',
          variant: 'destructive',
        });
      })
      .finally(() => {
        gateOnline.endDoor();
        checkInChoiceBusy.current = false;
      });
  };

  // Remove a resolved registration from the pending list; close the modal when
  // every registration has a decision.
  const resolveCheckInGroup = (registrationId: string) => {
    setPendingCheckInChoices((prev) => {
      const next = (prev ?? []).filter((g) => g.registrationId !== registrationId);
      return next.length > 0 ? next : null;
    });
  };

  const handlePaymentBack = async () => {
    if (completionRetry) return;
    // A gateway QR is pending: Back abandons it and stays on this step, back
    // at the method grid; the sale is still rung up for the next tender.
    if (paymentStage.canCancel) { void paymentStage.cancel(); return; }
    if (!paymentStage.canBack) return;
    // A resumed sale has no order step behind it: it is paid, or Cancel voids it.
    if (orderFrozen()) return;
    const epoch = saleEpochRef.current;
    const cancelled = await saleWriter.cancel(CANCELLED_AT_THE_TILL);
    if (staffLocked.current || saleEpochRef.current !== epoch) return;
    if (!cancelled.ok) { setCancelRefusal(cancelled.message); return; }
    if (cancelled.voided) saleWriter.reset();
    setPendingPaymentMethod(null);
    // SCRUM-1203 — a group sale goes back to the campaigns.
    if (stepBehindPayment(campaign) === 'campaigns') {
      setLines([]);
      setCampaign(null);
      setTier(null);
      setDoor('campaigns');
      setStep(1);
      return;
    }
    // SCRUM-1241 — every other sale goes back to the order it was built on.
    // The details step is never behind payment: a family already known, or
    // whose details are in, is not shown "Waiting for the customer…" again,
    // and Pay from the order asks for it only for what is still missing.
    setStep(3);
  };

  // The amount due, as the platform quoted it (S2-09a). `cart.quote.source`
  // says whether that is what happened; the note under the total on the order
  // panel shows it when it is not.
  const total = cart.totals.total;

  // Pay is blocked until: at least one billable participant, every drop-off child
  // has a play-ticket length chosen, and every nanny drop-off line has a nanny
  // assigned. A nanny may cover several kids, so there's no uniqueness check.
  const dropOffCartLines = lines.filter((l) => l.dropOff);
  const allLengthsChosen = dropOffCartLines.every((l) => l.dropOff!.lengthChosen);
  const nannyDropOffLines = lines.filter((l) => l.dropOff?.service === 'nanny');
  const allNanniesAssigned = nannyDropOffLines.every((l) => isNannyOnShift(nannyRoster, l.dropOff!.nannyId));
  /**
   * S2-10b — THE VOUCHER ON THIS CART, AS THE PLATFORM PRICED IT, and whether
   * that holds Pay back. A voucher is charged only at the platform's own figure,
   * so Pay waits for the platform's quote; and a voucher the quote says has
   * nothing to come off — a THB voucher with no tickets, a 1+1 short of two kids
   * of its package — is shown with the platform's reason rather than carried to
   * a commit that would refuse it. A free-item voucher is a sale on its own: the
   * item is the line, and the platform puts it on the bill.
   */
  const voucherQuote =
    voucher.held && cart.quote.source === 'platform' ? (cart.quote.voucher ?? null) : null;
  /**
   * Why the platform's figure is missing, when it is: its refusal in its own
   * words (a lost hold answers VOUCHER_NOT_HELD), and "online only" only when
   * nothing answered (`voucherUnpricedReason`).
   */
  const voucherUnpriced = voucher.held
    ? voucherUnpricedReason({
        quote: cart.quote,
        pending: cart.pending,
        error: cart.error,
        offline: tillOffline(),
      })
    : null;
  const voucherHoldsPay =
    voucher.held !== null && (voucher.busy || voucherQuote === null || !voucherQuote.applicable);
  /**
   * A voucher that is itself what the sale hands over — a free item, or a
   * hand-over prize (C2) — is a sale on its own: Pay runs for it with nothing
   * else on the cart, and the platform prices, commits and closes it at ฿0.
   */
  const voucherGift = voucherIsGift(voucher.held);
  /** SCRUM-798 — what the Golden Ticket's line holds now, once it is rung up. */
  const giftLineOnCart = lines.find((l) => l.voucherGift);
  const giftOnCart = giftLineOnCart
    ? { adults: giftLineOnCart.adults, socks: giftLineOnCart.socks, dropOff: !!giftLineOnCart.dropOff }
    : null;
  /** Rung up with the voucher: it goes only with a void now, which Cancel does. */
  const voucherRungUp =
    voucher.held !== null && saleWriter.committed?.id === voucher.held.saleId;
  // SCRUM-1048 — extra food credit is sold online only: on the box lane Pay
  // waits, and says why, until the line is removed or the link is back.
  const extraCreditOffline = lane === 'box' && lines.some((l) => l.extraCredit);
  // SCRUM-1205 — an Eat & Play pass added after a discount that would come off
  // it: on the box lane the platform cannot refuse it before the sale is
  // queued, so Pay waits, and says why, until the discount goes or moves.
  const eatAndPlayDiscountOffline =
    lane === 'box' &&
    tillDiscountReachesEatAndPlay({ eatAndPlayLineIds, manualDiscounts, promoCodes: discounts });
  /**
   * SCRUM-1241 — what Pay does on this step: it goes on (the drop-off form or
   * payment), or it is held and the order column says what is missing and
   * what to do. On the details step it goes on once what that step waits for
   * is in (the till's own customer half fills it as the family types).
   */
  const payPress = payPressAt({
    step,
    contactMissing: step === 4 && !campaign ? missingContactDetail({
      hasMember: member !== null,
      supervisionResolved,
      phone: customerPhone.trim(),
      nickname: customerNickname,
      verificationPending: pendingVerification !== null,
    }) : null,
    dropOffSetupMissing: !allLengthsChosen || !allNanniesAssigned,
  });
  const payHeldReason = payPress.kind === 'held' && lines.length > 0 ? payPress.reason : null;
  const canPay =
    (lines.some((l) => l.kids + l.adults > 0) || voucherGift) &&
    allLengthsChosen &&
    allNanniesAssigned &&
    !voucherHoldsPay &&
    !extraCreditOffline &&
    !eatAndPlayDiscountOffline &&
    payPress.kind !== 'held';

  // SCRUM-883 — the platform's answer for the finished sale, read once: both
  // halves show the credit it granted, never the till's own list. SCRUM-963 —
  // the receipt number the finalise answer carried is given at once, so the
  // success line (and the door check-in dialog's) never waits for the read.
  const writtenReceipt = saleWriter.state.kind === 'written' && saleWriter.state.saleId === saleResult?.id ? saleWriter.state.sale.receiptNumber : null;
  const saleIssue = useSaleIssue(saleResult?.id ?? '', writtenReceipt ? { kind: 'receipt', number: writtenReceipt } : undefined, saleResult ? boxSaleIssue(saleResult.id) : null);
  const shownResult = saleResult
    ? withPlatformCredit(saleResult, saleIssue.grants, !!laneSale(saleResult.id)?.answer?.finalised)
    : null;

  // Build a live, Sale-shaped view model for the customer display. Once the sale
  // is finalized (step 6) we use the locked-in result so credit grants/ids stay stable.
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
      // The amount the visitor's own screen shows while paying is the quoted
      // one, not a second computation of it (S2-09a). `buildSale` prices the
      // preview from the prototype's arithmetic; everything else on the
      // preview — the lines, the grants — is unchanged.
      total: cart.totals.total,
    };

  // The supervision policy drives the step-7 gate (staff) and consent screen
  // (customer); both read the same lifted draft (superSlots).
  const supervisionPolicy = getSupervisionPolicy();

  let customerStage: CustomerStage;
  if (step === 6) customerStage = 'thankyou';
  else if (step === 5) customerStage = 'payment';
  else if (step === 4 || step === 7 || step === 8) customerStage = 'input';
  // SCRUM-1203 — at rest on Park Admission the display asks for the language,
  // then the phone, as before; the Campaigns list leaves it on its welcome.
  else if (step === 1 && door === 'campaigns') customerStage = 'welcome';
  else if (step === 1) customerStage = 'identify';
  else if (lines.length > 0) customerStage = 'order';
  else customerStage = 'welcome';
  // SCRUM-885 — what both customer screens are handed: the welcome greets the
  // member the check found, and one created on this sale as a first visit.
  const customerMember = welcomedMember(customerStage, member, createdMemberId);
  // SCRUM-763 — the customer half asks the guest's language before the phone
  // number, once per sale: `resetSale` moves the epoch, and the next guest chooses again.
  const customerLanguage = useLanguageChoice(customerStage === 'identify', `${saleEpochRef.current}`);
  // SCRUM-1077 — and the language pressed is saved with this sale, for the gate's messages.
  const chooseCustomerLanguage = (lang: SupportedLang) => {
    customerLanguage.choose();
    setGuestLanguage(guestLanguageChoice(saleKeyRef.current, lang));
  };

  const reviewCandidate: Omit<ChildReviewPrompt, 'kind' | 'requestId'> = {
    visitorId: reviewVisitorId, referenceDate: reviewReferenceDate,
    slots: superSlots.map(slot => ({ id: slot.id, savedChildId: slot.savedChildId ?? null, name: slot.name,
      dateOfBirth: slot.dateOfBirth ?? null,
      ageYears: slot.dateOfBirth ? childReviewAge(slot.dateOfBirth, reviewReferenceDate) : slotAge(slot),
      confirmed: confirmedSavedIds.includes(slot.id) })),
    choices: (member?.savedChildren ?? []).map(child => ({ id: child.id, name: child.childName,
      dateOfBirth: child.dateOfBirth ?? null,
      ageYears: child.dateOfBirth ? childReviewAge(child.dateOfBirth, reviewReferenceDate) : child.childAge })),
    save: reviewSave.save, canContinue: reviewCanContinue,
  };
  const displayOnline = reviewOnline && cart.quote.source === 'platform' && !cart.pending && !cart.error;
  // Only a child with an age has a requirement: one not yet aged is shown as
  // waiting for it, never priced as the youngest band (SCRUM-764).
  const consentRequirements = resolveGroupRequirements(superSlots.flatMap(slot => {
    const age = slotAge(slot);
    return age === null ? [] : [{ id: slot.id, age }];
  }), supervisionPolicy);
  const consentRows = superSlots.map(slot => ({ slot, outcome: slotAge(slot) === null
    ? { effective: 'none' as const, needsConsent: false, service: null }
    : resolveSupervisionOutcome(consentRequirements.find(item => item.id === slot.id)?.requirement ?? 'none', slot.waived, slot.optIn) }));
  const slotAgeOf = (slot: SupervisedSlot): number | null => {
    const age = slotAge(slot);
    return age === null || age > 17 ? null : age;
  };
  const consentRequired = consentRows.some(row => row.outcome.needsConsent);
  // SCRUM-1020 — what the family changed of a saved child's care notes on the
  // display, for the cashier, as it happens (as SCRUM-1014 tells a removal).
  const displayCareLines = superSlots.flatMap((slot) => {
    const line = displayCareLine(slot, profileCareNote(slot, member?.savedChildren ?? []),
      profileMedicalNote(slot, member?.savedChildren ?? []));
    return line ? [{ id: slot.id, line }] : [];
  });
  // SCRUM-1020 — the ticket lines "Edit details" adds a child to, and this
  // family's saved children not on the form yet.
  const editTicketLines = gateTicketLines(lines, superSlots);
  const editSavedOffForm = savedChildrenOffForm(member?.savedChildren ?? [], superSlots);
  const consentStaffReady = !gateSaving && consentRows.every(row => !row.outcome.needsConsent || !!row.slot.childPhotoUrl);
  const consentConfirmations = sortedConfirmations(supervisionPolicy).map(item => ({ id: item.id, text: item.text, translations: item.translations,
    required: item.required, acknowledged: superAcknowledgedConfirmationIds.includes(item.id) }));
  /** The registration uses the contact the family and reception see on this form. */
  const consentContactProblem = messagingPhoneProblem(superParentPhone);
  function editGuardian(field: 'name' | 'phone', value: string, source: 'guest' | 'staff') {
    const same = field === 'name' ? superParentName.trim() === value.trim()
      : consentFormPhone(superParentPhone) === consentFormPhone(value);
    if (!same && (source === 'staff' || lane !== 'box')) setGuestEdited(fields => source === 'staff' ? fields.filter(item => item !== field)
      : fields.includes(field) ? fields : [...fields, field]);
    if (field === 'name') setSuperParentName(value);
    else setSuperParentPhone(value);
  }
  const changeGuardianPhone = (next: string) => editGuardian('phone', next, 'staff');
  const changeGuardianChannel = (next: ContactChannel) => setSuperParentContactMethod(next);
  /** Reuse stays linked to the returning child whose photo was offered. */
  const photoStateOf = (slot: SupervisedSlot) => slotPhotoState(slot, lastPhotos);
  /** An accepted previous photo needs no camera. Staff can reopen the choice. */
  const familyPhotoOf = ({ slot, outcome }: (typeof consentRows)[number]) => photoStateOf(slot) === 'awaits' ? {} : consentSlotPhoto({
    needsConsent: outcome.needsConsent, photoState: photoStateOf(slot), hasPhoto: !!slot.childPhotoUrl,
    stationId: station?.stationId, throughCounterBox: hasBridgeOrigin() && slot.lastPhotoChoice?.choice !== 'new' });
  /**
   * SCRUM-1053 — a photo is still missing and every missing one is a saved
   * child's last photo staff are comparing ("Still matches" or "Take a new
   * one") that the family's screen cannot take: nothing of the photo is the
   * family's to do yet (`photoWithStaffOnly`).
   */
  const photoMissing = (row: (typeof consentRows)[number]) => row.outcome.needsConsent && !row.slot.childPhotoUrl;
  const guestChoosingPhoto = consentRows.some(({ slot, outcome }) => outcome.needsConsent && photoStateOf(slot) === 'awaits');
  const consentPhotoWithStaff = !guestChoosingPhoto && photoWithStaffOnly(consentRows.filter(photoMissing)
    .map(row => ({ photoState: photoStateOf(row.slot), familyAsked: familyPhotoOf(row).photo !== undefined })), consentDisplayCamera);
  /** SCRUM-1018 — a returning family whose children are all saved: the agreements alone. */
  const consentAgreementsOnly = agreementsOnlyForm({ guardianFromProfile: superGuardianFromProfile, slots: superSlots });
  /**
   * SCRUM-764 — THE DROP-OFF AND NANNY FORMS ON THE CUSTOMER SCREEN.
   *
   * The family fills each child's name, age and care notes, their own name,
   * the consent and the confirmations on their own screen, in their language,
   * step by step; every step lands here (`fill`), so the staff gate and the
   * staff copy follow the form as it is filled and reception can help with
   * it. A child from the family's saved profile keeps their care notes off the
   * public screen: the profile holds them, and the screen says to tell the team
   * if anything has changed. The photo, the food choice and the waivers stay
   * with staff, and the agreement ticks are the family's alone.
   *
   * SCRUM-1020 — a saved child in care is the exception now: the family sees
   * that child's allergy and medical notes and may update them on the display
   * (`lib/displayCareNotes`).
   */
  /**
   * SCRUM-1021 — the food credit on the form, for a child in care: the
   * ticket's own credit, shown as included with no extra charge (it goes on
   * their band at check-in), and the extra prepaid credit, for the family to
   * choose on their screen (not over prepaid items staff chose).
   */
  const slotIncludedCreditTHB = (slot: SupervisedSlot): number =>
    Math.round(includedCreditTHB(slot.ticketType, tier ?? getDefaultTier().id,
      lines.some((line) => line.id === slot.sourceLineId && !!line.voucherGift)));
  const consentSlotFood = (slot: SupervisedSlot, inCare: boolean): { includedCreditTHB?: number; extraCreditTHB?: number; orderWithIncludedCredit?: boolean } => {
    if (!inCare) return {};
    const included = slotIncludedCreditTHB(slot);
    const extra = extraCreditOfSlot(slot);
    return { ...(included > 0 ? { includedCreditTHB: included } : {}), ...(extra !== null ? { extraCreditTHB: Math.min(100_000, extra) } : {}),
      // SCRUM-1054 — the parent's included-credit tick, as the till holds it; the form shows it while no extra is chosen.
      // Not asked while the till works through its counter box, whose lane does not carry it.
      ...(lane !== 'box' && asksOrderWithIncluded(slot, included) ? { orderWithIncludedCredit: slot.orderWithIncludedCredit === true } : {}) };
  };
  /** Automatic finish waits for every required photo, whichever screen supplied it. */
  const consentFamilyReady = consentStaffReady && (!consentRequired || consentContactProblem === null);
  const consentAgreed = consentSlotsComplete(consentRows.map(({ slot }) => ({ name: slot.name, ageYears: slotAgeOf(slot) })))
    && (!consentRequired || !!superParentName.trim() && superConsentAck)
    && consentConfirmations.every(item => !item.required || item.acknowledged);
  const consentBase: Omit<ConsentPrompt, 'kind' | 'requestId' | 'completed'> = {
    visitorId: reviewVisitorId,
    slots: consentRows.map(({ slot, outcome }) => ({ id: slot.id, name: slot.name.slice(0, 100),
      ageYears: slotAgeOf(slot), requirement: outcome.effective,
      dateOfBirth: slot.dateOfBirth ?? null,
      // SCRUM-857 — the family takes the photo on the paired display: each
      // child the photo is asked for, and whether this till holds one yet.
      // SCRUM-1230 — a returning child's too while staff compare the last
      // one; not once staff reuse it ("Still matches").
      ...familyPhotoOf({ slot, outcome }),
      ...consentSlotFood(slot, outcome.needsConsent),
      // SCRUM-1020 — a saved child in care: the family sees the allergy and
      // medical notes the till holds and may update them (`careShown`); the
      // food notes stay the profile's. Any other saved child, as before.
      // SCRUM-1020 fix round — and the record's medical notes beside the
      // allergy line, with the medical alert staff set (shown, not changed).
      ...(slot.savedChildId ? { saved: true, ...(careShownFor(slot, outcome.needsConsent) ? {
        careShown: true, allergiesMedical: slot.allergiesMedical.slice(0, 500),
        ...(slot.medicalNotes !== undefined ? { medicalNotes: slot.medicalNotes.slice(0, 500) } : {}),
        ...(member?.savedChildren?.find((c) => c.id === slot.savedChildId)?.medicalAlert ? { medicalAlert: true } : {}),
        ...(slot.careNoneConfirmed && (!slot.allergiesMedical.trim()
          || (slot.medicalNotes !== undefined && !slot.medicalNotes.trim())) ? { allergiesNone: true } : {}),
      } : {}) } : {
        allergiesMedical: slot.allergiesMedical.slice(0, 500), foodRestrictions: slot.foodRestrictions.slice(0, 200),
        medicalNotes: (slot.medicalNotes ?? '').slice(0, 500),
      }) })),
    guardianName: superParentName, guardianKnown: superGuardianFromProfile || undefined, consentRequired, consentAcknowledged: superConsentAck,
    confirmations: consentConfirmations,
    ...(lane !== 'box' || guardianLineId ? { guardianLineId } : {}),
    guardianPhone: superParentPhone.trim().slice(0, 32),
    // SCRUM-863 — sent with the number: the family may choose the app.
    contactChannel: superParentContactMethod,
    fees: { nannyHourlyTHB: dropOffPricing.nannyHourlyRateTHB, dropOffFeeTHB: dropOffPricing.oneTimeFeeTHB },
    // SCRUM-1018 — a returning family is asked only the agreements (their
    // screen opens on that one step whatever step the till last heard).
    ...(consentAgreementsOnly ? { agreementsOnly: true } : {}),
    ...((member?.savedChildren?.length ?? 0) > 0 ? { returningReview: true } : {}),
    // SCRUM-1053 — the photos still missing are staff's to decide here: the
    // family's screen does not name a photo meanwhile.
    ...(consentPhotoWithStaff ? { photoWithStaff: true as const } : {}),
    // SCRUM-857 — the till follows the family's step: their screen sends it
    // with every fill, and a display that re-pairs opens on it.
    familyStep: consentFamilyStep ?? 'children',
    staffReady: consentFamilyReady,
    canContinue: consentFamilyReady && consentAgreed,
  };
  // SCRUM-943 — a till that asks the display for a photo wants to hear when it
  // cannot take one, so staff are told and take it here.
  const consentPhotoAsked = consentBase.slots.some(slot => slot.photo !== undefined);
  if (consentPhotoAsked) consentBase.reportsCamera = true;
  const consentSignature = JSON.stringify(consentBase);
  /**
   * SCRUM-1220 — A FORM THE FAMILY FINISHED STAYS FINISHED WHILE STAFF EDIT
   * IT: what staff change in "Edit details" or take at the till (the photo, a
   * name, a note) leaves the family's screen saying the form is with the team,
   * as long as the family's part stays complete. Kept for this visitor of this
   * sale (`reviewScope`); a change that leaves something of the family's
   * missing (a child staff add with no photo yet) opens the form for them again.
   */
  const consentCandidate = { ...consentBase, ...(consentStaffOnly ? { helpPending: true } : {}), familyView: consentFamilyView,
    completed: consentCompletedScope === reviewScope && consentBase.canContinue };
  useEffect(() => {
    if (consentCompletedScope !== null && !gateSaving && (consentCompletedScope !== reviewScope || !consentBase.canContinue)) {
      setConsentCompletedScope(null);
    }
  }, [consentCompletedScope, gateSaving, reviewScope, consentBase.canContinue]);
  /**
   * SCRUM-857 — every check the staff's "Continue to payment" makes, on the
   * till's own copy of the form: each child named and aged, the name and the
   * consent, the confirmations, a photo of each child in care (canContinue),
   * and a number able to take messages (SCRUM-1018: shown, not confirmed).
   * Only then does the family's Done write the registration and move the
   * sale on.
   * SCRUM-1220 — every photo here, whoever takes it: the published form asks
   * only the family's part (`consentFamilyReady`).
   */
  const familyGateReady = consentStaffReady && consentAgreed
    && (!consentRequired || consentContactProblem === null);
  // SCRUM-857 — while the family's Done is being saved their screen keeps the
  // form they finished, saying so; a Done that could not be saved opens it
  // again, saying that instead.
  const consentShown = consentFinishing
    ?? (consentNotSaved && !consentCandidate.completed ? { ...consentCandidate, notSaved: true } : consentCandidate);
  // SCRUM-764 — the form stays on the family’s screen when they ask for help:
  // reception helps with the details here, and the agreement ticks stay theirs.
  // SCRUM-943 — staff who go Back while the family's Done is being saved
  // leave the finished form on the family's screen, saying it is saving,
  // until the save lands: not the cart without the drop-off.
  const savingAfterBack = step !== 7 && consentFinishing !== null;
  const consent = (step === 7 || savingAfterBack) && displayOnline
    && ConsentPromptSchema.safeParse({ ...consentShown, kind: 'consent', requestId: 'validation' }).success
    ? consentShown : undefined;
  const consentScope = `${reviewScope}:${consentSignature}`;
  const consentContext = useRef({ scope: consentScope, signature: consentSignature, consent, online: displayOnline, step });
  consentContext.current = { scope: consentScope, signature: consentSignature, consent, online: displayOnline, step };
  // SCRUM-1014 — a place with no saved child in it goes to the display too:
  // the family names the new child there, as on the prototype's customer screen.
  const reviewReadyForDisplay = step === 8 && displayOnline && !!member && superSlots.length > 0
    && ChildReviewPromptSchema.safeParse({ ...reviewCandidate, kind: 'child_review', requestId: 'validation' }).success;
  const childReview = reviewReadyForDisplay && !reviewStaffOnly ? reviewCandidate : undefined;
  reviewContext.current.eligible = !!childReview;
  // Each sale, answer, retry or save transition invalidates actions from the previous form.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const inlineRequestId = useMemo(() => crypto.randomUUID(), [consentScope, displayAnswerRevision, consentNotSaved, gateSaving]);
  const acceptFamilyAction = (action: ConsentAction, published: ConsentPrompt, shownForm: typeof consentShown) => {
      // SCRUM-857 — THE FAMILY'S DONE MOVES THE SALE ON, without staff (the
      // owner's ruling of 8 November). It is taken here only for this sale,
      // this family and the form revision it was pressed on (the checks
      // above), and then honoured only while the till is still on that form
      // and every check the staff's Continue makes passes: the same gate then
      // writes the registration and moves on, and the family's screen says it
      // is saving. Otherwise the form stays finished on their screen and staff
      // finish it here, as before.
      const familyDone = action.action === 'done';

      // SCRUM-764 — the family's step, mirrored here; every answer taken moves
      // their screen on to a new request, even one that changed nothing.
      takeConsentAction(action, {
        slots: superSlots, guardianPhone: superParentPhone, signature: consentSignature,
        // SCRUM-1020 — the saved children whose care notes the form showed the
        // family, as published, and each one's note on the profile.
        care: { shown: published.slots.flatMap((slot) => (slot.saved && slot.careShown ? [slot.id] : [])),
          profileNote: (slot) => profileCareNote(slot, member?.savedChildren ?? []),
          profileMedical: (slot) => profileMedicalNote(slot, member?.savedChildren ?? []) },
        updateSlot: handleUpdateSlot, setGuardianName: value => editGuardian('name', value, 'guest'),
        setGuardianPhone: value => editGuardian('phone', value, 'guest'),
        setLineId: setGuardianLineId, setContactChannel: setSuperParentContactMethod,
        contactChannel: superParentContactMethod,
        // Preserve fixed fields on a prompt from an older till.
        phoneFixed: published.phoneFixed === true,
        nameFixed: published.guardianFixed === true,
        setFamilyStep: setConsentFamilyStep, setFamilyView: setConsentFamilyView,
        setDisplayCamera: setConsentDisplayCamera,
        setConsentAcknowledged: setSuperConsentAck, setAcknowledgedConfirmationIds: setSuperAcknowledgedConfirmationIds,
        setCompletedSignature: (signature) => {
          // SCRUM-1220 — kept for this visitor while the family's part stays complete (`consentCandidate`).
          setConsentCompletedScope(signature === null ? null : reviewScope);
          // A step from the family clears what an earlier Done could not save.
          if (signature === null) { setConsentNotSaved(null); return; }
          if (!familyDone) return;
          const decision = familyDoneDecision({
            onForm: step === 7, sameForm: consentContext.current.scope === consentScope,
            saving: gateRunningRef.current, ready: familyGateReady,
          });
          if (decision === 'move_on') runSupervisionGate('family', { ...shownForm, completed: true, finishing: true, notSaved: undefined });
        },
        askedForHelp: () => setConsentStaffOnly(true),
        answered: () => setDisplayAnswerRevision(previous => previous + 1),
        // SCRUM-857 — the family's photo, collected from the platform and kept
        // on the child's slot exactly as a photo staff take is kept: uploaded to
        // the registration when it is written. A picture that arrives after the
        // sale or the visitor moved on is dropped.
        takePhoto: (slotId, fileId) => {
          const stationId = station?.stationId;
          const visitorId = action.visitorId;
          if (!stationId) return;
          void collectDisplayConsentPhoto(stationId, { fileId, visitorId, slotId }).then((dataUrl) => {
            if (reviewEpoch !== saleEpochRef.current || reviewContext.current.visitorId !== visitorId
              || !reviewContext.current.slots.some(slot => slot.id === slotId && slot.lastPhotoChoice?.choice !== 'matches')) return;
            handleUpdateSlot(slotId, { childPhotoUrl: dataUrl });
          }, () => undefined);
        },
      });
  };
  const linkedDisplay = useTicketDisplay(station?.stationId ?? null, {
    stage: savingAfterBack && consent ? 'input' : customerStage, step: savingAfterBack && consent ? 7 : step,
    sessionKey: `${saleEpochRef.current}`, tier: tier ?? getDefaultTier().id,
    saleKey: saleKeyRef.current,
    phone: customerPhone, nickname: customerNickname, contactChannel: customerContactChannel, member: customerMember,
    sale: { ...liveSale, id: saleWriter.committed?.id ?? liveSale.id }, totals: cart.totals,
    rateMode: cart.quote.pricingMode,
    online: displayOnline,
    quoteRefreshing: reviewOnline && cart.pending,
    payment: paymentDisplay, voucherPrize: voucher.held?.view.prize ?? null, nothingToPay: saleOwesNothing,
    pricePending: voucherPricePending,
    childReview, reviewRevision, consent, consentRevision: `${consentSignature}:${consentCandidate.completed}:${consentStaffOnly}:${consentFinishing ? 'finishing' : ''}:${consentNotSaved ? 'not-saved' : ''}`,
    answerRevision: displayAnswerRevision,
  }, async answer => {
    if (answer.type === 'consent') {
      const current = consentContext.current;
      const action = ConsentActionSchema.safeParse(answer.payload);
      if (reviewEpoch !== saleEpochRef.current || staffLocked.current || current.scope !== consentScope
        || current.step !== 7 || !current.online || !current.consent || !action.success) return false;
      const prompt = ConsentPromptSchema.safeParse({ ...current.consent, kind: 'consent', requestId: action.data.requestId });
      if (!prompt.success) return false;
      if (!consentActionAllowed(prompt.data, action.data)) return false;
      acceptFamilyAction(action.data, prompt.data, current.consent);
      // A step never authorises registration, policy changes or payment; only a
      // Done on a form that passes every check does (SCRUM-857, above), through
      // the gate staff's Continue runs.
      return true;
    }
    if (answer.type === 'child_review') {
      const current = reviewContext.current;
      const action = answer.payload;
      if (reviewEpoch !== saleEpochRef.current || staffLocked.current || current.step !== 8 || !current.online || current.staffOnly || !current.eligible
        || action.visitorId !== current.visitorId) return false;
      if (action.action === 'staff_help') {
        setReviewStaffOnly(true);
        setReviewRevision(previous => previous + 1);
        return true;
      }
      if (action.action === 'retry') {
        if (reviewSave.save.status !== 'failed' || reviewSave.save.slotId !== action.slotId
          || reviewSave.save.actionId !== action.retryActionId) return false;
        await reviewSave.retry(action.slotId, action.retryActionId);
      } else {
        if (reviewSave.save.status !== 'idle') return false;
        if (action.action === 'done') {
          if (reviewCanContinue) finishReview();
          else setReviewRevision(previous => previous + 1);
          return true;
        }
        if (action.action === 'back') { handleSupervisionBack(); return true; }
        const slot = current.slots.find(item => item.id === action.slotId);
        if (!slot) return false;
        // SCRUM-1014 — the family adds and removes children on the display
        // ("+ A new child", "Remove from saved", a new child's name and age):
        // what each means here is `lib/familyReviewChange`.
        if (action.action === 'remove' || action.action === 'new_child' || action.action === 'select' && action.choiceId === null) {
          const change = familyReviewChange(action, { slots: current.slots,
            savedChildren: current.member?.savedChildren ?? [], referenceDate: reviewReferenceDate });
          if (!change) return false;
          if (change.kind === 'mark_new') { markSlotNew(change.slotId); return true; }
          if (change.kind === 'remove') {
            if (await removeSavedFromDisplay(change.slotId, change.child)) setReviewDisplayChange(familyReviewChangeLine(change));
          } else {
            handleUpdateSlot(change.slotId, change.patch);
            reviewDisplaySlotsRef.current.add(change.slotId);
            setReviewDisplayChange(familyReviewChangeLine(change));
          }
        } else if (action.action === 'select') {
          const saved = current.member?.savedChildren?.find(child => child.id === action.choiceId);
          if (!saved || current.slots.some(item => item.id !== slot.id && item.savedChildId === saved.id)) return false;
          handleAssignSaved(slot.id, saved);
          return true;
        } else {
          if (action.savedChildId !== slot.savedChildId) return false;
          const saved = current.member?.savedChildren?.find(child => child.id === slot.savedChildId);
          if (!saved || !slot.savedChildId || !action.name.trim() || action.ageYears === null || action.ageYears > 17
            || action.dateOfBirth !== null && childReviewAge(action.dateOfBirth, reviewReferenceDate) !== action.ageYears) return false;
          const patch = childReviewPatch(action, saved);
          handleUpdateSlot(slot.id, { name: action.name.trim(), dateOfBirth: action.dateOfBirth ?? undefined, age: String(action.ageYears) });
          setConfirmedSavedIds(previous => previous.filter(id => id !== slot.id));
          await reviewSave.confirm(slot.id, slot.savedChildId, patch, answer.actionId);
        }
      }
      if (reviewEpoch !== saleEpochRef.current || reviewContext.current.scope !== current.scope) return false;
      setReviewRevision(previous => previous + 1);
      return true;
    }
    if (answer.type === 'identify' && step === 1 && answer.phone?.trim()) {
      // SCRUM-1077 — the display shows its first screen only once the guest chose a language.
      const chosen = guestLanguageChoice(saleKeyRef.current, answer.language);
      if (chosen) setGuestLanguage(chosen);
      setCustomerPhone(answer.phone);
      if (answer.nickname !== undefined) setCustomerNickname(answer.nickname);
      if (answer.contactChannel !== undefined) handleCustomerContactChannelChange(answer.contactChannel);
      identifyPhone(answer.phone, { nickname: answer.nickname, channel: answer.contactChannel });
    } else if (answer.type === 'contact_done' && step === 4 && answer.phone?.trim()
      && answer.nickname !== undefined && answer.contactChannel !== undefined) {
      setCustomerPhone(answer.phone);
      setCustomerNickname(answer.nickname);
      handleCustomerContactChannelChange(answer.contactChannel);
      finishCustomerContact(answer.phone, answer.nickname, answer.contactChannel);
    } else {
      // SCRUM-762 — nothing here moves the sale on: a Skip from a customer
      // screen that still shows one (the counter box's own display changes
      // with the box release), or details sent with no number. The number is
      // required, so the screen asks again — a new request clears the answer
      // the station keeps, instead of leaving the family on "please wait".
      setDisplayAnswerRevision(previous => previous + 1);
    }
  }, !locked);
  // SCRUM-1088 — staff may ask the paired customer display to take the child's photo in the private dialogs.
  const displayPhoto = useDisplayPhoto(station?.stationId ?? null, linkedDisplay, { active: !locked });
  const windowScope = JSON.stringify([draftScope, saleEpochRef.current]);
  const connectedWindowAvailable = !!draftScope && !locked && customerScreenOnDisplay(linkedDisplay).length > 0;
  const customerWindowOpen = connectedWindowAvailable && customerWindowScope === windowScope;
  useEffect(() => {
    if (!connectedWindowAvailable || customerWindowScope !== windowScope) setCustomerWindowScope(null);
  }, [connectedWindowAvailable, customerWindowScope, windowScope]);
  const inlineDisplay = showCustomerDisplay && (!linkedDisplay.connected.length || !linkedDisplay.supported || !!linkedDisplay.error);
  // SCRUM-1203 — where the till waits on the customer's screen and no separate
  // display can take the step, staff are offered the customer half right there.
  const customerScreenOffer = !showCustomerDisplay && (!linkedDisplay.connected.length || !linkedDisplay.supported || !!linkedDisplay.error)
    ? <div className="flex flex-wrap items-center justify-between gap-2" role="status" data-testid="customer-screen-offer">
      <span className="text-sm text-muted-foreground">The customer needs their screen for this step.</span>
      <Button variant="outline" className="min-h-11 gap-2" onClick={() => setShowCustomerDisplay(true)}><Monitor className="w-4 h-4" />Show customer display</Button>
    </div>
    : null;
  // SCRUM-764 — the agreement ticks are the family's while the form is on
  // their screen; when the paired display cannot take it (the counter box lane,
  // a price still being worked out), staff go through them with the family here.
  const staffTicks = staffTicksAgreements({ formPublished: !!consent, displayConnected: linkedDisplay.connected.length > 0,
    displaySupported: linkedDisplay.supported, displayError: !!linkedDisplay.error });
  // SCRUM-1220 — where staff give those ticks with the family: "Edit details", as "Private child
  // details" let them before (a display paired that cannot show the form). With no display paired
  // the family ticks on the till's own customer half, as before.
  const staffGivesTicks = staffTicks && linkedDisplay.connected.length > 0;
  // The paired guest form occupies the staff tablet while the family fills it.
  const consentMirror = step === 7 && !!consent && !staffTicks && !inlineDisplay;
  const staffForm = step === 7 && !staffChecksOpen && (inlineDisplay || consentMirror)
    ? consentShown : undefined;
  // SCRUM-943 — staff are told when the family's screen cannot take a photo
  // still needed, and that it is taken here. SCRUM-1230 — the true reason:
  // "not at this station" only for a counter-box till or no station.
  const consentCameraLine = consentMirror && !consentCandidate.completed && !consentFinishing
    ? guestChoosingPhoto ? 'The guest can choose the saved photo or take a new photo. Staff can change the choice here.'
      : staffCameraLine({ photoStillNeeded: consentRows.some(photoMissing),
        stationTakesPhotos: !!station?.stationId && (!hasBridgeOrigin() || consentRows.filter(photoMissing)
          .every(({ slot }) => slot.lastPhotoChoice?.choice === 'new')), displayCamera: consentDisplayCamera })
    : null;
  // SCRUM-857 — the photo the till holds for each child (the family's from
  // their screen, or one staff took), shown on that copy where the family's
  // screen has its camera.
  const consentMirrorPhotos: Record<string, string> = Object.fromEntries(
    superSlots.flatMap(slot => slot.childPhotoUrl ? [[slot.id, slot.childPhotoUrl] as const] : []));
  // SCRUM-1230 — the children whose photo controls stand beside the family's form on the till (`FormPhotoControls`).
  const formPhotoIds = consentRows.filter(row => row.outcome.needsConsent).map(row => row.slot.id);
  const displayInUse = linkedDisplay.connected.length > 0;
  useEffect(() => {
    // A visitor may be typing on the separate display while staff are locked.
    // A shell reload would discard the retained prompt before its answer arrives.
    setSaleOpen('ticket-display', displayInUse);
    return () => setSaleOpen('ticket-display', false);
  }, [displayInUse]);
  // SCRUM-942 — while this till is locked with the family's form open on its
  // paired display, the lock screen says so, and says when they press Done.
  // SCRUM-964 — `ended`: under an ended session the line stands as the till last knew it.
  // SCRUM-1220 — and a form the family finished before the till locked says so too (`formDone`).
  useLockedFamilyFormWatch({ locked, stationId: station?.stationId ?? null, ended: !!sessionEnded, available: displayOnline,
    formOpen: consentMirror && !consentCandidate.completed && !consentFinishing,
    formDone: consentMirror && consentCandidate.completed && !consentFinishing });
  /**
   * SCRUM-1220 — THE FAMILY'S DONE CANNOT BE MISSED ON THE TILL: a notice over
   * whatever the till shows (a dialog included) once the family has finished
   * the form on the display, until staff press OK, the sale moves on, or the
   * form opens for the family again. Not drawn under the lock: the lock
   * screen says it there.
   */
  const familyNotice = locked || (step !== 7 && !savingAfterBack) ? null : familyFormNotice({
    finishing: !!consentFinishing, notSaved: consentNotSaved, finished: consentMirror && consentCandidate.completed,
    photoStillNeeded: consentRows.some(row => row.outcome.needsConsent && !row.slot.childPhotoUrl),
    numberToCorrect: consentRequired && consentContactProblem !== null,
  });
  const familyNoticeKey = familyNotice ? `${reviewScope}:${familyNotice.kind}` : null;
  const [familyNoticeClosed, setFamilyNoticeClosed] = useState<string | null>(null);
  // Once it has gone (the form opened again, the till locked), the family's next Done shows it again.
  const familyNoticeUp = familyNotice !== null;
  useEffect(() => {
    if (!familyNoticeUp) setFamilyNoticeClosed(null);
  }, [familyNoticeUp]);

  // SCRUM-1200 — THE BIRTHDAY BOOKING INSIDE THE TILL: kept outside the
  // screen (`birthdaySaleStore`), so a lock and an unlock come back to it; its
  // customer display hand-over is held here, above the lock, as the draft is.
  // A booking another account started is never shown to the next one.
  const birthdayKept = useBirthdaySale();
  // A booking set aside while its QR waits (SCRUM-1200) leaves the till to its ticket sales.
  const birthday = birthdayKept && !birthdayKept.setAside ? birthdayKept : null;
  useEffect(() => {
    if (operator?.id) birthdaySale.forAccount(operator.id);
  }, [operator?.id]);
  useBirthdayDisplay(linkedDisplay.handover, birthday);
  const birthdayOpen = birthdayKept !== null;
  useEffect(() => {
    // A booking being made is an open sale: the app does not reload under it.
    setSaleOpen('birthday-booking', birthdayOpen);
    return () => setSaleOpen('birthday-booking', false);
  }, [birthdayOpen]);

  // SCRUM-1213 — the order column folded to its rail, remembered on this device.
  const orderFold = useOrderPanelFold();

  // Retain the same visitor through a staff lock, but unmount every child
  // surface and portal so no member details or staff controls remain visible.
  if (locked) return null;

  // SCRUM-1203 — the campaigns on sale today, on the branch's own calendar.
  const campaignsToday = groupCampaigns(getTicketTypes(), serverTradingDate() ?? branchTradingDate());
  // SCRUM-1203 — the Golden Ticket gift sale: the shop item whose sale mints
  // the Golden Ticket voucher, at the Shop's own price today.
  const giftItem = goldenGiftItem(getActiveMerchItems());
  const goldenGift = giftItem ? { item: giftItem, unitTHB: merchLineTotal(giftItem, 1) } : null;
  const campaignCardCount = campaignsToday.length + (goldenGift && !campaignsToday.some((group) => group.golden) ? 1 : 0);

  const staffTill = (
    <div className="flex h-full w-full bg-background text-foreground overflow-hidden">
      {/* LEFT AREA: MAIN WIZARD */}
      <div className="flex-1 flex flex-col border-r bg-card/30 min-w-0">
        {/* SCRUM-1213 — the unpaid-sale card, a full-width bar across the top
            of the selling area: SCRUM-407, an unpaid sale a reload or a tab
            left behind at this till; one this account rang up here can be
            resumed as well as voided. Inert with the order column while the
            payment step holds it. */}
        {step < 6 && (leftBehind.sales.length > 0 || leftBehind.refusal) && (
          <div className="shrink-0 space-y-2 px-(--pad) pt-(--pad)" inert={step === 5 && (completionRetry !== null || !paymentStage.canBack)} data-testid="unpaid-sale-bar">
            {leftBehind.sales.map((left) => {
              const reason = unpaidSaleReasons(left, {
                canVoid: can('pos:sale:void'), canCreate: can('pos:sale:create'), resumed: !!resumed,
                chargeOpen: !!(additionCharge || foundChargeForm),
                chargeRefusal: foundChargeRefusal?.saleId === left.saleId ? foundChargeRefusal.message : null,
              });
              return <LeftBehindSaleNotice
                key={left.saleId}
                bar
                sale={left}
                busy={leftBehind.busyId === left.saleId}
                paying={foundChargePaying === left.saleId}
                onDismiss={() => leftBehind.dismiss(left.saleId)}
                {...(!reason.void ? { onVoid: () => void leftBehind.voidSale(left.saleId) } : {})}
                {...(!reason.resume && !left.dropOffCharge ? { onResume: () => void resumeSale(left.saleId) } : {})}
                {...(!reason.resume && left.dropOffCharge ? { onResumeDropOff: () => void resumeFoundDropOffCharge(left.saleId) } : {})}
                voidReason={reason.void}
                resumeRefusal={reason.resume}
                onOpenParty={() => navigate(partyPageHref(left))}
              />;
            })}
            {leftBehind.refusal && (
              <TillRefusalNotice
                bar
                message={leftBehind.refusal}
                onDismiss={leftBehind.dismissRefusal}
                testId="left-behind-refusal"
              />
            )}
          </div>
        )}
        <div className="flex-1 min-h-0 overflow-hidden relative p-(--pad)">
          {/* SCRUM-1203 — the Campaigns list, opened from its button on Park Admission. */}
          {step === 1 && door === 'campaigns' && (
            <CampaignsDoor
              campaigns={campaignsToday}
              onBack={() => { setCampaign(null); setDoor('admission'); }}
              onStandard={handleCampaignStandard}
              onGroupSale={handleCampaignGroupSale}
              onGolden={handleCampaignGolden}
              requirementForAge={(age) => resolveRequirement(age, getSupervisionPolicy())}
              goldenGift={goldenGift}
              onGoldenGiftSale={handleGoldenGiftSale}
              // SCRUM-1203 — a group's "Adults pay" is online only: a counter box prices its adults free.
              offline={tillOffline() || lane === 'box'}
            />
          )}
          {step === 1 && door === 'admission' && (
            <StepIdentify
              progress={linkedDisplay.identifyProgress}
              phone={customerPhone}
              nickname={customerNickname}
              member={member}
              // SCRUM-1236 — no "Show customer screen" button of its own: the
              // top row's Customer screen button opens the customer half.
              onRedeemBooking={() => {
                setScannedBooking(null);
                setShowRedeemModal(true);
              }}
              eventPasses={activeEventPasses}
              onSellEventPass={handleSellEventPassFromStep1}
              kioskDesk={
                <KioskDeskPanel
                  branchId={apiBranchIdForSlug(branch.id)}
                  onOpenBooking={(bookingId) => openScannedBooking({ bookingId })}
                  {...(seesCheckIn(operator) ? { onOpenCheckIn: () => navigate('/drop-off') } : {})}
                />
              }
              // Offered while no number is in, as the start screen's door was.
              onCampaigns={!customerPhone && !member ? () => { setCampaign(null); openCampaignsDoor(); } : undefined}
              campaignCount={campaignCardCount}
            />
          )}
          {step === 2 && (
            <StepCustomerType
              member={member}
              selectedTier={tier ?? getDefaultTier().id}
              onPickTier={handlePickTier}
              onRequestVerify={handleRequestVerify}
              eventPasses={activeEventPasses}
              onSellEventPass={handleSellEventPassFromStep1}
              showAllTiers={!!member && showAllTiersFor === member.id}
              onShowAllTiers={() => setShowAllTiersFor(member?.id ?? null)}
            />
          )}
          {step === 3 && tier && (() => {
            const activeLine = lines.find(l => l.id === activeLineId) ?? null;
            // A drop-off line gets its dedicated config; everything else uses the
            // standard ticket grid / participant editor.
            if (activeLine?.dropOff) {
              return (
                <DropOffLineConfig
                  line={activeLine}
                  tier={tier}
                  cartNannyLoads={cartNannyLoadsFor(activeLine.id)}
                  onUpdate={handleUpdateDropOffLine}
                  onUpdateExtras={handleUpdateDropOffExtras}
                  onAssignNannyToAll={handleAssignNannyToAll}
                  siblingNanny={siblingNannyFor(activeLine.id)}
                  roster={nannyRoster}
                  onBackToGrid={handleBackToGrid}
                  onDone={handleDropOffLineDone}
                />
              );
            }
            return (
              <StepAddTicket
                tier={tier}
                activeLine={activeLine}
                hasLines={lines.length > 0}
                onSelectTicket={handleSelectTicket}
                campaign={campaign}
                onUpdateLine={handleUpdateLine}
                onAddDropOff={() => setShowAddDropOff(true)}
                onBackToGrid={handleBackToGrid}
                onDone={handleDoneAdding}
                // SCRUM-1236 — read only: each ticket tile's badge of people on the order.
                lines={lines}
              />
            );
          })()}
          {step === 4 && (
            <StepAwaitCustomer
              phone={customerPhone}
              nickname={customerNickname}
              onShowCustomerScreen={!showCustomerDisplay && (!linkedDisplay.connected.length || !linkedDisplay.supported || !!linkedDisplay.error)
                ? () => setShowCustomerDisplay(true) : undefined}
              onBack={() => setStep(3)}
            />
          )}
          {step === 5 && (<>
            {!completionRetry && <StepPayment
              total={total}
              unpriced={unpricedCartLines(lines).length > 0}
              pricePending={voucherPricePending}
              priceUnavailable={voucherUnpriced}
              nothingToPay={saleOwesNothing}
              selectedMethod={pendingPaymentMethod}
              onSelectMethod={handleSelectPaymentMethod}
              onComplete={handleCompletePayment}
              onBack={handlePaymentBack}
              paymentStage={paymentStage}
              saveRefusal={saveRefusal}
              // SCRUM-1236 — Hold sale at the right of the step's title row, as the owner's design draws it.
              headerActions={
                <HoldSaleButtons
                  compact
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
                  state={gateSaleFailure(saleWriter.state, gateOnline.startedOnline)}
                  onRetry={handleRetrySaleWrite}
                  onDismiss={handlePaymentBack}
                /> : resumed?.held ? (
                  <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm" data-testid="resumed-held-notice">
                    Resumed from Held sales: <span className="font-semibold">{resumed.held.label}</span>
                    {resumed.held.note ? ` — “${resumed.held.note}”` : ''}.{' '}
                    {resumed.held.paidSatang > 0
                      ? `${bahtLabel(resumed.held.paidSatang)} already paid — take the balance. Bands and the receipt are issued when it is paid.`
                      : 'Take the payment, hold it again, or Cancel to void it.'}
                  </div>
                ) : resumed ? (
                  <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm" data-testid="resumed-sale-notice">
                    Resumed after a reload: this sale was rung up at this till
                    {' '}{formatVoucherStamp(resumed.occurredAt, { time: true })}. Take the payment, or Cancel to void it.
                  </div>
                ) : undefined
              }
            />}
            <HeldSaleDeskDialog
              desk={heldDesk}
              defaultLabel={holdDefaultLabel}
              paidSatang={paidOnScreen}
              balanceSatang={paymentStage.state.outstandingSatang}
            />
            {completionRetry && (
              <div className="mx-6 mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                <p className="text-sm">Payment is recorded. Restore this order's staff, station and ticket setup to issue the receipt and bands.</p>
                <Button className="mt-3" onClick={retryLocalCompletion}
                  disabled={completionRetry.epoch !== saleEpochRef.current || completionRetry.scope !== paymentScope}>
                  Complete order
                </Button>
              </div>
            )}
          </>)}
          {step === 8 && tier && (
            <>{customerScreenOffer && <div className="mx-6 mt-3">{customerScreenOffer}</div>}
            {reviewStaffOnly && <div className="mx-6 mt-3 flex flex-wrap items-center justify-between gap-2" role="status">
              <span>Staff is helping with the child details.</span>
              <Button variant="outline" disabled={locked || !linkedDisplay.connected.length || !reviewReadyForDisplay || reviewSave.save.status !== 'idle'}
                onClick={() => { setReviewStaffOnly(false); setReviewRevision(revision => revision + 1); }}>
                Continue on customer display
              </Button>
            </div>}{reviewDisplayChange && <p className="mx-6 mt-3 text-sm text-muted-foreground" role="status"
              data-testid="review-display-change">{reviewDisplayChange}</p>}
            {reviewSaveNotice(tFor('en'))}<SavedChildrenReview
              slots={superSlots}
              savedChildren={member?.savedChildren ?? []}
              confirmedIds={confirmedSavedIds}
              onUpdateSlot={handleReviewUpdateSlot}
              onConfirmSlot={handleConfirmSlot}
              onAssignSaved={handleAssignSaved}
              onMarkNew={handleMarkNew}
              onRemoveSaved={handleRemoveSaved}
              onBack={handleSupervisionBack}
              onContinue={finishReview}
              canContinue={reviewCanContinue}
              busy={reviewSave.save.status !== 'idle'}
            /></>
          )}
          {step === 7 && tier && (
            // On an iPad held sideways (768 to 1279 wide), with the till's own
            // form (not the family's mirrored one), the step scrolls as one:
            // the agreements, the children's rows and "Before payment" at
            // their own heights, Back and Continue at its foot (SupervisionGate).
            <div className={`flex h-full min-h-0 flex-col${staffForm ? '' : ' md:max-xl:overflow-y-auto'}`}>
              {voucher.held && <p role="status" className="mb-2 text-sm text-amber-700">A voucher is held on this sale. Keep this tab open until payment.</p>}
              {customerScreenOffer && <div className="mb-3">{customerScreenOffer}</div>}
              {linkedDisplay.connected.length > 0 && <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground" data-testid="consent-staff-status">{consentFinishing
                  ? 'The family pressed Done: the children are being registered, then the sale moves on by itself.'
                  : consentNotSaved
                  ? `The family pressed Done, but it could not be saved: ${consentNotSaved} Check it with them; they press Done again, or press Continue here.`
                  : staffTicks
                  ? 'The display cannot show the form right now: open Edit details and go through it with the family, agreements included.'
                  : consentCandidate.completed
                  ? 'The family has finished the form on the display. Check the photo and details before Continue.'
                  : consentStaffOnly
                    ? 'The family asked for help: fill the form here with them. The agreement ticks stay theirs, on the display.'
                    : 'Following the guest’s form.'}</p>
                <div className="flex flex-wrap gap-2">
                  {consentStaffOnly && <Button variant="outline" className="min-h-11"
                    disabled={locked || !consent || gateSaving || !!consentFinishing || consentCandidate.completed}
                    onClick={() => { setConsentStaffOnly(false); setStaffChecksOpen(false); }}>
                    Continue on customer display
                  </Button>}
                  {consentMirror && <Button variant="outline" className="min-h-11" aria-pressed={staffChecksOpen}
                    onClick={() => setStaffChecksOpen(open => !open)}>{staffChecksOpen ? 'Return to guest form' : 'Staff checks'}</Button>}
                  {/* SCRUM-1020 — reception's "Edit details". SCRUM-1220 — the one staff copy of the
                      form: "Private child details" beside it opened the same form and is gone. */}
                  <Button size="sm" className="min-h-11" variant="outline" disabled={gateSaving}
                    onClick={() => connectedWindowAvailable ? setCustomerWindowScope(windowScope) : setEditDetailsOpen(true)}>
                    {connectedWindowAvailable ? 'Customer screen' : 'Edit details'}</Button>
                </div>
                {consentCameraLine && <p className="w-full text-sm text-muted-foreground" data-testid="consent-staff-camera">{consentCameraLine}</p>}
              </div>}
              {/* SCRUM-1020 — the till's own customer half (no display paired): "Edit details" all the same. */}
              {(member?.savedChildren?.length ?? 0) > 0 && <div className="mb-2">
                <Button size="sm" variant="outline" disabled={gateSaving || !!consentFinishing || consentCandidate.completed}
                  onClick={() => setStep(8)}>Choose visiting children</Button>
              </div>}
              {linkedDisplay.connected.length === 0 && <div className="mb-3 flex justify-end gap-2">
                {inlineDisplay && <Button size="sm" variant="outline" aria-pressed={staffChecksOpen}
                  onClick={() => setStaffChecksOpen(open => !open)}>{staffChecksOpen ? 'Return to guest form' : 'Staff checks'}</Button>}
                <Button size="sm" variant="outline" disabled={gateSaving} data-testid="edit-details-open"
                  onClick={() => setEditDetailsOpen(true)}>Edit details</Button>
              </div>}
              {/* SCRUM-1020 — each change the family makes to a saved child's care notes on the display, as it happens. */}
              {guestEdited.length > 0 && <p role="status" data-testid="guest-edited-contact">
                {guestEdited.map(field => field === 'name' ? 'Name' : 'Phone').join(' and ')} changed by the guest
              </p>}
              {displayCareLines.map(({ id, line }) => <p key={id} className="mb-3 text-sm text-muted-foreground" role="status"
                data-testid="consent-display-care">{line}</p>)}
              {!staffForm && <ConsentTicksStatus consentRequired={consentRequired} consentAcknowledged={superConsentAck}
                confirmations={consentConfirmations} />}
              <div className={`flex-1 min-h-0${staffForm ? '' : ' md:max-xl:min-h-fit'}`}><SupervisionGate
              guestForm={staffForm ? (
                // SCRUM-1230 — each child's photo controls beside the family's form, without Edit details.
                <div className="flex h-full min-h-0 flex-col gap-3 md:flex-row">
                  <div className="min-h-0 flex-1"><LanguageProvider><PublicConsentCapture prompt={{ ...staffForm, kind: 'consent', requestId: 'staff-mirror' }} busy={false}
                    onAction={() => undefined} mirror={{ step: consentFamilyStep, photos: consentMirrorPhotos }} /></LanguageProvider></div>
                  {formPhotoIds.length > 0 && <div className="max-h-[45%] shrink-0 overflow-y-auto overscroll-contain max-md:order-first md:max-h-none md:w-72">
                    <FormPhotoControls slots={superSlots} needsPhoto={formPhotoIds} lastPhotos={lastPhotos}
                      onUpdateSlot={handleUpdateSlot} onPhotoChoice={handlePhotoChoice} displayPhoto={displayPhoto} busy={gateSaving} />
                  </div>}
                </div>
              ) : undefined}
              slots={superSlots}
              parentName={superParentName}
              consentAck={superConsentAck}
              policy={supervisionPolicy}
              acknowledgedConfirmationIds={superAcknowledgedConfirmationIds}
              onUpdateSlot={handleUpdateSlot}
              onToggleWaiver={handleToggleWaiver}
              onBack={handleSupervisionBack}
              onContinue={handleSupervisionContinue}
              busy={gateSaving}
              contactPhoneProblem={consentContactProblem}
              onEditContact={() => setEditDetailsOpen(true)}
              // SCRUM-1018 — each returning child's last photo, for staff to
              // compare: "Still matches" reuses it, "Take a new one" as before.
              lastPhotos={lastPhotos}
              onPhotoChoice={handlePhotoChoice}
              // SCRUM-1204 — opened from Add Drop-Off: a parent is leaving, this child stays.
              {...(additionRef.current ? { heading: additionFormHeading(additionRef.current) } : {})}
              /></div>
            </div>
          )}
          {step === 6 && shownResult && (
            <div className="flex h-full min-h-0 flex-col">
              <SaleNotSavedNotice state={saleWriter.state} />
              <div className="min-h-0 flex-1">
                <StepConfirmation
                  sale={shownResult}
                  onNewSale={resetSale}
                  note={voucherUsed ? <VoucherUsedNote held={voucherUsed} />
                    // SCRUM-1203 — the physical voucher or Golden Ticket staff collected goes with the receipt.
                    : lines.some((l) => l.voucherCollected) ? (
                      <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm" data-testid="attach-collected-voucher">
                        Attach the collected voucher to the receipt, for accounting.
                      </p>
                    ) : undefined}
                  boxIssue={boxSaleIssue(shownResult.id)}
                  issue={saleIssue}
                  checkedIn={checkedInBands.saleId === shownResult.id ? checkedInBands.bands : undefined}
                  // SCRUM-1208 — each kind of paper's honest state, and "Print again".
                  printing={{ stationId: station?.stationId ?? null, mayReprint: can('pos:print:reprint') }}
                  // SCRUM-1232 — the change still to hand back, large under the paid line.
                  change={saleChange}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* RIGHT AREA: ORDER SUMMARY
          `overflow-y-auto`: on a short screen (a tablet held sideways is 820px
          tall) the panel's promo, voucher, notice and totals block is taller
          than the column, and without this it ran off the bottom with Cancel
          and Pay unreachable. The lines list keeps a minimum height of its own
          (OrderSummary), so the column scrolls as a whole only when it has to
          and is unchanged where everything fits. */}
      {step < 6 && (
        <div className={orderFold.folded ? ORDER_RAIL_FRAME : 'w-(--pane) min-w-0 bg-card flex flex-col px-5 pt-4 pb-5 overflow-y-auto compact:px-3.5 compact:pt-3 compact:pb-3.5'} inert={step === 5 && (completionRetry !== null || !paymentStage.canBack)}>
          <OrderSummary
            // SCRUM-1213 — the iPad mini column: lines scroll, the foot stays, it folds.
            column={orderFold}
            tier={tier}
            // SCRUM-1019 — the rate step was skipped for this member's valid
            // Expat rate: "change" opens it, while staff are on tickets.
            {...(step === 3 && member && rateSkippedFor === member.id ? { onChangeTier: () => setStep(2) } : {})}
            customerName={customerNickname.trim() || member?.nickname || ''}
            lines={lines}
            activeLineId={activeLineId}
            discounts={discounts}
            manualDiscounts={manualDiscounts}
            onUpdateLine={handleUpdateLine}
            onConfigureLine={handleConfigureLine}
            onRemoveLine={handleRemoveLine}
            // SCRUM-1048 — not offered while the counter works through its box.
            {...(lane === 'box' ? {} : { onAddExtraCredit: handleAddExtraCredit })}
            onRemoveDiscount={handleRemoveDiscount}
            onApplyPromoCode={handleApplyPromoCode}
            promoError={promoError}
            onAddManualDiscount={() => { if (!orderFrozen()) setShowManualDiscountModal(true); }}
            oneDiscountNote={oneDiscountNote}
            onRemoveManualDiscount={handleRemoveManualDiscount}
            onPay={handlePay}
            onCancel={() => void handleCancel()}
            canPay={canPay}
            {...(extraCreditOffline
              ? { payBlockedReason: EXTRA_CREDIT_NEEDS_INTERNET }
              : eatAndPlayDiscountOffline
                ? { payBlockedReason: EAT_AND_PLAY_DISCOUNT_OFFLINE }
                : payHeldReason ? { payBlockedReason: payHeldReason } : {})}
            // SCRUM-889 — a resumed sale's Pay names its balance, as Amount Due
            // does; SCRUM-902 — so does a sale part-paid on this screen.
            {...(payNamesBalance({ resumed: Boolean(resumed), step, paidOnScreenSatang: paidOnScreen }) ? { payLabel: resumedPayLabel(paymentStage.state.outstandingSatang) } : {})}
            // The voucher's own row is its card below, not a promo badge with
            // a promo's remove button.
            totals={
              voucher.held
                ? {
                    ...cart.totals,
                    scannedDiscounts: cart.totals.scannedDiscounts.filter(
                      (sd) => sd.code !== voucher.held?.code,
                    ),
                  }
                : cart.totals
            }
            // SCRUM-437 — no note while the cart is empty. An empty cart is
            // never sent for pricing (`useCartQuote` asks only for a line or a
            // held voucher's code), so this till's figure for it is the only
            // one there is, and "the platform did not price this cart" would
            // report a refusal that never happened. The moment a line or a
            // voucher goes on, the note is drawn as before.
            priceNote={
              lines.length > 0 || voucherCodes.length > 0 ? (
                <>
                  <PriceSourceNote quote={cart.quote} pending={cart.pending} />
                  {extraCreditOffline && (
                    <p className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300" data-testid="extra-credit-offline">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{EXTRA_CREDIT_NEEDS_INTERNET}</span>
                    </p>
                  )}
                  {eatAndPlayDiscountOffline && (
                    <p className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300" data-testid="eat-and-play-discount-offline">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{EAT_AND_PLAY_DISCOUNT_OFFLINE}</span>
                    </p>
                  )}
                  {/* SCRUM-1241 — a held Pay says what is missing and what to do. */}
                  {payHeldReason && (
                    <p className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300" data-testid="pay-held-reason">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{payHeldReason}</span>
                    </p>
                  )}
                </>
              ) : undefined
            }
            tierClaimRefusal={tierClaimRefusal}
            // The voucher is a line of the order only when it is what the sale
            // hands over; one that takes money off is its card below.
            voucherLine={
              voucher.held && voucherGift ? <VoucherFreeItemLine held={voucher.held} /> : undefined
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
            voucher={
              <div className="space-y-2">
                {voucher.held && (
                  <VoucherCard
                    held={voucher.held}
                    quoted={voucherQuote}
                    busy={voucher.busy}
                    // The platform has not priced this cart: a voucher's value is
                    // only ever its, so the card says why, in its words.
                    note={voucherUnpriced}
                    {...(voucherRungUp ? {} : { onRemove: () => void voucher.release() })}
                    {...(voucher.held.view.effect.type === 'gift_ticket' && lines.some((l) => l.voucherGift && l.ticketType.campaign)
                      ? { summary: goldenCampaignSummary(voucher.held.view.effect.package.name) } : {})}
                  />
                )}
                <RedeemVoucherEntry
                  onRedeem={redeemVoucher}
                  heldCode={voucher.held?.code ?? null}
                  busy={voucher.busy}
                  disabled={step === 5}
                />
                {/* S2-14a round 5 — issue one of the park's promotions here, printed on this till. */}
                {can('pos:print:voucher') && (
                  <IssueVoucherEntry
                    memberId={member?.id && /^[0-9a-f-]{36}$/i.test(member.id) ? member.id : null}
                    disabled={step === 5}
                  />
                )}
              </div>
            }
            // SCRUM-1213 — the voucher's refusal: in the "Discount or voucher"
            // window while it is open, else above the totals.
            voucherNotice={
              voucher.refusal && voucher.refusal.code !== 'UNSUPPORTED_VOUCHER_INPUT' ? (
                <VoucherRefusalCard
                  refusal={voucher.refusal}
                  onDismiss={voucher.dismiss}
                  busy={voucher.busy}
                  // C1 — the unpaid sale the voucher was left on is voided only
                  // by this press, and only by an account the platform lets void.
                  // SCRUM-854 — voided here, its own left-unpaid notice above goes too.
                  {...(can('pos:sale:void')
                    ? { onVoidRungUp: () => void voucher.voidRungUp(leftBehind.dismiss) }
                    : {})}
                />
              ) : null
            }
            // The till's Cancel refused: said above the totals, by Cancel.
            notices={
              cancelRefusal ? (
                <TillRefusalNotice
                  message={cancelRefusal}
                  onDismiss={() => setCancelRefusal(null)}
                  testId="cancel-refusal"
                />
              ) : null
            }
            // SCRUM-1225 — "Held sales · N" at the top of the panel (a tile on
            // the folded rail), opening the branch's list in its window.
            heldSales={{ held: heldDesk.held, onOpen: heldDesk.openList }}
            // In the lines' scroll: the Golden Ticket's card (SCRUM-798 — the
            // child's age, the family's choice, the socks). The card waiting
            // to be rung up marks the folded rail.
            belowLinesAttention={Boolean(voucher.held && isGiftTicket(voucher.held) && !lines.some((l) => l.voucherGift && l.ticketType.campaign))}
            belowLines={
              <div className="space-y-2">
                {voucher.held && isGiftTicket(voucher.held) && !lines.some((l) => l.voucherGift && l.ticketType.campaign) && (
                  <GoldenTicketCard
                    key={voucher.held.code}
                    held={voucher.held}
                    ticket={giftTicketPackage(voucher.held, getTicketTypes())}
                    onCart={giftOnCart}
                    busy={voucher.busy}
                    disabled={step === 5 || voucherRungUp}
                    onRingUp={handleRingUpGiftTicket}
                  />
                )}
              </div>
            }
          />
        </div>
      )}
    </div>
  );

  const guestSurface = <>
        {/* SCRUM-1200 — while a birthday is booked the customer half is the booking, never the ticket sale's. */}
        {birthday && (
          <div inert={customerWindowOpen} className={`w-full h-full min-w-0 ${customerTheme === 'dark' ? 'dark' : 'light'}`}>
            <Suspense fallback={null}>
              <BirthdayInlineDisplay sale={birthday} />
            </Suspense>
          </div>
        )}
        {customerWindowOpen && !birthday && step === 7 && consent && (
          <div className="flex h-full min-h-0 flex-col gap-2">
            <PublicConsentCapture key={consent.visitorId} prompt={{ ...consent, kind: 'consent', requestId: 'staff-window' }}
              busy={gateSaving} onAction={() => undefined}
              mirror={{ step: consentFamilyStep, photos: consentMirrorPhotos }}
              staffEdit={{
                child: (id, previous, next) => {
                  const care = { shown: consent.slots.filter(slot => slot.careShown).map(slot => slot.id),
                    profileNote: (slot: SupervisedSlot) => profileCareNote(slot, member?.savedChildren ?? []),
                    profileMedical: (slot: SupervisedSlot) => profileMedicalNote(slot, member?.savedChildren ?? []) };
                  handleUpdateSlot(id, staffConsentSlotChange(superSlots, previous, next, care));
                },
                guardian: (name) => editGuardian('name', name, 'staff'),
                phone: changeGuardianPhone, lineId: setGuardianLineId, channel: changeGuardianChannel,
              }} />
            {formPhotoIds.length > 0 && <details className="max-h-48 overflow-auto"><summary>Child photos</summary>
              <FormPhotoControls slots={superSlots} needsPhoto={formPhotoIds} lastPhotos={lastPhotos}
                onUpdateSlot={handleUpdateSlot} onPhotoChoice={handlePhotoChoice} displayPhoto={displayPhoto} busy={gateSaving} />
            </details>}
            {editTicketLines.map(line => <details key={line.id} className="shrink-0">
              <summary>Add a child on {line.ticketType.name}</summary>
              {editSavedOffForm.map(child => <Button key={child.id} variant="outline" disabled={gateSaving} onClick={() => handleAddGateChild(line.id, child)}>+ {child.childName}</Button>)}
              <Button variant="outline" disabled={gateSaving} onClick={() => handleAddGateChild(line.id)}>+ A new child</Button>
            </details>)}
          </div>
        )}
        {!birthday && step === 7 && !customerWindowOpen && (
          <div inert={customerWindowOpen} className={`w-full h-full min-w-0 ${customerTheme === 'dark' ? 'dark' : 'light'}`}>
            <PublicConsentCapture key={reviewVisitorId} busy={gateSaving}
              prompt={{ ...consentShown, kind: 'consent', requestId: inlineRequestId }}
              localPhoto={{
                capture: url => {
                  if (staffLocked.current || saleEpochRef.current !== reviewEpoch) return;
                  for (const row of consentRows) if (familyPhotoOf(row).photo !== undefined) handleUpdateSlot(row.slot.id, { childPhotoUrl: url });
                },
                saved: (id, registerMatch) => {
                  const slot = superSlots.find(item => item.id === id);
                  const last = slot?.savedChildId && lastPhotos[slot.savedChildId];
                  return last && last.status === 'found' ? <SavedPhotoButtons url={last.url} registerMatch={registerMatch} choice={slot?.lastPhotoChoice?.choice ?? null}
                    onChoose={value => handlePhotoChoice(id, value)} /> : null;
                },
                picture: superSlots.find(slot => slot.childPhotoUrl)?.childPhotoUrl,
              }}
              onAction={action => {
                const published: ConsentPrompt = { ...consentShown, kind: 'consent', requestId: inlineRequestId };
                if (!staffLocked.current && saleEpochRef.current === reviewEpoch && consentActionAllowed(published, action)) {
                  acceptFamilyAction(action, published, consentShown);
                }
              }}
            />
          </div>
        )}
        {!birthday && step === 8 && tier && (
          <div inert={customerWindowOpen} className={`w-full h-full min-w-0 ${customerTheme === 'dark' ? 'dark' : 'light'}`}>
            {reviewSaveNotice(customerT)}
            <SavedChildrenReview
              lang={customerLang}
              slots={superSlots}
              savedChildren={member?.savedChildren ?? []}
              confirmedIds={confirmedSavedIds}
              onUpdateSlot={handleReviewUpdateSlot}
              onConfirmSlot={handleConfirmSlot}
              onAssignSaved={handleAssignSaved}
              onMarkNew={handleMarkNew}
              onRemoveSaved={handleRemoveSaved}
              onBack={handleSupervisionBack}
              onContinue={finishReview}
              canContinue={reviewCanContinue}
              busy={reviewSave.save.status !== 'idle'}
            />
          </div>
        )}
        {!birthday && step !== 7 && step !== 8 && (
          <div inert={customerWindowOpen} className={`w-full h-full min-w-0 ${customerTheme === 'dark' ? 'dark' : 'light'}`}>
            <CustomerDisplay
              stage={customerStage}
              sale={liveSale}
              payment={paymentDisplay}
              phone={customerPhone}
              nickname={customerNickname}
              member={customerMember}
              onPhoneChange={setCustomerPhone}
              onNicknameChange={setCustomerNickname}
              onIdentify={handleIdentify}
              onCustomerDone={handleCustomerDone}
              fixedPhone={step === 4 && inputPhoneKept ? customerPhone : undefined}
              contactChannel={customerContactChannel}
              onContactChannelChange={handleCustomerContactChannelChange}
              totals={saleResult ? undefined : cart.totals}
              voucherPrize={voucher.held?.view.prize ?? null}
              nothingToPay={saleOwesNothing}
              pricePending={voucherPricePending}
              chooseLanguage={customerLanguage.open}
              onLanguageChosen={chooseCustomerLanguage}
            />
          </div>
        )}
  </>;

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-background">
      {step === 7 && displayOnline && linkedDisplay.connected.length > 0 && !locked && !inlineDisplay && !consentCandidate.completed && station?.stationId &&
        consentRows.map(({ slot, outcome }) => {
          const childId = slot.savedChildId;
          const last = childId && lastPhotos[childId];
          return outcome.needsConsent && childId && last && last.status === 'found'
            ? <PublishSavedPhoto key={slot.id} stationId={station.stationId!} visitorId={reviewVisitorId}
              slotId={slot.id} childId={childId} fileId={last.fileId} choice={slot.lastPhotoChoice?.choice ?? null}
              onReady={() => setDisplayAnswerRevision(n => n + 1)} onChoice={value => handlePhotoChoice(slot.id, value)} /> : null;
        })}
      <UnsupportedVoucherAlert refusal={voucher.refusal} onDismiss={voucher.dismiss} />
      <FamilyFormNotice notice={familyNoticeKey !== familyNoticeClosed ? familyNotice : null}
        onClose={() => setFamilyNoticeClosed(familyNoticeKey)} />
      <PairedDisplaysDialog open={displaysOpen} onOpenChange={setDisplaysOpen} displays={linkedDisplay.paired}
        timeZone={branch.timezone} />
      {/* SCRUM-774 / SCRUM-1225 — the branch's Held sales (resume, void a held
          one, refund a part-paid one), and the window a money press refused
          on a held sale opens. Outside the screen's inert part: a part
          payment taken shuts the screen, never these. */}
      {visitOnlyContact && <div role="status" data-testid="guest-visit-only" className="border-b bg-amber-50 px-4 py-2 text-sm text-amber-950">
        <strong>This number belongs to another member.</strong> Changed by the guest for this visit’s messages only.
      </div>}
      <HeldSalesWindow desk={heldDesk} timeZone={branch.timezone} />
      <SaleHeldWindow desk={heldDesk} timeZone={branch.timezone} />

      <div className="contents" inert={step === 5 && (completionRetry !== null || !paymentStage.canBack)}>
        {/* SCRUM-1213 — the old test-harness strip: its Show/Hide is the row's
            Customer screen button, its words and the paired displays are in
            Settings → Display. The overdue bar is the Check-in tab's count. */}
        <StationHeader
          active="tickets"
          customerScreen={{
            shown: showCustomerDisplay,
            openWindow: connectedWindowAvailable ? () => setCustomerWindowScope(windowScope) : undefined,
            ...(!consentMirror ? { onToggle: () => setShowCustomerDisplay(v => !v) } : {}),
            // SCRUM-1213 — a working paired display has the customer screen: the button says so.
            onDisplay: customerScreenOnDisplay(linkedDisplay),
            status: linkedDisplay.connected.length
              ? `Display connected: ${linkedDisplay.connected.map(display => display.name).join(', ')}`
              : 'Test harness — staff till and customer display share one live sale.',
            // SCRUM-1041 — the displays paired to this till, each with its own Remove.
            ...(linkedDisplay.paired?.length ? { paired: { count: linkedDisplay.paired.length, open: () => setDisplaysOpen(true) } } : {}),
          }}
        />
      </div>

      <CustomerDisplayNotice
        error={linkedDisplay.error ? `Display connection: ${linkedDisplay.error}` : null}
        disconnected={linkedDisplay.disconnected} unavailable={linkedDisplay.presenceUnavailable}
        numberStep={step === 1 && !birthday}
        {...(!inlineDisplay ? { onEnterNumber: () => setShowCustomerDisplay(true) } : {})}
      />

      <div className="flex-1 flex min-h-0">
        <div className={`${inlineDisplay ? 'w-1/2 border-r border-foreground/10' : 'w-full'} h-full min-w-0`}>
          {birthday ? (
            <Suspense fallback={null}>
              <BirthdaySaleFlow sale={birthday} />
            </Suspense>
          ) : staffTill}
        </div>
        {inlineDisplay && <div className="h-full w-1/2 min-w-0">{guestSurface}</div>}
        <Dialog open={customerWindowOpen} onOpenChange={open => { if (!open) setCustomerWindowScope(null); }}>
          <DialogContent className="flex h-[94dvh] w-[96vw] max-w-4xl flex-col overflow-hidden p-3">
            <DialogHeader><DialogTitle>Customer screen</DialogTitle>
              <DialogDescription>{step === 7 ? 'Help with the details. The parent gives the agreements.' : 'The screen the family sees.'}</DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-hidden">{guestSurface}</div>
          </DialogContent>
        </Dialog>
      </div>

      {/* SCRUM-1204 — a found Drop-Off whose photo did not save: the same form asks it, then the payment. */}
      {foundChargeForm && !additionCharge && !locked && can('pos:sale:create') && <FoundDropOffForm key={foundChargeForm.saleId}
        childName={foundChargeForm.charge.childName} bandShortCode={foundChargeForm.charge.handoff.bandShortCode}
        receiptNumber={foundChargeForm.charge.handoff.receiptNumber} form={foundChargeForm.form} displayPhoto={displayPhoto}
        onSave={saveFoundChargePhoto} onClose={() => setFoundChargeForm(null)} />}
      {/* SCRUM-1204 — the Drop-Off fee for a child already inside, after the form. */}
      {additionCharge && station?.stationId && <SupervisionAdditionPayment key={additionCharge.checkinId}
        handoff={additionCharge.handoff} registrationId={additionCharge.registrationId} checkinId={additionCharge.checkinId}
        childName={additionCharge.childName} nannyCare={additionCharge.nannyCare} stationId={station.stationId}
        onClose={() => { setAdditionCharge(null); if (fromPhoneCare) navigate('/history'); }}
        displayHandoff={linkedDisplay.handover} progress={additionCharge.progress}
        onProgress={(patch) => setAdditionCharge((prev) => prev && prev.checkinId === additionCharge.checkinId
          ? { ...prev, progress: { ...prev.progress, ...patch } } : prev)} />}
      {/* SCRUM-1020 — reception's "Edit details" in the middle of a check-in
          (the owner's answer of 19 November): add a child, or correct a
          child's or the guardian's details, without clearing anything already
          chosen. The family's ticks are shown, never changed, here. */}
      {wearer && wearer.scope === draftScope && pickupBranch && station?.stationId && !locked && step === 1 && (
        <WristbandLookup key={wearer.scan.code || wearer.scan.key} branchId={pickupBranch} scan={wearer.scan}
          offline={(typeof navigator !== 'undefined' && navigator.onLine === false) || offlineUnlock !== null}
          onAddDropOff={(handoff) => { setWearer(null); void startSupervisionAddition(handoff); }}
          onClose={() => setWearer(null)} onOpen={target => {
            handoffBand({ target, scan: wearer.scan, stationId: station.stationId, branchId: branch.id });
            setWearer(null);
            navigate(target);
          }} />
      )}
      {pickup && pickup.scope === draftScope && pickupBranch && !locked && can('pos:sale:read') && (
        <ChildPickupLookup key={pickup.saleId} saleId={pickup.saleId} branchId={pickupBranch} timezone={branch.timezone} onClose={() => setPickup(null)} />
      )}
      <Dialog open={step === 7 && editDetailsOpen} onOpenChange={setEditDetailsOpen}>
        <DialogContent className="max-w-4xl h-[90dvh] min-h-0 flex flex-col p-0 overflow-hidden" data-testid="edit-details">
          <DialogHeader className="px-6 pt-6 shrink-0">
            <DialogTitle>Edit details</DialogTitle>
            {/* SCRUM-1220 — what "Private child details" said when staff go through the agreements with the family. */}
            <DialogDescription>{staffGivesTicks
              ? 'The display cannot show the form right now: go through it with the family here, agreements included.'
              : "Add a child, or correct a child's or the guardian's details. What the family has ticked stays ticked."}</DialogDescription>
          </DialogHeader>
          {editTicketLines.length > 0 && <div className="shrink-0 space-y-2 px-6 pb-3" data-testid="edit-details-add">
            {editTicketLines.map((line) => (
              <div key={line.id} className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">
                  {editTicketLines.length > 1 ? `Add a child on ${line.ticketType.name}:` : 'Add a child:'}</span>
                {editSavedOffForm.map((child) => (
                  <Button key={child.id} size="sm" variant="outline" disabled={gateSaving}
                    onClick={() => handleAddGateChild(line.id, child)}>+ {child.childName}</Button>
                ))}
                <Button size="sm" variant="outline" disabled={gateSaving} data-testid="edit-details-add-new"
                  onClick={() => handleAddGateChild(line.id)}>+ A new child</Button>
              </div>
            ))}
          </div>}
          <div className="flex-1 min-h-0 dark" inert={gateSaving}>
            <ConsentCapture staffScreen slots={superSlots} ticksReadOnly={!staffGivesTicks} includedCreditTHB={slotIncludedCreditTHB} includedTickOffline={lane === 'box'} familyFinished={consentCandidate.completed} parentName={superParentName} consentAck={superConsentAck} policy={supervisionPolicy}
              parentPhone={superParentPhone} parentContactMethod={superParentContactMethod}
              onParentNameChange={value => editGuardian('name', value, 'staff')} onParentPhoneChange={changeGuardianPhone}
              // SCRUM-1018 — staff change the number and correct the profile's
              // name here; no confirmation tick is asked (the number is shown).
              onParentContactMethodChange={changeGuardianChannel} onConsentAckChange={setSuperConsentAck}
              onUpdateChild={handleUpdateSlot} acknowledgedConfirmationIds={superAcknowledgedConfirmationIds}
              onToggleConfirmation={handleToggleConfirmation} displayPhoto={displayPhoto} />
          </div>
        </DialogContent>
      </Dialog>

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
            // Ticket lines drill into their component rows; drop-off lines and
            // an extra food credit line stay whole-line only.
            components: l.dropOff || l.extraCredit ? undefined : lineDiscountComponents(l),
          }))}
          reasons={getDiscountReasons()}
          operatorId={operator.id}
          operatorName={operator.name}
          onApply={handleApplyManualDiscount}
        />
      )}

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
          if (!next) {
            setScannedBooking(null);
            redeemKeyRef.current = null;
          }
        }}
        branchId={apiBranchIdForSlug(branch.id)}
        onConfirm={handleRedeemConfirm}
        scannedBooking={scannedBooking}
      />

      {/* Event-pass sell flow — flat-priced camp/event entry (non-party). */}
      {eventPassFor && (
        <AddAttendeeModal
          displayHandoff={linkedDisplay.handover}
          open={eventPassFor !== null}
          onOpenChange={(o) => { if (!o) closeEventPass(); }}
          event={eventPassFor}
          isParty={false}
          doorFeeTHB={resolveRateToday(eventPassFor.entryPriceTHB)}
          prefillMember={eventPassPrefilledMember}
          prefillSavedChildren={eventPassPrefilledMember?.savedChildren ?? []}
          onSell={handleEventPassSell}
          onCheckIn={handleEventPassCheckIn}
          routedPass={{
            branchSlug: branch.id,
            stationId: station?.stationId,
            idsRef: eventPassIdsRef,
            memberId: eventPassPrefilledMember?.id ?? null,
            onAttendee: setEventPassAttendee,
          }}
        />
      )}

      {/* Capture guest name — shown when staff sell an event pass to an unknown
          phone that has no nickname yet. Staff enter the guest's name so we can
          create the member record and pre-fill the attendee form. */}
      <Dialog
        open={captureNameFor !== null}
        onOpenChange={(o) => { if (!o) { setCaptureNameFor(null); setCaptureNameInput(''); } }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <User className="w-5 h-5 text-primary" />
              New guest — enter name
            </DialogTitle>
            <DialogDescription>
              Phone <span className="font-medium text-foreground">{formatStoredPhone(customerPhone)}</span> is not
              recognised. Enter the guest's name to register them so they're remembered next time.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-1">
            <div>
              <label className="text-sm font-medium text-foreground/80">Name / nickname</label>
              <input
                autoFocus
                value={captureNameInput}
                onChange={(e) => setCaptureNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') registerEventPassGuest();
                }}
                placeholder="e.g. Mama, John"
                className="mt-1 w-full h-12 rounded-lg border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => { setCaptureNameFor(null); setCaptureNameInput(''); }}
              >
                Cancel
              </Button>
              <Button
                className="flex-1"
                disabled={!captureNameInput.trim() || captureNameBusy}
                onClick={registerEventPassGuest}
              >
                Register &amp; continue
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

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

      {/* Post-payment door choice: check the drop-off / nanny children in now, or
          leave them booked for later. Required per registration before the sale closes. */}
      <DoorCheckInChoiceModal
        groups={pendingCheckInChoices}
        onCheckInNow={handleCheckInGroupNow}
        onLeaveAsBooked={handleLeaveGroupBooked}
        paidLine={shownResult ? paidLineOf(shownResult, saleIssue.number) : null}
      />

      {/* SCRUM-32 — confirm which saved children are visiting (draft visit). */}
      <VisitChildrenModal
        open={showVisitChildren}
        member={member}
        openVisitId={confirmedVisitId}
        onClose={() => setShowVisitChildren(false)}
        onConfirmed={(children, visitId, visitingIds) => {
          setMember((m) => (m ? { ...m, savedChildren: children } : m));
          // SCRUM-208 — keep the visit so the sale carries it and the kids'
          // bands are named from its children.
          setConfirmedVisitId(visitId);
          // SCRUM-1018 — the children ticked here are the form's children.
          setVisitingChildIds(visitingIds);
        }}
      />

      {/* SCRUM-31 — create-member path when the lookup finds nobody. */}
      <Dialog open={offerCreateMember} onOpenChange={(o) => { if (!o) setOfferCreateMember(false); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <User className="w-5 h-5 text-primary" />
              New member?
            </DialogTitle>
            <DialogDescription>
              No membership found for{' '}
              <span className="font-medium text-foreground">{formatStoredPhone(customerPhone)}</span>. Create one
              from just the phone and a name — details can be added later.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <label className="text-sm font-semibold text-foreground/60">Name / nickname</label>
            <input
              value={customerNickname}
              onChange={(e) => setCustomerNickname(e.target.value)}
              placeholder="e.g. Mali"
              className="w-full h-12 rounded-lg border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <div className="flex gap-3 pt-1">
              <Button variant="outline" className="flex-1" onClick={() => setOfferCreateMember(false)}>
                Continue as walk-in
              </Button>
              <Button
                className="flex-1"
                disabled={!customerNickname.trim() || createBusy}
                onClick={handleCreateMember}
              >
                Create member
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
