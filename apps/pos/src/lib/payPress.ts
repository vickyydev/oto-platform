/**
 * SCRUM-1241 — BACK FROM PAYMENT, AND PAY ON EVERY STEP THAT SHOWS IT.
 *
 * The owner, 11 December: Back from the payment screen of a member's ticket
 * sale showed the customer-details step ("Waiting for the customer…") although
 * the family had given their number at the start and the order was built, and
 * Pay did nothing there until Back was pressed once more.
 *
 * Two rules for the ticket till, kept here so they are read one way:
 *
 * - Back from payment returns to the order the sale was built on: the ticket
 *   step, or the Campaigns list for a group sale (SCRUM-1203). The details
 *   step is never the step behind payment; Pay asks for it again only for what
 *   is still missing (`routeToPayment`, SCRUM-762).
 * - Pay, on every step that shows it, either moves the sale on or is held with
 *   a line that says what is missing and what to do: never a press that does
 *   nothing, never a silent grey.
 */

/** What the customer-details step is still waiting for (`missingContactDetail`). */
export type ContactMissing = 'phone' | 'name' | null;

export type PayPress =
  /** The order goes on: the drop-off form when it needs one, else payment. */
  | { kind: 'go' }
  /** Pay is not lit; the order column shows `reason` beside it. */
  | { kind: 'held'; reason: string }
  /** The payment screen is already open: its own buttons take the money. */
  | { kind: 'on_payment' };

export const PAY_WAITS_FOR_NUMBER =
  "Waiting for the customer's phone number: they enter it on their screen and press Done. Press Back to change the order.";
export const PAY_WAITS_FOR_NAME =
  "The verified rate needs the customer's name: they enter it on their screen and press Done. Press Back to change the order.";
export const PAY_WAITS_FOR_DROP_OFF_SETUP =
  'Every drop-off child needs a play length, and each nanny child a nanny on shift: press Configure on the line.';

/**
 * What Pay does on the ticket till's step `step` (the order column, with its
 * Pay, shows on steps 1 to 5).
 */
export function payPressAt(input: {
  step: number;
  /** On the details step (4): what it still waits for; null elsewhere. */
  contactMissing: ContactMissing;
  /** A drop-off child with no play length, or a nanny child with no nanny on shift. */
  dropOffSetupMissing: boolean;
}): PayPress {
  if (input.step >= 5) return { kind: 'on_payment' };
  if (input.dropOffSetupMissing) return { kind: 'held', reason: PAY_WAITS_FOR_DROP_OFF_SETUP };
  if (input.step === 4 && input.contactMissing === 'phone') return { kind: 'held', reason: PAY_WAITS_FOR_NUMBER };
  if (input.step === 4 && input.contactMissing === 'name') return { kind: 'held', reason: PAY_WAITS_FOR_NAME };
  return { kind: 'go' };
}

/**
 * Where Back from the payment screen goes: the Campaigns list for a group
 * sale (its group was picked there, not built on the ticket step), otherwise
 * the order on the ticket step.
 */
export function stepBehindPayment(
  campaign: { mode: 'standard' | 'group'; golden: boolean } | null,
): 'campaigns' | 'order' {
  return campaign && campaign.mode === 'group' && !campaign.golden ? 'campaigns' : 'order';
}
