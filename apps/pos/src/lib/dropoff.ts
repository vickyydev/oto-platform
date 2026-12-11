import { CheckIn, CartLine, TicketType, CustomerTier, DropOffServiceType, ChildFoodProvision, ChildFoodProvisionMode, DropOffPricing as CatalogDropOffPricing } from '@/types';
import {
  bahtFromSatang,
  dropOffFees,
  maxNannyCareHours,
  satangFromBaht,
  type DropOffFeeLine,
  type DropOffPricing as SharedDropOffPricing,
} from '@oto/shared';
import { computeLineTotal, priceForTier } from '@/lib/pricing';
import { RateMode, resolveRate, todayRateMode } from '@/lib/pricingMode';

// Minutes left before a child's booked play time runs out. Below this, "due soon".
export const DUE_SOON_MINUTES = 15;

/**
 * WHAT "CHECK IN" DOES FOR A FAMILY'S WAITING CHILDREN — the iPad card and the
 * phone's detail screen read the same answer.
 *
 *   - `toRedeem` (SCRUM-730): booked and paid online, with no sale until the
 *     booking is redeemed. The board sends staff to redeem it, never to a charge;
 *     the prototype took no payment for them (`checkInFamilyBooked`).
 *   - `booked`: on a sale already, checked in with no payment. SCRUM-740 — a
 *     child a till sale paid for with neither choice made after payment is
 *     on that sale too, with no booked time.
 *   - `walkUp`: not paid for yet, so the till takes the payment.
 */
export function familyCheckInActions(family: readonly CheckIn[]): {
  toRedeem: CheckIn[];
  booked: CheckIn[];
  walkUp: CheckIn[];
} {
  const waiting = family.filter((c) => c.status === 'registered');
  const awaitsRedemption = (c: CheckIn) => !!c.paidOnline && !c.paidOnline.redeemed;
  const rest = waiting.filter((c) => !awaitsRedemption(c));
  return {
    toRedeem: waiting.filter(awaitsRedemption),
    booked: rest.filter((c) => !!c.scheduledFor || !!c.paidAtTill),
    walkUp: rest.filter((c) => !c.scheduledFor && !c.paidAtTill),
  };
}

/**
 * SCRUM-1204 — the booked check-in's confirm button: a child who keeps the
 * wristband they already wear (a Drop-Off added to a visit already inside) is
 * issued none, so "issue band" counts only the children who get one.
 */
/** SCRUM-1204 — the board's status line for such a child, in place of "No arrival time set". */
export const KEEPS_BAND_WAITING = 'Keeps their wristband · starts at Entrance or Check in';

export function checkInButtonLabel(family: readonly Pick<CheckIn, 'keepsBand'>[]): string {
  const issued = family.filter((c) => !c.keepsBand).length;
  if (issued === 0) return 'Check in';
  return `Check in & issue band${issued > 1 ? 's' : ''}`;
}

/**
 * SCRUM-741 — THE CHILDREN ONE PRESS OF A FAMILY'S CHECK IN COVERS, BY NAME.
 *
 * A family can wait with a child paid for and a sibling still to pay, and then
 * its card offers one Check in per path. Each press is named for its children:
 *
 *   - `redeem`: the children on the booking that press opens (`toRedeem[0]`'s):
 *     redeeming a booking files every child on it.
 *   - `booked` and `walkUp`: as `familyCheckInActions` answers them; the till
 *     loads every walk-up child of the registration.
 *
 * `paid` and `toPay` say which waiting child is which, for a family that has
 * both; `null` otherwise, and the card keeps its one family-wide label.
 */
export function familyCheckInNames(family: readonly CheckIn[]): {
  redeem: CheckIn[];
  booked: CheckIn[];
  walkUp: CheckIn[];
  split: { paid: CheckIn[]; toPay: CheckIn[] } | null;
} {
  const { toRedeem, booked, walkUp } = familyCheckInActions(family);
  const bookingId = toRedeem[0]?.paidOnline?.bookingId;
  const paid = [...toRedeem, ...booked];
  return {
    redeem: toRedeem.filter((c) => c.paidOnline?.bookingId === bookingId),
    booked,
    walkUp,
    split: paid.length > 0 && walkUp.length > 0 ? { paid, toPay: walkUp } : null,
  };
}

/**
 * SCRUM-938 — THE BOARD TABS A FAMILY'S CARD IS LISTED UNDER, desk and phone.
 *
 * The prototype lists a family once, under its first tab of In Park, Upcoming
 * and Out (`familyTab` in its `DropOff.tsx`), while each tab counts children.
 * So a family with one child in the park and a sibling still to come was
 * counted under Upcoming but listed only under In Park, and staff looking
 * for the waiting child among the arrivals did not find it (SCRUM-909's proof,
 * picture 02h). Such a family is now listed under both tabs: the same card,
 * every child on it with its own status line and every action it had, so a
 * check-in, a cancel or a check-out works as before from either tab. A family
 * whose children are all in one state is listed exactly as before, and Out is
 * unchanged.
 */
export function familyBoardTabs(family: readonly Pick<CheckIn, 'status'>[]): CheckIn['status'][] {
  const inPark = family.some((c) => c.status === 'in_park');
  const waiting = family.some((c) => c.status === 'registered');
  if (inPark) return waiting ? ['registered', 'in_park'] : ['in_park'];
  return waiting ? ['registered'] : ['out'];
}

/**
 * When the earliest of a family's waiting children is booked for, for the
 * Upcoming tab's order (soonest first; no booked time sorts last). A child
 * already in the park is not an arrival, so its booked time does not count.
 */
export function earliestArrival(family: readonly Pick<CheckIn, 'status' | 'scheduledFor'>[]): number {
  const waiting = family.filter((c) => c.status === 'registered');
  return Math.min(...(waiting.length ? waiting : family).map((c) => (c.scheduledFor ? new Date(c.scheduledFor).getTime() : Infinity)));
}

/** Children's names as a card says them: "Bua", "Bua & Nok", "Bua, Nok & Mai" (SCRUM-741). */
export function childNames(children: readonly CheckIn[]): string {
  const names = children.map((c) => c.childName);
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

// Plain-number view of the catalog's drop-off pricing config, resolved for one
// rate mode. All fee math in this file works off concrete numbers — never the
// raw WeekdayWeekendPrice shape — so callers must resolve once via
// resolveDropOffPricing before passing pricing into these functions.
export interface DropOffPricing {
  oneTimeFeeTHB: number;
  nannyHourlyRateTHB: number;
  extraHourTHB: number;
  fullDayHours: number;
  nannyRatioSoftMax: number;
  prepaidFoodRefundPolicy: 'refund' | 'forfeit';
}

/** Resolve the catalog's (weekday/weekend) drop-off pricing config to plain numbers for one rate mode. */
export function resolveDropOffPricing(
  pricing: CatalogDropOffPricing,
  mode: RateMode = todayRateMode().mode,
): DropOffPricing {
  return {
    oneTimeFeeTHB: resolveRate(pricing.oneTimeFeeTHB, mode),
    nannyHourlyRateTHB: resolveRate(pricing.nannyHourlyRateTHB, mode),
    extraHourTHB: resolveRate(pricing.extraHourTHB, mode),
    fullDayHours: pricing.fullDayHours,
    nannyRatioSoftMax: pricing.nannyRatioSoftMax,
    prepaidFoodRefundPolicy: pricing.prepaidFoodRefundPolicy,
  };
}

/**
 * The drop-off service charge for a SINGLE child (not group-aware): a flat
 * one-time fee for plain drop-off, or the nanny hourly rate × hours. Used as the
 * provisional fee on a freshly-built line; normalizeDropOffFees re-derives the
 * shared nanny fee across the cart. (Mirrors getDropOffPricing — the venue config
 * is the backend seam.)
 */
export function dropOffServiceFee(
  service: DropOffServiceType,
  hours: number,
  pricing: DropOffPricing,
): number {
  if (service === 'nanny') return pricing.nannyHourlyRateTHB * Math.max(0, hours);
  if (service === 'drop_off') return pricing.oneTimeFeeTHB;
  return 0; // 'none' — child is self-sufficient, no service fee
}

/**
 * Build a drop-off cart line from a registered child: a single kid (kids:1,
 * adults:0, socks:0, addOns:[]) whose play time is priced by the chosen ticket
 * and whose drop-off/nanny fee rides in lineTotal via the `dropOff` metadata.
 * Care initially follows the play ticket. Staff can shorten nanny care and must explicitly
 * pick the length: until `lengthChosen` is true the line is unpriced (the caller
 * passes a placeholder ticket only to satisfy the type). buildCreditGrants mints
 * nothing extra for it but still counts the child toward the printed bracelets.
 */
/**
 * SCRUM-1203 — Golden Ticket Entry's "Child + Drop-Off" includes the Drop-Off
 * service at ฿0: the platform prices that line's service fee at zero
 * (`services/sale.ts` priceCart) and refuses a till figure that disagrees, so
 * the till does the same. The supervision is included whichever the form
 * picks: Drop-Off, or the Nanny Service the child's age needs or the family
 * chooses.
 */
function dropOffIncluded(ticket: TicketType): boolean {
  return ticket.campaign?.goldenOption === 'child_dropoff';
}

export function makeDropOffLine(args: {
  ci: CheckIn;
  ticket: TicketType;
  tier: CustomerTier;
  service: DropOffServiceType;
  lengthChosen: boolean;
  nannyId?: string;
  nannyName?: string;
  pricing: DropOffPricing;
}): CartLine {
  const { ci, ticket, tier, service, lengthChosen, nannyId, nannyName, pricing } = args;
  const hours = ticket.hours;
  const serviceFeeTHB = lengthChosen && !dropOffIncluded(ticket) ? dropOffServiceFee(service, hours, pricing) : 0;
  // When the child has prepaid food provision, add its cost to the line total so
  // the Till cart total and the tax engine both see the correct amount. The amount
  // is NOT a credit grant (see buildCreditGrants gotcha) — it's a bare line-level charge.
  const foodTHB = lengthChosen ? (ci.foodProvision?.paidTHB ?? 0) : 0;
  return {
    id: `line-${ci.id}`,
    ticketType: ticket,
    tier,
    kids: 1,
    adults: 0,
    socks: 0,
    addOns: [],
    lineTotal: lengthChosen ? priceForTier(ticket, tier) + serviceFeeTHB + foodTHB : 0,
    dropOff: {
      registrationId: ci.registrationId,
      checkInId: ci.id,
      childName: ci.childName,
      childAge: ci.childAge,
      dateOfBirth: ci.dateOfBirth,
      allergiesMedical: ci.allergiesMedical,
      mayOrderFood: ci.mayOrderFood,
      foodRestrictions: ci.foodRestrictions,
      foodProvision: ci.foodProvision,
      arrival: 'now',
      service,
      hours,
      lengthChosen,
      nannyId: service === 'nanny' ? nannyId : undefined,
      nannyName: service === 'nanny' ? nannyName : undefined,
      serviceFeeTHB,
    },
  };
}

/** The till's baht pricing as the shared fee law reads it (satang). */
function pricingInSatang(pricing: DropOffPricing): SharedDropOffPricing {
  return {
    oneTimeFee: satangFromBaht(pricing.oneTimeFeeTHB),
    nannyHourly: satangFromBaht(pricing.nannyHourlyRateTHB),
    extraHour: satangFromBaht(pricing.extraHourTHB),
    fullDayHours: pricing.fullDayHours,
    nannyRatioSoftMax: pricing.nannyRatioSoftMax,
    prepaidFoodUnused: pricing.prepaidFoodRefundPolicy,
  };
}

function bookedCareHours(line: CartLine, pricing: DropOffPricing): number {
  const d = line.dropOff!;
  const ticketHours = line.ticketType.hours || pricing.fullDayHours;
  if (d.service !== 'nanny' || d.nannyHours === undefined) return ticketHours;
  return Math.min(d.nannyHours, maxNannyCareHours(ticketHours, pricing.fullDayHours));
}

/**
 * Re-derive every drop-off line's fee + lineTotal across the whole cart so the
 * nanny fee is charged ONCE per nanny (shared by the siblings she covers), while
 * plain drop-off kids each keep their own one-time fee. For each assigned nanny
 * the fee = rate × the LONGEST booked care-ticket length among her covered length-chosen
 * kids, placed on the group's "owner" line (the longest-hours one; first wins
 * ties) and 0 on her other covered lines — so summing lineTotals counts it once.
 * Unassigned nanny lines carry a provisional own fee; unconfigured lines are 0.
 * Non-drop-off lines pass through untouched.
 *
 * S2-13 (round-1 fix, finding R2): THE FEE IS THE SHARED LAW'S. The figures
 * come from `dropOffFees` in `@oto/shared` — the one port of this rule that
 * the api reads too — so a child who OPTED IN to the safety flow at service
 * 'none' pays no service fee (R-86, "the safety flow without the fee"). The
 * prototype's own `else` branch here charged the flat fee to every non-nanny
 * line, 'none' included, and the platform takes the till's figure as given;
 * the plan corrects the prototype on this point. Everything else — the flat
 * fee, once-per-nanny on her longest child, first wins a tie — is unchanged.
 */
export function normalizeDropOffFees(
  lines: CartLine[],
  pricing: DropOffPricing,
): CartLine[] {
  const feeLines: DropOffFeeLine[] = [];
  for (const l of lines) {
    const d = l.dropOff;
    // SCRUM-1203 — a Golden Ticket child's supervision is included: it never
    // takes a share of a nanny fee the paying children carry.
    if (!d || dropOffIncluded(l.ticketType)) continue;
    feeLines.push({
      id: l.id,
      service: d.service,
      hours: bookedCareHours(l, pricing),
      lengthChosen: d.lengthChosen,
      nannyId: d.nannyId ?? null,
    });
  }
  const fees = dropOffFees(feeLines, pricingInSatang(pricing));

  return lines.map((l) => {
    const d = l.dropOff;
    if (!d) return l;
    const hours = bookedCareHours(l, pricing);
    if (!d.lengthChosen) {
      return { ...l, lineTotal: 0, dropOff: { ...d, hours, serviceFeeTHB: 0 } };
    }
    const serviceFeeTHB = dropOffIncluded(l.ticketType) ? 0 : bahtFromSatang(fees.get(l.id) ?? 0);
    // Preserve any prepaid food amount that was captured at door consent.
    // computeLineTotal only sees the ticket + extras; food provision was added
    // as a separate charge in makeDropOffLine and must survive every fee
    // re-derivation so lineTotal, tax inputs, and check-in sale totals stay in sync.
    const foodTHB = d.foodProvision?.paidTHB ?? 0;
    return {
      ...l,
      // Price the child's ticket + socks + add-ons + service fee + food provision.
      lineTotal: computeLineTotal({ ...l, serviceFeeTHB }) + foodTHB,
      dropOff: { ...d, hours, nannyHours: d.service === 'nanny' && d.nannyHours !== undefined ? hours : undefined, serviceFeeTHB },
    };
  });
}

// One nanny's supervision charge across the kids she covers in this sale, for the
// order summary (a single shared row). Pending = a nanny line with no nanny yet.
export interface NannyGroup {
  key: string;
  nannyId?: string;
  nannyName?: string;
  hours: number; // shared = longest covered length
  fee: number;
  childNames: string[];
  assigned: boolean;
}

/**
 * Group the cart's length-chosen nanny lines for display: one row per assigned
 * nanny (fee = rate × longest covered length), plus one pending row per still-
 * unassigned nanny line. Fees mirror normalizeDropOffFees so the rows reconcile
 * to the cart subtotal.
 */
export function computeNannyGroups(
  lines: CartLine[],
  pricing: DropOffPricing,
): NannyGroup[] {
  const assigned = new Map<string, NannyGroup>();
  const pending: NannyGroup[] = [];
  for (const l of lines) {
    const d = l.dropOff;
    if (!d || !d.lengthChosen || d.service !== 'nanny') continue;
    const h = bookedCareHours(l, pricing);
    if (d.nannyId) {
      const g = assigned.get(d.nannyId);
      if (g) {
        g.childNames.push(d.childName);
        g.hours = Math.max(g.hours, h);
      } else {
        assigned.set(d.nannyId, {
          key: `n-${d.nannyId}`,
          nannyId: d.nannyId,
          nannyName: d.nannyName,
          hours: h,
          fee: 0,
          childNames: [d.childName],
          assigned: true,
        });
      }
    } else {
      pending.push({
        key: `p-${l.id}`,
        hours: h,
        fee: 0,
        childNames: [d.childName],
        assigned: false,
      });
    }
  }
  const groups = [...assigned.values(), ...pending];
  for (const g of groups) g.fee = pricing.nannyHourlyRateTHB * Math.max(0, g.hours);
  return groups;
}

// --- Prepaid food reconciliation at pickup --------------------------------

export interface PrepaidFoodItemBreakdown {
  menuItemName: string;
  qty: number;
  redeemedQty: number;
  unredeemedQty: number;
  unitPriceTHB: number;
  unredeemedValueTHB: number;
}

export interface PrepaidFoodReconciliation {
  mode: ChildFoodProvisionMode;
  paidTHB: number;
  /** prepaid_credit only: the band's current remaining balance. */
  remainingCreditTHB: number;
  /** prepaid_items only: per-item redemption breakdown. */
  itemBreakdown: PrepaidFoodItemBreakdown[];
  /** Value that was actually consumed (paidTHB − totalUnusedTHB). */
  totalRedeemedTHB: number;
  /** Total unused amount — this is the refund or forfeit candidate. */
  totalUnusedTHB: number;
}

/**
 * Pure math: compute what part of a child's prepaid food provision went unused.
 * Called in the check-out flow so staff see a clear summary before confirming.
 *
 * prepaid_credit → unused = the band's remaining creditBalanceTHB (all child-
 *   prepaid credit, none can have arrived from the admission ticket for a drop-off
 *   child), capped at paidTHB so a top-up after check-in doesn't inflate it.
 * prepaid_items  → unused = items where redeemedQty < qty, valued at paid price.
 * none           → everything is 0 (caller should skip the reconciliation prompt).
 */
export function computePrepaidFoodReconciliation(
  provision: ChildFoodProvision,
  /** Band's current creditBalanceTHB — only relevant for prepaid_credit mode. */
  remainingCreditTHB: number,
): PrepaidFoodReconciliation {
  if (provision.mode === 'prepaid_credit') {
    const unused = Math.max(0, Math.min(remainingCreditTHB, provision.paidTHB));
    return {
      mode: provision.mode,
      paidTHB: provision.paidTHB,
      remainingCreditTHB,
      itemBreakdown: [],
      totalRedeemedTHB: provision.paidTHB - unused,
      totalUnusedTHB: unused,
    };
  }

  if (provision.mode === 'prepaid_items') {
    const items = provision.items ?? [];
    const itemBreakdown: PrepaidFoodItemBreakdown[] = items.map((it) => {
      const unredeemedQty = Math.max(0, it.qty - it.redeemedQty);
      return {
        menuItemName: it.menuItemName,
        qty: it.qty,
        redeemedQty: it.redeemedQty,
        unredeemedQty,
        unitPriceTHB: it.unitPriceTHB,
        unredeemedValueTHB: unredeemedQty * it.unitPriceTHB,
      };
    });
    const totalUnused = itemBreakdown.reduce((s, b) => s + b.unredeemedValueTHB, 0);
    return {
      mode: provision.mode,
      paidTHB: provision.paidTHB,
      remainingCreditTHB: 0,
      itemBreakdown,
      totalRedeemedTHB: provision.paidTHB - totalUnused,
      totalUnusedTHB: totalUnused,
    };
  }

  return {
    mode: 'none',
    paidTHB: 0,
    remainingCreditTHB: 0,
    itemBreakdown: [],
    totalRedeemedTHB: 0,
    totalUnusedTHB: 0,
  };
}

export type DueState = 'ok' | 'due_soon' | 'overdue';

/**
 * Minutes remaining for an in-park child: bookedDurationMinutes − elapsed since
 * checkedInAt. Returns null when it can't be computed (not in park, no booked
 * duration, or never checked in) so callers can fall back to plain elapsed time.
 */
export function remainingMinutes(c: CheckIn, now: number = Date.now()): number | null {
  if (c.status !== 'in_park' || !c.checkedInAt || c.bookedDurationMinutes == null) {
    return null;
  }
  const elapsedMin = (now - new Date(c.checkedInAt).getTime()) / 60_000;
  return c.bookedDurationMinutes - elapsedMin;
}

/**
 * SCRUM-960 — ONE OVERDUE RULE FOR A WAITING CHILD, the prototype's desk card
 * (`FamilyCheckInCard`'s status badge): a child booked to arrive at a time now
 * past reads "Overdue · 23:10" in red, otherwise "Scheduled · 23:10". The
 * prototype's phone screens said "Scheduled" whatever the time, so the same
 * child read Overdue on the desk and Scheduled on the phone three minutes
 * later (staging's 12a and 13a1). The desk and the phone both ask this now.
 */
export function arrivalOverdue(scheduledFor: string, now: number = Date.now()): boolean {
  return new Date(scheduledFor).getTime() < now;
}

/** Bucket a remaining-minutes value into ok / due-soon / overdue. */
export function dueState(rem: number | null): DueState {
  if (rem == null) return 'ok';
  if (rem <= 0) return 'overdue';
  if (rem < DUE_SOON_MINUTES) return 'due_soon';
  return 'ok';
}

/** Format remaining time: "1h 05m left" / "12m left" / "25m over". */
export function formatRemaining(rem: number): string {
  const over = rem <= 0;
  const totalMin = Math.max(0, Math.round(Math.abs(rem)));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const body = h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
  return over ? `${body} over` : `${body} left`;
}
