import { eq } from 'drizzle-orm';
import { partyEdit, partyPayment, paymentAttempt } from '@oto/db';
import {
  PARTY_DEPOSIT_TAKE_REFUSALS,
  PARTY_PAYMENT_NOT_TAKEN,
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  businessDate,
  deriveId,
  isoDateInTz,
  partySettleFormDefaults,
  partySettlementLive,
  type PartyDepositBody,
  type PartyStoredEditFields,
  type PartyWriteAnswer,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { branchClockOf, getParty, liveBill, partyOf, pushPartyEdit, stationAt, waitingOn, type PartyDeps } from './parties';
import { readPartyPlan } from './party-plan';
import { quotePartySettlement } from './party-settlement';
import { lockParty } from './party-tab';
import { openAttempt, settleAttempt, tenderMethodOf } from './payments/attempt';
import { resolveDrawerKick, type DrawerKick } from './payments/drawer';
import type { ActorContext } from './sale';
import { withTx, type Exec, type OpContext } from './tx';

/**
 * SCRUM-1100 (H1, decision D32 A) — A DEPOSIT TAKEN AT THE POS.
 *
 * "The money is counted where the cash is." Before this, a deposit paid in
 * cash or by bank transfer was typed into the BEO by a manager (SCRUM-1034):
 * it reached the party's one deposit but never the cash drawer or End of Day.
 * And money the POS took against the party before it was settled was TAB money:
 * settling then refused (`PARTY_PAID_ON_TAB`) and the money never became the
 * deposit. Now `POST /parties/:id/deposits` takes it at a counter, in cash or by
 * a configured "Other" tender (the park's bank transfer), with the permission
 * that takes party money today (`pos:party:payment`, reception included), and:
 *
 *   - records it as a real tender, opened and settled as every counter tender
 *     is, with no sale behind it (`pos.party_payment` of kind `deposit`): cash
 *     opens the drawer; End of Day counts it on the party prepayments line on
 *     the day it is taken (`end-of-day.ts`), never on the cash line;
 *   - adds it to the party's ONE deposit (SCRUM-813) through the path a deposit
 *     paid by link takes (`confirmPartyDepositPaid`): a `pos_deposit` FACT
 *     written back to the OTO App (`write_back_edit_id`), which the app records
 *     whatever it changed since and which never lowers the deposit it holds;
 *     until the app has it, the figure is laid over the app's (`party-tab.ts`
 *     `depositWithFacts`), so the bill, the settlement and the BEO's reading of
 *     the POS never leave it out;
 *   - so the settlement records it as "Deposit (paid in advance)" (a tender
 *     with no counter, which no End of Day line counts) and never as tab money,
 *     and a refund of the settlement keeps it with the party, as any deposit
 *     (`party-deposit-balance.ts`, SCRUM-910).
 *
 * SCRUM-1200 — A CARD, as the till's own party payment takes one by hand
 * (`payParty`): the approval code and TID off the terminal's slip are the
 * record of the money, so the call counts as confirmation that it was taken;
 * the attempt is opened and settled with the slip and a `manual` payload, like
 * `recordManualTender`. End of Day counts it once, on the party prepayments
 * line under its card channel, never on the card line (`end-of-day.ts`
 * `isDeposit`), as it counts a cash deposit.
 *
 * Refused in words, with nothing taken: not whole baht or under ฿1; more than
 * is still to pay (the figure the POS party page shows); a QR, or a card with
 * no approval code off its slip (no answer from a terminal or the gateway is
 * taken as a deposit yet: the payment link takes those); a deposit that moved
 * since the till showed it; a cancelled, archived or settled party. The same
 * deposit id again answers what it took, and takes nothing (an offline retry,
 * a double press).
 */

export interface PartyDepositResult {
  answer: PartyWriteAnswer;
  /** The drawer a cash deposit opens, once it has committed. */
  drawerKick: DrawerKick | null;
}

type PaymentRow = typeof partyPayment.$inferSelect;

const baht = (satang: number) => `฿${(satang / 100).toLocaleString('en-US')}`;

const refuse = (status: 400 | 409, r: { code: string; message: string }, details?: Record<string, unknown>) =>
  new AppError(status, r.code, r.message, details);

/**
 * What is still to pay on the party before a deposit, as the POS party page
 * shows it (`partyBillShown`): the package as Settle party would price it on
 * the form's own counts — the billing answer's quote — plus what the tab holds,
 * less the deposit and the tab's payments; else, with no plan the POS can
 * price (or a party the POS settles on its tab), the tab's own bill.
 */
async function stillToPayOf(
  tx: Exec,
  actor: ActorContext,
  branchId: string,
  live: Awaited<ReturnType<typeof liveBill>>,
): Promise<number> {
  const { party, bill } = live;
  const read = await readPartyPlan(tx, { branchId, eventId: party.id });
  if (read.plan) {
    try {
      const quote = await quotePartySettlement(
        tx,
        { ...actor, branchId },
        { branchId, event: party, plan: read.plan, body: { branchId, ...partySettleFormDefaults(read.plan, party) } },
      );
      const settlesOnTab = quote.walkUps > 0 || bill.paidSatang > bill.chargesSatang;
      if (!settlesOnTab) {
        return Math.max(0, quote.totalSatang + bill.chargesSatang - quote.depositSatang - bill.paidSatang);
      }
    } catch (err) {
      // The POS cannot price the plan (its own refusal): the tab's bill is what it shows.
      if (!(err instanceof AppError && err.statusCode === 409)) throw err;
    }
  }
  return bill.outstandingSatang;
}

/** `POST /parties/:id/deposits` — see the header. */
export async function takePartyDeposit(
  deps: PartyDeps,
  ctx: OpContext,
  actor: ActorContext,
  partyId: string,
  body: PartyDepositBody,
  now: Date = new Date(),
): Promise<PartyDepositResult> {
  const db = deps.db;
  const clock = await branchClockOf(db, actor.operatorId, body.branchId);
  await actor.assertBranchAllowed?.(clock.id);
  const event = await partyOf(db, clock.id, partyId);

  const answerOf = async (row: Pick<PaymentRow, 'id' | 'branchId'>, replayed: boolean): Promise<PartyWriteAnswer> => {
    const party = (await getParty(db, { operatorId: actor.operatorId, branchId: row.branchId, partyId: event.id, now: new Date() })).event;
    const deposit = party.party?.deposits?.find((d) => d.id === row.id);
    return {
      replayed,
      party,
      ...(deposit ? { deposit } : {}),
      ...(deposit?.writeBack
        ? { edit: { id: deposit.writeBack.editId, syncState: deposit.writeBack.syncState, syncError: deposit.writeBack.syncError, ignored: [] } }
        : {}),
    };
  };

  const replay = async (row: PaymentRow): Promise<PartyDepositResult> => {
    if (row.operatorId !== actor.operatorId || row.otoappEventId !== event.id || row.kind !== 'deposit') {
      throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.ID_IN_USE, { paymentId: row.id });
    }
    await actor.assertBranchAllowed?.(row.branchId);
    const [attempt] = await db
      .select({ status: paymentAttempt.status })
      .from(paymentAttempt)
      .where(eq(paymentAttempt.id, row.paymentAttemptId))
      .limit(1);
    if (!attempt || !PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(attempt.status)) {
      throw errors.conflict(PARTY_PAYMENT_NOT_TAKEN.code, PARTY_PAYMENT_NOT_TAKEN.message, { paymentId: row.id, status: attempt?.status ?? null });
    }
    // A retry after a lost answer is also the till's chance to finish a write-back
    // the OTO App never confirmed: the same fact, under the same edit id.
    if (row.writeBackEditId) {
      const [edit] = await db.select({ syncState: partyEdit.syncState }).from(partyEdit).where(eq(partyEdit.id, row.writeBackEditId)).limit(1);
      if (edit && edit.syncState !== 'synced') await pushPartyEdit(deps, row.writeBackEditId, { requestId: actor.requestId ?? null });
    }
    // The drawer opened on the first answer; a retry must not open it again.
    return { answer: await answerOf(row, true), drawerKick: null };
  };

  const [prior] = await db.select().from(partyPayment).where(eq(partyPayment.id, body.paymentId)).limit(1);
  if (prior) return replay(prior);

  if (!Number.isSafeInteger(body.amountSatang) || body.amountSatang < 100 || body.amountSatang % 100 !== 0) {
    throw refuse(400, PARTY_DEPOSIT_TAKE_REFUSALS.AMOUNT, { amountSatang: body.amountSatang });
  }
  if (event.archived) throw errors.conflict('EVENT_ARCHIVED', 'This party has been archived in the OTO App');
  const counter = await stationAt(db, actor.operatorId, clock.id, body.stationId);
  if (!counter) throw errors.badRequest('A deposit is taken at a counter: name the station');
  const tradingDay = businessDate(now, clock.timezone, clock.dayStartMinutes);
  const actionId = body.actionId ?? null;
  const amount = body.amountSatang;
  const editId = deriveId(body.paymentId, 'party-deposit:write-back');

  const done: { raced: PaymentRow | null; drawerKick: DrawerKick | null } = { raced: null, drawerKick: null };
  await withTx(db, ctx, 'party.deposit', async (tx) => {
    await lockParty(tx, event.id);
    const [again] = await tx.select().from(partyPayment).where(eq(partyPayment.id, body.paymentId)).limit(1);
    if (again) {
      done.raced = again;
      return undefined;
    }
    const live = await liveBill(tx, clock.id, event.id);
    const { party, confirmed, ledgers } = live;
    if (party.status === 'cancelled') throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.CANCELLED);
    if (partySettlementLive(ledgers.settlement)) {
      throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.SETTLED, { settlementId: ledgers.settlement!.id });
    }
    // The party's one deposit as the till shows it: the app's, with every deposit
    // the platform took or confirmed that the app has not confirmed yet.
    const depositBefore = party.depositSatang ?? 0;
    if (body.expectedDepositSatang !== undefined && body.expectedDepositSatang !== depositBefore) {
      throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.CHANGED, { depositSatang: depositBefore });
    }

    const tender = body.tender;
    const method = await tenderMethodOf(tx, actor.operatorId, tender.method, tender.kind);
    // SCRUM-1200: a card counts once its slip's approval code is keyed in, as a party payment's does.
    const slipCard = method === 'card' && !!tender.approvalCode;
    if (method !== 'cash' && method !== 'other' && !slipCard) throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.TENDER, { method });
    let changeSatang: number | null = null;
    if (tender.tenderedSatang !== undefined) {
      if (method !== 'cash') throw errors.badRequest('Only cash is handed over: send what was tendered with a cash deposit only');
      if (tender.tenderedSatang < amount) {
        throw errors.badRequest('The cash taken is less than the deposit, so this would leave negative change. Nothing was taken.', {
          amountSatang: amount,
          tenderedSatang: tender.tenderedSatang,
        });
      }
      changeSatang = tender.tenderedSatang - amount;
    }

    // At most what is still to pay, less what a tender still waiting for its answer has asked for.
    const owed = await stillToPayOf(tx, actor, clock.id, live);
    const reserved = (await waitingOn(tx, clock.id, event.id))
      .filter((a) => !a.additionalBillId)
      .reduce((sum, a) => sum + a.amountSatang, 0);
    const room = Math.max(0, owed - reserved);
    if (room <= 0) {
      throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.NOTHING_OWED, { stillToPaySatang: owed, reservedSatang: reserved });
    }
    if (amount > room) {
      throw new AppError(
        409,
        PARTY_DEPOSIT_TAKE_REFUSALS.TOO_MUCH.code,
        `A deposit of ${baht(amount)} is more than the ${baht(room)} still to pay on this party. Nothing was taken.`,
        { amountSatang: amount, stillToPaySatang: room, ...(reserved > 0 ? { reservedSatang: reserved } : {}) },
      );
    }

    // The tender machine's own two steps, as a counter's tender always takes them.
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
      actionId: `party-deposit:${body.paymentId}`,
      payload: {
        partyPayment: true,
        partyDepositTaken: true,
        partyEventId: event.id,
        partyPaymentId: body.paymentId,
        ...(tender.kind ? { kind: tender.kind } : {}),
        ...(tender.reference ? { reference: tender.reference } : {}),
        takenByAccountId: actor.accountId,
        ...(actionId ? { actionId } : {}),
        // A slip keyed in is the record of the money, as `recordManualTender` keeps it.
        ...(slipCard
          ? { manual: { accountId: actor.accountId, at: now.toISOString(), ...(tender.reference ? { reference: tender.reference } : {}) } }
          : {}),
      },
    });
    await settleAttempt(tx, opened.id, {
      paidAt: now,
      ...(slipCard ? { approvalCode: tender.approvalCode!, tid: tender.tid ?? null, last4: tender.last4 ?? null } : {}),
    });

    // The one deposit after it, dated the day it was paid, in the park's calendar
    // (as a deposit paid by link is): a FACT the app records whatever it changed since.
    const depositAfter = depositBefore + amount;
    const depositDate = isoDateInTz(now, clock.timezone);
    const fields: PartyStoredEditFields = { depositSatang: depositAfter, depositDate, fact: 'pos_deposit' };
    await tx.insert(partyEdit).values({
      id: editId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      otoappEventId: event.id,
      fields,
      syncState: 'pending',
      accountId: actor.accountId,
      stationId: counter.id,
      boxId: counter.boxId,
      actionId: body.paymentId,
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(partyPayment).values({
      id: body.paymentId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      otoappEventId: event.id,
      paymentAttemptId: opened.id,
      kind: 'deposit',
      writeBackEditId: editId,
      partyDate: confirmed.startDate,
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
      action: 'party.deposit',
      entityType: 'party_payment',
      entityId: body.paymentId,
      actionId,
      requestId: actor.requestId,
      before: { depositSatang: depositBefore, stillToPaySatang: owed },
      after: {
        eventId: event.id,
        amountSatang: amount,
        method: tender.method,
        kind: method,
        attemptId: opened.id,
        businessDate: tradingDay,
        partyDate: confirmed.startDate,
        depositSatang: depositAfter,
        depositDate,
        writeBackEditId: editId,
        stillToPaySatang: owed - amount,
        ...(tender.tenderedSatang === undefined ? {} : { tenderedSatang: tender.tenderedSatang, changeSatang }),
        ...(tender.reference ? { reference: tender.reference } : {}),
        stationId: counter.id,
        boxId: counter.boxId,
        // The slip, named here and on the attempt: there is no terminal answer behind it.
        ...(slipCard
          ? { provider: 'manual', approvalCode: tender.approvalCode, tid: tender.tid ?? null, takenByAccountId: actor.accountId }
          : {}),
      },
    });
    // Cash in the till opens the till (S2-10a O-4), once the money has committed.
    if (method === 'cash') {
      done.drawerKick = await resolveDrawerKick(tx, { stationRow: counter, saleId: null, attemptId: opened.id, actionId });
    }
    return undefined;
  });
  if (done.raced) return replay(done.raced);

  // After the commit, as every party write-back: the deposit stands here whatever
  // the OTO App answers; one it has not taken waits on the Failures page.
  await pushPartyEdit(deps, editId, { requestId: actor.requestId ?? null });
  return { answer: await answerOf({ id: body.paymentId, branchId: clock.id }, false), drawerKick: done.drawerKick };
}
