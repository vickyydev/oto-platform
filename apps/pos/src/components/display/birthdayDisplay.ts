import {
  BirthdayFormDocumentPromptSchema, DisplayPaymentSchema, readDisplayBirthdayCart,
  type BirthdayFormEntries, type DisplayBirthdayCart, type DisplayBirthdayForm, type DisplayPayment,
  type StationSessionDocument,
} from '@oto/shared';

/**
 * SCRUM-1200 — THE BIRTHDAY BOOKING ON THE CUSTOMER DISPLAY, AS PURE RULES.
 *
 * While staff book a party at the till, the till publishes the booking as a
 * `birthday` cart (`packages/shared/src/display-birthday.ts`). This file
 * decides whether the display shows it, and what the host form on its host
 * step sends back: every field the family has entered, at its latest value
 * (`display.birthday_form`). The screens are `BirthdayCustomerDisplay.tsx`.
 */

/** The family's typing settles this long before it goes to the till; a button press goes at once. */
export const BIRTHDAY_FORM_DEBOUNCE_MS = 400;

/** The fields of the host form, in the order the station's schema holds them. */
export const BIRTHDAY_FORM_FIELDS = ['hostName', 'phone', 'childName', 'guestOrdersPaidBy'] as const;
export type BirthdayFormField = (typeof BIRTHDAY_FORM_FIELDS)[number];

/** The longest each text field may be, as the station takes it. */
export const BIRTHDAY_FIELD_MAX: Record<Exclude<BirthdayFormField, 'guestOrdersPaidBy'>, number> = {
  hostName: 200, phone: 40, childName: 200,
};

export interface BirthdayDisplayView {
  cart: DisplayBirthdayCart;
  /** The deposit's payment state, only on the deposit step and only as it parses. */
  payment: DisplayPayment | null;
  /** The open host form, only on the host step. */
  form: { requestId: string; answered: BirthdayFormEntries | null } | null;
}

/**
 * The booking the document holds for this screen, or null when the document
 * is not a birthday booking (or not one in its shape): a display that is
 * handed anything else shows its own screens, exactly as before.
 */
export function readBirthdayDisplay(document: StationSessionDocument | null | undefined): BirthdayDisplayView | null {
  if (!document || document.cart?.kind !== 'birthday') return null;
  const cart = readDisplayBirthdayCart(document.cart, document.stage);
  if (!cart || document.member || document.totals) return null;
  const payment = cart.step === 'deposit' && document.payment ? DisplayPaymentSchema.safeParse(document.payment) : null;
  const prompt = cart.step === 'host' && document.prompt ? BirthdayFormDocumentPromptSchema.safeParse(document.prompt) : null;
  return {
    cart,
    payment: payment?.success ? payment.data : null,
    form: prompt?.success
      ? { requestId: prompt.data.requestId, answered: prompt.data.answer?.payload.entries ?? null }
      : null,
  };
}

/** The entries in the station's field order, so two copies compare by their text. */
export function orderedEntries(entries: BirthdayFormEntries | null | undefined): BirthdayFormEntries {
  const out: Record<string, unknown> = {};
  for (const field of BIRTHDAY_FORM_FIELDS) {
    if (entries && entries[field] !== undefined) out[field] = entries[field];
  }
  return out as BirthdayFormEntries;
}

export function entriesText(entries: BirthdayFormEntries | null | undefined): string {
  return JSON.stringify(orderedEntries(entries));
}

/**
 * Whether the family's entries should go to the till now. They go when they
 * hold something the station has not yet taken from this screen, and not
 * twice on the same copy of the document: a refusal (the till published in
 * between) is followed by a newer copy, and they go again on it.
 *
 * `delivered` is what this screen last saw the station hold as its answer, so
 * a second display's answer in between never makes two screens send by turns.
 */
export function birthdaySendDue(input: {
  entries: BirthdayFormEntries;
  delivered: string | null;
  lastTried: { text: string; sequence: number } | null;
  sequence: number;
}): boolean {
  const text = entriesText(input.entries);
  if (text === '{}' || text === input.delivered) return false;
  return !(input.lastTried && input.lastTried.text === text && input.lastTried.sequence === input.sequence);
}

/**
 * What a field of the form shows. The family's own entry while they are on
 * that field, and until the till has taken it; after that the booking's value
 * as the till publishes it, so staff typing on the till shows here too and
 * whichever entry came last is what both screens hold.
 */
export function shownFieldValue<F extends BirthdayFormField>(
  field: F,
  input: { published: DisplayBirthdayForm; entries: BirthdayFormEntries; active: BirthdayFormField | null; taken: Partial<Record<BirthdayFormField, boolean>> },
): DisplayBirthdayForm[F] {
  const own = input.entries[field];
  if (own !== undefined && (input.active === field || !input.taken[field])) return own as DisplayBirthdayForm[F];
  return input.published[field];
}

/** The fields the till has now taken: those whose published value is the family's entry. */
export function takenFields(
  published: DisplayBirthdayForm,
  entries: BirthdayFormEntries,
  taken: Partial<Record<BirthdayFormField, boolean>>,
): Partial<Record<BirthdayFormField, boolean>> {
  let changed = false;
  const next = { ...taken };
  for (const field of BIRTHDAY_FORM_FIELDS) {
    if (entries[field] !== undefined && !next[field] && published[field] === entries[field]) {
      next[field] = true;
      changed = true;
    }
  }
  return changed ? next : taken;
}

/** `14:00–17:00`, or the start alone, or null before a time is chosen. */
export function bookingTimeText(cart: Pick<DisplayBirthdayCart, 'startTime' | 'endTime'>): string | null {
  if (!cart.startTime) return null;
  return cart.endTime ? `${cart.startTime}–${cart.endTime}` : cart.startTime;
}
