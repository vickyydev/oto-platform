// S2-20 E4 — THE PARTY TAB on the platform (plan
// docs/progress/plans/events-kiosk/PLAN.md §3, §8, the E4 row of §9, Q3).
//
// The prototype's party screens — PartyDetail and its balance, ticket, F&B and
// edit forms, and the mobile party screens — called the in-memory mutators
// `updateParty`, `addPartyExtraCharge` and `addPartyPayment`. They call these
// instead:
//
//   PATCH /parties/:id           an edit, written back to the OTO App
//   POST  /parties/:id/charges   extra tickets or F&B on the tab: a ledger entry
//   POST  /parties/:id/payments  money against the balance, through the tender machine
//   POST  /parties/:id/payments/tender  a QR or a card, routed by the station (SCRUM-732)
//   PUT   /parties/:id/kitchen-plan  a manager's change of the kitchen plan, to the BEO (SCRUM-907)
//
// and each answers with the party as it now stands, mapped here into the
// prototype's `PartyBooking` so every screen keeps its exact rendering path:
// the design, the words and `lib/party.ts`'s arithmetic are the prototype's,
// only the data source changed. Each write carries ids minted when its press is
// first sent and kept for a retry of that press, so a press that went through
// twice is one charge, one payment or one edit.

import type { ApiResponse } from '@oto/api-types';
import {
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  formatTHB,
  receiptTenderLabel,
  type EventDetailAnswer,
  type PartyCancelBody,
  type PartyCancellationView,
  type PartyDepositBody,
  type PartyDepositTenderBody,
  type PartyDetailAnswer,
  type PartyDetailWithSlipsAnswer,
  type PartyEditFields,
  type PartyKitchenChange,
  type PartyKitchenChoicesAnswer,
  type PartyKitchenEditAnswer,
  type PartyKitchenEditBody,
  type PartyKitchenPlan,
  type PartyPlan,
  type PartyPlanStatus,
  type PartyProgrammeRow,
  type PartySettleAnswer,
  type PartySettleBody,
  type PartySettlePreviewBody,
  type PartySettleQuote,
  type PartySlipsView,
  type PartyTenderBody,
  type PartyWriteAnswer,
  type PaymentAttemptView,
} from '@oto/shared';
import type { PartyEditPatch } from '@/components/parties/PartyEditForm';
import type { PartyBooking, PartyPaymentMethod } from '@/types';
import { paymentMethodKind } from '@/lib/payments';
import { currentLane } from '@/lib/lane';
import { apiBranchIdForSlug } from './catalogBridge';
import { api, ApiError, NetworkError } from './client';
import { EVENTS_NOT_LINKED, toOtoEvent } from './events';
import { getSale } from './history';
import type { PaymentStartResult } from './payments';
import { salesApi } from './sales';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const satang = (baht: number): number => Math.round(baht * 100);

/** SCRUM-1200 — the station a party read or preview is asked at: a platform station's id, else none. */
export const partyStationAsked = (stationId: string | null | undefined): string | null =>
  stationId && UUID.test(stationId) ? stationId : null;

export const partiesApi = {
  get: (branchId: string, partyId: string) =>
    api.get<EventDetailAnswer>(`/parties/${encodeURIComponent(partyId)}?branchId=${branchId}`),
  update: (partyId: string, body: Record<string, unknown> & { editId: string }) =>
    api.patch<PartyWriteAnswer>(`/parties/${encodeURIComponent(partyId)}`, body, {
      idempotencyKey: `party-edit:${body.editId}`,
    }),
  charge: (partyId: string, body: Record<string, unknown> & { chargeId: string; actionId: string }) =>
    api.post<PartyWriteAnswer>(`/parties/${encodeURIComponent(partyId)}/charges`, body, {
      idempotencyKey: `party-charge:${body.chargeId}`,
      headers: { 'x-oto-action-id': body.actionId },
    }),
  pay: (partyId: string, body: Record<string, unknown> & { paymentId: string; actionId: string }) =>
    api.post<PartyWriteAnswer>(`/parties/${encodeURIComponent(partyId)}/payments`, body, {
      idempotencyKey: `party-payment:${body.paymentId}`,
      headers: { 'x-oto-action-id': body.actionId },
    }),
  /** SCRUM-1100 (H1) — a deposit taken at the counter, part of the party's one deposit. */
  deposit: (partyId: string, body: PartyDepositBody & { actionId: string }) =>
    api.post<ApiResponse<'/parties/{id}/deposits', 'post'>>(`/parties/${encodeURIComponent(partyId)}/deposits`, body, {
      idempotencyKey: `party-deposit:${body.paymentId}`,
      headers: { 'x-oto-action-id': body.actionId },
    }),
  /** SCRUM-1200 — cancel the booking; a manager decides what happens to its deposit. */
  cancel: (partyId: string, body: PartyCancelBody & { actionId: string }) =>
    api.post<ApiResponse<'/parties/{id}/cancel', 'post'>>(`/parties/${encodeURIComponent(partyId)}/cancel`, body, {
      idempotencyKey: `party-cancel:${body.cancellationId}`,
      headers: { 'x-oto-action-id': body.actionId },
    }),
  /**
   * SCRUM-804 — the party with the plan the OTO App published for it. SCRUM-1200 — at a till
   * (`stationId`), with the bill its preview would show for that plan (`settleQuote`).
   */
  detail: (branchId: string, partyId: string, opts: { stationId?: string | null; signal?: AbortSignal } = {}) => {
    const path = `/parties/${encodeURIComponent(partyId)}?branchId=${branchId}${
      partyStationAsked(opts.stationId) ? `&stationId=${opts.stationId}` : ''
    }`;
    return opts.signal
      ? api.get<ApiResponse<'/parties/{id}', 'get'>>(path, { signal: opts.signal })
      : api.get<ApiResponse<'/parties/{id}', 'get'>>(path);
  },
  /** SCRUM-804 — what settling it would come to, priced by the platform; writes nothing. */
  settlePreview: (partyId: string, body: PartySettlePreviewBody, signal?: AbortSignal) =>
    signal
      ? api.post<ApiResponse<'/parties/{id}/settle/preview', 'post'>>(`/parties/${encodeURIComponent(partyId)}/settle/preview`, body, { signal })
      : api.post<ApiResponse<'/parties/{id}/settle/preview', 'post'>>(`/parties/${encodeURIComponent(partyId)}/settle/preview`, body),
  /** SCRUM-804 — settle it as one sale, under the ids of one press of Confirm. */
  settle: (partyId: string, body: PartySettleBody & { actionId: string }) =>
    api.post<ApiResponse<'/parties/{id}/settle', 'post'>>(`/parties/${encodeURIComponent(partyId)}/settle`, body, {
      idempotencyKey: `party-settle:${body.settlementId}`,
      headers: { 'x-oto-action-id': body.actionId },
    }),
  /** SCRUM-907 — a manager's change of the kitchen plan, written to the BEO in the OTO App. */
  kitchenPlan: (partyId: string, body: PartyKitchenEditBody) =>
    api.put<ApiResponse<'/parties/{id}/kitchen-plan', 'put'>>(`/parties/${encodeURIComponent(partyId)}/kitchen-plan`, body, {
      idempotencyKey: `party-kitchen:${body.editId}`,
    }),
  /** SCRUM-907 — the set menu's choice groups, from the OTO App. */
  kitchenChoices: (branchId: string, partyId: string) =>
    api.get<ApiResponse<'/parties/{id}/kitchen-plan/choices', 'get'>>(
      `/parties/${encodeURIComponent(partyId)}/kitchen-plan/choices?branchId=${branchId}`,
    ),
  /** SCRUM-732 — a QR or a card against the balance, routed by the station. */
  startTender: (partyId: string, body: PartyTenderBody) =>
    api.post<ApiResponse<'/parties/{id}/payments/tender', 'post'>>(`/parties/${encodeURIComponent(partyId)}/payments/tender`, body, {
      idempotencyKey: `party-tender:${body.paymentId}`,
      ...(body.actionId ? { headers: { 'x-oto-action-id': body.actionId } } : {}),
    }),
  /** SCRUM-1200 — a deposit by QR through the payment gateway; recorded only once the gateway confirms it. */
  startDepositTender: (partyId: string, body: PartyDepositTenderBody) =>
    api.post<ApiResponse<'/parties/{id}/deposits/tender', 'post'>>(`/parties/${encodeURIComponent(partyId)}/deposits/tender`, body, {
      idempotencyKey: `party-deposit-tender:${body.paymentId}`,
      ...(body.actionId ? { headers: { 'x-oto-action-id': body.actionId } } : {}),
    }),
};

/**
 * WHAT STOPS A PARTY WRITE BEFORE ITS FORM OPENS: everything the till can know
 * before anybody is shown a bill or asked for money, so a refusal never arrives
 * after the guest was thanked for a payment nothing recorded.
 */
export function partyWriteBlocker(ctx: {
  branchSlug: string;
  /** The platform station a payment is taken at; only a payment needs one. */
  stationId?: string | null;
  needsStation?: boolean;
  online?: boolean;
}): { title: string; description: string } | null {
  if (!apiBranchIdForSlug(ctx.branchSlug)) {
    return { title: 'Not linked to the platform', description: EVENTS_NOT_LINKED };
  }
  const online = ctx.online ?? globalThis.navigator?.onLine !== false;
  if (!online || currentLane() === 'box') {
    return {
      title: 'No connection',
      description: "The party's tab is kept on the platform. Try again when this till is back online.",
    };
  }
  if (ctx.needsStation && !(ctx.stationId && UUID.test(ctx.stationId))) {
    return {
      title: 'Not a till',
      description: 'This device is not set up as a till on the platform, so it cannot take a payment.',
    };
  }
  return null;
}

export type PartyWriteOutcome =
  | { ok: true; party: PartyBooking; answer: PartyWriteAnswer }
  | {
      ok: false;
      message: string;
      /**
       * Nothing answered, or the platform faulted: the same ids may be sent
       * again, and are a replay if the first one landed. A definite refusal is
       * not: the next press asks afresh, under new ids.
       */
      retryable: boolean;
    };

function failureOf(err: unknown): { ok: false; message: string; retryable: boolean } {
  const retryable =
    err instanceof NetworkError ||
    !(err instanceof ApiError) ||
    err.status >= 500 ||
    err.code === 'IDEMPOTENCY_IN_FLIGHT';
  const message =
    err instanceof ApiError || err instanceof NetworkError ? err.message : err instanceof Error ? err.message : String(err);
  return { ok: false, message, retryable };
}

/** The party as the answer has it, in the prototype's shape under the till's branch slug. */
const partyOf = (answer: PartyWriteAnswer, branchSlug: string): PartyBooking =>
  toOtoEvent(answer.party, branchSlug) as unknown as PartyBooking;

/** The ids one press is made under: minted when its form opens, kept for every retry of it. */
export interface PartyWriteIds {
  id: string;
  actionId: string;
}

/** One line of a charge as the till's order lists it, in baht. */
export interface PartyChargeLine {
  name: string;
  qty: number;
  lineTotal: number;
}

/**
 * A REQUEST NOTHING ANSWERED MAY HAVE LANDED, so the till never says it did
 * not: it says the write is not confirmed and asks for the same press again,
 * which is sent as the same request under the same ids — the stored answer if
 * the first one landed. A definite no keeps the prototype's words.
 */
export const PARTY_CHARGE_NOT_CONFIRMED = {
  title: 'Charge not confirmed',
  description:
    "The platform has not confirmed it, so it may already be on the party's tab. The order is held as it was sent: press charge again — it is never charged twice.",
  variant: 'destructive' as const,
};
export const PARTY_PAYMENT_NOT_CONFIRMED = {
  title: 'Payment not confirmed',
  description:
    'The platform has not confirmed it, so it may already be recorded. Press Payment received again — it is never taken twice.',
  variant: 'destructive' as const,
};
/** A press on an order held for its answer that would change or leave it. */
export const PARTY_CHARGE_HELD = {
  title: 'Order held',
  description: 'This order is not confirmed yet. Press charge again to confirm it before changing or leaving it.',
};

/**
 * What came of a charge to a party's tab (the iPad's F&B and ticket modals,
 * the phone's F&B screen) — the payment's rule, for an order:
 *
 *   - charged: the order is on the tab, and the screen closes;
 *   - not charged and `held`: nothing answered, so it may be on the tab
 *     already. The screen holds the order exactly as it was sent — nothing
 *     added, changed, cleared or left — and its only press sends that order
 *     again, which is the same request under the same ids, until a definite
 *     answer comes;
 *   - not charged, not held: a definite no (or, before anything was sent, an
 *     order that was not held). The order is the till's again, to change or
 *     drop.
 *
 * The screen holds the order from the press itself, not only from an answer
 * that never came: while the request is on its way the order on screen is the
 * order sent, and nothing changes or leaves it (`usePartyChargeHold`).
 */
export type PartyChargeConfirmation = { charged: true } | { charged: false; held: boolean };

/** One press of a charge, told apart from another: the party, the kind, the order's lines and total. */
export const partyChargePress = (partyId: string, kind: 'ticket' | 'fnb', items: PartyChargeLine[], total: number): string =>
  JSON.stringify([partyId, kind, items.map((it) => [it.name, it.qty, satang(it.lineTotal)]), satang(total)]);

/** A charge's outcome as its screen acts on it. */
export function partyChargeConfirmationOf(outcome: PartyWriteOutcome): PartyChargeConfirmation {
  return outcome.ok ? { charged: true } : { charged: false, held: outcome.retryable };
}

/** `addPartyExtraCharge`, on the platform: the till's items and total, in satang. */
export async function chargePartyOnPlatform(args: {
  party: PartyBooking;
  kind: 'ticket' | 'fnb';
  items: PartyChargeLine[];
  total: number;
  stationId?: string | null;
  ids: PartyWriteIds;
}): Promise<PartyWriteOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED, retryable: false };
  try {
    const answer = await partiesApi.charge(args.party.id, {
      branchId,
      chargeId: args.ids.id,
      actionId: args.ids.actionId,
      kind: args.kind,
      items: args.items.map((it) => ({
        name: it.name.trim() || 'Item',
        qty: Math.max(0, Math.round(it.qty)),
        lineTotalSatang: Math.max(0, satang(it.lineTotal)),
      })),
      totalSatang: satang(args.total),
      ...(args.stationId && UUID.test(args.stationId) ? { stationId: args.stationId } : {}),
    });
    return { ok: true, party: partyOf(answer, args.party.branchId), answer };
  } catch (err) {
    return failureOf(err);
  }
}

/**
 * `addPartyPayment`, on the platform: the amount staff collected, the tender
 * they chose, and the balance the till showed — so a balance that moved under
 * the till is refused with nothing taken, rather than recorded short.
 */
export async function payPartyOnPlatform(args: {
  additionalBillId?: string;
  party: PartyBooking;
  amount: number;
  method: PartyPaymentMethod;
  /**
   * The outstanding balance the till showed when staff fixed the amount to
   * collect, in baht — frozen with the amount, never re-read under the collect
   * step, so every retry of one press is the same request.
   */
  outstanding: number;
  stationId: string;
  ids: PartyWriteIds;
  /** A card taken on a terminal the platform cannot reach, confirmed approved by staff (SCRUM-1224). */
  slip?: PartySlip;
}): Promise<PartyWriteOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED, retryable: false };
  try {
    const answer = await partiesApi.pay(args.party.id, {
      branchId,
      stationId: args.stationId,
      paymentId: args.ids.id,
      ...(args.additionalBillId ? { additionalBillId: args.additionalBillId } : {}),
      actionId: args.ids.actionId,
      amountSatang: satang(args.amount),
      tender: { method: args.method, kind: paymentMethodKind(args.method), ...(args.slip ? slipTender(args.slip) : {}) },
      expectedOutstandingSatang: satang(args.outstanding),
    });
    return { ok: true, party: partyOf(answer, args.party.branchId), answer };
  } catch (err) {
    return failureOf(err);
  }
}

/**
 * SCRUM-1100 (H1, D32 A) — "Take a deposit": a deposit taken at this counter,
 * in cash or by bank transfer, before the party is settled. The amount and the
 * tender as staff chose them, and the deposit the till showed — so a deposit
 * that moved under the till (a link paid meanwhile) is refused with nothing
 * taken. The platform checks the amount against what is still to pay and says
 * why in words; the same press again (an answer lost, an offline retry) is the
 * same request under the same ids and takes nothing twice.
 */
export async function takePartyDepositOnPlatform(args: {
  party: PartyBooking;
  /** Whole baht. */
  amount: number;
  method: PartyPaymentMethod;
  /** The deposit the till showed when staff typed the amount, in baht. */
  shownDeposit: number;
  /** A bank transfer's reference, as staff read it. */
  reference?: string;
  /** SCRUM-1200 — a card taken on the counter's terminal; SCRUM-1224 — confirmed approved by staff, nothing typed. */
  slip?: PartySlip;
  stationId: string;
  ids: PartyWriteIds;
}): Promise<PartyWriteOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED, retryable: false };
  const reference = args.reference?.trim();
  try {
    const answer = await partiesApi.deposit(args.party.id, {
      branchId,
      stationId: args.stationId,
      paymentId: args.ids.id,
      actionId: args.ids.actionId,
      amountSatang: satang(args.amount),
      tender: {
        method: args.method,
        kind: paymentMethodKind(args.method),
        ...(reference ? { reference } : {}),
        ...(args.slip ? slipTender(args.slip) : {}),
      },
      expectedDepositSatang: satang(args.shownDeposit),
    });
    return { ok: true, party: partyOf(answer, args.party.branchId), answer };
  } catch (err) {
    return failureOf(err);
  }
}

/** What came of "Cancel booking", in the till's words. */
export type PartyCancelOutcome =
  | { ok: true; party: PartyBooking; cancellation: PartyCancellationView; notes: string[] }
  | { ok: false; message: string; retryable: boolean };

/**
 * SCRUM-1200 — "Cancel booking" on the party page: the reason, and for a party
 * with a deposit taken at the till, the amount a manager hands back (the rest
 * is kept by the park). One press is one cancellation id, kept for a retry of
 * that press, so a press that went through twice cancels once and hands back once.
 */
export async function cancelPartyOnPlatform(args: {
  party: PartyBooking;
  reason: string;
  /** Whole baht; required when the party has a deposit taken at the till. */
  handBack?: number;
  /** The deposits taken at the till, together, as the window showed them, in baht. */
  shownDeposit: number;
  stationId: string;
  ids: PartyWriteIds;
  /** A manager's approval from the OTO App, for staff who may not decide on a deposit themselves. */
  approvalRequestId?: string;
}): Promise<PartyCancelOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED, retryable: false };
  try {
    const answer = await partiesApi.cancel(args.party.id, {
      branchId,
      stationId: args.stationId,
      cancellationId: args.ids.id,
      actionId: args.ids.actionId,
      reason: args.reason.trim(),
      ...(args.handBack === undefined ? {} : { handBackSatang: satang(args.handBack) }),
      expectedDepositSatang: satang(args.shownDeposit),
      ...(args.approvalRequestId ? { approvalRequestId: args.approvalRequestId } : {}),
    });
    return {
      ok: true,
      party: toOtoEvent(answer.party, args.party.branchId) as unknown as PartyBooking,
      cancellation: answer.cancellation,
      notes: answer.receiptNotes ?? [],
    };
  } catch (err) {
    return failureOf(err);
  }
}

/** What came of "Print again" for a deposit's slip, in the till's words. */
export type PartyDepositSlipOutcome = { ok: true; printed: boolean; note: string | null } | { ok: false; message: string; retryable: boolean };

/**
 * SCRUM-1200 — "Print again" on the party page's line of a deposit: a copy of
 * its deposit slip on this till's receipt printer. One press is one action id;
 * the same id again (an answer lost) prints nothing more.
 */
export async function printPartyDepositSlipAgain(args: {
  party: Pick<PartyBooking, 'id' | 'branchId'>;
  depositId: string;
  stationId: string;
  actionId: string;
}): Promise<PartyDepositSlipOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED, retryable: false };
  try {
    const answer = await api.post<ApiResponse<'/parties/{id}/deposits/{paymentId}/slip', 'post'>>(
      `/parties/${encodeURIComponent(args.party.id)}/deposits/${encodeURIComponent(args.depositId)}/slip`,
      { branchId, stationId: args.stationId, actionId: args.actionId },
      { idempotencyKey: `party-deposit-slip:${args.actionId}`, headers: { 'x-oto-action-id': args.actionId } },
    );
    return { ok: true, printed: answer.printed, note: answer.note };
  } catch (err) {
    return failureOf(err);
  }
}

/** One press of "Deposit received", told apart from another: its amount, tender, reference, card confirmation and the deposit shown. */
export const partyDepositPress = (
  amount: number,
  method: PartyPaymentMethod,
  shownDeposit: number,
  reference = '',
  slip?: PartySlip,
): string =>
  JSON.stringify([
    satang(amount),
    method,
    satang(shownDeposit),
    reference.trim(),
    // SCRUM-1238: the card's receipt reference is part of the press, as its slip was before SCRUM-1224.
    ...(slip ? ['card-confirmed', slip.reference.trim()] : []),
  ]);

/** A deposit nothing answered may have been taken: the same press again confirms it, and never takes it twice. */
export const PARTY_DEPOSIT_NOT_CONFIRMED = {
  title: 'Deposit not confirmed',
  description:
    'The platform has not confirmed it, so it may already be recorded. Press Deposit received again — it is never taken twice.',
  variant: 'destructive' as const,
};

/**
 * The tenders a deposit is taken in at the POS (SCRUM-1200): QR through the
 * payment gateway, the park's main way to pay; cash; the park's "Other" tenders
 * such as a bank transfer; and a card on the counter's card machine, confirmed
 * by staff once it shows approved (SCRUM-1224: nothing typed off its slip).
 */
export const isPartyDepositTender = (kind: string): boolean => kind === 'qr' || kind === 'cash' || kind === 'other' || kind === 'card';

/** The deposit window's order: QR first, as the park's main payment method; the rest as configured. */
export const partyDepositTenderOrder = <T extends { kind: string }>(methods: readonly T[]): T[] =>
  [...methods].filter((m) => isPartyDepositTender(m.kind)).sort((a, b) => (a.kind === 'qr' ? 0 : 1) - (b.kind === 'qr' ? 0 : 1));

/**
 * How a deposit can be paid, in the deposit window's own words at this till:
 * the labels of the methods it offers, in its order ("QR, Cash or Card"), never
 * a fixed list. Empty when the till offers none.
 */
export const partyDepositMethodWords = (methods: readonly { kind: string; label: string }[]): string => {
  const labels = partyDepositTenderOrder(methods).map((m) => m.label);
  return labels.length <= 1 ? (labels[0] ?? '') : `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`;
};

/**
 * SCRUM-1200 — a deposit by QR: the amount and the deposit shown, frozen as
 * "Take deposit" froze them. This records nothing: the deposit is recorded
 * once the gateway confirms the money, and `/deposits` under the same ids then
 * answers it (`takePartyDepositOnPlatform`).
 */
export async function startPartyDepositTenderOnPlatform(args: {
  party: PartyBooking;
  /** Whole baht. */
  amount: number;
  method: PartyPaymentMethod;
  /** The deposit the till showed when staff typed the amount, in baht. */
  shownDeposit: number;
  stationId: string | null | undefined;
  ids: PartyWriteIds;
}): Promise<PartyTenderOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED, retryable: false };
  if (!args.stationId || !UUID.test(args.stationId)) {
    return { ok: false, message: 'This device is not set up as a till on the platform, so it cannot show a QR.', retryable: false };
  }
  try {
    const answer = await partiesApi.startDepositTender(args.party.id, {
      branchId,
      stationId: args.stationId,
      paymentId: args.ids.id,
      actionId: args.ids.actionId,
      amountSatang: satang(args.amount),
      tender: { method: args.method, kind: paymentMethodKind(args.method) },
      expectedDepositSatang: satang(args.shownDeposit),
    });
    return { ok: true, answer };
  } catch (err) {
    const failure = failureOf(err);
    return err instanceof ApiError ? { ...failure, code: err.code, details: err.details } : failure;
  }
}

/** What staff are told while a routed tender does the collecting. */
export const PARTY_TENDER_HINT = {
  card: 'The card terminal takes the payment. It is recorded when the terminal answers.',
  qr: 'The customer scans the QR on their display. The payment is recorded when it is confirmed.',
} as const;

/**
 * A card taken on the counter's own card machine, which the platform cannot
 * reach. SCRUM-1224 — staff confirm it with one press once the machine shows
 * it approved (no terminal ID). SCRUM-1238 — with the reference number from
 * its payment receipt, required, sent as the approval code was. The platform
 * records who confirmed it and when.
 */
export interface PartySlip {
  staffConfirmed: true;
  /** The reference number from the card machine's payment receipt, trimmed (at least 2 characters). */
  reference: string;
}

/** The card confirmation a party press sends (SCRUM-1224), with its receipt's reference (SCRUM-1238). */
export const cardConfirmedByStaff = (reference: string): PartySlip => ({ staffConfirmed: true, reference: reference.trim() });

/** SCRUM-1238 — the party tender fields of a card confirmed by staff: the confirmation and its reference. */
const slipTender = (slip: PartySlip) => ({ staffConfirmed: true as const, approvalCode: slip.reference.trim() });

/** SCRUM-1224, SCRUM-1238 — what a deposit window says under Card: the reference to type, the press is the confirmation. */
export const PARTY_CARD_CONFIRM_HINT =
  'Take the card on the card machine. Once it shows approved, type the reference number from its payment receipt here, then press Deposit received on the next step. Your name and the time are recorded with it.';

/** SCRUM-1238 — the field a card deposit asks for, in the owner's words. */
export const CARD_REFERENCE_LABEL = 'Reference number from payment receipt';

/** SCRUM-1238 — why a card deposit cannot go on yet: the reference is missing or too short. */
export const CARD_REFERENCE_NEEDED = 'Type the reference number from the card machine’s payment receipt (at least 2 letters or numbers).';

/** SCRUM-1224 — the collect step of a card deposit: the press is the staff member's confirmation. */
export const partyCardConfirmCollect = (slip: PartySlip): string =>
  `Check the card machine shows the payment approved (reference ${slip.reference}), then press Deposit received.`;

/** What one party press was handed by its payment screen once a routed tender has answered. */
export interface PartyTenderPress {
  ids: PartyWriteIds;
  slip?: PartySlip;
}

export type PartyTenderOutcome =
  | { ok: true; answer: PaymentStartResult }
  | { ok: false; message: string; retryable: boolean; code?: string; details?: unknown };

/**
 * SCRUM-732 — a QR or a card against the party's balance. The amount, the tender
 * and the balance shown are frozen as "Payment received" freezes them, and this
 * records nothing: the money counts once the attempt it answers with is paid.
 */
export async function startPartyTenderOnPlatform(args: {
  additionalBillId?: string;
  party: PartyBooking;
  amount: number;
  method: PartyPaymentMethod;
  outstanding: number;
  stationId: string | null | undefined;
  ids: PartyWriteIds;
}): Promise<PartyTenderOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED, retryable: false };
  if (!args.stationId || !UUID.test(args.stationId)) {
    return { ok: false, message: 'This device is not set up as a till on the platform, so it cannot take a payment.', retryable: false };
  }
  const kind = paymentMethodKind(args.method);
  try {
    const answer = await partiesApi.startTender(args.party.id, {
      branchId,
      stationId: args.stationId,
      paymentId: args.ids.id,
      ...(args.additionalBillId ? { additionalBillId: args.additionalBillId } : {}),
      actionId: args.ids.actionId,
      amountSatang: satang(args.amount),
      tender: { method: args.method, kind },
      expectedOutstandingSatang: satang(args.outstanding),
      ...(kind === 'qr' ? { requestQrPayload: true, qrDirection: 'show' as const } : {}),
    });
    return { ok: true, answer };
  } catch (err) {
    const failure = failureOf(err);
    return err instanceof ApiError ? { ...failure, code: err.code, details: err.details } : failure;
  }
}

/**
 * The tender a 409 PAYMENT_IN_FLIGHT names that this till may bring back on screen
 * and finish. One waiting for a person, from any counter: nothing but a person
 * closes it, and the counter that opened it may be gone. Otherwise the one tender
 * opened at this counter; another counter's is that counter's, as a colleague's
 * unpaid sale is theirs.
 */
export function inFlightTenderOf(
  details: unknown,
  stationId: string | null | undefined,
): { attemptId: string; paymentId: string } | null {
  const waiting = (details as { waiting?: unknown } | null | undefined)?.waiting;
  if (!Array.isArray(waiting)) return null;
  const tenders = waiting as { attemptId?: unknown; paymentId?: unknown; stationId?: unknown; status?: unknown }[];
  const chosen =
    tenders.find((t) => t.status === 'awaiting_staff_confirmation') ??
    (tenders.length === 1 && tenders[0]?.stationId === stationId ? tenders[0] : undefined);
  if (typeof chosen?.attemptId !== 'string' || typeof chosen.paymentId !== 'string') return null;
  return { attemptId: chosen.attemptId, paymentId: chosen.paymentId };
}

/**
 * What came of "Payment received" on a party's payment screen (the iPad's
 * balance modal, the phone's payment screen):
 *
 *   - recorded, with the money the platform recorded, in baht — what staff are
 *     told was collected and what the guest is thanked for, which is the
 *     collected amount floored to whole baht and capped at the balance;
 *   - not recorded and nothing answered (`retry`): the screen stays on the
 *     collect step, and the next press is the same request under the same ids
 *     — the stored answer if the first one landed;
 *   - not recorded, a definite no: the screen goes back to the bill as it now
 *     reads, and staff choose again.
 */
export type PartyPaymentConfirmation = { recorded: true; amount: number } | { recorded: false; retry: boolean };

/** One press of "Payment received", told apart from another: its amount, tender and the balance shown. */
export const partyPaymentPress = (amount: number, method: PartyPaymentMethod, shownOutstanding: number): string =>
  JSON.stringify([satang(amount), method, satang(shownOutstanding)]);

/** A payment's outcome as its screen acts on it; `asked` stands in only if an answer names no payment. */
export function partyPaymentConfirmationOf(outcome: PartyWriteOutcome, asked: number): PartyPaymentConfirmation {
  if (!outcome.ok) return { recorded: false, retry: outcome.retryable };
  const recorded = outcome.answer.payment?.amountSatang;
  return { recorded: true, amount: recorded === undefined ? asked : recorded / 100 };
}

// --- Edits ---------------------------------------------------------------------

/** "Nothing", however the form says it: absent, null or blank. */
const none = (v: unknown): unknown => (v === undefined || v === null || (typeof v === 'string' && v.trim() === '') ? null : v);
const same = (a: unknown, b: unknown) => JSON.stringify(none(a)) === JSON.stringify(none(b));

/**
 * The edit form's fields the OTO App does not hold yet, by what the form calls
 * them: changing one is not saved from the till, and the till says so.
 * SCRUM-907: where the party's kitchen plan was read, the form's kitchen and
 * bar sections are that plan's and a manager's change is written to the BEO
 * (`editPartyKitchenOnPlatform`); `kitchen` and `bar` here are the
 * prototype's own lists, shown only when no plan could be read.
 */
const KEPT_IN_OTO_APP: Array<[keyof PartyEditPatch, string]> = [
  ['kidDob', 'date of birth'],
  ['partyHost', 'party host'],
  ['entertainmentHost', 'entertainment host'],
  ['packageName', 'package name'],
  ['lineItems', 'line items'],
  ['posNotes', 'POS notes'],
  ['finalMessage', 'staff note'],
  ['kitchen', 'kitchen plan'],
  ['bar', 'bar plan'],
  ['timeline', 'run of show'],
];

/**
 * `updateParty`'s patch as the platform takes it: only what changed, in the
 * platform's words, and the names of what changed that the platform does not
 * write. The protected fields (id, branch, the ledgers) are never in it.
 */
export function partyEditOf(
  original: PartyBooking,
  patch: PartyEditPatch,
): { fields: PartyEditFields; keptInOtoApp: string[] } {
  const fields: Record<string, unknown> = {};
  const text = (v: string | undefined | null) => (v && v.trim() ? v.trim() : null);
  const put = (key: keyof PartyEditFields, before: unknown, after: unknown, value: unknown = after) => {
    if (!same(before, after)) fields[key] = value;
  };
  put('title', original.title, patch.title, patch.title.trim());
  put('status', original.status, patch.status);
  put('date', original.date, patch.date);
  put('startTime', original.startTime, patch.startTime);
  put('endTime', original.endTime, patch.endTime, text(patch.endTime));
  put('location', original.location, patch.location, text(patch.location));
  put('expectedKids', original.expectedKids, patch.expectedKids);
  put('expectedAdults', original.expectedAdults, patch.expectedAdults);
  put('childName', original.childName, patch.childName, text(patch.childName));
  put('kidAge', original.kidAge, patch.kidAge, patch.kidAge ?? null);
  put('parentName', original.parentName, patch.parentName, text(patch.parentName));
  put('whatsapp', original.whatsapp, patch.whatsapp, text(patch.whatsapp));
  put('decoration', original.decoration, patch.decoration, text(patch.decoration));
  // SCRUM-1100 (H3, D36 A): no `activities`. The programme is planned in the BEO, one
  // list; an older text stays readable on the party page and is never typed over from here.
  put('basePriceSatang', original.basePrice, patch.basePrice, satang(patch.basePrice));
  put('depositSatang', original.deposit, patch.deposit, satang(patch.deposit));
  put('depositDate', original.depositDate, patch.depositDate, text(patch.depositDate));
  const keptInOtoApp = KEPT_IN_OTO_APP.filter(([key]) => !same(original[key], patch[key])).map(([, label]) => label);
  return { fields: fields as PartyEditFields, keptInOtoApp };
}

/** `updateParty`, on the platform: the changed fields under the edit's id. */
export async function updatePartyOnPlatform(args: {
  party: PartyBooking;
  fields: PartyEditFields;
  stationId?: string | null;
  ids: PartyWriteIds;
}): Promise<PartyWriteOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED, retryable: false };
  try {
    const answer = await partiesApi.update(args.party.id, {
      branchId,
      editId: args.ids.id,
      actionId: args.ids.actionId,
      ...(args.stationId && UUID.test(args.stationId) ? { stationId: args.stationId } : {}),
      ...args.fields,
    });
    return { ok: true, party: partyOf(answer, args.party.branchId), answer };
  } catch (err) {
    return failureOf(err);
  }
}

// --- SCRUM-907: a manager's change of the kitchen plan, written to the BEO --------

export type PartyKitchenEditOutcome =
  | { ok: true; party: PartyBooking; answer: PartyKitchenEditAnswer }
  | {
      ok: false;
      message: string;
      /** Nothing answered (or the OTO App did not): the same press may go again under the same ids. */
      retryable: boolean;
      /**
       * The OTO App refused because the BEO changed since the till read it (a line gone, a choice
       * made there): the party is read again before the form opens on it once more.
       */
      readAgain?: true;
      /** SCRUM-967 — which of those refusals it was, so the till can say it in its own words. */
      code?: string;
    };

/** The OTO App's refusals that ask the till to read the party again (the app's `line_not_found`, `choice_already_made`). */
const KITCHEN_READ_AGAIN = new Set(['OTOAPP_LINE_NOT_FOUND', 'OTOAPP_CHOICE_ALREADY_MADE']);

/**
 * The kitchen section's changes, under the edit's id: the platform writes them
 * to the BEO and answers the party as the BEO now holds it. A refusal is the
 * OTO App's words; no answer keeps the ids, so pressing Save again is the same
 * edit, written once.
 */
export async function editPartyKitchenOnPlatform(args: {
  party: Pick<PartyBooking, 'id' | 'branchId'>;
  changes: PartyKitchenChange[];
  stationId?: string | null;
  ids: PartyWriteIds;
}): Promise<PartyKitchenEditOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED, retryable: false };
  try {
    const answer = (await partiesApi.kitchenPlan(args.party.id, {
      branchId,
      editId: args.ids.id,
      actionId: args.ids.actionId,
      ...(args.stationId && UUID.test(args.stationId) ? { stationId: args.stationId } : {}),
      changes: args.changes,
    })) as PartyKitchenEditAnswer;
    return { ok: true, party: toOtoEvent(answer.event, args.party.branchId) as unknown as PartyBooking, answer };
  } catch (err) {
    const failure = failureOf(err);
    return err instanceof ApiError && KITCHEN_READ_AGAIN.has(err.code) ? { ...failure, readAgain: true, code: err.code } : failure;
  }
}

/** The set menu's choice groups for the kitchen section; null when they could not be read at all. */
export async function readPartyKitchenChoicesOnPlatform(
  party: Pick<PartyBooking, 'id' | 'branchId'>,
): Promise<PartyKitchenChoicesAnswer | null> {
  const branchId = apiBranchIdForSlug(party.branchId);
  if (!branchId) return null;
  try {
    return (await partiesApi.kitchenChoices(branchId, party.id)) as PartyKitchenChoicesAnswer;
  } catch {
    return null;
  }
}

// --- SCRUM-804: the party's plan, and settling it as one sale --------------------

/** The plan the OTO App published for a party, and why there is none. */
export interface PartyPlanRead {
  plan: PartyPlan | null;
  status: PartyPlanStatus;
  /**
   * SCRUM-906 — the party's whole kitchen plan, with or without a package:
   * every line, the cake, the bar. Absent from a platform that predates it.
   */
  kitchenPlan?: PartyKitchenPlan | null;
  /**
   * SCRUM-1100 (H3, R7) — the party's programme rows, as the HR app's view
   * publishes them. Absent from a platform or a view before it.
   */
  programme?: PartyProgrammeRow[];
  /**
   * SCRUM-1200 — the party's kitchen and bar slips from the same answer, so the page's slips block
   * needs no second read of the party. Absent from a platform that predates it.
   */
  slips?: PartySlipsView | null;
  /**
   * SCRUM-1200 — the bill Settle party's preview would show, worked out by the platform from
   * this read's own plan (`settleQuote`), with the party as that read showed it: the page shows
   * it in place of asking the preview, only while the party it holds is that party, at the same
   * till, on the same counts (`usePlannedSettleQuote`). Absent when the platform gave none.
   */
  settleQuote?: { party: PartyBooking; stationId: string | null; form: PartySettleForm; quote: PartySettleQuote };
}

/**
 * `GET /parties/:id`'s plan: the package with its limits and prices, the
 * counts, the add-ons, the entertainment, the set menu and the food times — or
 * none, and why. Null when it could not be read at all (offline, not linked):
 * the party page then shows what it showed before.
 */
export async function readPartyPlanOnPlatform(
  party: Pick<PartyBooking, 'id' | 'branchId'>,
  opts: { stationId?: string | null; signal?: AbortSignal } = {},
): Promise<PartyPlanRead | null> {
  const branchId = apiBranchIdForSlug(party.branchId);
  if (!branchId) return null;
  try {
    const answer = (await partiesApi.detail(branchId, party.id, opts)) as Partial<PartyDetailWithSlipsAnswer> | undefined;
    if (!answer || typeof answer !== 'object' || !('planStatus' in answer) || !answer.planStatus) return null;
    const first = answer.settleQuote;
    return {
      plan: answer.plan ?? null,
      status: answer.planStatus,
      ...(answer.kitchenPlan !== undefined ? { kitchenPlan: answer.kitchenPlan } : {}),
      ...(Array.isArray(answer.programme) ? { programme: answer.programme } : {}),
      ...('slips' in answer ? { slips: answer.slips ?? null } : {}),
      ...(first && answer.event
        ? {
            settleQuote: {
              party: toOtoEvent(answer.event, party.branchId) as unknown as PartyBooking,
              stationId: first.stationId,
              form: first.form,
              quote: first.quote,
            },
          }
        : {}),
    };
  } catch {
    return null;
  }
}

export type PartyCancelSettlementOutcome =
  | { ok: true; party: PartyBooking | null }
  | { ok: false; message: string };

/**
 * SCRUM-913 — "Cancel settlement" on a settlement that took money at the
 * till: the platform refuses the void (`SALE_HAS_PAYMENT`, money taken is
 * refunded, never voided), and its words name no way out. The party page
 * names it: a manager's refund of the money taken, from History, which
 * closes the settlement so the party can be settled again.
 */
export function cancelSettlementTakenRefusal(takenSatang: number | null): string {
  const taken =
    takenSatang !== null && takenSatang > 0
      ? `${formatTHB(takenSatang)} was already taken`
      : 'Money was already taken';
  return `${taken} on this settlement, so it can't be cancelled here. Have a manager refund it from History first: the refund closes the settlement. Nothing was changed.`;
}

/**
 * SCRUM-876 — "CANCEL SETTLEMENT" ON THE PARTY PAGE. A settlement left at its
 * balance step is an open sale with only the party's deposit on it. It is
 * voided on the platform through the ordinary void of an unpaid sale: the
 * deposit's record goes with the sale and the deposit stays the party's,
 * nothing is refunded, and the party may be settled again. The party is read
 * back afterwards so the page shows the settlement released; a read that
 * fails after a void that went through still answers ok, with no party, and
 * the host's own re-read brings the released party back.
 */
export async function cancelSettlementOnPlatform(args: {
  party: Pick<PartyBooking, 'id' | 'branchId'>;
  saleId: string;
  reason: string;
}): Promise<PartyCancelSettlementOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED };
  try {
    await salesApi.voidSale(args.saleId, args.reason);
  } catch (err) {
    if (err instanceof ApiError && err.code === 'SALE_HAS_PAYMENT') {
      const taken = (err.details as { takenSatang?: unknown } | undefined)?.takenSatang;
      return { ok: false, message: cancelSettlementTakenRefusal(typeof taken === 'number' ? taken : null) };
    }
    return { ok: false, message: failureOf(err).message };
  }
  try {
    const answer = (await partiesApi.detail(branchId, args.party.id)) as PartyDetailAnswer;
    return { ok: true, party: toOtoEvent(answer.event, args.party.branchId) as unknown as PartyBooking };
  } catch {
    return { ok: true, party: null };
  }
}

/** What staff confirmed on the Settle form. */
export interface PartySettleForm {
  kids: number;
  adults: number;
  socksGiven: number;
  addOnIds: string[];
  entertainmentIds: string[];
}

/**
 * SCRUM-1139: `status` is the platform's answer when it gave one — 409 when it
 * refused to price these counts (no package, a guest the package names no
 * price for), in its own words — and absent when nothing answered.
 */
export type PartySettlePreviewOutcome =
  | { ok: true; quote: PartySettleQuote }
  /** SCRUM-1200 — `unanswered`: nothing answered (no connection), so the same ask may go again. */
  | { ok: false; message: string; code?: string; status?: number; unanswered?: true };

/** The settlement's figures as the platform prices them — never the till's own arithmetic. */
export async function previewSettlementOnPlatform(args: {
  party: Pick<PartyBooking, 'id' | 'branchId'>;
  form: PartySettleForm;
  stationId?: string | null;
  /** SCRUM-1200 — a screen that leaves stops its ask. */
  signal?: AbortSignal;
  /**
   * SCRUM-1218 — asked for the party's bill, not for Settle party: priced without the party
   * day's door rule (children with no adult). Settle party's form never asks so.
   */
  bill?: boolean;
}): Promise<PartySettlePreviewOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED };
  try {
    const answer = await partiesApi.settlePreview(
      args.party.id,
      {
        branchId,
        ...(partyStationAsked(args.stationId) ? { stationId: args.stationId! } : {}),
        ...args.form,
        ...(args.bill ? { bill: true as const } : {}),
      },
      args.signal,
    );
    return { ok: true, quote: answer.quote };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
      ...(err instanceof ApiError ? { code: err.code, status: err.status } : {}),
      ...(err instanceof NetworkError ? { unanswered: true as const } : {}),
    };
  }
}

/**
 * SCRUM-1139 — A SETTLED PARTY'S SALE AS ITS RECEIPT HAS IT, for the party
 * page's bill: each tender the till took on it, in the order taken, in the
 * till's own word for it (`partyTenderLabel`) — the deposit aside, which the
 * settlement names itself — and each refund made of it, with the deposit it
 * left with the party and whether all of it has gone back yet. Read through
 * History's own read of a sale (`GET /sales/:id`). Null when it could not be
 * read: the page then shows the settlement's own figures.
 */
export interface PartySettlementSaleRead {
  saleId: string;
  tenders: { label: string; amountSatang: number }[];
  refunds: { number: string; amountSatang: number; retainedDepositSatang: number; givenBack: boolean }[];
}

/**
 * A tender's word on the party page: the word History's Sale detail gives it
 * (`METHOD_LABEL`, `components/history/SaleDetail.tsx`), with a card's last
 * four as the receipt prints them ("Card •••• 4242"). Cash and card read as
 * the receipt reads them. The sale read carries the tender's kind, not the
 * code the park configured for it, so a receipt that prints a configured
 * name (PromptPay, a bank transfer) is named by its kind here: QR, Other.
 */
const PARTY_TENDER_WORD: Record<PaymentAttemptView['method'], string> = {
  cash: 'Cash',
  card: 'Card',
  qr: 'QR',
  wallet: 'Credit',
  voucher: 'Voucher',
  transfer: 'Transfer',
  other: 'Other',
};

export function partyTenderLabel(a: { method: string; last4?: string | null }): string {
  const word = PARTY_TENDER_WORD[a.method as PaymentAttemptView['method']] ?? receiptTenderLabel({ method: a.method, last4: null });
  return a.last4 ? `${word} •••• ${a.last4}` : word;
}

/** The sale read's answer, read defensively: null for anything that is not this sale's detail. */
export function partySettlementSaleOf(saleId: string, answer: unknown): PartySettlementSaleRead | null {
  if (!answer || typeof answer !== 'object') return null;
  const { sale, attempts, refunds } = answer as { sale?: { id?: unknown }; attempts?: unknown; refunds?: unknown };
  if (!Array.isArray(attempts)) return null;
  if (sale?.id !== undefined && sale.id !== saleId) return null;
  const tenders = attempts.flatMap((row) => {
    const a = (row ?? {}) as Partial<PaymentAttemptView>;
    if (a.partyDeposit || typeof a.method !== 'string' || typeof a.amountSatang !== 'number') return [];
    if (!a.status || !PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status)) return [];
    return [{ label: partyTenderLabel({ method: a.method, last4: a.last4 ?? null }), amountSatang: a.amountSatang }];
  });
  const given = Array.isArray(refunds) ? refunds : [];
  return {
    saleId,
    tenders,
    refunds: given.flatMap((row) => {
      const r = (row ?? {}) as {
        number?: unknown;
        amountSatang?: unknown;
        retainedPartyDepositSatang?: unknown;
        pending?: unknown;
        tenderAllocation?: unknown;
      };
      if (typeof r.number !== 'string' || typeof r.amountSatang !== 'number') return [];
      const kept = typeof r.retainedPartyDepositSatang === 'number' ? r.retainedPartyDepositSatang : 0;
      // A slice still at the terminal or the gateway, or refused there, has not gone back yet.
      const slices = Array.isArray(r.tenderAllocation) ? r.tenderAllocation : [];
      const givenBack = r.pending !== true && slices.every((s) => (s as { status?: unknown } | null)?.status === 'done');
      return [{ number: r.number, amountSatang: r.amountSatang, retainedDepositSatang: kept, givenBack }];
    }),
  };
}

/** `GET /sales/:id` for a party's settlement sale: what it took and what was refunded. */
export async function readSettlementSaleOnPlatform(saleId: string): Promise<PartySettlementSaleRead | null> {
  try {
    // History's own read of the sale (`getSale`), read defensively: no second call site for one route.
    return partySettlementSaleOf(saleId, await getSale(saleId));
  } catch {
    return null;
  }
}

/** The ids one press of Confirm is made under: kept for its retries, new for another press. */
export interface PartySettleIds {
  settlementId: string;
  saleId: string;
  actionId: string;
}

export type PartySettleOutcome =
  | { ok: true; answer: PartySettleAnswer }
  | { ok: false; message: string; retryable: boolean; code?: string; details?: unknown };

/** `POST /parties/:id/settle`: the party rung up as one sale, the deposit on it, the balance to take. */
export async function settlePartyOnPlatform(args: {
  party: Pick<PartyBooking, 'id' | 'branchId'>;
  form: PartySettleForm;
  stationId: string;
  expectedTotalSatang: number;
  ids: PartySettleIds;
}): Promise<PartySettleOutcome> {
  const branchId = apiBranchIdForSlug(args.party.branchId);
  if (!branchId) return { ok: false, message: EVENTS_NOT_LINKED, retryable: false };
  try {
    const answer = await partiesApi.settle(args.party.id, {
      branchId,
      stationId: args.stationId,
      settlementId: args.ids.settlementId,
      saleId: args.ids.saleId,
      actionId: args.ids.actionId,
      expectedTotalSatang: args.expectedTotalSatang,
      ...args.form,
    });
    return { ok: true, answer };
  } catch (err) {
    const failure = failureOf(err);
    return err instanceof ApiError ? { ...failure, code: err.code, details: err.details } : failure;
  }
}
