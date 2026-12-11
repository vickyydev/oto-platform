import { billForNewCharge, paymentBillOf } from "./party-additional-bills";
import { issueAdditionalBillReceipt, type AdditionalBillReceiptOutcome } from './party-additional-bill-receipt';
import { assertPartyDepositHistory } from './party-deposit-balance';
import { partyBandOf } from './party-guest-order-read';
import { partyOrderTicketNotesOf, queuePartyOrderTickets } from './party-order-tickets';
import { and, asc, eq, inArray, ne, notInArray, or, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { branch, partyCharge, partyEdit, partyPayment, paymentAttempt, station, type Db } from '@oto/db';
import {
  CARD_REFERENCE_REQUIRED,
  cardReferenceOf,
  PARTY_DEPOSIT_BELOW_PAID,
  PARTY_DEPOSIT_EDIT_REFUSED,
  PARTY_EDITABLE_FIELDS,
  PARTY_MONEY_EDIT_FIELDS,
  PARTY_PATCH_ENVELOPE,
  PARTY_PAYMENT_NOT_TAKEN,
  PARTY_TENDER_ROUTED,
  isHandConfirmedCard,
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  PAYMENT_ATTEMPT_TERMINAL_STATUSES,
  STATION_QR_DISABLED,
  CUSTOM_PARTY_REFUSALS,
  businessDate,
  isPaymentReversalPending,
  namesPartyMoney,
  normalizePhone,
  parseDayStart,
  partyDepositBelowPaidWords,
  stationPaymentRoutes,
  type EventDetailAnswer,
  type EventView,
  type PartyChargeBody,
  type PartyEditFields,
  type PartyPatchBody,
  type PartyPaymentBody,
  type PartyStoredEditFields,
  type PartyTenderBody,
  type PartyWriteAnswer,
} from '@oto/shared';
import type { Env } from '../env';
import { AppError, errors } from '../lib/errors';
import type { BranchReach } from './access-control';
import { audit } from './audit';
import { eventByIdWithSeam } from './events';
import { linksOfEvents } from './event-writes';
import { recordRun } from './ops';
import { OtoAppSeamNotGrantedError, getBranchEvent, getEventPackage, type SeamEvent } from './otoapp-events';
import {
  DIRECTORY_NOT_CONFIGURED,
  type DirectoryEventEditAnswer,
  type DirectoryEventEditFields,
  type DirectoryOutcome,
  type OtoAppDirectory,
} from './otoapp-directory';
import {
  billOfParty,
  editStillShown,
  lockParty,
  overlayPartyEdits,
  paidDepositFloorOf,
  partyFieldsOf,
  partyLedgersOf,
} from './party-tab';
import { openAttempt, settleAttempt, tenderMethodOf } from './payments/attempt';
import { resolveDrawerKick, type DrawerKick } from './payments/drawer';
import { openQrAttempt } from './payments/gateway';
import type { StartPaymentResult } from './payments/routing';
import { readAttempt, sendTenderToTerminal, type TenderActor } from './payments/terminal';
import type { ActorContext } from './sale';
import { withTx, type Exec, type OpContext, type Tx } from './tx';

/**
 * S2-20 E4 — THE PARTY TAB (SCRUM-217; plan
 * docs/progress/plans/events-kiosk/PLAN.md §3, §4, §8, §10, the E4 row of §9
 * and Q3's default).
 *
 * The ports of the prototype's three party mutators (mockApi.ts 3874-3966):
 *
 *   - `updateParty` → `PATCH /parties/:id`. The till edits the party's own
 *     fields; its identity, its branch and the two POS ledgers are protected
 *     and never change through an edit (H12). The edit is the OTO App's to
 *     keep (C10), so it is recorded here (`pos.party_edit`), committed, and
 *     then written back through the app's directory API under the edit's own
 *     id — an `ops_run` of kind `integration` named `otoapp:party.update`,
 *     retried from the Failures page like a child's write-back (E2);
 *   - `addPartyExtraCharge` → `POST /parties/:id/charges`. A ledger entry and
 *     nothing more (Q3): no sale, no kitchen ticket, no stock, no bands. Its
 *     total is never negative;
 *   - `addPartyPayment` → `POST /parties/:id/payments`. Real money, recorded
 *     through the tender machine (`openAttempt` then `settleAttempt`, the
 *     path every tender takes) with no sale behind it — it is not a sale of
 *     goods (Q3). Whole baht, capped at the outstanding balance and refused
 *     at ฿0; the cap is worked out inside the transaction under the party's
 *     lock, so two tills cannot both take the last of a balance (H11). End of
 *     Day counts it on its own `party_prepay` line, on the day it is taken,
 *     when the party is held that day — the party's day worked out when End
 *     of Day is read, as the prototype's `getPartiesForDate` does — and never
 *     on the cash, card or QR line (H10).
 *
 * Every write is keyed by the id the till minted (the charge's, the payment's,
 * the edit's): the same id again answers what it made, and writes nothing.
 * The party is read through the seam (`otoapp-events.ts`) and nothing else:
 * this file names no OTO App table and no view (H1).
 */

/** The ops run every party write-back is recorded under — the Failures page's name for it. */
export const PARTY_UPDATE_RUN = 'otoapp:party.update';

/** What the routes hand the services. */
export interface PartyDeps {
  db: Db;
  directory: OtoAppDirectory;
  log?: FastifyBaseLogger;
}

export interface BranchClock {
  id: string;
  timezone: string;
  dayStartMinutes: number;
}

export async function branchClockOf(db: Exec, operatorId: string, branchId: string): Promise<BranchClock> {
  const [row] = await db
    .select({ id: branch.id, timezone: branch.timezone, dayStart: branch.businessDayStart })
    .from(branch)
    .where(and(eq(branch.id, branchId), eq(branch.operatorId, operatorId)))
    .limit(1);
  if (!row) throw errors.notFound('Branch not found');
  return { id: row.id, timezone: row.timezone, dayStartMinutes: parseDayStart(row.dayStart) };
}

/** The seam installed but not granted: a fault to say, as the read routes say it. */
export async function seamRead<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (err) {
    if (err instanceof OtoAppSeamNotGrantedError) {
      throw new AppError(503, 'EVENTS_SEAM_NOT_GRANTED', err.message, { missing: err.missing });
    }
    throw err;
  }
}

const partyNotFound = () => errors.notFound('Party not found');

/** The branch's party, from the seam; 404 for anything that is not one of its parties. */
export async function partyOf(db: Exec, branchId: string, partyId: string): Promise<SeamEvent> {
  const event = await seamRead(() => getBranchEvent(db, { branchId, eventId: partyId }));
  if (!event || event.type !== 'party') throw partyNotFound();
  return event;
}

/** Where it was done — checked inside the caller's operator and at this branch. */
export async function stationAt(db: Exec, operatorId: string, branchId: string, stationId: string | undefined) {
  if (!stationId) return null;
  const [row] = await db
    .select()
    .from(station)
    .where(and(eq(station.id, stationId), eq(station.operatorId, operatorId)))
    .limit(1);
  if (!row || row.archivedAt) throw errors.notFound('Station not found');
  if (row.branchId !== branchId) throw errors.badRequest('That station belongs to another branch');
  return row;
}

/**
 * The party as the till sees it, with its bill — read inside a write's
 * transaction, after the party's lock, so what the cap is measured against is
 * what was committed before this write and nothing can land in between.
 * `confirmed` is the party as the OTO App holds it, without the till's edits
 * it has not taken: what a record that outlives a refused edit is keyed by.
 */
export async function liveBill(tx: Exec, branchId: string, partyId: string) {
  const confirmed = await partyOf(tx, branchId, partyId);
  const ledgers = (await partyLedgersOf(tx, { branchId, eventIds: [confirmed.id] })).get(confirmed.id)!;
  if (ledgers.depositHistory) assertPartyDepositHistory(ledgers.depositHistory);
  const party = overlayPartyEdits(confirmed, ledgers.edits);
  const walkUps = (await linksOfEvents(tx, { branchId, eventIds: [confirmed.id] }))
    .filter((l) => l.billing === 'party_tab')
    .reduce((sum, l) => sum + l.priceSnapshotSatang, 0);
  return { party, confirmed, ledgers, bill: billOfParty(party, walkUps, ledgers) };
}

/** The balance a wristband discard may remove from the main tab at this instant. */
export async function bandDiscardBalance(db: Exec, branchId: string, eventId: string) {
  const { bill } = await liveBill(db, branchId, eventId);
  const waiting = (await waitingOn(db, branchId, eventId)).filter(attempt => (attempt.additionalBillId ?? null) === null);
  const reservedSatang = [...waiting, ...await depositQrsWaiting(db, branchId, eventId)].reduce((sum, a) => sum + a.amountSatang, 0);
  return { outstandingSatang: bill.outstandingSatang, reservedSatang };
}

export function bandChargeState(price: number, balance: Awaited<ReturnType<typeof bandDiscardBalance>>) {
  if (price <= 0 || price > balance.outstandingSatang) return 'paid';
  return price <= balance.outstandingSatang - balance.reservedSatang ? 'unpaid' : 'payment_waiting';
}

/** `GET /parties/:id` — the party with its bill, its ledgers and the till's edit stamp. */
export async function getParty(
  db: Exec,
  q: { operatorId: string; branchId: string; partyId: string; date?: string; now: Date },
): Promise<EventDetailAnswer> {
  return (await getPartyWithSeam(db, q)).answer;
}

/**
 * The same read, with the party as the OTO App's view holds it (`partyOf`'s
 * answer), so the party page's first read prices it without reading the view
 * again (SCRUM-1200).
 */
export async function getPartyWithSeam(
  db: Exec,
  q: { operatorId: string; branchId: string; partyId: string; date?: string; now: Date },
): Promise<{ answer: EventDetailAnswer; seam: SeamEvent }> {
  const read = await eventByIdWithSeam(db, {
    operatorId: q.operatorId,
    branchId: q.branchId,
    eventId: q.partyId,
    date: q.date,
    now: q.now,
  }).catch((err: unknown) => {
    // The events read says "Event not found"; at this address it is a party.
    if (err instanceof AppError && err.statusCode === 404 && err.message === 'Event not found') throw partyNotFound();
    throw err;
  });
  if (read.answer.event.type !== 'party') throw partyNotFound();
  return read;
}

async function partyNow(db: Exec, actor: ActorContext, branchId: string, partyId: string): Promise<EventView> {
  return (await getParty(db, { operatorId: actor.operatorId, branchId, partyId, now: new Date() })).event;
}

// --- Charges ---------------------------------------------------------------------

/**
 * `POST /parties/:id/charges` — `addPartyExtraCharge`: extra tickets or F&B on
 * the party's tab. A ledger entry: nothing is sold, printed for the kitchen,
 * taken from stock or banded. The total is clamped at ฿0, never negative.
 * SCRUM-1200 — the one exception is a guest's order the food station charges
 * with the guest's band: its kitchen and bar items get their tickets
 * (`party-order-tickets.ts`).
 */
export async function chargeParty(
  deps: PartyDeps,
  ctx: OpContext,
  actor: ActorContext,
  partyId: string,
  body: PartyChargeBody,
  now: Date = new Date(),
): Promise<PartyWriteAnswer> {
  const db = deps.db;
  const clock = await branchClockOf(db, actor.operatorId, body.branchId);
  await actor.assertBranchAllowed?.(clock.id);
  const event = await partyOf(db, clock.id, partyId);

  const replay = async (row: typeof partyCharge.$inferSelect): Promise<PartyWriteAnswer> => {
    if (row.operatorId !== actor.operatorId || row.otoappEventId !== event.id) {
      throw errors.conflict('CHARGE_ID_IN_USE', 'That charge id already belongs to another charge', { chargeId: row.id });
    }
    await actor.assertBranchAllowed?.(row.branchId);
    const party = await partyNow(db, actor, row.branchId, event.id);
    const charge = party.party?.charges?.find((c) => c.id === row.id);
    // SCRUM-1200 — a retried guest order says again why a ticket of it did not print.
    const notes = row.bandId ? await partyOrderTicketNotesOf(db, row) : [];
    return { replayed: true, party, ...(charge ? { charge } : {}), ...(notes.length > 0 ? { receiptNotes: notes } : {}) };
  };

  const [prior] = await db.select().from(partyCharge).where(eq(partyCharge.id, body.chargeId)).limit(1);
  if (prior) return replay(prior);
  if (event.archived) throw errors.conflict('EVENT_ARCHIVED', 'This party has been archived in the OTO App');
  const at = await stationAt(db, actor.operatorId, clock.id, body.stationId);
  const total = Math.max(0, body.totalSatang);
  const actionId = body.actionId ?? null;
  // SCRUM-1200 — a guest's order taken against their party wristband at the
  // food counter: the band must be one of this party's, still active.
  const bandId = body.bandId
    ? (await partyBandOf(db, {
        operatorId: actor.operatorId,
        branchId: clock.id,
        eventId: event.id,
        bandId: body.bandId,
        // Only on the party's own day, and never on a cancelled or completed party.
        day: { event, today: businessDate(now, clock.timezone, clock.dayStartMinutes) },
      })).id
    : null;

  const done: { raced: typeof partyCharge.$inferSelect | null; notes: string[] } = { raced: null, notes: [] };
  await withTx(db, ctx, 'party.charge', async (tx) => {
    await lockParty(tx, event.id);
    const [again] = await tx.select().from(partyCharge).where(eq(partyCharge.id, body.chargeId)).limit(1);
    if (again) {
      done.raced = again;
      return undefined;
    }
    const ledgers = (await partyLedgersOf(tx, { branchId: clock.id, eventIds: [event.id] })).get(event.id)!;
    const additionalBillId = ledgers.settlement?.state === 'settled'
      ? await billForNewCharge(tx, { operatorId: actor.operatorId, branchId: clock.id, eventId: event.id, mainSettlementId: ledgers.settlement.id, chargeId: body.chargeId, bills: ledgers.additionalBills ?? [], now })
      : null;
    await tx.insert(partyCharge).values({
      id: body.chargeId,
      additionalBillId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      otoappEventId: event.id,
      kind: body.kind,
      // The bill's lines as they always were: where an item is made and its
      // kitchen note go to the guest order's tickets, not onto the charge.
      items: body.items.map(({ name, qty, lineTotalSatang }) => ({ name, qty, lineTotalSatang })),
      totalSatang: total,
      accountId: actor.accountId,
      stationId: at?.id ?? null,
      boxId: at?.boxId ?? null,
      actionId,
      bandId,
      chargedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      action: 'party.charge',
      entityType: 'party_charge',
      entityId: body.chargeId,
      actionId,
      requestId: actor.requestId,
      // The station and box ride in the row's detail (plan §10): the audit
      // table has no column for either.
      after: {
        eventId: event.id,
        kind: body.kind,
        totalSatang: total,
        ...(total !== body.totalSatang ? { requestedTotalSatang: body.totalSatang } : {}),
        items: body.items.length,
        stationId: at?.id ?? null,
        boxId: at?.boxId ?? null,
        ...(bandId ? { bandId } : {}),
      },
    });
    // SCRUM-1200 — a guest's order taken at the food station (the charge has a
    // band) is a live food order: its kitchen and bar items print as a food
    // sale's do, once. A charge from the party page has no band and prints
    // nothing, as before.
    if (bandId) {
      // SCRUM-1200 — and the food station is told when a ticket did not go to a printer.
      ({ notes: done.notes } = await queuePartyOrderTickets(tx, {
        charge: { id: body.chargeId, operatorId: actor.operatorId, branchId: clock.id, bandId, items: body.items },
        party: { title: event.title, bookingNumber: event.bookingNumber ?? null },
        orderNote: body.orderNote ?? null,
        stationRow: at,
        timezone: clock.timezone,
        actor: { accountId: actor.accountId, operatorId: actor.operatorId, requestId: actor.requestId },
        actionId,
        now,
      }));
    }
    return undefined;
  });
  if (done.raced) return replay(done.raced);

  const party = await partyNow(db, actor, clock.id, event.id);
  const charge = party.party?.charges?.find((c) => c.id === body.chargeId);
  return { replayed: false, party, ...(charge ? { charge } : {}), ...(done.notes.length > 0 ? { receiptNotes: done.notes } : {}) };
}

// --- Payments --------------------------------------------------------------------

/**
 * What is still waiting for an answer on this party: a QR on the display, a card
 * on the terminal. Not on the bill, because it has not been taken, and not
 * available to take again, because it may be. Read under the party's lock.
 */
export async function waitingOn(tx: Exec, branchId: string, eventId: string) {
  const attempts = await tx
    .select({
      attemptId: paymentAttempt.id,
      paymentId: partyPayment.id,
      stationId: partyPayment.stationId,
      amountSatang: paymentAttempt.amountSatang,
      status: paymentAttempt.status,
      payload: paymentAttempt.payload,
      additionalBillId: partyPayment.additionalBillId,
    })
    .from(partyPayment)
    .innerJoin(paymentAttempt, eq(paymentAttempt.id, partyPayment.paymentAttemptId))
    .where(and(eq(partyPayment.branchId, branchId), eq(partyPayment.otoappEventId, eventId)));
  return attempts.filter(
    (a) =>
      !PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status) &&
      (!PAYMENT_ATTEMPT_TERMINAL_STATUSES.includes(a.status) || isPaymentReversalPending(a.payload)),
  );
}

/**
 * The QR deposits on this party still waiting for the gateway: not a deposit
 * yet, and not room another deposit, the balance or a settlement may take
 * meanwhile. A QR deposit has no `pos.party_payment` row until the gateway
 * confirms it, so `waitingOn` never sees one.
 */
export async function depositQrsWaiting(tx: Exec, branchId: string, eventId: string, exceptAttemptId?: string) {
  const rows = await tx
    .select({
      id: paymentAttempt.id,
      amountSatang: paymentAttempt.amountSatang,
      stationId: paymentAttempt.stationId,
      status: paymentAttempt.status,
      paymentId: sql<string>`${paymentAttempt.payload}->>'partyPaymentId'`,
    })
    .from(paymentAttempt)
    .where(
      and(
        eq(paymentAttempt.branchId, branchId),
        notInArray(paymentAttempt.status, [...PAYMENT_ATTEMPT_TERMINAL_STATUSES]),
        sql`${paymentAttempt.payload}->>'partyDepositQr' = 'true'`,
        sql`${paymentAttempt.payload}->>'partyEventId' = ${eventId}`,
      ),
    );
  return rows.filter((r) => r.id !== exceptAttemptId);
}

/**
 * Refused while a QR deposit on the party is still waiting: once it is paid it
 * is the deposit, so a balance or a settlement taken meanwhile would take that
 * money twice. Not `PAYMENT_IN_FLIGHT`: the balance screen cannot finish a
 * deposit's QR, the deposit window can.
 */
export function depositQrWaitingRefusal(
  waiting: Awaited<ReturnType<typeof depositQrsWaiting>>,
  details: Record<string, unknown> = {},
): AppError {
  return errors.conflict(
    'PARTY_DEPOSIT_QR_WAITING',
    'A deposit QR on this party is still waiting to be paid. Open Take a deposit and finish or cancel that QR first. Nothing was taken.',
    {
      ...details,
      depositQrSatang: waiting.reduce((sum, a) => sum + a.amountSatang, 0),
      depositQrs: waiting.map((a) => ({ attemptId: a.id, paymentId: a.paymentId, stationId: a.stationId, status: a.status })),
    },
  );
}

/**
 * The amount one press takes, under the party's lock: the balance the till
 * showed still stands, the prototype's whole baht capped at what is outstanding,
 * and none of it spoken for by a tender still waiting for its answer.
 */
async function assessPayment(
  tx: Exec,
  branchId: string,
  eventId: string,
  body: { amountSatang: number; expectedOutstandingSatang?: number | undefined; additionalBillId?: string | undefined },
) {
  const { confirmed, bill: wholeBill, ledgers } = await liveBill(tx, branchId, eventId);
  const additional = paymentBillOf(ledgers.additionalBills ?? [], body.additionalBillId);
  const bill = additional ? { ...wholeBill, outstandingSatang: additional.outstandingSatang } : wholeBill;
  if (body.expectedOutstandingSatang !== undefined && body.expectedOutstandingSatang !== bill.outstandingSatang) {
    throw errors.conflict(
      'PARTY_BALANCE_CHANGED',
      `The balance changed to ฿${(bill.outstandingSatang / 100).toLocaleString('en-US')} since it was shown — nothing was taken. Check the bill and take the payment again.`,
      { outstandingSatang: bill.outstandingSatang },
    );
  }
  // `Math.min(Math.floor(amount), outstanding)` (addPartyPayment), in satang.
  const requested = additional ? body.amountSatang : body.amountSatang - (body.amountSatang % 100);
  const amount = Math.min(requested, bill.outstandingSatang);
  if (amount <= 0) {
    throw bill.outstandingSatang <= 0
      ? errors.conflict('PARTY_NOTHING_OWED', 'This party is fully paid — nothing was taken', {
          outstandingSatang: bill.outstandingSatang,
        })
      : errors.badRequest('A party payment is whole baht, at least ฿1', { amountSatang: body.amountSatang });
  }
  const waiting = (await waitingOn(tx, branchId, eventId)).filter((attempt) => (attempt.additionalBillId ?? null) === (body.additionalBillId ?? null));
  // A QR deposit still waiting is reserved too: once paid it is the deposit, so the balance waits for it.
  const depositQrs = body.additionalBillId ? [] : await depositQrsWaiting(tx, branchId, eventId);
  if (depositQrs.length > 0) {
    throw depositQrWaitingRefusal(depositQrs, {
      reservedSatang: [...waiting, ...depositQrs].reduce((sum, a) => sum + a.amountSatang, 0),
      outstandingSatang: bill.outstandingSatang,
    });
  }
  const reserved = waiting.reduce((sum, a) => sum + a.amountSatang, 0);
  if (reserved > 0 && amount > bill.outstandingSatang - reserved) {
    // Named, so the counter that opened it can bring it back after a reload, and
    // any counter one waiting for a person, whose answer can come from anywhere.
    throw errors.conflict(
      'PAYMENT_IN_FLIGHT',
      'A payment on this party is still waiting for an answer. Resolve it before charging this balance again.',
      {
        reservedSatang: reserved,
        outstandingSatang: bill.outstandingSatang,
        waiting: waiting.map((a) => ({
          attemptId: a.attemptId,
          paymentId: a.paymentId,
          stationId: a.stationId,
          status: a.status,
        })),
      },
    );
  }
  return { confirmed, bill, amount };
}

export interface PartyPaymentResult {
  answer: PartyWriteAnswer;
  /** The drawer a cash payment opens, once it has committed. */
  drawerKick: DrawerKick | null;
}

/**
 * `POST /parties/:id/payments` — `addPartyPayment`: money against the party's
 * balance, through the tender machine.
 *
 * The prototype's rules, kept: whole baht (the amount is floored), capped at
 * what is outstanding, refused when that leaves ฿0, any configured tender. The
 * cap is measured inside the transaction, under the party's lock, against the
 * party as committed (H11). A till that says what balance it showed
 * (`expectedOutstandingSatang`) and finds it moved is refused with nothing
 * taken, rather than recording less than it collected.
 *
 * The money is a `pos.payment_attempt` opened and settled as the counter's
 * tender always is, with no sale — so it is in the trading day's money, the
 * card terminal's batch reconciliation and the drawer, but in no sale, no
 * receipt and no VAT line (Q3). SCRUM-1002 ruling 1: a payment that pays an
 * ADDITIONAL bill off gives that bill its own receipt — its payments become
 * the tenders of a sale of its lines (`party-additional-bill-receipt.ts`) —
 * and ruling 2 counts an additional bill's money on its tender's line on End
 * of Day, never on the party line. Its trading day is the branch's business day
 * when it is taken. WHICH PARTY'S DAY it counts on is End of Day's to work
 * out when the day is read (`end-of-day.ts`, the prototype's
 * `getPartiesForDate`): the party's date as the OTO App holds it then, so a
 * party moved after it was paid takes its money's line with it. The date the
 * app held when the money was taken is kept on the row and in the audit as a
 * record of that moment only; nothing counts by it.
 *
 * THIS ROUTE'S CALL COUNTS AS CONFIRMATION THAT THE MONEY WAS TAKEN (SCRUM-732).
 * That is so of cash in the drawer, of a tender recorded by hand, and of a card
 * the staff member confirmed approved on the card machine (SCRUM-1224,
 * `staffConfirmed`) or keyed its slip's approval code in. A QR, or a card
 * neither confirmed nor keyed in, is refused here:
 * it goes by `startPartyTender`, and this route then answers what it took, under
 * the same payment id, once it really has.
 */
export async function payParty(
  deps: PartyDeps,
  ctx: OpContext,
  actor: ActorContext,
  partyId: string,
  body: PartyPaymentBody,
  now: Date = new Date(),
): Promise<PartyPaymentResult> {
  const db = deps.db;
  const clock = await branchClockOf(db, actor.operatorId, body.branchId);
  await actor.assertBranchAllowed?.(clock.id);
  const event = await partyOf(db, clock.id, partyId);

  const replay = async (row: typeof partyPayment.$inferSelect): Promise<PartyPaymentResult> => {
    if (row.operatorId !== actor.operatorId || row.otoappEventId !== event.id || (row.additionalBillId ?? null) !== (body.additionalBillId ?? null)) {
      throw errors.conflict('PAYMENT_ID_IN_USE', 'That payment id already belongs to another payment', {
        paymentId: row.id,
      });
    }
    await actor.assertBranchAllowed?.(row.branchId);
    const [attempt] = await db
      .select({ status: paymentAttempt.status })
      .from(paymentAttempt)
      .where(eq(paymentAttempt.id, row.paymentAttemptId))
      .limit(1);
    if (!attempt || !PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(attempt.status)) {
      throw errors.conflict(PARTY_PAYMENT_NOT_TAKEN.code, PARTY_PAYMENT_NOT_TAKEN.message, {
        paymentId: row.id,
        status: attempt?.status ?? null,
      });
    }
    // SCRUM-1002 — a QR or a card answered later may have paid an additional bill
    // off: its receipt is issued now if nothing issued it when the money landed.
    // Once only, whichever gets there first (`issueAdditionalBillReceipt`).
    const receipt = row.additionalBillId
      ? await withTx(db, { ...ctx, idempotency: undefined }, 'party.additional_bill_receipt', async (tx) => {
          await lockParty(tx, event.id);
          return issueAdditionalBillReceipt(tx, {
            operatorId: actor.operatorId,
            branchId: row.branchId,
            eventId: event.id,
            billId: row.additionalBillId!,
            accountId: row.accountId ?? actor.accountId,
            stationId: row.stationId ?? body.stationId,
            title: event.title,
            ...(actor.requestId ? { requestId: actor.requestId } : {}),
            now: new Date(),
          });
        })
      : null;
    const party = await partyNow(db, actor, row.branchId, event.id);
    const payment = party.party?.payments?.find((p) => p.id === row.id);
    // The drawer opened on the first answer; a retry must not open it again.
    return {
      answer: { replayed: true, party, ...(payment ? { payment } : {}), ...receiptNotesOf(receipt) },
      drawerKick: null,
    };
  };

  const [prior] = await db.select().from(partyPayment).where(eq(partyPayment.id, body.paymentId)).limit(1);
  if (prior) return replay(prior);
  if (event.archived) throw errors.conflict('EVENT_ARCHIVED', 'This party has been archived in the OTO App');
  const counter = await stationAt(db, actor.operatorId, clock.id, body.stationId);
  if (!counter) throw errors.badRequest('A payment is taken at a counter: name the station');
  const tradingDay = businessDate(now, clock.timezone, clock.dayStartMinutes);
  const actionId = body.actionId ?? null;

  const done: {
    raced: typeof partyPayment.$inferSelect | null;
    drawerKick: DrawerKick | null;
    receipt: AdditionalBillReceiptOutcome | null;
  } = {
    raced: null,
    drawerKick: null,
    receipt: null,
  };
  await withTx(db, ctx, 'party.payment', async (tx) => {
    await lockParty(tx, event.id);
    const [again] = await tx.select().from(partyPayment).where(eq(partyPayment.id, body.paymentId)).limit(1);
    if (again) {
      done.raced = again;
      return undefined;
    }

    const { confirmed, bill, amount } = await assessPayment(tx, clock.id, event.id, body);
    // The party's day as the OTO App holds it as the money is taken — a record
    // of the moment (the row's `party_date`, the audit's `partyDate`). End of
    // Day does not read it: it works the party's day out when the day is read.
    const partyDate = confirmed.startDate;

    const tender = body.tender;
    const method = await tenderMethodOf(tx, actor.operatorId, tender.method, tender.kind);
    // SCRUM-1224 — a card is recorded here once the staff member confirmed it (or keyed its slip in).
    const handCard = method === 'card' && isHandConfirmedCard(tender);
    if (method === 'qr' || (method === 'card' && !handCard)) {
      throw errors.conflict(PARTY_TENDER_ROUTED.code, PARTY_TENDER_ROUTED.message, { method });
    }
    // SCRUM-1238 — and only with the reference number from the card machine's payment receipt.
    if (handCard && !cardReferenceOf(tender.approvalCode)) {
      throw new AppError(400, CARD_REFERENCE_REQUIRED.code, CARD_REFERENCE_REQUIRED.message);
    }
    let changeSatang: number | null = null;
    if (tender.tenderedSatang !== undefined) {
      if (method !== 'cash') throw errors.badRequest('Only cash is handed over: send what was tendered with a cash payment only');
      if (tender.tenderedSatang < amount) {
        throw errors.badRequest('The cash taken is less than the amount being paid, so this would leave negative change', {
          amountSatang: amount,
          tenderedSatang: tender.tenderedSatang,
        });
      }
      changeSatang = tender.tenderedSatang - amount;
    }

    // The tender machine's own two steps, as a counter's tender always takes
    // them: opened, then settled — money taken at the counter is paid as it is
    // recorded. Keyed by the payment's id, so it cannot be written twice.
    const opened = await openAttempt(tx, {
      saleId: null,
      operatorId: actor.operatorId,
      branchId: clock.id,
      stationId: counter.id,
      businessDate: tradingDay,
      method,
      methodCode: tender.method,
      amountSatang: amount,
      ...(tender.tenderedSatang === undefined ? {} : { tenderedSatang: tender.tenderedSatang, changeSatang }),
      actionId: `party-payment:${body.paymentId}`,
      payload: {
        partyPayment: true,
        partyEventId: event.id,
        partyPaymentId: body.paymentId,
        ...(tender.kind ? { kind: tender.kind } : {}),
        ...(tender.reference ? { reference: tender.reference } : {}),
        takenByAccountId: actor.accountId,
        ...(actionId ? { actionId } : {}),
        // A card confirmed by hand is the record of the money, as `recordManualTender` keeps it: who and when.
        ...(handCard
          ? {
              manual: {
                accountId: actor.accountId,
                at: now.toISOString(),
                ...(tender.reference ? { reference: tender.reference } : {}),
              },
            }
          : {}),
      },
    });
    await settleAttempt(tx, opened.id, {
      paidAt: now,
      ...(handCard
        ? { approvalCode: tender.approvalCode ?? null, tid: tender.tid ?? null, last4: tender.last4 ?? null }
        : {}),
    });
    await tx.insert(partyPayment).values({
      id: body.paymentId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      otoappEventId: event.id,
      paymentAttemptId: opened.id,
      additionalBillId: body.additionalBillId ?? null,
      partyDate,
      accountId: actor.accountId,
      stationId: counter.id,
      boxId: counter.boxId,
      actionId,
      createdAt: now,
      updatedAt: now,
    });
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      action: 'party.payment',
      entityType: 'party_payment',
      entityId: body.paymentId,
      actionId,
      requestId: actor.requestId,
      before: { outstandingSatang: bill.outstandingSatang },
      after: {
        eventId: event.id,
        amountSatang: amount,
        ...(amount !== body.amountSatang ? { requestedSatang: body.amountSatang } : {}),
        method: tender.method,
        kind: method,
        attemptId: opened.id,
        businessDate: tradingDay,
        partyDate,
        outstandingSatang: bill.outstandingSatang - amount,
        ...(tender.tenderedSatang === undefined ? {} : { tenderedSatang: tender.tenderedSatang, changeSatang }),
        stationId: counter.id,
        boxId: counter.boxId,
        // The card confirmed by hand, named here and on the attempt: there is no terminal answer behind it.
        ...(handCard
          ? {
              provider: 'manual',
              approvalCode: tender.approvalCode ?? null,
              tid: tender.tid ?? null,
              takenByAccountId: actor.accountId,
            }
          : {}),
      },
    });
    // Cash in the till opens the till (S2-10a O-4), once the money has committed.
    if (method === 'cash') {
      done.drawerKick = await resolveDrawerKick(tx, {
        stationRow: counter,
        saleId: null,
        attemptId: opened.id,
        actionId,
      });
    }
    // SCRUM-1002 ruling 1 — the press that pays an additional bill off gives it
    // its own receipt, in this transaction, at this counter. A part payment
    // leaves it open and spends no number; the money stands either way.
    if (body.additionalBillId) {
      done.receipt = await issueAdditionalBillReceipt(tx, {
        operatorId: actor.operatorId,
        branchId: clock.id,
        eventId: event.id,
        billId: body.additionalBillId,
        accountId: actor.accountId,
        stationId: counter.id,
        title: event.title,
        ...(actor.requestId ? { requestId: actor.requestId } : {}),
        now,
      });
    }
    return undefined;
  });
  if (done.raced) return replay(done.raced);

  const party = await partyNow(db, actor, clock.id, event.id);
  const payment = party.party?.payments?.find((p) => p.id === body.paymentId);
  return {
    answer: { replayed: false, party, ...(payment ? { payment } : {}), ...receiptNotesOf(done.receipt) },
    drawerKick: done.drawerKick,
  };
}

/** SCRUM-1002 — what the till says beside "Payment recorded": the receipt's printing notes, or why there is none. */
function receiptNotesOf(receipt: AdditionalBillReceiptOutcome | null): { receiptNotes?: string[] } {
  return receipt && receipt.notes.length > 0 ? { receiptNotes: receipt.notes } : {};
}

/** What opening a tender for a party needs beyond the party's own write. */
export interface PartyTenderDeps extends PartyDeps {
  env: Env;
  log: FastifyBaseLogger;
}

/**
 * `POST /parties/:id/payments/tender` — money against the balance through a
 * tender that answers later (SCRUM-732).
 *
 * The station's own routing decides, exactly as a sale's tender is routed
 * (`startPaymentTender`): a QR through the gateway or the terminal, a card on
 * the terminal, or nothing opened at all when the station keys cards in by hand.
 * It is the same `pos.payment_attempt` and the same `pos.party_payment` row a
 * counter's tender writes, opened and not settled, so it joins nothing until the
 * money lands: the bill, End of Day's party line and Performance all read only
 * attempts that were taken. While it waits, what it asked for is reserved
 * (`assessPayment`) so no other press can take the same balance twice.
 *
 * The same payment id again answers the same tender as it stands now.
 */
export async function startPartyTender(
  deps: PartyTenderDeps,
  ctx: OpContext,
  actor: ActorContext,
  partyId: string,
  body: PartyTenderBody,
  now: Date = new Date(),
): Promise<StartPaymentResult> {
  const db = deps.db;
  const clock = await branchClockOf(db, actor.operatorId, body.branchId);
  await actor.assertBranchAllowed?.(clock.id);
  const event = await partyOf(db, clock.id, partyId);
  const operationCtx = { ...ctx, idempotency: undefined };
  const tenderActor: TenderActor = {
    accountId: actor.accountId,
    operatorId: actor.operatorId,
    ...(actor.requestId ? { requestId: actor.requestId } : {}),
    assertBranchAllowed: async (id) => {
      await actor.assertBranchAllowed?.(id);
    },
  };

  const answerFor = async (row: typeof partyPayment.$inferSelect): Promise<StartPaymentResult> => {
    if (row.operatorId !== actor.operatorId || row.otoappEventId !== event.id || (row.additionalBillId ?? null) !== (body.additionalBillId ?? null)) {
      throw errors.conflict('PAYMENT_ID_IN_USE', 'That payment id already belongs to another payment', {
        paymentId: row.id,
      });
    }
    const read = await readAttempt(db, actor.operatorId, row.paymentAttemptId);
    const { bill, ledgers } = await liveBill(db, clock.id, event.id);
    const outstandingSatang = row.additionalBillId ? ledgers.additionalBills?.find((held) => held.id === row.additionalBillId)?.outstandingSatang ?? 0 : bill.outstandingSatang;
    return {
      route: read.route,
      attempt: read.attempt,
      replayed: true,
      outstandingSatang,
      qrPayload: read.qrPayload,
      qrImageUrl: read.qrImageUrl,
      expiresAt: read.expiresAt,
      expiryTimerMs: read.expiryTimerMs,
    };
  };

  const [prior] = await db.select().from(partyPayment).where(eq(partyPayment.id, body.paymentId)).limit(1);
  if (prior) return answerFor(prior);
  if (event.archived) throw errors.conflict('EVENT_ARCHIVED', 'This party has been archived in the OTO App');
  const counter = await stationAt(db, actor.operatorId, clock.id, body.stationId);
  if (!counter) throw errors.badRequest('A payment is taken at a counter: name the station');
  const tradingDay = businessDate(now, clock.timezone, clock.dayStartMinutes);
  const actionId = body.actionId ?? null;
  const routes = stationPaymentRoutes(counter.paymentRouting);
  const method = await tenderMethodOf(db, actor.operatorId, body.tender.method, body.tender.kind);
  if (method !== 'card' && method !== 'qr') {
    throw errors.badRequest('Only a card or a QR is routed to a terminal or the gateway', { method });
  }
  if (method === 'qr' && routes.qr === 'none') {
    throw errors.conflict(STATION_QR_DISABLED.code, STATION_QR_DISABLED.message);
  }
  const attemptActionId = `party-payment:${body.paymentId}`;

  /** The party's own record of the tender, in the transaction that opens it. */
  const recordTender = async (tx: Tx, attemptId: string, amount: number, partyDate: string, before: number) => {
    await tx.insert(partyPayment).values({
      id: body.paymentId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      otoappEventId: event.id,
      paymentAttemptId: attemptId,
      additionalBillId: body.additionalBillId ?? null,
      partyDate,
      accountId: actor.accountId,
      stationId: counter.id,
      boxId: counter.boxId,
      actionId,
      createdAt: now,
      updatedAt: now,
    });
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      action: 'party.payment_tender',
      entityType: 'party_payment',
      entityId: body.paymentId,
      actionId,
      requestId: actor.requestId,
      before: { outstandingSatang: before },
      after: {
        eventId: event.id,
        amountSatang: amount,
        ...(amount !== body.amountSatang ? { requestedSatang: body.amountSatang } : {}),
        method: body.tender.method,
        kind: method,
        attemptId,
        businessDate: tradingDay,
        partyDate,
        stationId: counter.id,
        boxId: counter.boxId,
      },
    });
  };
  const payload = { partyPayment: true, partyEventId: event.id, partyPaymentId: body.paymentId };

  const plan = await withTx(
    db,
    operationCtx,
    'party.payment_tender',
    async (
      tx,
    ): Promise<
      | { kind: 'gateway'; amount: number }
      | { kind: 'manual'; outstanding: number }
      | { kind: 'raced'; row: typeof partyPayment.$inferSelect }
      | { kind: 'terminal'; attemptId: string; outstanding: number }
    > => {
      await lockParty(tx, event.id);
      const [again] = await tx.select().from(partyPayment).where(eq(partyPayment.id, body.paymentId)).limit(1);
      if (again) return { kind: 'raced', row: again };
      const { confirmed, bill, amount } = await assessPayment(tx, clock.id, event.id, body);
      if (method === 'card' && routes.card === 'manual') return { kind: 'manual', outstanding: bill.outstandingSatang };
      if (method === 'qr' && routes.qr === 'gateway') return { kind: 'gateway', amount };
      const opened = await sendTenderToTerminal(tx, tenderActor, {
        operatorId: actor.operatorId,
        branchId: clock.id,
        stationRow: counter,
        businessDate: tradingDay,
        saleId: null,
        amountSatang: amount,
        tender: method,
        methodCode: body.tender.method,
        ...(body.tender.kind ? { kind: body.tender.kind } : {}),
        ...(body.requestQrPayload ? { requestQrPayload: true } : {}),
        ...(body.qrDirection ? { qrDirection: body.qrDirection } : {}),
        actionId: attemptActionId,
        commandActionId: body.paymentId,
        payload,
      });
      await recordTender(tx, opened.id, amount, confirmed.startDate, bill.outstandingSatang);
      return { kind: 'terminal', attemptId: opened.id, outstanding: bill.outstandingSatang };
    },
  );

  if (plan.kind === 'raced') return answerFor(plan.row);
  if (plan.kind === 'manual') {
    return {
      route: 'manual',
      attempt: null,
      replayed: false,
      outstandingSatang: plan.outstanding,
      qrPayload: null,
      qrImageUrl: null,
      expiresAt: null,
      expiryTimerMs: null,
    };
  }
  let attemptId: string;
  let outstanding: number;
  if (plan.kind === 'terminal') {
    attemptId = plan.attemptId;
    outstanding = plan.outstanding;
  } else {
    // Asked again under the lock inside act 1, which is what the attempt is written against.
    // A holder, because a callback's assignments are invisible to the narrowing of a plain `let`.
    const held: { assessed: Awaited<ReturnType<typeof assessPayment>> | null } = { assessed: null };
    const opened = await openQrAttempt(db, deps.env, deps.log, operationCtx, {
      operatorId: actor.operatorId,
      branchId: clock.id,
      saleId: null,
      stationId: counter.id,
      businessDate: tradingDay,
      amountSatang: plan.amount,
      methodCode: body.tender.method,
      kind: body.tender.kind ?? 'qr',
      actionId: attemptActionId,
      accountId: actor.accountId,
      description: 'OTO Park party',
      payload,
      reserve: async (tx) => {
        await lockParty(tx, event.id);
        held.assessed = await assessPayment(tx, clock.id, event.id, body);
        if (held.assessed.amount !== plan.amount) {
          throw errors.conflict(
            'PARTY_BALANCE_CHANGED',
            'The balance changed while the QR was being opened — nothing was taken. Check the bill and take the payment again.',
            { outstandingSatang: held.assessed.bill.outstandingSatang },
          );
        }
      },
      attach: async (tx, attempt) => {
        const { confirmed, bill } = held.assessed!;
        await recordTender(tx, attempt.id, plan.amount, confirmed.startDate, bill.outstandingSatang);
      },
    });
    attemptId = opened.attempt.id;
    outstanding = held.assessed?.bill.outstandingSatang ?? 0;
  }
  const read = await readAttempt(db, actor.operatorId, attemptId);
  return {
    route: read.route,
    attempt: read.attempt,
    replayed: false,
    outstandingSatang: outstanding,
    qrPayload: read.qrPayload,
    qrImageUrl: read.qrImageUrl,
    expiresAt: read.expiresAt,
    expiryTimerMs: read.expiryTimerMs,
  };
}

// --- Edits -----------------------------------------------------------------------

type EditRow = typeof partyEdit.$inferSelect;

const ENVELOPE = new Set<string>(PARTY_PATCH_ENVELOPE);
const EDITABLE = new Set<string>(PARTY_EDITABLE_FIELDS);

/** The text fields, where a blank means "none". */
const TEXT_FIELDS = new Set<keyof PartyEditFields>([
  'location',
  'childName',
  'parentName',
  'whatsapp',
  'decoration',
]);

/**
 * What a PATCH may change, and what it carried that it may not. The protected
 * fields — the party's id and branch, the charges, the payments, the stamp —
 * are never editable (`updateParty` keeps them whatever the patch says), and a
 * field the OTO App has no home for is not saved either; both are named back.
 */
function editableOf(body: PartyPatchBody): { fields: PartyEditFields; ignored: string[] } {
  const fields: Record<string, unknown> = {};
  const ignored: string[] = [];
  for (const [key, value] of Object.entries(body)) {
    if (ENVELOPE.has(key)) continue;
    if (!EDITABLE.has(key)) {
      ignored.push(key);
      continue;
    }
    if (value === undefined) continue;
    const name = key as keyof PartyEditFields;
    fields[key] = TEXT_FIELDS.has(name) && typeof value === 'string' && value.trim() === '' ? null : value;
  }
  if (typeof fields.whatsapp === 'string') {
    const e164 = normalizePhone(fields.whatsapp);
    if (!e164) throw errors.badRequest('That WhatsApp number is not a phone number', { whatsapp: fields.whatsapp });
    fields.whatsapp = e164;
  }
  return { fields: fields as PartyEditFields, ignored: ignored.sort() };
}

/** A till's edit in the OTO App's words (`editBodySchema`): money in whole baht. */
function directoryFieldsOf(f: PartyStoredEditFields): DirectoryEventEditFields {
  const out: DirectoryEventEditFields = {};
  // SCRUM-804 — the settlement sale's id, which only the platform writes.
  if (f.posSaleId !== undefined) out.posSaleId = f.posSaleId;
  if (f.title !== undefined) out.title = f.title;
  if (f.status !== undefined) out.status = f.status;
  if (f.date !== undefined) out.eventDate = f.date;
  if (f.startTime !== undefined) out.startTime = f.startTime;
  if (f.endTime !== undefined) out.endTime = f.endTime;
  if (f.location !== undefined) out.location = f.location;
  if (f.expectedKids !== undefined) out.numChildren = f.expectedKids;
  if (f.expectedAdults !== undefined) out.numAdults = f.expectedAdults;
  if (f.childName !== undefined) out.childName = f.childName;
  if (f.kidAge !== undefined) out.kidTurningAge = f.kidAge;
  if (f.parentName !== undefined) out.parentName = f.parentName;
  if (f.whatsapp !== undefined) out.whatsappPhone = f.whatsapp;
  if (f.decoration !== undefined) out.decoration = f.decoration;
  if (f.activities !== undefined) out.activities = f.activities;
  if (f.basePriceSatang !== undefined) out.totalValueThb = Math.round(f.basePriceSatang / 100);
  if (f.depositSatang !== undefined) out.prepaymentAmountThb = Math.round(f.depositSatang / 100);
  if (f.depositDate !== undefined) out.prepaymentDate = f.depositDate;
  return out;
}

/** SCRUM-1100 (H2): the acting account of an edit, and whether it may change the party's money fields. */
export interface PartyEditActor extends ActorContext {
  /**
   * Whether the account holds `pos:party:deposit_update` at the branch. Absent
   * (a caller with no request behind it) is a no: the three fields are a
   * manager's, never anyone's by default.
   */
  mayChangeMoney?: (branchId: string) => Promise<boolean>;
}

/**
 * SCRUM-1218 — whether a Custom Party was booked with no admission lines, read from its lines in
 * the OTO App. Such a party's kids and adults are its own counts (as a fixed package's), so Edit
 * party changes them. Any doubt (the app does not answer, or answers with the pair) is a no, and
 * the counts stay with Change lines as before.
 */
async function customPartyWithoutAdmission(deps: PartyDeps, eventId: string): Promise<boolean> {
  if (!deps.directory?.readCustomPartyLines) return false;
  try {
    const read = await deps.directory.readCustomPartyLines(eventId);
    return read.ok && read.body.custom.kids === null && read.body.custom.adults === null;
  } catch {
    return false;
  }
}

/**
 * `PATCH /parties/:id` — `updateParty`: the till edits the party's own fields.
 *
 * Recorded here first — what the edit changed, who and when (the stamp) — and
 * committed; then written back to the OTO App under the edit's own id
 * (`pushPartyEdit`). Until the app takes it the party is shown as the till
 * edited it, marked; a write the app refuses is not shown, and waits on the
 * Failures page.
 *
 * SCRUM-1100 (H2, D34 A): an edit naming the base price, the deposit or its
 * date needs `pos:party:deposit_update` at the branch. Without it the whole
 * edit is refused in words (403 `PARTY_DEPOSIT_EDIT_FORBIDDEN`), nothing is
 * saved or sent, and the refusal is audited (`party.deposit_edit_refused`).
 * With it the edit is kept marked (`depositUpdate`), so its write-back, and any
 * retry of it, tells the OTO App a manager made it.
 */
export async function updateParty(
  deps: PartyDeps,
  ctx: OpContext,
  actor: PartyEditActor,
  partyId: string,
  body: PartyPatchBody,
  now: Date = new Date(),
): Promise<PartyWriteAnswer> {
  const db = deps.db;
  const clock = await branchClockOf(db, actor.operatorId, body.branchId);
  await actor.assertBranchAllowed?.(clock.id);
  const event = await partyOf(db, clock.id, partyId);
  const { fields, ignored } = editableOf(body);

  const replay = async (row: EditRow): Promise<PartyWriteAnswer> => {
    if (row.operatorId !== actor.operatorId || row.otoappEventId !== event.id) {
      throw errors.conflict('EDIT_ID_IN_USE', 'That edit id already belongs to another edit', { editId: row.id });
    }
    await actor.assertBranchAllowed?.(row.branchId);
    // A retry after a lost answer is also the till's chance to finish a
    // write-back the OTO App never confirmed: the same edit, the same id.
    const current = row.syncState === 'synced' ? row : await pushPartyEdit(deps, row.id, { requestId: actor.requestId ?? null });
    return {
      replayed: true,
      party: await partyNow(db, actor, row.branchId, event.id),
      edit: { id: current.id, syncState: current.syncState, syncError: current.syncError, ignored },
    };
  };

  const [prior] = await db.select().from(partyEdit).where(eq(partyEdit.id, body.editId)).limit(1);
  if (prior) return replay(prior);
  if (event.archived) throw errors.conflict('EVENT_ARCHIVED', 'This party has been archived in the OTO App');
  if (Object.keys(fields).length === 0) {
    throw new AppError(400, 'PARTY_EDIT_EMPTY', 'Nothing that can be changed from the till was sent', { ignored });
  }
  // SCRUM-1200 (D3.3, §5.3): a Custom Party's kids and adults are its admission lines. They change
  // through Change lines only, where the free adults, the total and the deposit room are worked out
  // with them; Edit party leaves them as they are.
  const countsChanged =
    (fields.expectedKids !== undefined && fields.expectedKids !== event.expectedKids) ||
    (fields.expectedAdults !== undefined && fields.expectedAdults !== event.expectedAdults);
  if (countsChanged) {
    const { row } = await getEventPackage(db, { branchId: clock.id, eventId: event.id });
    const pkg = row?.package as { custom?: unknown } | null | undefined;
    if (pkg?.custom === true && !(await customPartyWithoutAdmission(deps, event.id))) {
      throw errors.conflict(CUSTOM_PARTY_REFUSALS.countsAreLines.code, CUSTOM_PARTY_REFUSALS.countsAreLines.message);
    }
  }
  const at = await stationAt(db, actor.operatorId, clock.id, body.stationId);
  const actionId = body.actionId ?? null;
  // SCRUM-1100 (H2): the base price, the deposit and its date are a manager's.
  const money = PARTY_MONEY_EDIT_FIELDS.filter((key) => fields[key] !== undefined);
  if (money.length > 0) {
    const allowed = (await actor.mayChangeMoney?.(clock.id)) === true;
    if (!allowed) {
      // The refusal is recorded on its own: nothing else of the edit is.
      await audit.record(db, {
        actorAccountId: actor.accountId,
        operatorId: actor.operatorId,
        branchId: clock.id,
        action: 'party.deposit_edit_refused',
        entityType: 'party_edit',
        entityId: body.editId,
        actionId,
        requestId: actor.requestId ?? null,
        after: {
          eventId: event.id,
          code: PARTY_DEPOSIT_EDIT_REFUSED.code,
          refusedFields: money,
          asked: Object.fromEntries(money.map((key) => [key, fields[key] ?? null])),
          otherFields: Object.keys(fields).filter((key) => !(money as string[]).includes(key)).sort(),
          stationId: at?.id ?? null,
          boxId: at?.boxId ?? null,
        },
      });
      throw new AppError(403, PARTY_DEPOSIT_EDIT_REFUSED.code, PARTY_DEPOSIT_EDIT_REFUSED.message, { fields: money });
    }
  }
  const stored: PartyStoredEditFields = money.length > 0 ? { ...fields, depositUpdate: true } : fields;

  const done: { raced: EditRow | null } = { raced: null };
  await withTx(db, ctx, 'party.update', async (tx) => {
    await lockParty(tx, event.id);
    const [again] = await tx.select().from(partyEdit).where(eq(partyEdit.id, body.editId)).limit(1);
    if (again) {
      done.raced = again;
      return undefined;
    }
    // SCRUM-1100 review — never below what the family paid by link and at the POS
    // (the BEO's own SCRUM-840 floor), read under the party's lock so a deposit
    // taken in the same moment is counted.
    if (fields.depositSatang !== undefined) {
      const paid = await paidDepositFloorOf(tx, { operatorId: actor.operatorId, eventId: event.id });
      const asked = fields.depositSatang ?? 0;
      if (asked < paid.atPosSatang + paid.byLinkSatang) {
        throw new AppError(409, PARTY_DEPOSIT_BELOW_PAID.code, partyDepositBelowPaidWords(paid), {
          depositSatang: asked,
          paidAtPosSatang: paid.atPosSatang,
          paidByLinkSatang: paid.byLinkSatang,
        });
      }
    }
    const { party } = await liveBill(tx, clock.id, event.id);
    const current = partyFieldsOf(party);
    const before = Object.fromEntries(Object.keys(fields).map((key) => [key, current[key as keyof PartyEditFields]]));
    await tx.insert(partyEdit).values({
      id: body.editId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      otoappEventId: event.id,
      fields: stored,
      syncState: 'pending',
      accountId: actor.accountId,
      stationId: at?.id ?? null,
      boxId: at?.boxId ?? null,
      actionId,
      createdAt: now,
      updatedAt: now,
    });
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      action: 'party.update',
      entityType: 'party_edit',
      entityId: body.editId,
      actionId,
      requestId: actor.requestId,
      before,
      after: {
        ...fields,
        eventId: event.id,
        ...(ignored.length > 0 ? { ignored } : {}),
        ...(money.length > 0 ? { depositUpdate: true } : {}),
        stationId: at?.id ?? null,
        boxId: at?.boxId ?? null,
      },
    });
    return undefined;
  });
  if (done.raced) return replay(done.raced);

  // After the commit, as the child's write-back is: the edit stands here
  // whatever the OTO App answers, and the answer says what it made of it.
  const pushed = await pushPartyEdit(deps, body.editId, { requestId: actor.requestId ?? null });
  return {
    replayed: false,
    party: await partyNow(db, actor, clock.id, event.id),
    edit: { id: pushed.id, syncState: pushed.syncState, syncError: pushed.syncError, ignored },
  };
}

/**
 * WRITE ONE EDIT TO THE OTO APP — the first time, and every retry.
 *
 * An edit sets values, so what has to be right is ORDER, not count: the app
 * refuses an edit older than its own latest change of the event
 * (`edit_superseded`), and a newer edit must not overtake an older one the app
 * has not taken yet. So a send carries, under this edit's id and its moment,
 * every older edit of the same party still waiting (`pending`) with this one
 * last — and when the app takes it, all of them are taken. Not carried: a
 * refused older edit (`failed`) — the app said no to it — and an older edit
 * the app changed the party after, which it would refuse on its own; a newer
 * edit must not put either back.
 *
 * A FACT (SCRUM-825, `fields.fact`: a deposit the family paid through the
 * gateway) is sent ALONE and marked: the app records it whatever it changed
 * since, as it takes SCRUM-803's settlement sale, so a BEO save after the
 * payment cannot leave the one deposit figure stranded as `edit_superseded`.
 * An older edit still waiting is not carried into it — a fact names only the
 * deposit, and anything carried would be judged by the order rule again — and
 * goes on its own with the next retry, judged as it would be.
 *
 * Recorded twice over, as a child's write-back is: on the edit (`sync_state`,
 * the attempts, the error) and as an `ops_run` of kind `integration` named
 * `otoapp:party.update`, which the Failures page groups and offers to retry.
 * Never throws for the app's answer: the edit is committed before this runs,
 * and a write-back that failed is a fact to show, not an error to raise.
 */
export async function pushPartyEdit(
  deps: PartyDeps,
  editId: string,
  meta: { requestId?: string | null } = {},
): Promise<EditRow> {
  return (await sendPartyEdit(deps, editId, meta)).row;
}

async function sendPartyEdit(
  deps: PartyDeps,
  editId: string,
  meta: { requestId?: string | null },
): Promise<{ row: EditRow; outcome: DirectoryOutcome<DirectoryEventEditAnswer> | null }> {
  const db = deps.db;
  const [row] = await db.select().from(partyEdit).where(eq(partyEdit.id, editId)).limit(1);
  if (!row) throw errors.notFound('That party edit is not on record');
  if (row.syncState === 'synced') return { row, outcome: null };

  // SCRUM-825 — a fact goes alone (see above); anything else carries what waits before it.
  const fact = (row.fields as PartyStoredEditFields).fact ?? null;
  if (fact) {
    // SCRUM-1100 (H1) — deposit facts reach the app in the order the money was
    // taken: each names the deposit's figure after it, so an older one landing
    // after a newer one would put a smaller figure back. An older fact still
    // waiting goes first, each alone; while one does not land, this one waits.
    const olderFacts = await db
      .select({ id: partyEdit.id })
      .from(partyEdit)
      .where(
        and(
          eq(partyEdit.operatorId, row.operatorId),
          eq(partyEdit.otoappEventId, row.otoappEventId),
          eq(partyEdit.syncState, 'pending'),
          sql`${partyEdit.fields} ? 'fact'`,
          sql`(${partyEdit.createdAt}, ${partyEdit.id}) < (${row.createdAt}, ${row.id})`,
        ),
      )
      .orderBy(asc(partyEdit.createdAt), asc(partyEdit.id));
    for (const older of olderFacts) {
      const sent = await sendPartyEdit(deps, older.id, meta);
      if (sent.row.syncState !== 'synced') return { row, outcome: sent.outcome };
    }
  }
  const older = fact
    ? []
    : await db
        .select()
        .from(partyEdit)
        .where(
          and(
            eq(partyEdit.operatorId, row.operatorId),
            eq(partyEdit.otoappEventId, row.otoappEventId),
            eq(partyEdit.syncState, 'pending'),
            sql`${partyEdit.createdAt} <= ${row.createdAt}`,
            ne(partyEdit.id, row.id),
            // SCRUM-1100 (H1) — a deposit fact goes alone, as a fact, never inside a
            // till's edit where the order rule could refuse it or its figure overwrite one.
            sql`not (${partyEdit.fields} ? 'fact')`,
          ),
        )
        .orderBy(asc(partyEdit.createdAt), asc(partyEdit.id));
  // An older edit the OTO App changed the party after is not carried: inside
  // this newer edit it would put back values the app has since replaced. Sent
  // on its own it is refused as superseded, which is the truth. (When the
  // party cannot be read, every waiting edit is carried, as it would be shown.)
  const seam =
    older.length === 0 ? null : await getBranchEvent(db, { branchId: row.branchId, eventId: row.otoappEventId }).catch(() => null);
  // SCRUM-1100 review — an older edit naming the base price, the deposit or its
  // date WITHOUT the manager's mark (made before the rule) is not carried: the
  // app refuses such an edit whole, so carried it would take this edit, and every
  // later edit of the party that carried it again, down with it. It waits for its
  // own retry, where the app refuses it alone and says why.
  const carriable = (e: EditRow) => {
    const f = e.fields as PartyStoredEditFields;
    return !namesPartyMoney(f) || f.depositUpdate === true;
  };
  const carried = [...older.filter((e) => (!seam || editStillShown(e, seam)) && carriable(e)), row];
  const merged = Object.assign({}, ...carried.map((e) => e.fields as PartyStoredEditFields)) as PartyStoredEditFields;
  // SCRUM-1100 (H2): the money fields travel as a manager's only when every carried
  // edit that names one was made by a manager (`updateParty` marks it); the app
  // refuses them otherwise. A fact is money the platform took, and needs no mark.
  const namesMoney = (f: PartyStoredEditFields) => PARTY_MONEY_EDIT_FIELDS.some((key) => f[key] !== undefined);
  const depositUpdate =
    !fact &&
    namesMoney(merged) &&
    carried.every((e) => !namesMoney(e.fields as PartyStoredEditFields) || (e.fields as PartyStoredEditFields).depositUpdate === true);

  const startedAt = new Date();
  const outcome: DirectoryOutcome<DirectoryEventEditAnswer> = deps.directory.editEvent
    ? await deps.directory.editEvent(row.otoappEventId, {
        id: row.id,
        editedAt: row.createdAt.toISOString(),
        fields: directoryFieldsOf(merged),
        ...(fact ? { fact } : {}),
        ...(depositUpdate ? { depositUpdate: true as const } : {}),
      })
    : {
        ok: false,
        status: null,
        code: DIRECTORY_NOT_CONFIGURED,
        message: 'This deployment cannot write party edits to the OTO App yet, so the edit waits',
        retryable: true,
      };
  const finishedAt = new Date();

  const detail = {
    editId: row.id,
    eventId: row.otoappEventId,
    attempt: row.syncAttempts + 1,
    status: outcome.status,
    carried: carried.length,
    ...(outcome.ok ? { replayed: outcome.body.replayed } : {}),
  };
  const runBase = {
    kind: 'integration' as const,
    name: PARTY_UPDATE_RUN,
    startedAt,
    finishedAt,
    detail,
    requestId: meta.requestId ?? null,
    actionId: row.actionId,
    operatorId: row.operatorId,
    branchId: row.branchId,
    stationId: row.stationId,
  };

  if (outcome.ok) {
    await db
      .update(partyEdit)
      .set({
        syncState: 'synced',
        syncAttempts: sql`${partyEdit.syncAttempts} + 1`,
        syncError: null,
        lastSyncAt: finishedAt,
        syncedAt: finishedAt,
        updatedAt: finishedAt,
      })
      .where(and(inArray(partyEdit.id, carried.map((e) => e.id)), sql`${partyEdit.syncState} <> 'synced'`));
    await recordRun(db, { ...runBase, outcome: 'ok' }).catch((err: unknown) =>
      deps.log?.error({ err, editId: row.id }, 'the party edit write-back ran but its ops run could not be written'),
    );
  } else {
    await db
      .update(partyEdit)
      .set({
        syncState: outcome.retryable ? 'pending' : 'failed',
        syncAttempts: sql`${partyEdit.syncAttempts} + 1`,
        syncError: `${outcome.code}: ${outcome.message}`.slice(0, 500),
        lastSyncAt: finishedAt,
        updatedAt: finishedAt,
      })
      .where(and(eq(partyEdit.id, row.id), sql`${partyEdit.syncState} <> 'synced'`));
    await recordRun(db, {
      ...runBase,
      outcome: 'failed',
      error: new AppError(outcome.status ?? 503, outcome.code, outcome.message),
    }).catch((err: unknown) =>
      deps.log?.error({ err, editId: row.id }, 'the party edit write-back failed and its ops run could not be written'),
    );
  }
  const [now] = await db.select().from(partyEdit).where(eq(partyEdit.id, row.id)).limit(1);
  return { row: now ?? row, outcome };
}

/** The most party edits one press of Retry sends; the rest wait for the next press. */
export const PARTY_EDIT_SWEEP_LIMIT = 50;

/** What one press of Retry did. */
export interface PartyEditSweep {
  /** The edit the pressed run names, as it now stands. */
  edit: EditRow;
  /** Edits sent to the app by this press, that one included when it was sent. */
  sent: number;
  /** Of those, how many the app now holds. */
  synced: number;
  /** Edits this Retry reaches that are still not in the app afterwards. */
  waiting: number;
  /** The sweep stopped before the end because the app did not answer, or refused the key. */
  stoppedEarly: boolean;
}

const stopsTheSweep = (outcome: DirectoryOutcome<DirectoryEventEditAnswer> | null): boolean =>
  outcome !== null && !outcome.ok && (outcome.retryable || outcome.status === 401 || outcome.status === 403);

/**
 * THE FAILURES PAGE'S RETRY of a party edit's write-back — every edit the
 * outage left waiting, as a child's Retry is (`retryAttendeeWriteBack`): the
 * pressed run's edit first, then, oldest first and bounded, every other edit
 * of the caller's operator, at a branch the caller may manage ops at, that is
 * still `pending` or was refused with the pressed group's own error code; and
 * it stops at the first one the app still does not answer, or whose key it
 * refuses. Oldest first keeps each party's edits in the order they were made.
 */
export async function retryPartyEditWriteBack(
  deps: PartyDeps,
  q: {
    operatorId: string;
    editId: string;
    errorCode: string | null;
    reach: BranchReach;
    requestId?: string | null;
    limit?: number;
  },
): Promise<PartyEditSweep> {
  const db = deps.db;
  const limit = Math.max(1, q.limit ?? PARTY_EDIT_SWEEP_LIMIT);
  const meta = { requestId: q.requestId ?? null };
  const [row] = await db
    .select({ id: partyEdit.id, operatorId: partyEdit.operatorId })
    .from(partyEdit)
    .where(eq(partyEdit.id, q.editId))
    .limit(1);
  if (!row || row.operatorId !== q.operatorId) throw errors.notFound('That party edit is not on record');

  let sent = 0;
  let synced = 0;
  const own = await sendPartyEdit(deps, row.id, meta);
  if (own.outcome) {
    sent += 1;
    if (own.row.syncState === 'synced') synced += 1;
  }
  let stoppedEarly = stopsTheSweep(own.outcome);

  const reachClause =
    q.reach.kind === 'operator'
      ? undefined
      : q.reach.branchIds.length === 0
        ? sql`false`
        : inArray(partyEdit.branchId, q.reach.branchIds);
  const sameGroupRefusal = q.errorCode
    ? and(eq(partyEdit.syncState, 'failed'), sql`starts_with(${partyEdit.syncError}, ${`${q.errorCode}:`})`)
    : undefined;
  const waitingClause = and(
    eq(partyEdit.operatorId, q.operatorId),
    sql`${partyEdit.syncState} <> 'synced'`,
    sameGroupRefusal ? or(eq(partyEdit.syncState, 'pending'), sameGroupRefusal) : eq(partyEdit.syncState, 'pending'),
    reachClause,
  );

  if (!stoppedEarly && sent < limit) {
    const others = await db
      .select({ id: partyEdit.id })
      .from(partyEdit)
      .where(and(waitingClause, ne(partyEdit.id, row.id)))
      .orderBy(asc(partyEdit.createdAt), asc(partyEdit.id))
      .limit(limit - sent);
    for (const other of others) {
      const pushed = await sendPartyEdit(deps, other.id, meta);
      // Carried by an edit sent before it in this sweep, and taken with it.
      if (!pushed.outcome) continue;
      sent += 1;
      if (pushed.row.syncState === 'synced') synced += 1;
      if (stopsTheSweep(pushed.outcome)) {
        stoppedEarly = true;
        break;
      }
    }
  }

  const [left] = await db.select({ n: sql<number>`count(*)::int` }).from(partyEdit).where(waitingClause);
  return { edit: own.row, sent, synced, waiting: left?.n ?? 0, stoppedEarly };
}
