import {
  PARTY_BOOKING_REFUSALS,
  PARTY_SLOT_LIMIT,
  normalizePhone,
  type CustomPartyBuild,
  type PartyBookingBody,
  type PartyBookingPackage,
  type PartyDepositRule,
} from '@oto/shared';

/**
 * SCRUM-1200 — THE BIRTHDAY BOOKING AS STAFF FILL IT IN at the till
 * (CONTRACT.md §3.7), and the rules the flow checks before Save. No React here,
 * so the till's unit runner reads it as it is.
 */

export interface BookingDraft {
  /** The party's own id, minted when the flow opens and kept for every Save: a retry is a replay. */
  id: string;
  date: string;
  startTime: string;
  packageTemplateId: string | null;
  hostName: string;
  childName: string;
  /** As typed: empty means "not said yet". */
  kidsText: string;
  adultsText: string;
  note: string;
  phone: string;
  /**
   * SCRUM-1218 — no longer asked, at the till or on the customer screen: every
   * booking is stored as `BOOKING_GUEST_ORDERS_PAID_BY`. Kept so the customer
   * screen's form and the till stay in step on the wire.
   */
  guestOrdersPaidBy: PartyDepositRule | null;
}

/** SCRUM-1218 — who pays for what guests order during the party, on every booking: the host (a manager may change it later). */
export const BOOKING_GUEST_ORDERS_PAID_BY: PartyDepositRule = 'host_pays';

export function newBookingDraft(id: string, date: string): BookingDraft {
  return {
    id,
    date,
    startTime: '',
    packageTemplateId: null,
    hostName: '',
    childName: '',
    kidsText: '',
    adultsText: '',
    note: '',
    phone: '',
    guestOrdersPaidBy: null,
  };
}

export type BookingField = 'date' | 'startTime' | 'package' | 'kids' | 'adults' | 'phone' | 'guestOrdersPaidBy';

export interface BookingProblem {
  field: BookingField;
  message: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_GUESTS = 100_000;

/** A count as typed: empty is "not said" (undefined), anything else must be a whole number. */
export function guestCountOf(text: string): number | undefined | 'invalid' {
  const t = text.trim();
  if (t === '') return undefined;
  if (!/^\d+$/.test(t)) return 'invalid';
  const n = Number(t);
  return n <= MAX_GUESTS ? n : 'invalid';
}

/** SCRUM-1200 — what the Note is for: anything the counts cannot say. */
export const BOOKING_NOTE_HINT = 'For example: more kids may come on the day, an allergy, a request for the room';

/** SCRUM-1200 — a count as its stepper shows it: the number held, else 0 (nothing given yet). */
export function countShown(text: string): number {
  const n = Number(text.trim());
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** What stops the date and time step. */
export function whenProblems(d: Pick<BookingDraft, 'date' | 'startTime'>, today: string): BookingProblem[] {
  const out: BookingProblem[] = [];
  if (!DATE.test(d.date)) out.push({ field: 'date', message: 'Choose the party date.' });
  else if (d.date < today) out.push({ field: 'date', message: 'This date has passed. Choose today or a later date.' });
  if (!TIME.test(d.startTime)) out.push({ field: 'startTime', message: 'Choose the start time.' });
  return out;
}

/** Everything that stops Save, in the order the flow asks for it. */
export function bookingDraftProblems(d: BookingDraft, today: string): BookingProblem[] {
  const out = whenProblems(d, today);
  if (!d.packageTemplateId) out.push({ field: 'package', message: 'Choose a package.' });
  if (guestCountOf(d.kidsText) === 'invalid') out.push({ field: 'kids', message: 'Kids is a whole number.' });
  if (guestCountOf(d.adultsText) === 'invalid') out.push({ field: 'adults', message: 'Adults is a whole number.' });
  if (!d.phone.trim()) out.push({ field: 'phone', message: "Type the host's phone number. One number is required." });
  else if (!normalizePhone(d.phone)) out.push({ field: 'phone', message: PARTY_BOOKING_REFUSALS.phone.message });
  return out;
}

/** The api's body for Save. Call only once `bookingDraftProblems` is empty. */
export function bookingBodyOf(d: BookingDraft, branchId: string, approvalRequestId?: string, custom?: CustomPartyBuild | null): PartyBookingBody {
  const kids = guestCountOf(d.kidsText);
  const adults = guestCountOf(d.adultsText);
  const text = (v: string) => (v.trim() ? v.trim() : undefined);
  const body: PartyBookingBody = {
    id: d.id,
    branchId,
    eventDate: d.date,
    startTime: d.startTime,
    packageTemplateId: d.packageTemplateId ?? '',
    contactPhone: d.phone.trim(),
    // SCRUM-1218 — never asked now: whatever an older customer screen sent, the booking is stored as the host paying.
    guestOrdersPaidBy: BOOKING_GUEST_ORDERS_PAID_BY,
  };
  const hostName = text(d.hostName);
  const childName = text(d.childName);
  const note = text(d.note);
  if (hostName) body.hostName = hostName;
  if (childName) body.childName = childName;
  if (typeof kids === 'number') body.kids = kids;
  if (typeof adults === 'number') body.adults = adults;
  if (note) body.note = note;
  if (approvalRequestId) body.approvalRequestId = approvalRequestId;
  // SCRUM-1200 — a Custom Party's lines; its counts are the admission lines' quantities.
  // SCRUM-1218 — a party with no admission lines keeps the booking's own Kids and Adults.
  if (custom) {
    body.custom = custom;
    if (custom.lines.some((l) => l.category === 'admission')) {
      delete body.kids;
      delete body.adults;
    }
  }
  return body;
}

export interface BookingSummary {
  lines: { label: string; amountSatang: number }[];
  totalSatang: number;
  paidSatang: number;
  balanceSatang: number;
}

/**
 * The summary before Save: the package at the date's price is the total
 * (CONTRACT §3.7); nothing is paid at booking, so the balance is the total.
 * Guests beyond the package's included ones are not priced here.
 */
export function bookingSummaryOf(
  pkg: PartyBookingPackage | null,
  paidSatang = 0,
  /** SCRUM-1200 — a Custom Party's lines as its summary names them (`customSummaryLinesOf`): they are the total. */
  customLines?: readonly { label: string; amountSatang: number }[] | null,
): BookingSummary {
  const lines = customLines ? customLines.map((l) => ({ ...l })) : pkg ? [{ label: pkg.name, amountSatang: pkg.priceSatang }] : [];
  const totalSatang = lines.reduce((sum, l) => sum + l.amountSatang, 0);
  return { lines, totalSatang, paidSatang, balanceSatang: Math.max(0, totalSatang - paidSatang) };
}

// --- Parties at the same time (the till's warning; the OTO App decides) -------

const minutesOf = (hhmm: string | null | undefined): number | null => {
  if (!hhmm || !TIME.test(hhmm.slice(0, 5))) return null;
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
};

/** A party's span in minutes, `[start, end)`: with no valid end it runs two hours (the OTO App's rule). */
export function partySpanOf(startTime: string, endTime: string | null | undefined): [number, number] | null {
  const start = minutesOf(startTime);
  if (start === null) return null;
  const end = minutesOf(endTime);
  return [start, end !== null && end > start ? end : start + 120];
}

/** The end of a new party: its start plus the package's hours (two when it names none), `HH:mm`. */
export function bookingEndTimeOf(startTime: string, hours: number | null | undefined): string | null {
  const start = minutesOf(startTime);
  if (start === null) return null;
  const end = start + Math.round((hours && hours > 0 ? hours : 2) * 60);
  const capped = Math.min(end, 24 * 60 - 1);
  return `${String(Math.floor(capped / 60)).padStart(2, '0')}:${String(capped % 60).padStart(2, '0')}`;
}

export interface DayParty {
  id: string;
  startTime: string;
  endTime: string | null;
  status: string;
}

/** The day's parties a new one at this time would overlap; a cancelled party does not count. */
export function overlappingPartiesOf<P extends DayParty>(parties: readonly P[], startTime: string, endTime: string | null): P[] {
  const mine = partySpanOf(startTime, endTime);
  if (!mine) return [];
  return parties.filter((p) => {
    if (p.status === 'cancelled') return false;
    const theirs = partySpanOf(p.startTime, p.endTime);
    return theirs !== null && mine[0] < theirs[1] && theirs[0] < mine[1];
  });
}

/** Three or more already overlap: a fourth needs a manager's approval. */
export const needsManagerApproval = (overlapping: number) => overlapping >= PARTY_SLOT_LIMIT;
