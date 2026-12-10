import { z } from 'zod';
import { isIsoDate } from './dates';
import { CARD_REFERENCE_MAX_LENGTH } from './payments';
import { PartyCancellationViewSchema } from './party-cancel';
import { PARTY_PLAN_STATUSES, PartyKitchenPlanSchema, PartyPlanSchema } from './party-settlement';
import {
  EventDetailAnswerSchema,
  EventViewSchema,
  OTO_EVENT_STATUSES,
  PARTY_CHARGE_KINDS,
  PartyChargeItemSchema,
  PartyChargeViewSchema,
  PartyPaymentViewSchema,
} from './events';

/**
 * S2-20 E4 (SCRUM-217) — THE PARTY TAB: what the till sends and is answered
 * when it edits a party, charges its tab and takes its balance (plan
 * docs/progress/plans/events-kiosk/PLAN.md §3, §8, the E4 row of §9, and Q3's
 * default).
 *
 * The prototype's rules, ported (`mockApi.ts` 3874-3966, `lib/party.ts`):
 *
 *   - `updateParty` — the till may edit a party's own fields; identity, the
 *     branch and the two POS ledgers (charges, payments) are protected: never
 *     part of a patch, and ignored when one carries them (H12). The edit is
 *     stamped with who and when;
 *   - `addPartyExtraCharge` — a LEDGER entry, kind `ticket` or `fnb`, its items
 *     and a total that is never negative. Not a sale: no kitchen ticket, no
 *     stock, no bands for extra tickets (Q3);
 *   - `addPartyPayment` — whole baht, capped at the outstanding balance,
 *     refused at ฿0, any enabled tender. Recorded through the tender machine as
 *     real money, never as a sale of goods (Q3), and counted by End of Day on
 *     the `party_prepay` line, on the day it is taken, for that day's party.
 */

/** A real day of the calendar, as the OTO App's directory checks it (`isRealDate`). */
const isCalendarDate = (value: string): boolean => {
  if (!isIsoDate(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isCalendarDate, 'Not a calendar date');

/** "HH:mm", as the party's times are typed (`<input type="time">`). */
const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm');

/** Money the OTO App keeps in whole baht: satang, a multiple of 100. */
const WholeBahtSatang = z
  .number()
  .int()
  .min(0)
  .max(10_000_000_000)
  .refine((v) => v % 100 === 0, 'Whole baht only — the OTO App keeps this amount in baht');

const OptionalText = (max: number) => z.string().trim().max(max).nullable();

/**
 * The party fields a till may change, as far as the OTO App holds them — the
 * fields of `PartyEditPatch` that the app's own record carries. The rest of
 * the prototype's edit form (the kitchen and bar plan, the run of show, the
 * hosts, the package name and line items, the notes) has no home in the
 * OTO App's event yet and is not written from the till (QUESTIONS, E4).
 */
export const PartyEditFieldsSchema = z
  .object({
    title: z.string().trim().min(1).max(300),
    status: z.enum(OTO_EVENT_STATUSES),
    date: IsoDate,
    startTime: ClockTime,
    endTime: ClockTime.nullable(),
    location: OptionalText(300),
    expectedKids: z.number().int().min(0).max(10_000),
    expectedAdults: z.number().int().min(0).max(10_000),
    childName: OptionalText(200),
    kidAge: z.number().int().min(0).max(30).nullable(),
    parentName: OptionalText(200),
    /** The parent's WhatsApp, normalised to E.164 by the platform. */
    whatsapp: OptionalText(50),
    decoration: OptionalText(2000),
    // SCRUM-1100 (H3, decision D36 A): no `activities`. The BEO's Activities box
    // is gone (the programme is planned in the BEO, one list); a PATCH that still
    // names it (a till from before) has it named back in `edit.ignored`, unsaved.
    /** The party's base price — the OTO App's bill total. */
    basePriceSatang: WholeBahtSatang,
    depositSatang: WholeBahtSatang,
    depositDate: IsoDate.nullable(),
  })
  .partial();
export type PartyEditFields = z.infer<typeof PartyEditFieldsSchema>;

/** Every field a PATCH may change, in the order the edit form shows them. */
export const PARTY_EDITABLE_FIELDS = Object.keys(PartyEditFieldsSchema.shape) as Array<keyof PartyEditFields>;

/**
 * SCRUM-1100 (H2, decision D34 A) — EDIT PARTY CLOSES THE BACK DOOR. The
 * party's base price, its deposit and the deposit's date are a manager's to
 * change from the till: `PATCH /parties/:id` naming any of them needs
 * `pos:party:deposit_update` at the branch (a branch manager's and the
 * administrators'), else the whole edit is refused in words, nothing is saved
 * and the refusal is audited. Reception still take a deposit at the counter
 * (`POST /parties/:id/deposits`, money in the drawer) and still edit every
 * other field. The Edit form shows the three read-only to everyone else.
 */
export const PARTY_DEPOSIT_EDIT_PERMISSION = 'pos:party:deposit_update' as const;

/** The fields of a PATCH that need `pos:party:deposit_update`. */
export const PARTY_MONEY_EDIT_FIELDS = ['basePriceSatang', 'depositSatang', 'depositDate'] as const satisfies ReadonlyArray<keyof PartyEditFields>;
export type PartyMoneyEditField = (typeof PARTY_MONEY_EDIT_FIELDS)[number];

/** Whether an edit's fields name the base price, the deposit or its date. */
export const namesPartyMoney = (fields: Partial<Record<string, unknown>>): boolean =>
  PARTY_MONEY_EDIT_FIELDS.some((key) => fields[key] !== undefined);

/** What the Edit form says to a role that may not change them. */
export const PARTY_MONEY_READ_ONLY = 'A manager changes the base price and the deposit. Take a deposit on the party page.';

/**
 * SCRUM-1100 review — `PATCH /parties/:id` setting the deposit below what the
 * family paid by payment link and at the POS together: the BEO's own Save
 * keeps the same floor (SCRUM-840). The message is built with the figure.
 */
export const PARTY_DEPOSIT_BELOW_PAID = { code: 'PARTY_DEPOSIT_BELOW_PAID' } as const;

/** The words of that refusal: what was paid, and where. */
export function partyDepositBelowPaidWords(paid: { atPosSatang: number; byLinkSatang: number }): string {
  const total = paid.atPosSatang + paid.byLinkSatang;
  const where =
    paid.atPosSatang > 0 && paid.byLinkSatang > 0
      ? 'by payment link and at the POS'
      : paid.atPosSatang > 0
        ? 'at the POS'
        : 'by payment link';
  return `฿${(total / 100).toLocaleString('en-US')} was paid ${where}, so the deposit cannot be lower than that. Nothing was changed.`;
}

/** `PATCH /parties/:id` naming one of the three without the permission. */
export const PARTY_DEPOSIT_EDIT_REFUSED = {
  code: 'PARTY_DEPOSIT_EDIT_FORBIDDEN',
  message:
    "Only a manager changes a party's base price, deposit or deposit date. Nothing was changed. A deposit the family pays is taken with Take a deposit.",
} as const;

/**
 * SCRUM-825 — an edit that reports a FACT rather than a till's change: a
 * deposit the family paid through the gateway. The OTO App records a fact
 * whatever it changed since (a BEO save after the payment cannot refuse it as
 * superseded, the way SCRUM-803's settlement sale is taken), so the marker is
 * only ever set by the platform's own writers, never from a PATCH.
 */
export const PARTY_EDIT_FACTS = ['gateway_deposit', 'pos_deposit'] as const;
export type PartyEditFact = (typeof PARTY_EDIT_FACTS)[number];

/**
 * SCRUM-1100 (H1) — whether a stored edit reports a deposit the platform took
 * or confirmed (a link paid through the gateway, a deposit taken at the POS):
 * a fact naming the deposit's new figure. Until the OTO App has it, the figure
 * is laid over the app's deposit as never less than it said, whatever the app
 * changed since, so money taken is never dropped from the deposit while its
 * write-back waits.
 */
export function isPartyDepositFact(fields: unknown): fields is PartyStoredEditFields & { depositSatang: number } {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return false;
  const f = fields as { fact?: unknown; depositSatang?: unknown };
  return (
    typeof f.fact === 'string' &&
    (PARTY_EDIT_FACTS as readonly string[]).includes(f.fact) &&
    typeof f.depositSatang === 'number' &&
    Number.isSafeInteger(f.depositSatang)
  );
}

/**
 * SCRUM-804 — what a stored edit may carry beyond a till's own fields: the
 * settlement sale's id, which the PLATFORM writes back when a party's
 * settlement closes (`beo_event_billing.pos_order_ref` in the OTO App), and
 * (SCRUM-825) the fact marker above. Never a till's to send: a PATCH naming
 * either has it ignored, as any protected field.
 */
export type PartyStoredEditFields = PartyEditFields & {
  posSaleId?: string;
  fact?: PartyEditFact;
  /**
   * SCRUM-1100 (H2) — set by `updateParty` on an edit that names the base
   * price, the deposit or its date, made by an account holding
   * `pos:party:deposit_update` at the branch. Kept with the edit so a retry from
   * the Failures page, pressed by anyone, writes it back as the manager made it:
   * the OTO App refuses a till's edit of those three without it.
   */
  depositUpdate?: true;
  /**
   * SCRUM-1100 (H3) — an edit stored before the Activities box left the till
   * (D36 A) may name it: it is written back as it was made. No new edit does.
   */
  activities?: string | null;
};

/** The keys of a PATCH body that address the request rather than the party. */
export const PARTY_PATCH_ENVELOPE = ['branchId', 'editId', 'stationId', 'actionId'] as const;

/**
 * `PATCH /parties/:id` — `updateParty`'s patch. Anything that is not an
 * editable field or the envelope — `id`, `branchId` of the party, the charges,
 * the payments, the stamp, or a field the OTO App has no home for — is not
 * saved, and the answer names it (`edit.ignored`).
 */
export const PartyPatchBodySchema = PartyEditFieldsSchema.extend({
  /** The branch the till is at: the permission's target, never a field of the party. */
  branchId: z.string().uuid(),
  /** The edit's id, minted by the till: the same id again is the same edit. */
  editId: z.string().uuid(),
  stationId: z.string().uuid().optional(),
  actionId: z.string().min(1).max(200).optional(),
}).passthrough();
export type PartyPatchBody = z.infer<typeof PartyPatchBodySchema>;

/** `POST /parties/:id/charges` — `addPartyExtraCharge`. */
export const PartyChargeBodySchema = z.object({
  branchId: z.string().uuid(),
  /** The charge's id, minted by the till: the same id again is the same charge. */
  chargeId: z.string().uuid(),
  kind: z.enum(PARTY_CHARGE_KINDS),
  items: z.array(PartyChargeItemSchema).min(1).max(200),
  /** What is owed for it, after any discount — clamped at ฿0, never negative. */
  totalSatang: z.number().int().max(10_000_000_000),
  stationId: z.string().uuid().optional(),
  actionId: z.string().min(1).max(200).optional(),
  /** SCRUM-1200 — the party wristband a guest ordered with at the food counter (one of this party's bands). */
  bandId: z.string().uuid().optional(),
  /**
   * SCRUM-1200 — the food station's note for the whole order, printed on the
   * kitchen and bar tickets of a guest's order as a food sale's note is. Not
   * kept on the charge.
   */
  orderNote: z.string().trim().max(500).optional(),
});
export type PartyChargeBody = z.infer<typeof PartyChargeBodySchema>;

/** The tender a party payment is taken with — the till's "Payment received". */
export const PartyPaymentTenderSchema = z.object({
  /** The payment method's token, as configured for the branch. */
  method: z.string().min(1).max(40),
  kind: z.string().max(20).optional(),
  /** Cash only: what was handed over. */
  tenderedSatang: z.number().int().min(0).optional(),
  reference: z.string().max(120).optional(),
  /**
   * A card taken on a terminal the platform cannot reach: the approval code and
   * TID off its slip, kept when sent. Without them, or `staffConfirmed`, a card
   * goes by `/payments/tender`, because this route's call counts as
   * confirmation that the money was taken. SCRUM-1238 — the reference number
   * from the card machine's payment receipt, required (at least 2 characters)
   * on a card confirmed by hand, is sent and kept here.
   */
  approvalCode: z.string().trim().max(CARD_REFERENCE_MAX_LENGTH).optional(),
  tid: z.string().trim().max(32).optional(),
  last4: z.string().regex(/^\d{4}$/).optional(),
  /**
   * SCRUM-1224 — a card the staff member confirmed with one press once the
   * counter's card machine showed it approved: nothing is typed off the slip.
   * Recorded as a slip keyed in is (provider "manual"), with the confirming
   * account and time on the attempt and in the audit.
   */
  staffConfirmed: z.literal(true).optional(),
});

/**
 * SCRUM-1224 — a card a party route may record as taken: confirmed by the
 * staff member at the counter (`staffConfirmed`) or, as before, with an
 * approval code keyed in off its slip. SCRUM-1238 — such a card is recorded
 * only with the reference from the card machine's payment receipt
 * (`cardReferenceOf(tender.approvalCode)`); without it the route refuses
 * CARD_REFERENCE_REQUIRED.
 */
export const isHandConfirmedCard = (tender: { approvalCode?: string | undefined; staffConfirmed?: true | undefined }): boolean =>
  Boolean(tender.approvalCode) || tender.staffConfirmed === true;

/** `POST /parties/:id/payments` — `addPartyPayment`. */
export const PartyPaymentBodySchema = z.object({
  additionalBillId: z.string().uuid().optional(),
  branchId: z.string().uuid(),
  /** The payment's id, minted by the till: the same id again is the same payment. */
  paymentId: z.string().uuid(),
  /** Money is taken at a counter. */
  stationId: z.string().uuid(),
  /** Floored to whole baht and capped at the outstanding balance, as the prototype does. */
  amountSatang: z.number().int().min(1).max(10_000_000_000),
  tender: PartyPaymentTenderSchema,
  /**
   * The outstanding balance the till showed. Compared, never charged: a
   * balance that moved under the till (another till took a payment, a charge
   * was added) is refused with nothing taken.
   */
  expectedOutstandingSatang: z.number().int().min(0).optional(),
  actionId: z.string().min(1).max(200).optional(),
});
export type PartyPaymentBody = z.infer<typeof PartyPaymentBodySchema>;

/**
 * `POST /parties/:id/payments/tender` — money against the balance through a
 * tender that answers later (SCRUM-732): the station's terminal or the QR
 * gateway, as a sale's tender is routed. It counts on the bill only once the
 * attempt has really been paid; the till then reads the party with the same
 * payment id on `/payments`, which answers what it took.
 */
export const PartyTenderBodySchema = z.object({
  additionalBillId: z.string().uuid().optional(),
  branchId: z.string().uuid(),
  /** The payment's id, minted by the till: the same id again is the same tender. */
  paymentId: z.string().uuid(),
  stationId: z.string().uuid(),
  /** Floored to whole baht and capped at the outstanding balance, as the prototype does. */
  amountSatang: z.number().int().min(1).max(10_000_000_000),
  tender: z.object({
    method: z.string().min(1).max(40),
    kind: z.string().max(20).optional(),
  }),
  /** The balance the till showed. Compared, never charged. */
  expectedOutstandingSatang: z.number().int().min(0).optional(),
  qrDirection: z.enum(['show', 'scan']).optional(),
  requestQrPayload: z.boolean().optional(),
  actionId: z.string().min(1).max(200).optional(),
});
export type PartyTenderBody = z.infer<typeof PartyTenderBodySchema>;

/** Refused on `POST /parties/:id/payments`: QR, and a card with no slip, go by `/payments/tender`. */
export const PARTY_TENDER_ROUTED = {
  code: 'PARTY_TENDER_ROUTED',
  message: 'A card or QR payment is taken on the terminal or through the gateway, so nothing was recorded here',
} as const;

/** `POST /parties/:id/payments` naming a tender that has not been paid. */
export const PARTY_PAYMENT_NOT_TAKEN = {
  code: 'PARTY_PAYMENT_NOT_TAKEN',
  message: 'That payment has not been taken, so nothing was recorded',
} as const;

/**
 * SCRUM-1100 (H1, decision D32 A) — `POST /parties/:id/deposits`: a deposit
 * taken at the POS before the party is settled, in cash or by bank transfer
 * (a configured "Other" tender), at a counter. Recorded as a real tender (cash
 * opens the drawer), counted by End of Day on the party prepayments line on
 * the day it is taken, and added to the party's ONE deposit in the OTO App
 * (written back as a `pos_deposit` fact), so the settlement records it as
 * "Deposit (paid in advance)" and never as money on the tab.
 *
 * The amount is checked by the platform and refused in words, never trimmed:
 * whole baht, at least ฿1, at most what is still to pay.
 */
export const PartyDepositBodySchema = z.object({
  branchId: z.string().uuid(),
  /** The deposit's id, minted by the till: the same id again is the same deposit. */
  paymentId: z.string().uuid(),
  /** A deposit is taken at a counter. */
  stationId: z.string().uuid(),
  /** Satang; refused in words unless whole baht and at least ฿1 (the platform says why). */
  amountSatang: z.number().int().min(-10_000_000_000).max(10_000_000_000),
  tender: z.object({
    /**
     * The payment method's token: cash, a configured "Other" tender such as a
     * bank transfer, or (SCRUM-1200) a card with its slip's approval code.
     */
    method: z.string().min(1).max(40),
    kind: z.string().max(20).optional(),
    /** Cash only: what was handed over. */
    tenderedSatang: z.number().int().min(0).optional(),
    /** A bank transfer's reference, as staff read it. */
    reference: z.string().trim().max(120).optional(),
    /**
     * SCRUM-1200 — a card taken on the counter's terminal: the approval code and
     * TID off its slip, as a party payment by card keys them in
     * (`PartyPaymentTenderSchema`). The call counts as confirmation that the
     * money was taken, so a card with neither its approval code nor
     * `staffConfirmed` is refused. SCRUM-1238 — the reference from the card
     * machine's payment receipt, required on a card confirmed by hand.
     */
    approvalCode: z.string().trim().max(CARD_REFERENCE_MAX_LENGTH).optional(),
    tid: z.string().trim().max(32).optional(),
    last4: z.string().regex(/^\d{4}$/).optional(),
    /** SCRUM-1224 — confirmed approved on the card machine by the staff member, nothing typed (`PartyPaymentTenderSchema`). */
    staffConfirmed: z.literal(true).optional(),
  }),
  /**
   * The deposit the till showed when staff typed the amount. Compared, never
   * charged: a deposit that moved under the till (a link paid, another counter)
   * is refused with nothing taken.
   */
  expectedDepositSatang: z.number().int().min(0).optional(),
  actionId: z.string().min(1).max(200).optional(),
});
export type PartyDepositBody = z.infer<typeof PartyDepositBodySchema>;

/**
 * SCRUM-1200 — `POST /parties/:id/deposits/tender`: a party's deposit by QR,
 * shown through the payment gateway as a sale's QR is, with no sale behind it.
 * Nothing is recorded until the gateway confirms the money; then the deposit
 * is recorded exactly as a cash deposit is (`pos_deposit` fact, audit, End of
 * Day's party prepayments line), and `POST /parties/:id/deposits` under the
 * same payment id answers what it took.
 */
export const PartyDepositTenderBodySchema = z.object({
  branchId: z.string().uuid(),
  /** The deposit's id, minted by the till: the same id again is the same QR. */
  paymentId: z.string().uuid(),
  stationId: z.string().uuid(),
  /** Satang; refused in words unless whole baht and at least ฿1, never more than what is still to pay. */
  amountSatang: z.number().int().min(-10_000_000_000).max(10_000_000_000),
  tender: z.object({
    /** The QR payment method's token. */
    method: z.string().min(1).max(40),
    kind: z.string().max(20).optional(),
  }),
  /** The deposit the till showed. Compared, never charged. */
  expectedDepositSatang: z.number().int().min(0).optional(),
  actionId: z.string().min(1).max(200).optional(),
});
export type PartyDepositTenderBody = z.infer<typeof PartyDepositTenderBodySchema>;

/** The refusals of `POST /parties/:id/deposits`, each in the words the till shows. */
export const PARTY_DEPOSIT_TAKE_REFUSALS = {
  AMOUNT: { code: 'PARTY_DEPOSIT_AMOUNT', message: 'A deposit is whole baht, at least ฿1. Nothing was taken.' },
  TOO_MUCH: { code: 'PARTY_DEPOSIT_TOO_MUCH', message: 'That deposit is more than what is still to pay on this party. Nothing was taken.' },
  NOTHING_OWED: { code: 'PARTY_DEPOSIT_NOTHING_OWED', message: 'Nothing is left to pay on this party, so no deposit can be taken. Nothing was taken.' },
  SETTLED: {
    code: 'PARTY_DEPOSIT_SETTLED',
    message: 'This party is already settled at the POS, so its money is taken on its bill (Take balance), not as a deposit. Nothing was taken.',
  },
  CANCELLED: { code: 'PARTY_DEPOSIT_CANCELLED', message: 'This party is cancelled, so no deposit is taken for it. Nothing was taken.' },
  TENDER: {
    code: 'PARTY_DEPOSIT_TENDER',
    message:
      'A deposit at the POS is taken by QR (the deposit window shows the code), in cash, by bank transfer, or by card confirmed at the counter. Nothing was taken.',
  },
  /** SCRUM-1200 — a QR deposit is shown through the payment gateway only. */
  QR_ROUTE: {
    code: 'PARTY_DEPOSIT_QR_ROUTE',
    message: 'This counter does not take QR through the payment gateway, so a QR deposit cannot be taken here. Nothing was taken.',
  },
  CHANGED: { code: 'PARTY_DEPOSIT_CHANGED', message: 'The deposit changed since it was shown. Nothing was taken: check it and take the deposit again.' },
  ID_IN_USE: { code: 'PAYMENT_ID_IN_USE', message: 'That deposit id already belongs to another payment' },
} as const;

export const PartyEditSyncStates = ['synced', 'pending', 'failed'] as const;

/** What a party write is answered with: the party as it now stands, and what this request made. */
export const PartyWriteAnswerSchema = z.object({
  /** The same id was sent before: this is what that request made. */
  replayed: z.boolean(),
  /** The party, its bill and ledgers after the write. */
  party: EventViewSchema,
  charge: PartyChargeViewSchema.optional(),
  payment: PartyPaymentViewSchema.optional(),
  /** SCRUM-1100 (H1) — the deposit this request took at the POS, and its write-back. */
  deposit: PartyPaymentViewSchema.optional(),
  /**
   * SCRUM-1002 — a payment that paid an additional bill off: what its receipt's
   * printing noted ("Receipt not printed — …"), or why no receipt was issued.
   * The receipt itself is on the bill (`party.additionalBills[].receipt`).
   * SCRUM-1200 — a deposit taken at a till: why no deposit slip was printed
   * (the till has no receipt printer); absent when the slip is on its way.
   * SCRUM-1200 — a guest's order charged with a party band: why a kitchen or
   * bar ticket of it was not printed; absent when they are on their way.
   */
  receiptNotes: z.array(z.string()).optional(),
  edit: z
    .object({
      id: z.string(),
      /** Whether the OTO App has taken the edit. */
      syncState: z.enum(PartyEditSyncStates),
      syncError: z.string().nullable(),
      /** The body's keys that were not saved: protected, or with no home in the OTO App. */
      ignored: z.array(z.string()),
    })
    .optional(),
});
export type PartyWriteAnswer = z.infer<typeof PartyWriteAnswerSchema>;

/**
 * SCRUM-1200 — `POST /parties/:id/cancel`: the party as it now stands
 * (Cancelled), the cancellation (what went back, what was kept, who decided),
 * and why no refund receipt printed when none did.
 */
export const PartyCancelAnswerSchema = z.object({
  replayed: z.boolean(),
  party: EventViewSchema,
  cancellation: PartyCancellationViewSchema,
  receiptNotes: z.array(z.string()).optional(),
});
export type PartyCancelAnswer = z.infer<typeof PartyCancelAnswerSchema>;

/** SCRUM-1200 — `POST /parties/:id/deposits/:paymentId/slip`: "Print again" for a deposit's slip, at this till. */
export const PartyDepositSlipReprintBodySchema = z.object({
  branchId: z.string().uuid(),
  /** The till pressing it: the copy prints on its receipt printer. */
  stationId: z.string().uuid(),
  actionId: z.string().min(1).max(200).optional(),
});
export type PartyDepositSlipReprintBody = z.infer<typeof PartyDepositSlipReprintBodySchema>;

export const PartyDepositSlipReprintAnswerSchema = z.object({
  /** The same press again: the job it made, and nothing printed twice. */
  replayed: z.boolean(),
  /** Queued to the till's receipt printer. */
  printed: z.boolean(),
  printJobId: z.string().nullable(),
  /** Why nothing printed, in the till's words; null when the slip is on its way. */
  note: z.string().nullable(),
});
export type PartyDepositSlipReprintAnswer = z.infer<typeof PartyDepositSlipReprintAnswerSchema>;

/** `GET /parties/:id` — the branch is the permission's target, as on every events read. */
export const PartyQuerySchema = z.object({
  branchId: z.string().uuid(),
  date: IsoDate.optional(),
  /** SCRUM-1200 — the till asking, so the answer's `settleQuote` is priced at it as its preview would be. */
  stationId: z.string().uuid().optional(),
});

/**
 * SCRUM-1100 (H3) — one programme row: an activity of the BEO's programme, not
 * hidden from its timeline. The rows the BEO makes from its own fields (setup,
 * arrival, food, drinks, cake, the end) are not among them: their times are
 * the plan's own.
 */
export const PartyProgrammeRowSchema = z.object({
  /** The activity's id in the HR app. */
  id: z.string().min(1).max(100),
  /** "HH:mm" on the park's clock; null when the activity has no time the BEO reads. */
  time: ClockTime.nullable(),
  /** The activity's own name, else "Entertainment" (the BEO's word). */
  name: z.string().min(1).max(300),
  /** Run by an outside company (D28), never by the park; never charged. */
  outsideCompany: z.boolean(),
});
export type PartyProgrammeRow = z.infer<typeof PartyProgrammeRowSchema>;

/**
 * SCRUM-804 — `GET /parties/:id`: the party as every events read answers it,
 * with the plan the OTO App published for it (`otoapp_v.event_packages`) — the
 * package with its limits and prices, the counts, the add-ons, the
 * entertainment, the set menu, the food times and the deposit — or null and
 * the reason there is none. Optional in the shape so an answer from before it
 * still reads.
 */
export const PartyDetailAnswerSchema = EventDetailAnswerSchema.extend({
  plan: PartyPlanSchema.nullable().optional(),
  planStatus: z.enum(PARTY_PLAN_STATUSES).optional(),
  /**
   * SCRUM-906 — the party's whole kitchen plan (every line, the cake, the bar
   * lines), with or without a package: what the party page shows and the slips
   * print. Null when the OTO App has none for it. Optional so an answer from
   * before still reads.
   */
  kitchenPlan: PartyKitchenPlanSchema.nullable().optional(),
  /**
   * SCRUM-1100 (H3, R7, D36 A) — the party's programme rows as the HR app's
   * view publishes them (its migration 0065, `programme`), in its order: timed
   * rows by minute, then the rest. `[]` when nothing is planned; absent from a
   * view or a platform before it, so the page reads as it did.
   */
  programme: z.array(PartyProgrammeRowSchema).optional(),
});
export type PartyDetailAnswer = z.infer<typeof PartyDetailAnswerSchema>;
