import { useSyncExternalStore } from 'react';
import { newId, type DisplayPayment, type PartyBookingPackagesAnswer, type PartyDepositRule } from '@oto/shared';
import type { PartyPaymentMethod } from '@/types';
import type { PartySlip } from '@/api/parties';
import { signedInAccount } from '@/lib/displayAccount';
import { onStaffSignOut } from '@/lib/displaySession';
import { newBookingDraft, type BookingDraft } from './bookingDraft';
import type { CustomPartyDraft } from './custom/customPartyDraft';

/**
 * SCRUM-1200 — THE BIRTHDAY BOOKING BEING MADE AT THIS TILL, kept outside the
 * screens that draw it. The till unmounts everything it shows while it is
 * locked (`Till.tsx`), so the booking lives here: a lock and an unlock, or a
 * look at another tab, come back to the same step with everything entered.
 * It ends only by Done, by "Discard this booking?" answered yes, by signing
 * out, or when another account signs in at this till (`forAccount`). Nothing is written to
 * the browser's storage: a reload starts afresh, as a ticket sale's form does.
 */

/** SCRUM-1200 — `build` ("Build the party") is a Custom Party's step only, between Package and Host and guests. */
export type BirthdaySaleStep = 'when' | 'package' | 'build' | 'host' | 'summary' | 'booked';

/** The approval a fourth party at the same time needs, in the words `ApprovalRequestDialog` takes. */
export interface PartySlotApprovalAsk {
  subjectLabel: string;
  explanation: string;
  payload: {
    eventDate: string;
    startTime: string;
    endTime: string | null;
    packageTemplateId: string | null;
    overlapCount: number;
  };
}

/** The deposit taken inside the Booked step, as the deposit window takes it. */
export interface BirthdayDepositState {
  stage: 'form' | 'collect' | 'done';
  amountText: string;
  method: PartyPaymentMethod | '';
  reference: string;
  /** SCRUM-1238 — on a card, the reference number from the card machine's payment receipt (required). */
  cardReference: string;
  /**
   * What "Take deposit" froze: nothing is recorded before "Deposit received".
   * SCRUM-1224 — a card is confirmed by staff with that press (`slip`), with
   * its receipt's reference (SCRUM-1238).
   */
  frozen: { amount: number; method: PartyPaymentMethod; deposit: number; reference: string; slip?: PartySlip } | null;
  /**
   * The ids "Deposit received" is sent under, kept with the booking: the same
   * press again after a lock (nothing answered) is the same request, so a
   * deposit is never taken twice.
   */
  ids: { press: string; id: string; actionId: string } | null;
  /**
   * A QR deposit: the ids its QR was opened under, kept with the booking so a
   * lock in the middle of it brings the same QR back and records its money
   * once (`usePartyDepositQr`), and the QR as the customer display shows it
   * while it waits for the gateway. Nothing is recorded on a press.
   */
  qrIds: { id: string; actionId: string } | null;
  qrPayment: DisplayPayment | null;
  /** Every deposit recorded on this booking, in baht. */
  recordedBaht: number;
  /** The last deposit recorded, in baht. */
  lastBaht: number;
}

/** The host's form fields the customer display may fill. */
export type BirthdayFormField = 'hostName' | 'phone' | 'childName' | 'guestOrdersPaidBy';

export interface BirthdaySaleState {
  /** Who started it: another account signing in here never sees it. */
  accountId: string | null;
  draft: BookingDraft;
  step: BirthdaySaleStep;
  /** The first day of the calendar's 30 days. */
  windowStart: string;
  /** The packages priced for `packagesFor`. */
  packages: PartyBookingPackagesAnswer | null;
  packagesFor: string | null;
  saved: { eventId: string; bookingNumber: string | null } | null;
  approvalAsk: PartySlotApprovalAsk | null;
  approvedRequestId: string | null;
  approvalRefusal: { note: string | null } | null;
  /** True while staff take the deposit inside the Booked step. */
  depositOpen: boolean;
  deposit: BirthdayDepositState;
  /** Per field, the value last taken from the customer display (`applyDisplayEntries`). */
  fromDisplay: Partial<Record<BirthdayFormField, string>>;
  /**
   * A QR deposit left waiting ("Leave the QR for now"): the till sells
   * tickets meanwhile, the QR's ids stay here, and Birthday Sale brings the
   * booking back to the same QR, so its money is recorded once.
   */
  setAside?: boolean;
  /** SCRUM-1200 — a Custom Party's guest rate and lines, once Build is opened; null for a fixed package. */
  custom?: CustomPartyDraft | null;
}

export const newDepositState = (): BirthdayDepositState => ({
  stage: 'form',
  amountText: '',
  method: '',
  reference: '',
  cardReference: '',
  frozen: null,
  ids: null,
  qrIds: null,
  qrPayment: null,
  recordedBaht: 0,
  lastBaht: 0,
});

export function newBirthdaySale(accountId: string | null, date: string): BirthdaySaleState {
  return {
    accountId,
    draft: newBookingDraft(newId(), date),
    step: 'when',
    windowStart: date,
    packages: null,
    packagesFor: null,
    saved: null,
    approvalAsk: null,
    approvedRequestId: null,
    approvalRefusal: null,
    depositOpen: false,
    deposit: newDepositState(),
    fromDisplay: {},
    custom: null,
  };
}

/** Whether anything was entered: leaving then asks "Discard this booking?". */
export function birthdaySaleHasEntries(s: BirthdaySaleState): boolean {
  const d = s.draft;
  return (
    s.saved === null &&
    (d.startTime !== '' ||
      d.packageTemplateId !== null ||
      d.hostName.trim() !== '' ||
      d.childName.trim() !== '' ||
      d.kidsText.trim() !== '' ||
      d.adultsText.trim() !== '' ||
      d.note.trim() !== '' ||
      d.phone.trim() !== '' ||
      d.guestOrdersPaidBy !== null ||
      (s.custom?.lines.length ?? 0) > 0)
  );
}

/**
 * LAST ENTRY WINS (INFLOW_CONTRACT §2.4): for each field the customer's
 * display sent, at a value that differs from the one this till last took from
 * it, the draft takes the customer's value and the till remembers it. A value
 * the display keeps sending unchanged never overwrites what staff typed since.
 */
export function applyDisplayEntries(
  s: BirthdaySaleState,
  entries: Partial<{ hostName: string; phone: string; childName: string; guestOrdersPaidBy: PartyDepositRule }>,
): BirthdaySaleState {
  let draft = s.draft;
  let fromDisplay = s.fromDisplay;
  for (const field of ['hostName', 'phone', 'childName', 'guestOrdersPaidBy'] as const) {
    const value = entries[field];
    if (value === undefined || fromDisplay[field] === value) continue;
    fromDisplay = { ...fromDisplay, [field]: value };
    draft = { ...draft, [field]: value };
  }
  return draft === s.draft && fromDisplay === s.fromDisplay ? s : { ...s, draft, fromDisplay };
}

// --- The store -----------------------------------------------------------------

let current: BirthdaySaleState | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export const birthdaySale = {
  get: (): BirthdaySaleState | null => current,
  /** Opens the booking: the one being made, or a new one on `date`. A booking with nothing entered starts again on `date`. */
  open(date: string, accountId: string | null = signedInAccount.get()) {
    if (current && current.accountId === accountId && (birthdaySaleHasEntries(current) || current.saved)) {
      if (current.setAside) current = { ...current, setAside: false };
      emit();
      return;
    }
    current = newBirthdaySale(accountId, date);
    emit();
  },
  update(change: (s: BirthdaySaleState) => BirthdaySaleState) {
    if (!current) return;
    const next = change(current);
    if (next === current) return;
    current = next;
    emit();
  },
  /** SCRUM-1200 — the booking waits, kept whole, while the till sells tickets. */
  setAside() {
    if (!current || current.setAside) return;
    current = { ...current, setAside: true };
    emit();
  },
  close() {
    if (!current) return;
    current = null;
    emit();
  },
  /** A booking another account started is dropped, never shown. */
  forAccount(accountId: string | null) {
    if (current && current.accountId !== accountId) {
      current = null;
      emit();
    }
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

// Signing out ends the booking being made: the next person at this till starts afresh.
onStaffSignOut(() => birthdaySale.close());

/** The booking being made at this till, or null. */
export function useBirthdaySale(): BirthdaySaleState | null {
  return useSyncExternalStore(birthdaySale.subscribe, birthdaySale.get, birthdaySale.get);
}
