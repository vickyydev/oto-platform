import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AddOn, Booking, CartLine, ContactChannel, CustomerTier, Member, OtoEvent, SelectedAddOn, TicketType } from '@/types';
import {
  getAddOns,
  getDropOffPricing,
  getActiveBranch,
  getTicketTypes,
  getBranches,
  setActiveBranch,
  upsertBranch,
  checkNannyAvailability,
} from '@/mockApi';
import { resolveAutoTier } from '@/lib/membership';
import { computeLineTotal } from '@/lib/pricing';
import { ticketTotals } from '@/lib/cartWire';
import { resolveRequirement, resolveSupervisionOutcome, confirmationsSatisfied } from '@/lib/supervision';
import { dropOffServiceFee, normalizeDropOffFees, resolveDropOffPricing, type DropOffPricing as ResolvedDropOffPricing } from '@/lib/dropoff';
import { getSupervisionPolicy, wwp, subscribeCatalog } from '@/store/catalogStore';
import { branchTradingDate, resolveRateToday, setPricingDate } from '@/lib/pricingMode';
import { clampVisitDate, visitDateBounds } from '@/lib/visitDate';
import { clearPublicTicketDraft, readPublicTicketDraft, writePublicTicketDraft } from '@/lib/publicTicketDraft';
import { heldWriteIdentity, type HeldWriteKey } from '@/lib/gateChildren';
import { slotAge, type SupervisedSlot } from '@/components/till/SupervisionGate';
import { SavedChildrenReview } from '@/components/shared/SavedChildrenReview';
import { slotPatchFromSavedChild } from '@/lib/savedChildren';
import type { SavedChild } from '@/types';
import { ConsentCapture } from '@/components/till/ConsentCapture';
import { BookIdentify } from '@/components/book/BookIdentify';
import { BookVerifyFamily } from '@/components/book/BookVerifyFamily';
import { BookTickets } from '@/components/book/BookTickets';
import { BookPayment } from '@/components/book/BookPayment';
import { BookConfirmation } from '@/components/book/BookConfirmation';
import { BookCheckingPayment } from '@/components/book/BookCheckingPayment';
import { BookEventPassForm, type PassSelection } from '@/components/book/BookEventPasses';
import {
  buildAttendeeInput,
  emptyAttendeeForm,
  type AttendeeForm,
} from '@/components/shared/AttendeeFormFields';
import { toAttendeeInput } from '@/api/events';
import { nameIsPhoneNumber, newId, type PublicEventPass } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher';
import { useLanguage } from '@/i18n/LanguageContext';
import { paymentPageHref, publicApi, type PublicBookingStatus } from '@/api/platform';
import { ApiError } from '@/api/client';
import { publicChildToSavedChild } from '@/api/mappers';
import {
  bookingLineSavedChildId,
  familySaveChildren,
  linkSavedChildren,
  livePass,
  type FamilyPass,
} from '@/lib/bookFamilyRecord';
import { loadPublicCatalog, publicChildFoodMenu } from '@/api/catalogBridge';
import { foodProvisionToWire } from '@/api/checkin';
import { buildCreditGrants } from '@/lib/sale';
import { toast } from '@/hooks/use-toast';

type Stage =
  | 'identify'
  | 'verifyFamily'
  | 'tickets'
  | 'pass'
  | 'savedChildren'
  | 'supervise'
  | 'pay'
  | 'checking'
  | 'confirmation';

/**
 * THE CHECKOUT'S ROUND TRIP (S2-12, SCRUM-209).
 *
 * "Pay" now leaves this page for the payment partner's hosted page, and the
 * guest comes back to `/book?payment=…&booking=…`. What the confirmation page
 * shows about the basket — bracelets, supervised children, event passes — was
 * built here and is not the platform's to hand back, so it is kept in this
 * tab's session storage across the trip, keyed by the booking id. It is a
 * DISPLAY copy only: whether the booking is paid is asked of the platform, and
 * the QR comes from the platform's answer.
 *
 * THE CONFIRMATION CAN BE REOPENED (fix round 2). The return link and the
 * copy are kept, not cleared the moment the confirmation shows: a reload, a
 * tab brought back, or the link opened again asks the platform once more and,
 * while the booking is paid and not yet redeemed, shows its QR again (the
 * family is told to show it at reception). Nothing new is on any open answer:
 * the link carries the booking id the platform already handed this browser.
 * "Make another booking" is what clears both.
 */
const PENDING_CHECKOUT_KEY = 'oto.book.pendingCheckout';

interface PendingCheckout {
  bookingId: string;
  reference: string;
  name: string;
  booking: Booking;
}

function saveCheckout(value: PendingCheckout): void {
  try {
    sessionStorage.setItem(PENDING_CHECKOUT_KEY, JSON.stringify(value));
  } catch {
    // A private window without storage still pays; the confirmation then
    // shows what the platform says about the booking.
  }
}

function readCheckout(): PendingCheckout | null {
  try {
    const raw = sessionStorage.getItem(PENDING_CHECKOUT_KEY);
    return raw ? (JSON.parse(raw) as PendingCheckout) : null;
  } catch {
    return null;
  }
}

function clearCheckout(): void {
  try {
    sessionStorage.removeItem(PENDING_CHECKOUT_KEY);
  } catch {
    // Nothing to clear.
  }
}

/**
 * The basket re-priced for the day now being priced (`setPricingDate`): a
 * line's total and its extras were worked out at the day it was added. The
 * ticket's own weekday / weekend pair is on the line; an extra's pair is the
 * catalogue's, looked up by id.
 */
function repriceLines(lines: CartLine[]): CartLine[] {
  const catalogue = getAddOns();
  return lines.map((line) => {
    const addOns = line.addOns.map((a) => {
      const source = catalogue.find((c) => c.id === a.id);
      return source ? { ...a, price: resolveRateToday(source.price) } : a;
    });
    const base = {
      ticketType: line.ticketType,
      tier: line.tier,
      kids: line.kids,
      adults: line.adults,
      socks: line.socks,
      addOns,
    };
    return { ...line, addOns, lineTotal: computeLineTotal(base) };
  });
}

/** Where a reopened confirmation lives: the return link, with the booking it is about. */
function confirmationHref(bookingId: string): string {
  const query = new URLSearchParams({ payment: 'completed', booking: bookingId });
  return `${window.location.pathname}?${query.toString()}`;
}

/** What the confirmation shows when this tab kept no copy of the basket. */
function bookingFromStatus(status: PublicBookingStatus): Booking {
  return {
    id: status.id,
    reference: status.reference,
    tier: 'tourist',
    lines: [],
    total: status.totalSatang / 100,
    paymentMethod: 'online',
    willIssue: { childBracelets: status.kidsCount, adultBracelets: status.adultsCount, creditTotalTHB: 0 },
    createdAt: status.paidAt ?? new Date().toISOString(),
    status: status.status === 'redeemed' ? 'redeemed' : 'paid',
  };
}

// A synthetic kid-ticket line modelling one event pass, used ONLY for the running
// total + tax (NEVER stored in booking.lines). The flat entryPriceTHB is placed
// in prices[tier] so computeLineBreakdown taxes it as a ticket — avoiding the
// "fee in lineTotal only -> 0 in the cart's totals" gotcha (computeTotals then,
// `ticketTotals` since SCRUM-271: the same re-derivation, in the engine).
function buildPassLine(pass: PassSelection, tier: CustomerTier): CartLine {
  const fee = resolveRateToday(pass.event.entryPriceTHB);
  const ticketType: TicketType = {
    id: `pass-${pass.event.id}`,
    name: pass.event.title,
    durationLabel: 'Event pass',
    hours: 0,
    prices: { [tier]: wwp(fee) },
  };
  return {
    id: `passline-${pass.id}`,
    ticketType,
    tier,
    kids: 1,
    adults: 0,
    socks: 0,
    addOns: [],
    lineTotal: fee,
  };
}

/**
 * S2-20 E5 — an event pass the platform offers online, in the prototype's
 * `OtoEvent` shape the pass section reads: its day (a camp's range), its
 * times, where, and its flat weekday / weekend price in baht.
 */
function publicPassToOtoEvent(p: PublicEventPass, branchSlug: string): OtoEvent {
  return {
    id: p.id,
    branchId: branchSlug,
    type: p.type,
    status: 'upcoming',
    title: p.title,
    date: p.startDate,
    startTime: p.startTime,
    endTime: p.endTime ?? '',
    location: p.location ?? '',
    expectedKids: 0,
    expectedAdults: 0,
    ...(p.type === 'camp' && p.endDate ? { dateRange: { start: p.startDate, end: p.endDate } } : {}),
    entryPriceTHB: { weekday: p.entryPrice.weekdaySatang / 100, weekend: p.entryPrice.weekendSatang / 100 },
  };
}

type DropOffPricing = ResolvedDropOffPricing;

const withQty = (addOns: AddOn[]): SelectedAddOn[] =>
  addOns.map((a) => ({ ...a, price: resolveRateToday(a.price), quantity: 1 }));

// One editable child pulled out of a kid-ticket line. Mirrors the reception door
// flow's expand-to-named-children pattern: the kid tickets already in the basket
// ARE the children, so we collect each one's name + age in place (no separate
// "supervised child" path). Reuses the shared SupervisedSlot shape so the same
// ConsentCapture screen can collect photo / allergies / food authorization.
function makeSlot(line: CartLine): SupervisedSlot {
  return {
    id: `slot-${Math.random().toString(36).substring(2, 9)}`,
    sourceLineId: line.id,
    ticketType: line.ticketType,
    name: '',
    age: '',
    waived: false,
    // No-adult registrations always run the full supervised flow online, just
    // like the door (Till) and customer display — there is no online opt-in
    // toggle. A genuinely no-fee (9+) child is still registered at ฿0.
    optIn: true,
    allergiesMedical: '',
    foodRestrictions: '',
    // Mirror the door's consent defaults (Till.tsx): food ordering is OFF until the
    // parent makes an explicit prepaid choice in the picker, which carries the only
    // permission. mayOrderFood is derived from foodProvision.mode at booking.
    mayOrderFood: false,
    foodProvision: { mode: 'none', paidTHB: 0 },
    childPhotoUrl: undefined,
    nannyStartTime: undefined,
  };
}

// Keep one slot per kid across every regular (non-drop-off) ticket line, but only
// when the basket is unaccompanied — adults anywhere waive the supervision floor,
// so no per-child capture is needed. Existing slots are preserved by source line +
// index so editing ticket numbers never wipes already-entered child details.
function reconcileSlots(
  prev: SupervisedSlot[],
  lines: CartLine[],
  hasAdults: boolean,
): SupervisedSlot[] {
  if (hasAdults) return [];
  const out: SupervisedSlot[] = [];
  for (const l of lines) {
    if (l.dropOff || l.kids <= 0) continue;
    const existing = prev.filter((s) => s.sourceLineId === l.id);
    for (let i = 0; i < l.kids; i++) {
      const e = existing[i];
      if (e) {
        out.push(e.ticketType.id === l.ticketType.id ? e : { ...e, ticketType: l.ticketType });
      } else {
        out.push(makeSlot(l));
      }
    }
  }
  return out;
}

// Turn the basket's regular kid lines into the cart the till would build: each
// child who needs supervision becomes a drop-off line (its age-derived service +
// fee), each child who needs none stays a plain ticket. Socks / add-ons on a
// fully-converted source line carry onto its first drop-off line so they're never
// dropped. This is the cart used for totals + createBooking; normalizeDropOffFees
// then bills the shared nanny once at the longest duration (same as the POS).
function buildEffectiveLines(
  lines: CartLine[],
  slots: SupervisedSlot[],
  tier: CustomerTier,
  pricing: DropOffPricing,
): CartLine[] {
  if (slots.length === 0) return lines;
  const bySource = new Map<string, SupervisedSlot[]>();
  for (const s of slots) {
    const arr = bySource.get(s.sourceLineId);
    if (arr) arr.push(s);
    else bySource.set(s.sourceLineId, [s]);
  }

  const out: CartLine[] = [];
  for (const l of lines) {
    const ls = bySource.get(l.id);
    if (!ls || ls.length === 0) {
      out.push(l);
      continue;
    }

    const supervised: { slot: SupervisedSlot; service: 'nanny' | 'drop_off' | 'none' }[] = [];
    let plainKids = 0;
    for (const s of ls) {
      const age = slotAge(s);
      const req = age == null ? 'none' : resolveRequirement(age);
      const outcome = resolveSupervisionOutcome(req, s.waived, s.optIn);
      if (outcome.service !== null) supervised.push({ slot: s, service: outcome.service });
      else plainKids++;
    }
    const fullyConverted = supervised.length > 0 && plainKids === 0 && l.adults === 0;

    // Residual plain line: any 9+ / not-yet-aged kids (and adults). Keeps the
    // source line's socks + add-ons unless the line fully converts to drop-off.
    if (plainKids > 0 || l.adults > 0) {
      const base = {
        ticketType: l.ticketType,
        tier,
        kids: plainKids,
        adults: l.adults,
        socks: l.socks,
        addOns: l.addOns,
      };
      if (base.kids + base.adults > 0) {
        out.push({ id: l.id, ...base, lineTotal: computeLineTotal(base) });
      }
    }

    supervised.forEach(({ slot, service }, i) => {
      const carry = fullyConverted && i === 0;
      const base = {
        ticketType: l.ticketType,
        tier,
        kids: 1,
        adults: 0,
        socks: carry ? l.socks : 0,
        addOns: carry ? l.addOns : [],
      };
      const serviceFeeTHB = dropOffServiceFee(service, l.ticketType.hours, pricing);
      out.push({
        id: slot.id,
        ...base,
        lineTotal: computeLineTotal({ ...base, serviceFeeTHB }),
        dropOff: {
          registrationId: '',
          checkInId: '',
          childName: slot.name.trim(),
          childAge: slotAge(slot) ?? 0,
          dateOfBirth: slot.dateOfBirth,
          allergiesMedical: slot.allergiesMedical || undefined,
          mayOrderFood: slot.mayOrderFood,
          // Carry the parent's prepaid food choice onto the drop-off line so its
          // paidTHB flows into the cart total + tax engine (the engine's cartUnits
          // routes prepaid_items → fnb, prepaid_credit → stored_value), exactly as the
          // door flow does via makeDropOffLine. createBooking then persists it on
          // the registration; the band is loaded at check-in (not at booking).
          foodProvision: slot.foodProvision,
          foodRestrictions: slot.foodRestrictions || undefined,
          childPhotoUrl: slot.childPhotoUrl,
          service,
          // All online nanny children share this sentinel so normalizeDropOffFees
          // groups them as one nanny (the park assigns a single nanny per family).
          nannyId: service === 'nanny' ? 'online-pending' : undefined,
          hours: l.ticketType.hours,
          lengthChosen: true,
          serviceFeeTHB,
          nannyStartTime: service === 'nanny' ? slot.nannyStartTime : undefined,
        },
      });
    });
  }
  return out;
}

/**
 * THE PARK BEING BOOKED (SCRUM-507).
 *
 * The site served whichever park the catalogue store started on. The park is
 * now chosen: `?park=<code>` opens the site on that park (a per-park address),
 * and the identify step offers the operator's other open parks
 * (`GET /public/branches/:code/parks`). Every open call the page makes — the
 * catalogue, the event passes, the member lookup, the booking itself — is
 * addressed by the chosen park's code.
 */
const PARK_PARAM = 'park';

function parkFromAddress(): string | null {
  try {
    const value = new URLSearchParams(window.location.search).get(PARK_PARAM)?.trim();
    return value ? value : null;
  } catch {
    return null;
  }
}

/** Keep the address on the chosen park, so a reload or a shared link opens it. */
function writeParkToAddress(code: string): void {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('payment')) return; // the payment return owns this address
    url.searchParams.set(PARK_PARAM, code);
    window.history.replaceState(null, '', `${url.pathname}?${url.searchParams.toString()}`);
  } catch {
    // An address the browser will not let us touch: the choice still holds for this page.
  }
}

/** Point the catalogue store at a park the platform named, adding it if this browser has not seen it. */
function activatePark(code: string, name?: string): void {
  const known = getBranches().find((b) => b.id === code);
  if (!known || (name && known.name !== name)) {
    upsertBranch({ ...(known ?? { country: 'TH', active: true }), id: code, name: name ?? known?.name ?? code });
  }
  setActiveBranch(code);
}

const EMPTY_FOOD_MENU = publicChildFoodMenu(undefined);

export default function Book() {
  // Subscribe to catalog mutations so live Admin edits to the supervision
  // policy (bands / confirmations) flow into this flow instead of freezing at
  // mount. getSupervisionPolicy() returns a stable reference until a mutation.
  useSyncExternalStore(subscribeCatalog, () => null);
  const policy = getSupervisionPolicy();
  const { t, lang } = useLanguage();

  const [stage, setStage] = useState<Stage>('identify');
  // The park the store started on: where an address naming no known park lands.
  const [defaultPark] = useState(() => getActiveBranch().id);
  const [park, setPark] = useState<string>(() => parkFromAddress() ?? defaultPark);
  const [savedChoices, setSavedChoices] = useState(() => readPublicTicketDraft(park));
  const [restoreChoices, setRestoreChoices] = useState(false);
  const handingOff = useRef(false);
  const [parks, setParks] = useState<Array<{ code: string; name: string }>>([]);
  const [member, setMember] = useState<Member | null>(null);
  const [nickname, setNickname] = useState('');
  const [phone, setPhone] = useState('');
  const [contactChannel, setContactChannel] = useState<ContactChannel>('whatsapp');

  // Live catalog: /book is public (no session), so it hydrates the store from
  // the public endpoint itself — packages, tiers, holiday rate mode all come
  // from the database. If the API is unreachable the page still works on the
  // last seeds, with a visible notice (failing-case rule).
  const [liveCatalog, setLiveCatalog] = useState<'loading' | 'ready' | 'offline'>('loading');
  const [extras, setExtras] = useState<{ park: string; items: AddOn[]; foodMenu: typeof EMPTY_FOOD_MENU } | null>(null);
  const [catalogRefresh, setCatalogRefresh] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setLiveCatalog('loading');
    loadPublicCatalog(park)
      .then((cat) => {
        if (cancelled) return;
        // Every catalogue read on the page is the active park's: point the
        // store at the park the platform just answered for.
        activatePark(cat.branch.code, cat.branch.name);
        setExtras({ park, items: getAddOns(), foodMenu: publicChildFoodMenu(cat.childFood) });
        // The platform's trading day is "today"; a date the family has not
        // chosen follows it.
        const platformToday = cat.rateMode.date;
        setToday(platformToday);
        if (!visitDateChosen.current) {
          setPricingDate(platformToday);
          setVisitDate(platformToday);
          setLines(repriceLines);
        }
        setLiveCatalog('ready');
      })
      .catch(() => {
        if (!cancelled) setLiveCatalog('offline');
      });
    return () => {
      cancelled = true;
    };
  }, [park, catalogRefresh]);

  // The operator's open parks, for the chooser. Asked once, from the park the
  // page opened on; an address naming no park the platform knows falls back to
  // the first one listed. A failure leaves the chooser hidden and the park as is.
  useEffect(() => {
    let cancelled = false;
    const opened = park;
    publicApi
      .parks(opened)
      .catch(() => (opened !== defaultPark ? publicApi.parks(defaultPark) : Promise.reject(new Error('no parks'))))
      .then((answer) => {
        if (cancelled) return;
        setParks(answer.branches);
        const first = answer.branches[0];
        if (!answer.branches.some((b) => b.code === opened) && first) {
          writeParkToAddress(first.code);
          setPark(first.code);
        }
      })
      .catch(() => {
        if (!cancelled) setParks([]);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, from the park the page opened on: a park chosen later is one of these
  }, []);

  // The channel picked here goes to the platform with the booking
  // (`publicApi.createBooking`), and — SCRUM-1011, decision 11 B — onto the
  // family's record too when a returning family who passed the code check
  // confirms (`saveFamilyThen`), as the approved design saved it to the member.
  const handleContactChannelChange = (channel: ContactChannel) => {
    setContactChannel(channel);
  };
  const [lines, setLines] = useState<CartLine[]>([]);

  /** Point every price at a day, and re-price what is already in the basket. */
  const chooseVisitDate = (date: string) => {
    const next = clampVisitDate(date, today);
    setPricingDate(next);
    setVisitDate(next);
    setLines(repriceLines);
  };

  const handleVisitDateChange = (date: string) => {
    visitDateChosen.current = true;
    chooseVisitDate(date);
  };

  const [passes, setPasses] = useState<PassSelection[]>([]);
  const [editingPass, setEditingPass] = useState<PassSelection | null>(null);
  const [booking, setBooking] = useState<Booking | null>(null);
  // The booking the checking page waits on, and the QR the platform signed for it.
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [returnHint, setReturnHint] = useState<'completed' | 'failed' | 'unknown'>('unknown');
  const [signedQr, setSignedQr] = useState<string | null>(null);
  // What the confirmation says about the day booked, and whether it was used.
  const [bookedVisitDate, setBookedVisitDate] = useState<string | null>(null);
  const [bookedRedeemed, setBookedRedeemed] = useState(false);

  /**
   * THE VISIT DATE (S2-12 fix round 2 — a UI addition, CLAUDE.md §7 rule 2).
   * Today by default, today at the earliest, sixty days out at the latest.
   * "Today" is the branch's trading day: this device's reading of it until the
   * public catalogue arrives, then the platform's (`rateMode.date`). Every
   * price on the page is the chosen day's (`setPricingDate`), and the booking
   * sends the date, so the total shown is the total the platform quotes.
   */
  const [today, setToday] = useState(() => branchTradingDate());
  const [visitDate, setVisitDate] = useState(() => branchTradingDate());
  const visitDateChosen = useRef(false);
  const { min: minVisitDate, max: maxVisitDate } = visitDateBounds(today);

  // Back from the payment partner's page: wait on the platform, not on the URL.
  // The link is kept (fix round 2): opening it again shows the confirmation again.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('payment')) return;
    const bookingId = params.get('booking') ?? readCheckout()?.bookingId ?? null;
    if (!bookingId) {
      // Nothing to wait on: a return this browser cannot place.
      window.history.replaceState(null, '', window.location.pathname);
      return;
    }
    const hint = params.get('payment');
    setReturnHint(hint === 'completed' || hint === 'failed' ? hint : 'unknown');
    setCheckingId(bookingId);
    setStage('checking');
  }, []);

  // This page prices the chosen day (`chooseVisitDate` sets it); leaving it
  // hands the rest of the app (the till's routes) back to today.
  useEffect(() => () => setPricingDate(null), []);

  // S2-20 E5 — the event passes on sale online for the chosen day, from the
  // platform (`getActiveEventPasses`): what Pay sends is priced by the
  // platform's own quote at the same day's rate, and registered with the OTO
  // App once the booking is paid. None while they load, or where the park has
  // no events — the section then stays out of the way.
  const [activeEvents, setActiveEvents] = useState<OtoEvent[]>([]);
  useEffect(() => {
    let cancelled = false;
    const branchCode = park;
    publicApi
      .eventPasses(branchCode, visitDate)
      .then((answer) => {
        if (!cancelled) setActiveEvents(answer.passes.map((p) => publicPassToOtoEvent(p, branchCode)));
      })
      .catch(() => {
        // Passes are an offer: a blip leaves the tickets bookable, with none shown.
        if (!cancelled) setActiveEvents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [visitDate, park]);

  // Lifted per-child supervision draft (mirrors the reception flow's superSlots),
  // plus the booking-level consent the customer gives on the ConsentCapture step.
  const [superSlots, setSuperSlots] = useState<SupervisedSlot[]>([]);
  // The family may change its day, or the park may retire or reprice an item
  // while the form is open. Keep the other care details and reprice only its food.
  useEffect(() => {
    if (liveCatalog !== 'ready' || extras?.park !== park) return;
    const menu = new Map(extras.foodMenu.items.map(item => [item.id, item]));
    setSuperSlots(previous => previous.map(slot => {
      const provision = slot.foodProvision;
      if (provision?.mode !== 'prepaid_items') return slot;
      const items = (provision.items ?? []).flatMap(item => {
        const current = menu.get(item.menuItemId);
        return current ? [{ ...item, menuItemName: current.name, unitPriceTHB: resolveRateToday(current.price) }] : [];
      });
      const paidTHB = items.reduce((sum, item) => sum + item.qty * item.unitPriceTHB, 0);
      return { ...slot, foodProvision: { ...provision, items, paidTHB }, mayOrderFood: paidTHB > 0 };
    }));
  }, [visitDate, park, extras, liveCatalog]);
  const [acceptedIds, setAcceptedIds] = useState<string[]>([]);
  const [parentName, setParentName] = useState('');
  const [consentAck, setConsentAck] = useState(false);
  const [acknowledgedConfirmationIds, setAcknowledgedConfirmationIds] = useState<string[]>([]);
  useEffect(() => {
    if (stage === 'identify' || stage === 'checking' || stage === 'confirmation' || handingOff.current) return;
    writePublicTicketDraft(park, visitDate, lines);
  }, [stage, park, visitDate, lines]);

  const hasPrivateDraft = ['supervise', 'savedChildren', 'pay', 'pass'].includes(stage)
    || (stage === 'tickets' && superSlots.some(slot => slot.name.trim() || slot.age));
  useEffect(() => {
    if (!hasPrivateDraft) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (handingOff.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasPrivateDraft]);

  // Slot ids the parent re-confirmed on the saved-children review stage.
  const [confirmedSavedIds, setConfirmedSavedIds] = useState<string[]>([]);
  /**
   * SCRUM-1011 — the family pass a passed code check answered: while it is
   * live, the family's own changes are saved to their record when the parent
   * confirms (and "Remove from saved" takes a child off it). `newChildIds` is
   * the id this page minted for each place holding a child the family added,
   * so a second confirm is the same child; `savingFamily` holds the buttons
   * while a save is out.
   */
  const [familyPass, setFamilyPass] = useState<FamilyPass | null>(null);
  const newChildIds = useRef<Record<string, string>>({});
  const [savingFamily, setSavingFamily] = useState(false);
  /**
   * Saved children taken off the record on this page. Held beside the member
   * rather than written into it: a change to the member re-runs the pre-fill
   * below, which would put another saved child into the place the parent has
   * just emptied.
   */
  const removedSaved = useRef<Set<string>>(new Set());
  const liveSavedChildren = (m: Member | null): SavedChild[] =>
    (m?.savedChildren ?? []).filter((c) => !removedSaved.current.has(c.id));

  const dropOffPricing = resolveDropOffPricing(getDropOffPricing());
  const tier = useMemo(() => resolveAutoTier(member), [member]);

  // Adults present anywhere waive the mandatory supervision floor for ALL children.
  const hasAdults = useMemo(() => lines.some((l) => l.adults > 0), [lines]);

  // Keep one child slot per unaccompanied kid in sync with the basket lines. For a
  // returning member, pre-fill each BRAND-NEW blank slot from their saved children
  // (by index) so the inline child form arrives pre-filled — text only, never the
  // photo. Existing slots (already edited / confirmed / explicitly marked new) are
  // preserved by reconcileSlots and never re-stamped, so inline edits stick.
  useEffect(() => {
    // Never a child the parent took off the record here (SCRUM-1011).
    const saved = (member?.savedChildren ?? []).filter((c) => !removedSaved.current.has(c.id));
    setSuperSlots((prev) => {
      const reconciled = reconcileSlots(prev, lines, hasAdults);
      if (saved.length === 0) return reconciled;
      return reconciled.map((slot, i) => {
        const isBlankNew =
          !slot.savedChildId && slot.name.trim() === '' && slot.age.trim() === '';
        const child = saved[i];
        return isBlankNew && child ? { ...slot, ...slotPatchFromSavedChild(child) } : slot;
      });
    });
  }, [lines, hasAdults, member]);

  // Drop acceptances for slots that no longer exist (line removed / kids reduced).
  useEffect(() => {
    const ids = new Set(superSlots.map((s) => s.id));
    setAcceptedIds((a) => {
      const filtered = a.filter((id) => ids.has(id));
      return filtered.length === a.length ? a : filtered;
    });
  }, [superSlots]);

  // The cart the till would build, with shared-nanny fees normalized. Used for the
  // running total AND the eventual createBooking call.
  const normalizedLines = useMemo(
    () => normalizeDropOffFees(buildEffectiveLines(lines, superSlots, tier, dropOffPricing), dropOffPricing),
    [lines, superSlots, tier, dropOffPricing],
  );
  // Synthetic lines model each pass's flat fee so it taxes alongside the basket;
  // they are summed for the total only, never persisted on the booking.
  const passLines = useMemo(() => passes.map((p) => buildPassLine(p, tier)), [passes, tier]);
  const { total } = ticketTotals([...normalizedLines, ...passLines]);

  // Per-child resolution for the basket gate.
  const supRows = useMemo(
    () =>
      superSlots.map((s) => {
        const age = slotAge(s);
        const req = age == null ? 'none' : resolveRequirement(age, policy);
        const outcome = resolveSupervisionOutcome(req, s.waived, s.optIn);
        // "mandatory" gates the paid Accept-service tap; opted-in 'none' kids
        // need the same consent flow but never a fee, so they never need Accept.
        return { slot: s, age, req, mandatory: req !== 'none', needsConsent: outcome.needsConsent };
      }),
    [superSlots, policy],
  );

  const needsSupervision = supRows.some((r) => r.needsConsent);
  const allNamedAged = supRows.every((r) => r.slot.name.trim() !== '' && r.age != null);
  const allAccepted = supRows.every((r) => !r.mandatory || acceptedIds.includes(r.slot.id));
  const nannyTimesOk = supRows.every(
    (r) =>
      r.req !== 'nanny' ||
      (!!r.slot.nannyStartTime && checkNannyAvailability(r.slot.nannyStartTime, r.slot.ticketType.hours)),
  );
  // Leaving the basket: every unaccompanied child named + aged, every mandatory
  // service acknowledged, and every nanny child has an available start time.
  const entryOk = superSlots.length === 0 || (allNamedAged && allAccepted && nannyTimesOk);

  // Leaving the consent step: photo + booking-level consent + a reachable phone
  // for every child who still needs the supervised flow (mandatory or opted in).
  // photosOk uses needsConsent so an opted-in 9+ kid still needs their photo.
  // Pickup photos are captured at reception through the protected visit-photo flow.
  // Legacy consent fields (parent name / photo / phone / authorization) only
  // render when a child actually goes through the consent flow, so gate them on
  // needsSupervision — never on superSlots alone, or an all-9+ (no-consent)
  // group would be permanently blocked since those fields never show.
  const legacyConsentOk =
    !needsSupervision ||
    (parentName.trim() !== '' && consentAck && phone.trim() !== '');
  // Confirmations are required for ANY unaccompanied registration, even one
  // where every child ends up needing no service (e.g. an all-9+ group).
  const confirmationsOk =
    superSlots.length === 0 || confirmationsSatisfied(policy, acknowledgedConfirmationIds);
  const consentOk = legacyConsentOk && confirmationsOk;

  const handleToggleConfirmation = (id: string) =>
    setAcknowledgedConfirmationIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  // Customer self-identification against the platform API (public endpoint):
  // phone → nickname + verified tier ONLY (no PII). A found member's stored
  // tier drives the prices they see; lookup failures degrade to guest with a
  // visible notice — the flow never dead-ends on a network error.
  const handleIdentify = (enteredPhone: string, nick: string, channel: ContactChannel) => {
    const typed = enteredPhone.trim();
    void (async () => {
      let found: Member | null = null;
      if (typed) {
        try {
          const res = await publicApi.memberTier(typed, park);
          if (res.found) {
            found = {
              id: res.memberId,
              phone: typed,
              nickname: res.nickname,
              preferredChannel: res.preferredChannel ?? undefined,
              tierVerification:
                res.tierCode && res.tierCode !== 'tourist'
                  ? {
                      tier: res.tierCode,
                      proofType: 'Member record',
                      verifiedBy: 'OTO',
                      verifiedById: 'api',
                      verifiedAt: new Date().toISOString(),
                    }
                  : undefined,
            };
          }
        } catch {
          toast({
            title: 'Membership check unavailable',
            description: 'Continuing as a guest — standard rates apply.',
            variant: 'destructive',
          });
        }
      }
      setMember(found);
      // A pass is one family's: a new lookup starts without one.
      setFamilyPass(null);
      newChildIds.current = {};
      removedSaved.current = new Set();
      // SCRUM-1019 (R1) — a member still held under their number has no name
      // yet: never greeted by the number nor booked under it as the parent.
      const resolvedName = found && !nameIsPhoneNumber(found.nickname) ? found.nickname : nick.trim();
      setNickname(resolvedName);
      setParentName(resolvedName);
      setPhone(typed);
      // `channel` already reflects BookIdentify's pre-select-then-let-the-user-override
      // resolution — never re-overwrite it with the stored preference here, or a manual
      // change made right before tapping Continue would be silently discarded.
      setContactChannel(channel);
      // SCRUM-357: a returning member may load the family's saved children,
      // once a code sent to the phone is typed back. Skippable.
      const kept = restoreChoices && liveCatalog === 'ready' ? readPublicTicketDraft(park) : null;
      if (kept) {
        visitDateChosen.current = true;
        chooseVisitDate(kept.visitDate);
        const current = getTicketTypes(), extras = getAddOns();
        setLines(kept.lines.flatMap(line => {
          const ticketType = current.find(ticket => ticket.id === line.ticketId);
          if (!ticketType) return [];
          const addOns = line.extras.flatMap(extra => {
            const match = extras.find(row => row.id === extra.id);
            return match ? [{ ...match, price: resolveRateToday(match.price), quantity: extra.quantity }] : [];
          });
          const base = { ticketType, tier: resolveAutoTier(found), kids: line.kids, adults: line.adults, socks: line.socks, addOns };
          return [{ ...base, id: newId(), lineTotal: computeLineTotal(base) }];
        }));
      }
      clearPublicTicketDraft();
      setSavedChoices(null);
      setRestoreChoices(false);
      setStage(found ? 'verifyFamily' : 'tickets');
    })();
  };

  // The children saved on the family's record, answered by the platform for
  // the code typed back. They pre-fill the per-child forms and the review step
  // exactly as the prototype's member lookup did (text only, never a photo).
  // The pass that came with them lets the family's changes reach the record.
  const handleFamilyVerified = (children: SavedChild[], pass: FamilyPass) => {
    removedSaved.current = new Set();
    setMember((m) => (m ? { ...m, savedChildren: children } : m));
    setFamilyPass(pass);
    setStage('tickets');
  };

  /**
   * SCRUM-1011 — SAVE THE FAMILY'S CHANGES TO THEIR RECORD, then go on.
   *
   * The owner's decision 9 B: the record changes when the parent confirms
   * online, paid or not — here, the press that finishes the children's details
   * and goes on to payment ("Continue to payment" on the consent step; the
   * basket's "Continue" when no child needs the consent step, which then
   * carries the contact app only). Every child on the booking that is named
   * and aged is sent, and the contact app picked (decision 11 B); the platform
   * writes only what changed. With no live pass nothing is sent, as before. A
   * pass that ran out on the way is said plainly and the booking goes on with
   * its details; any other failure keeps the parent here to try again.
   */
  const saveFamilyThen = (next: () => void) => {
    const pass = livePass(familyPass);
    if (!member || !pass) {
      next();
      return;
    }
    if (savingFamily) return;
    const { children, minted } = familySaveChildren(superSlots, newChildIds.current);
    newChildIds.current = minted;
    setSavingFamily(true);
    publicApi
      .savedChildrenSave({ phone, branch: park, pass, children, contactChannel })
      .then(
        (res) => {
          const saved = new Set(res.children.map((c) => c.id));
          const links = linkSavedChildren(superSlots, minted, saved);
          setSuperSlots((prev) =>
            prev.map((s) => {
              const link = links.find((l) => l.slotId === s.id);
              return link ? { ...s, savedChildId: link.savedChildId } : s;
            }),
          );
          setConfirmedSavedIds((prev) => [...new Set([...prev, ...links.map((l) => l.slotId)])]);
          setMember((m) => (m ? { ...m, savedChildren: res.children.map(publicChildToSavedChild), preferredChannel: contactChannel } : m));
          setSavingFamily(false);
          next();
        },
        (err: unknown) => {
          setSavingFamily(false);
          if (err instanceof ApiError && err.code === 'FAMILY_CHECK_EXPIRED') {
            setFamilyPass(null);
            toast({ title: t('book.family.checkExpired'), description: err.message });
            next();
            return;
          }
          toast({
            title: t('book.family.saveFailed'),
            description: err instanceof Error ? err.message : t('book.verify.failed'),
            variant: 'destructive',
          });
        },
      );
  };

  // A different park is a different catalogue: the basket starts again.
  const handleParkChange = (code: string) => {
    if (code === park) return;
    clearPublicTicketDraft();
    setSavedChoices(null);
    setRestoreChoices(false);
    setLines([]);
    setPasses([]);
    setSuperSlots([]);
    setAcceptedIds([]);
    writeParkToAddress(code);
    setPark(code);
  };

  const handleAddLine = (
    ticket: TicketType,
    config: { kids: number; adults: number; socks: number; addOns: AddOn[] }
  ) => {
    const base = { ticketType: ticket, tier, ...config, addOns: withQty(config.addOns) };
    const line: CartLine = {
      id: Math.random().toString(36).substring(2, 9),
      ...base,
      lineTotal: computeLineTotal(base),
    };
    setLines((prev) => [...prev, line]);
  };

  const handleUpdateLine = (
    id: string,
    ticket: TicketType,
    config: { kids: number; adults: number; socks: number; addOns: AddOn[] }
  ) => {
    const base = { ticketType: ticket, tier, ...config, addOns: withQty(config.addOns) };
    setLines((prev) =>
      prev.map((l) =>
        l.id === id ? { ...l, ...base, lineTotal: computeLineTotal(base) } : l
      )
    );
  };

  const handleRemoveLine = (id: string) => {
    setLines((prev) => prev.filter((l) => l.id !== id));
  };

  const handleUpdateSlot = (id: string, patch: Partial<SupervisedSlot>) => {
    setSuperSlots((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    // Changing the age can change the required service (and its cost), so a prior
    // acceptance no longer applies — the parent must re-acknowledge.
    if (patch.age !== undefined) setAcceptedIds((a) => a.filter((x) => x !== id));
  };

  const handleAcceptSlot = (id: string) =>
    setAcceptedIds((a) => (a.includes(id) ? a : [...a, id]));

  // --- Saved-children review stage handlers --------------------------------
  // Editing name/age un-confirms the slot so the parent re-confirms the change.
  const handleReviewUpdateSlot = (id: string, patch: Partial<SupervisedSlot>) => {
    handleUpdateSlot(id, patch);
    setConfirmedSavedIds((prev) => prev.filter((x) => x !== id));
  };

  // "Still correct?" → mark done. The details reach the family's record when
  // the parent confirms the children and goes on to payment (`saveFamilyThen`,
  // SCRUM-1011), with the allergies and food restrictions of the next step.
  const handleConfirmSlot = (id: string) => {
    setConfirmedSavedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  /** A place pointed at another child forgets the id minted for the child it held. */
  const forgetMintedChild = (slotId: string) => {
    const { [slotId]: _gone, ...rest } = newChildIds.current;
    newChildIds.current = rest;
  };

  const handleAssignSaved = (slotId: string, child: SavedChild) => {
    forgetMintedChild(slotId);
    handleUpdateSlot(slotId, slotPatchFromSavedChild(child));
    setConfirmedSavedIds((prev) => prev.filter((x) => x !== slotId));
  };

  const handleMarkNew = (slotId: string) => {
    forgetMintedChild(slotId);
    handleUpdateSlot(slotId, {
      savedChildId: undefined,
      name: '',
      age: '',
      dateOfBirth: undefined,
      allergiesMedical: '',
      foodRestrictions: '',
    });
    setConfirmedSavedIds((prev) => prev.filter((x) => x !== slotId));
  };

  /**
   * SCRUM-1011, decision 10 B — "Remove from saved" takes the child off the
   * family's record (archived, never deleted), as the approved design and the
   * till do, and empties the place. Only with a live family pass; otherwise
   * the record is not touched and the parent is told.
   */
  const handleRemoveSaved = (slotId: string, childId: string) => {
    const pass = livePass(familyPass);
    if (!pass) {
      setFamilyPass(null);
      toast({ title: t('book.family.checkExpired'), description: t('book.family.removeNeedsCheck') });
      return;
    }
    if (savingFamily) return;
    setSavingFamily(true);
    publicApi.savedChildrenSave({ phone, branch: park, pass, children: [], remove: [childId] }).then(
      () => {
        removedSaved.current.add(childId);
        handleMarkNew(slotId);
        setSavingFamily(false);
      },
      (err: unknown) => {
        setSavingFamily(false);
        if (err instanceof ApiError && err.code === 'FAMILY_CHECK_EXPIRED') setFamilyPass(null);
        toast({
          title: t('book.family.saveFailed'),
          description: err instanceof Error ? err.message : t('book.verify.failed'),
          variant: 'destructive',
        });
      },
    );
  };

  // Every slot must be named + aged; every still-linked saved child re-confirmed.
  const reviewCanContinue =
    superSlots.length > 0 &&
    superSlots.every(
      (s) =>
        s.name.trim().length > 0 &&
        slotAge(s) !== null &&
        (!s.savedChildId || confirmedSavedIds.includes(s.id)),
    );

  // A returning member with saved children re-confirms them first (details
  // pre-fill the slots, text only — never the photo). First-timers and bookings
  // with no supervision needed skip straight on.
  const handleContinueFromTickets = () => {
    if (superSlots.length === 0) {
      // No child details to confirm: the contact app is what a returning
      // family's record takes from this press (SCRUM-1011).
      saveFamilyThen(() => setStage('pay'));
      return;
    }
    const saved = liveSavedChildren(member);
    if (saved.length > 0) {
      // Slots are already pre-filled at creation by the reconcile effect (which
      // preserves any inline edits); just open the per-child re-confirm step.
      setConfirmedSavedIds([]);
      setStage('savedChildren');
    } else {
      setStage('supervise');
    }
  };

  // Adding a pass: open the attendee step on a fresh draft, pre-filled with the
  // identify-step name/phone so the customer rarely re-types their own details.
  const handleAddPass = (event: OtoEvent) => {
    setEditingPass({
      id: Math.random().toString(36).substring(2, 9),
      attendeeId: newId(),
      event,
      form: {
        ...emptyAttendeeForm,
        parentName: parentName.trim() || nickname.trim(),
        parentPhone: phone.trim(),
      },
    });
    setStage('pass');
  };

  const handleEditPass = (pass: PassSelection) => {
    setEditingPass(pass);
    setStage('pass');
  };

  const handleChangePassForm: <K extends keyof AttendeeForm>(key: K, value: AttendeeForm[K]) => void = (
    key,
    value,
  ) => setEditingPass((p) => (p ? { ...p, form: { ...p.form, [key]: value } } : p));

  const handleSavePass = () => {
    if (!editingPass) return;
    setPasses((prev) => {
      const exists = prev.some((p) => p.id === editingPass.id);
      return exists ? prev.map((p) => (p.id === editingPass.id ? editingPass : p)) : [...prev, editingPass];
    });
    setEditingPass(null);
    setStage('tickets');
  };

  const handleCancelPass = () => {
    setEditingPass(null);
    setStage('tickets');
  };

  const handleRemovePass = (id: string) => setPasses((prev) => prev.filter((p) => p.id !== id));

  const [paymentError, setPaymentError] = useState<string | null>(null);
  const bookingAttempt = useRef(new Map<string, HeldWriteKey>());
  const [bookingBusy, setBookingBusy] = useState(false);

  const handlePay = (paymentMethod: 'card' | 'promptpay') => {
    if (bookingBusy) return; // double-submit guard
    setPaymentError(null);
    setBookingBusy(true);
    void (async () => {
      // The platform prices the booking itself (client figure never charged)
      // and writes it PENDING; the booking's one payment then opens on the
      // payment partner's page. The figure this page showed goes with it, and
      // the platform refuses rather than charge a different one.
      const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(v);
      // SCRUM-1011 — with a live family pass, each supervised child names the
      // saved child it is (a supervised line's id is its place's id).
      const pass = livePass(familyPass);
      const serverLines = normalizedLines
        .filter((l) => !l.promoItem && isUuid(l.ticketType.id) && (l.kids > 0 || l.adults > 0))
        .map((l) => ({
          ...(l.dropOff ? { supervision: {
            childName: l.dropOff.childName, ageYears: l.dropOff.childAge,
            dateOfBirth: l.dropOff.dateOfBirth, allergies: l.dropOff.allergiesMedical,
            foodRestrictions: l.dropOff.foodRestrictions, foodProvision: foodProvisionToWire(l.dropOff.foodProvision),
            nannyStartTime: l.dropOff.nannyStartTime,
            ...bookingLineSavedChildId(superSlots.find((s) => s.id === l.id), pass),
          } } : {}),
          packageId: l.ticketType.id,
          kids: l.kids,
          adults: l.adults,
          ...(l.socks > 0 ? { socks: l.socks } : {}),
          ...(l.addOns.length > 0
            ? { addOns: l.addOns.map((a) => ({ id: a.id, quantity: a.quantity })) }
            : {}),
        }));
      // Online payment covers play tickets, socks, extras, supervised children
      // and — S2-20 E5 — event passes, which the platform prices at the same
      // day's rate and registers with the event once the money is confirmed.
      const serverPasses = passes.map((p) => ({
        eventId: p.event.id,
        attendeeId: p.attendeeId,
        attendee: toAttendeeInput(buildAttendeeInput(p.form)),
      }));
      if (serverLines.length === 0 && serverPasses.length === 0) {
        setBookingBusy(false);
        toast({
          title: 'Nothing to book online',
          description: 'Add a play ticket or an event pass first.',
          variant: 'destructive',
        });
        return;
      }
      try {
        const displayName = parentName.trim() || nickname.trim() || 'Guest';
        const request: Parameters<typeof publicApi.createBooking>[0] = {
          branchCode: park,
          phone: phone || undefined,
          parentName: displayName,
          tier,
          // The chosen day: the platform quotes it, and refuses a total that is not its own.
          visitDate,
          lines: serverLines,
          ...(serverPasses.length > 0 ? { eventPasses: serverPasses } : {}),
          contactChannel,
          ...(pass ? { familyPass: pass } : {}),
          consentAck,
          acknowledgedConfirmationIds,
          locale: lang,
          clientSnapshot: { totalTHB: total, passCount: passes.length },
          displayedTotalSatang: Math.round(total * 100),
        };
        const { id } = heldWriteIdentity(bookingAttempt.current, 'booking', request, 'public-booking');
        const res = await publicApi.createBooking({ ...request, id });
        const pay = await publicApi.checkoutBooking(res.id, paymentMethod, lang);
        // What the confirmation page will show about this basket, kept for the
        // round trip. A returning family's changes already reached their
        // record when the parent confirmed the children (SCRUM-1011).
        const made: Booking = {
          id: res.id, reference: res.reference, memberId: member?.id, tier,
          lines: normalizedLines, total: res.totalSatang / 100, paymentMethod,
          willIssue: {
            childBracelets: normalizedLines.reduce((n, l) => n + l.kids, 0),
            adultBracelets: normalizedLines.reduce((n, l) => n + l.adults, 0),
            creditTotalTHB: buildCreditGrants(normalizedLines).filter((g) => g.type === 'fnb_credit').reduce((n, g) => n + (g.valueTHB ?? 0), 0),
          },
          createdAt: new Date().toISOString(), status: 'paid',
          // The passes as the platform priced them, for the confirmation.
          ...((res.eventPasses ?? []).length > 0
            ? {
                eventPasses: (res.eventPasses ?? []).map((p) => ({
                  eventId: p.eventId,
                  attendeeId: p.attendeeId,
                  eventTitle: p.eventTitle,
                  attendeeName: p.attendeeName,
                  parentAttending: p.parentAttending,
                  priceTHB: p.priceSatang / 100,
                })),
              }
            : {}),
        };
        saveCheckout({ bookingId: res.id, reference: res.reference, name: nickname, booking: made });
        const destination = paymentPageHref(pay.redirectUrl);
        clearPublicTicketDraft();
        handingOff.current = true;
        window.location.assign(destination);
      } catch (err) {
        setBookingBusy(false);
        const message = err instanceof Error ? err.message : 'Please check your connection and try again.';
        setPaymentError(message);
        if (err instanceof ApiError && ['STOCK_SHORT', 'STOCK_SIZE_REQUIRED'].includes(err.code)) {
          setCatalogRefresh(value => value + 1);
          setStage('tickets');
          toast({ title: "We couldn't start your payment", description: message, variant: 'destructive' });
        } else if (err instanceof ApiError && ['CHILD_FOOD_UNAVAILABLE', 'BOOKING_TOTAL_CHANGED'].includes(err.code)) {
          setCatalogRefresh(value => value + 1);
          setStage(superSlots.length > 0 ? 'supervise' : 'tickets');
        }
      }
    })();
  };

  // The platform has the gateway's word that the money arrived: show the
  // confirmation, with the QR the platform signed for this booking.
  const handlePaid = (status: PublicBookingStatus) => {
    const kept = readCheckout();
    const shown = kept && kept.bookingId === status.id ? kept.booking : bookingFromStatus(status);
    shown.reference = status.reference;
    if (kept && kept.bookingId === status.id) setNickname(kept.name);
    setSignedQr(status.qr);
    setBookedVisitDate(status.visitDate);
    setBookedRedeemed(status.status === 'redeemed');
    setBooking(shown);
    setCheckingId(null);
    // Kept, not cleared: the copy and this link are how the page is reopened.
    try {
      window.history.replaceState(null, '', confirmationHref(status.id));
    } catch {
      // A history the browser will not let us touch: the link it came on still works.
    }
    setStage('confirmation');
  };

  const handleStartOver = () => {
    clearPublicTicketDraft();
    setSavedChoices(null);
    setRestoreChoices(false);
    handingOff.current = false;
    bookingAttempt.current.clear();
    setPaymentError(null);
    setStage('identify');
    setMember(null);
    setNickname('');
    setPhone('');
    setLines([]);
    setPasses([]);
    setEditingPass(null);
    setSuperSlots([]);
    setAcceptedIds([]);
    setParentName('');
    setConsentAck(false);
    setAcknowledgedConfirmationIds([]);
    setConfirmedSavedIds([]);
    setFamilyPass(null);
    newChildIds.current = {};
    removedSaved.current = new Set();
    setBooking(null);
    setCheckingId(null);
    setReturnHint('unknown');
    setSignedQr(null);
    setBookedVisitDate(null);
    setBookedRedeemed(false);
    visitDateChosen.current = false;
    chooseVisitDate(today);
    // A new booking: the last one's copy and its link go.
    clearCheckout();
    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch {
      // Nothing to strip.
    }
    // The park stays chosen, and on the address (SCRUM-507).
    writeParkToAddress(park);
  };

  return (
    <div className="light min-h-[100dvh] w-full bg-gradient-to-b from-sky-100 via-sky-50 to-sky-50 text-slate-900 relative">
      {liveCatalog === 'offline' && (
        <div className="sticky top-0 z-50 bg-amber-100 border-b border-amber-300 text-amber-900 text-xs font-semibold text-center px-4 py-2">
          Live prices are temporarily unavailable — showing standard rates. Bookings may not go
          through until the connection returns.
        </div>
      )}
      {stage !== 'supervise' && (
        <div className="absolute top-4 right-4 z-40">
          <LanguageSwitcher variant="light" />
        </div>
      )}
      <div className="mx-auto w-full max-w-md min-h-[100dvh] flex flex-col">
        {stage === 'identify' && savedChoices && (
          <section className="mx-5 mt-4 space-y-2 rounded-xl border border-primary/40 bg-white p-4" aria-live="polite">
            <p>{restoreChoices ? t('book.draft.chosen') : t('book.draft.offer')}</p>
            <div className="flex flex-wrap gap-2">
              {!restoreChoices && <Button disabled={liveCatalog !== 'ready'} onClick={() => setRestoreChoices(true)}>{t('book.draft.restore')}</Button>}
              <Button variant="outline" onClick={() => { clearPublicTicketDraft(); setSavedChoices(null); setRestoreChoices(false); }}>{t('book.draft.discard')}</Button>
            </div>
          </section>
        )}
        {hasPrivateDraft && <p className="mx-5 mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t('book.draft.privateNotice')}</p>}
        {paymentError && (stage === 'supervise' || stage === 'tickets') && (
          <p role="alert" className="mx-5 mt-4 rounded-lg border border-destructive/40 bg-white p-3 text-destructive">{paymentError}</p>
        )}
        {stage === 'identify' && (
          <BookIdentify onContinue={handleIdentify} park={park} parks={parks} onParkChange={handleParkChange} />
        )}

        {stage === 'verifyFamily' && (
          <BookVerifyFamily
            phone={phone}
            branchCode={park}
            onVerified={handleFamilyVerified}
            onSkip={() => setStage('tickets')}
            onBack={() => setStage('identify')}
          />
        )}

        {stage === 'tickets' && liveCatalog === 'loading' && (
          <p role="status" className="m-5 text-center text-slate-700">{t('book.draft.loadingTickets')}</p>
        )}
        {stage === 'tickets' && liveCatalog !== 'loading' && (
          <BookTickets
            availableExtras={liveCatalog === 'ready' && extras?.park === park ? extras.items : []}
            tier={tier}
            memberName={member ? nickname : null}
            lines={lines}
            total={total}
            hasAdults={hasAdults}
            superSlots={superSlots}
            acceptedIds={acceptedIds}
            dropOffPricing={dropOffPricing}
            eventPasses={activeEvents}
            passes={passes}
            onAddPass={handleAddPass}
            onEditPass={handleEditPass}
            onRemovePass={handleRemovePass}
            canContinue={(lines.length > 0 || passes.length > 0) && entryOk && !savingFamily}
            onUpdateSlot={handleUpdateSlot}
            onAcceptSlot={handleAcceptSlot}
            onAddLine={handleAddLine}
            onUpdateLine={handleUpdateLine}
            onRemoveLine={handleRemoveLine}
            onContinue={handleContinueFromTickets}
            visitDate={visitDate}
            minVisitDate={minVisitDate}
            maxVisitDate={maxVisitDate}
            onVisitDateChange={handleVisitDateChange}
          />
        )}

        {stage === 'pass' && editingPass && (
          <BookEventPassForm
            event={editingPass.event}
            form={editingPass.form}
            onChange={handleChangePassForm}
            onSave={handleSavePass}
            onCancel={handleCancelPass}
          />
        )}

        {stage === 'savedChildren' && (
          <div className="flex-1 min-h-0 animate-in fade-in duration-300">
            <SavedChildrenReview
              slots={superSlots}
              savedChildren={liveSavedChildren(member)}
              confirmedIds={confirmedSavedIds}
              onUpdateSlot={handleReviewUpdateSlot}
              onConfirmSlot={handleConfirmSlot}
              onAssignSaved={handleAssignSaved}
              onMarkNew={handleMarkNew}
              onRemoveSaved={handleRemoveSaved}
              onBack={() => setStage('tickets')}
              onContinue={() => setStage('supervise')}
              canContinue={reviewCanContinue}
              // SCRUM-1011: the saved children come from the family's record
              // once the phone's code is typed back, and the family's changes
              // go back to it — "Remove from saved" at once, the rest when the
              // parent confirms and goes on to payment. The note says so.
              detailsStore="family-record-online"
              busy={savingFamily}
              // SCRUM-729: the family's own screen, in the family's language.
              lang={lang}
            />
          </div>
        )}

        {stage === 'supervise' && (
          <div className="flex-1 flex flex-col min-h-0 animate-in fade-in duration-300">
            <div className="flex-1 min-h-0">
              <ConsentCapture
                photoAtReception
                foodMenu={liveCatalog === 'ready' && extras?.park === park ? extras.foodMenu : EMPTY_FOOD_MENU}
                slots={superSlots}
                parentName={parentName}
                consentAck={consentAck}
                policy={policy}
                parentPhone={phone}
                parentContactMethod={contactChannel}
                onParentPhoneChange={setPhone}
                onParentContactMethodChange={handleContactChannelChange}
                onParentNameChange={setParentName}
                onConsentAckChange={setConsentAck}
                onUpdateChild={handleUpdateSlot}
                acknowledgedConfirmationIds={acknowledgedConfirmationIds}
                onToggleConfirmation={handleToggleConfirmation}
              />
            </div>
            <div className="shrink-0 border-t border-slate-200 bg-white/90 px-5 py-4 space-y-3">
              <div className="grid gap-3 min-[414px]:grid-cols-[auto_minmax(0,1fr)]">
                <Button
                  variant="outline"
                  size="lg"
                  className="h-14 rounded-2xl border-slate-300 bg-white px-5 text-slate-900 hover:bg-slate-50"
                  onClick={() =>
                    setStage(liveSavedChildren(member).length > 0 ? 'savedChildren' : 'tickets')
                  }
                >
                  <ArrowLeft className="mr-2 h-5 w-5" /> {t('common.back')}
                </Button>
                <Button
                  size="lg"
                  disabled={!consentOk || savingFamily}
                  className="min-h-14 h-auto min-w-0 whitespace-normal rounded-2xl py-3 text-lg font-bold gap-2"
                  // SCRUM-1011 — the parent's confirm: a returning family's
                  // changes are saved to their record here, paid or not.
                  onClick={() => saveFamilyThen(() => { setPaymentError(null); setStage('pay'); })}
                >
                  {t('book.supervise.continueToPayment')}
                  <ArrowRight className="h-5 w-5" />
                </Button>
              </div>
            </div>
          </div>
        )}

        {stage === 'pay' && (
          <BookPayment
            total={total}
            busy={bookingBusy}
            error={paymentError}
            onBack={() => { setPaymentError(null); setStage(superSlots.length > 0 ? 'supervise' : 'tickets'); }}
            onPay={handlePay}
          />
        )}

        {stage === 'checking' && checkingId && (
          <BookCheckingPayment
            bookingId={checkingId}
            hint={returnHint}
            onPaid={handlePaid}
            onStartOver={handleStartOver}
          />
        )}

        {stage === 'confirmation' && booking && (
          <BookConfirmation
            booking={booking}
            name={nickname}
            qr={signedQr}
            visitDate={bookedVisitDate}
            redeemed={bookedRedeemed}
            onStartOver={handleStartOver}
          />
        )}
      </div>
    </div>
  );
}
