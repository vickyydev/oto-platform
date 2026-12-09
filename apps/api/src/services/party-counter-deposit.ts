import { and, eq } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { partyEdit, partyPayment, paymentAttempt, type Db } from '@oto/db';
import {
  PARTY_DEPOSIT_TAKE_REFUSALS,
  PARTY_PAYMENT_NOT_TAKEN,
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  STATION_QR_DISABLED,
  businessDate,
  deriveId,
  isoDateInTz,
  partySettlementLive,
  stationPaymentRoutes,
  type PartyDepositBody,
  type PartyDepositTenderBody,
  type PartyStoredEditFields,
  type PartyWriteAnswer,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import {
  branchClockOf,
  depositQrsWaiting,
  getParty,
  liveBill,
  partyOf,
  pushPartyEdit,
  stationAt,
  waitingOn,
  type PartyDeps,
  type PartyTenderDeps,
} from './parties';
import { depositSlipNoteOf, partyMoneyOf, printPartyDepositSlip, type DepositSlipOutcome } from './party-deposit-slip';
import { lockParty } from './party-tab';
import { raiseAlert } from './ops';
import { openAttempt, settleAttempt, tenderMethodOf } from './payments/attempt';
import { resolveDrawerKick, type DrawerKick } from './payments/drawer';
import { openQrAttempt } from './payments/gateway';
import type { StartPaymentResult } from './payments/routing';
import { readAttempt } from './payments/terminal';
import type { ActorContext } from './sale';
import { withTx, type Exec, type OpContext, type Tx } from './tx';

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
 * SCRUM-1200 — A QR goes by `startPartyDepositQr` (`/deposits/tender`), below:
 * the gateway's answer is the record of that money, so this call refuses it and,
 * once the gateway has confirmed it, answers what it took under the same id.
 *
 * Refused in words, with nothing taken: not whole baht or under ฿1; more than
 * is still to pay (the figure the POS party page shows); a QR, or a card with
 * no approval code off its slip; a deposit that moved
 * since the till showed it; a cancelled, archived or settled party. The same
 * deposit id again answers what it took, and takes nothing (an offline retry,
 * a double press).
 *
 * SCRUM-1200 — the deposit prints its slip on this counter's receipt printer,
 * once (`printPartyDepositSlip`, inside this transaction, never undoing the
 * money); a counter with no receipt printer answers why in `receiptNotes`.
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
 * shows it (`partyBillShown`): `partyMoneyOf`, which the deposit's slip reads
 * its figures from too.
 */
async function stillToPayOf(
  tx: Exec,
  actor: ActorContext,
  branchId: string,
  live: Awaited<ReturnType<typeof liveBill>>,
): Promise<number> {
  return (await partyMoneyOf(tx, actor, branchId, live)).stillToPaySatang;
}

/**
 * What is still to pay, and the most a deposit may take: the package's own
 * balance on a party Settle party prices, because the settlement applies a
 * deposit to the package only and the tab's charges are taken with Take balance
 * after it. A deposit beyond that would be applied nowhere.
 */
async function depositCeilingOf(
  tx: Exec,
  actor: ActorContext,
  branchId: string,
  live: Awaited<ReturnType<typeof liveBill>>,
): Promise<{ owed: number; ceiling: number }> {
  const money = await partyMoneyOf(tx, actor, branchId, live);
  return { owed: money.stillToPaySatang, ceiling: Math.min(money.stillToPaySatang, money.depositRoomSatang) };
}

/** A deposit over what it may take, in words that say why when the tab is the difference. */
function depositTooMuch(amount: number, room: number, owed: number, ceiling: number, reserved: number): AppError {
  const message =
    ceiling < owed
      ? `A deposit of ${baht(amount)} is more than the ${baht(room)} left to pay on the party's package. ` +
        "The guests' orders on the party's tab are paid with Take balance once the party is settled. Nothing was taken."
      : `A deposit of ${baht(amount)} is more than the ${baht(room)} still to pay on this party. Nothing was taken.`;
  return new AppError(409, PARTY_DEPOSIT_TAKE_REFUSALS.TOO_MUCH.code, message, {
    amountSatang: amount,
    stillToPaySatang: room,
    ...(ceiling < owed ? { packageBalanceSatang: ceiling, tabStillToPaySatang: owed - ceiling } : {}),
    ...(reserved > 0 ? { reservedSatang: reserved } : {}),
  });
}

/** Nothing a deposit may take: in words that send staff to Take balance when the tab is what is left. */
function depositNothingOwed(owed: number, ceiling: number, reserved: number): AppError {
  if (ceiling < owed && ceiling - reserved <= 0) {
    return new AppError(
      409,
      PARTY_DEPOSIT_TAKE_REFUSALS.NOTHING_OWED.code,
      "The party's package is paid in full, so no deposit can be taken. The guests' orders on the party's tab are paid with Take balance once the party is settled. Nothing was taken.",
      { stillToPaySatang: owed, packageBalanceSatang: ceiling, reservedSatang: reserved },
    );
  }
  return refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.NOTHING_OWED, { stillToPaySatang: owed, reservedSatang: reserved });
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
    // SCRUM-1200 — why no slip came out, when none did: a QR deposit the gateway
    // recorded is read back here, and a retry says what the first answer said.
    const slipNote = await depositSlipNoteOf(db, row.operatorId, row.id);
    const answer = await answerOf(row, true);
    // The drawer opened on the first answer; a retry must not open it again.
    return { answer: slipNote ? { ...answer, receiptNotes: [slipNote] } : answer, drawerKick: null };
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

  const done: { raced: PaymentRow | null; drawerKick: DrawerKick | null; slip: DepositSlipOutcome | null } = {
    raced: null,
    drawerKick: null,
    slip: null,
  };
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
    // SCRUM-1200 — never more than the package's own balance (`depositCeilingOf`).
    const { owed, ceiling } = await depositCeilingOf(tx, actor, clock.id, live);
    // SCRUM-1200 — and what a QR deposit still showing (or paid late) has asked for.
    const reserved =
      (await waitingOn(tx, clock.id, event.id)).filter((a) => !a.additionalBillId).reduce((sum, a) => sum + a.amountSatang, 0) +
      (await depositQrsWaiting(tx, clock.id, event.id)).reduce((sum, a) => sum + a.amountSatang, 0);
    const room = Math.max(0, ceiling - reserved);
    if (room <= 0) throw depositNothingOwed(owed, ceiling, reserved);
    if (amount > room) throw depositTooMuch(amount, room, owed, ceiling, reserved);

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
    // SCRUM-1200 — the deposit's slip, once, on this counter's receipt printer; never undoes the money.
    done.slip = await printPartyDepositSlip(tx, {
      depositId: body.paymentId,
      actorAccountId: actor.accountId,
      actionId,
      requestId: actor.requestId ?? null,
      now,
    });
    return undefined;
  });
  if (done.raced) return replay(done.raced);

  // After the commit, as every party write-back: the deposit stands here whatever
  // the OTO App answers; one it has not taken waits on the Failures page.
  await pushPartyEdit(deps, editId, { requestId: actor.requestId ?? null });
  const answer = await answerOf({ id: body.paymentId, branchId: clock.id }, false);
  const slipNote = done.slip?.note;
  return { answer: slipNote ? { ...answer, receiptNotes: [slipNote] } : answer, drawerKick: done.drawerKick };
}

// --- SCRUM-1200: a deposit by QR ---------------------------------------------------

/** The action id the QR deposit's attempt is opened under: one QR per deposit id. */
const qrActionOf = (paymentId: string) => `party-deposit:${paymentId}`;

/** What a QR deposit keeps on its attempt until the gateway confirms the money. */
interface DepositQrPayload {
  partyDepositQr?: unknown;
  partyEventId?: unknown;
  partyPaymentId?: unknown;
  takenByAccountId?: unknown;
  actionId?: unknown;
}

/**
 * `POST /parties/:id/deposits/tender` — SCRUM-1200: a party's deposit by QR,
 * the park's main way to pay.
 *
 * The SAME gateway path a sale's QR and a party balance's QR take
 * (`openQrAttempt`: the same provider, settings and simulator), opened with no
 * sale behind it. NOTHING is recorded as a deposit while it waits: the attempt
 * carries the party and the deposit's id, and only the gateway's confirmation
 * (`confirmCounterDepositQr`, in the settlement's own transaction) records the
 * deposit exactly as a cash deposit is recorded — the `pos.party_payment` row of
 * kind `deposit`, the `pos_deposit` fact to the OTO App, the `party.deposit`
 * audit — with QR as its tender. A cancel or an expiry records nothing; money
 * the gateway reports after either goes to a person, as a sale's late QR does.
 *
 * The same checks as a deposit in cash, under the party's lock, before any
 * gateway call: whole baht, at least ฿1, at most what is still to pay less what
 * every tender still waiting on the party has asked for; not settled, not
 * cancelled, not archived; a deposit that moved since the till showed it.
 *
 * The same deposit id again answers the same QR as it stands now (one QR, one
 * deposit); once it is paid, `POST /parties/:id/deposits` under that id answers
 * the deposit it recorded.
 */
export async function startPartyDepositQr(
  deps: PartyTenderDeps,
  ctx: OpContext,
  actor: ActorContext,
  partyId: string,
  body: PartyDepositTenderBody,
  now: Date = new Date(),
): Promise<StartPaymentResult> {
  const db = deps.db;
  const clock = await branchClockOf(db, actor.operatorId, body.branchId);
  await actor.assertBranchAllowed?.(clock.id);
  const event = await partyOf(db, clock.id, partyId);
  const operationCtx = { ...ctx, idempotency: undefined };
  const actionId = qrActionOf(body.paymentId);

  const stillToPayNow = async (): Promise<number> => {
    try {
      return await stillToPayOf(db, actor, clock.id, await liveBill(db, clock.id, event.id));
    } catch {
      return 0;
    }
  };
  const answerOf = async (attemptId: string, replayed: boolean): Promise<StartPaymentResult> => {
    const read = await readAttempt(db, actor.operatorId, attemptId);
    return {
      route: read.route,
      attempt: read.attempt,
      replayed,
      outstandingSatang: await stillToPayNow(),
      qrPayload: read.qrPayload,
      qrImageUrl: read.qrImageUrl,
      expiresAt: read.expiresAt,
      expiryTimerMs: read.expiryTimerMs,
    };
  };

  // The same deposit id again: the deposit it recorded, or the QR it opened.
  const [prior] = await db.select().from(partyPayment).where(eq(partyPayment.id, body.paymentId)).limit(1);
  if (prior) {
    if (prior.operatorId !== actor.operatorId || prior.otoappEventId !== event.id || prior.kind !== 'deposit') {
      throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.ID_IN_USE, { paymentId: prior.id });
    }
    await actor.assertBranchAllowed?.(prior.branchId);
    return answerOf(prior.paymentAttemptId, true);
  }
  const [opened] = await db
    .select({ id: paymentAttempt.id, operatorId: paymentAttempt.operatorId, payload: paymentAttempt.payload })
    .from(paymentAttempt)
    .where(and(eq(paymentAttempt.operatorId, actor.operatorId), eq(paymentAttempt.actionId, actionId)))
    .limit(1);
  if (opened) {
    const payload = (opened.payload ?? {}) as DepositQrPayload;
    if (payload.partyDepositQr !== true || payload.partyEventId !== event.id) {
      throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.ID_IN_USE, { paymentId: body.paymentId });
    }
    return answerOf(opened.id, true);
  }

  if (!Number.isSafeInteger(body.amountSatang) || body.amountSatang < 100 || body.amountSatang % 100 !== 0) {
    throw refuse(400, PARTY_DEPOSIT_TAKE_REFUSALS.AMOUNT, { amountSatang: body.amountSatang });
  }
  if (event.archived) throw errors.conflict('EVENT_ARCHIVED', 'This party has been archived in the OTO App');
  const counter = await stationAt(db, actor.operatorId, clock.id, body.stationId);
  if (!counter) throw errors.badRequest('A deposit is taken at a counter: name the station');
  const method = await tenderMethodOf(db, actor.operatorId, body.tender.method, body.tender.kind);
  if (method !== 'qr') throw errors.badRequest('Only a QR deposit is shown from here: cash, card and bank transfer are recorded on /deposits', { method });
  const routes = stationPaymentRoutes(counter.paymentRouting);
  if (routes.qr === 'none') throw errors.conflict(STATION_QR_DISABLED.code, STATION_QR_DISABLED.message);
  if (routes.qr !== 'gateway') throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.QR_ROUTE, { route: routes.qr });
  const tradingDay = businessDate(now, clock.timezone, clock.dayStartMinutes);
  const amount = body.amountSatang;
  const requestActionId = body.actionId ?? null;

  /** A cash deposit's checks, under the party's lock, before the invoice is minted. */
  const held: { depositBefore: number; owed: number; partyDate: string } = { depositBefore: 0, owed: 0, partyDate: '' };
  const assess = async (tx: Tx) => {
    await lockParty(tx, event.id);
    const live = await liveBill(tx, clock.id, event.id);
    const { party, confirmed, ledgers } = live;
    if (party.status === 'cancelled') throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.CANCELLED);
    if (partySettlementLive(ledgers.settlement)) {
      throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.SETTLED, { settlementId: ledgers.settlement!.id });
    }
    const depositBefore = party.depositSatang ?? 0;
    if (body.expectedDepositSatang !== undefined && body.expectedDepositSatang !== depositBefore) {
      throw refuse(409, PARTY_DEPOSIT_TAKE_REFUSALS.CHANGED, { depositSatang: depositBefore });
    }
    // SCRUM-1200 — never more than the package's own balance (`depositCeilingOf`).
    const { owed, ceiling } = await depositCeilingOf(tx, actor, clock.id, live);
    const qrsWaiting = await depositQrsWaiting(tx, clock.id, event.id);
    const reserved =
      (await waitingOn(tx, clock.id, event.id)).filter((a) => !a.additionalBillId).reduce((sum, a) => sum + a.amountSatang, 0) +
      qrsWaiting.reduce((sum, a) => sum + a.amountSatang, 0);
    const room = Math.max(0, ceiling - reserved);
    if (qrsWaiting.length > 0 && amount > room) {
      // Named, as a party balance's tender waiting is (`assessPayment`), so the deposit
      // window brings it back to be answered: a QR still showing, or paid late.
      throw errors.conflict(
        'PAYMENT_IN_FLIGHT',
        'A QR deposit on this party is still waiting for an answer. Resolve it before taking another deposit.',
        {
          reservedSatang: reserved,
          stillToPaySatang: owed,
          waiting: qrsWaiting.map((a) => ({ attemptId: a.id, paymentId: a.paymentId, stationId: a.stationId, status: a.status })),
        },
      );
    }
    if (room <= 0) throw depositNothingOwed(owed, ceiling, reserved);
    if (amount > room) throw depositTooMuch(amount, room, owed, ceiling, reserved);
    held.depositBefore = depositBefore;
    held.owed = owed;
    held.partyDate = confirmed.startDate;
  };

  const result = await openQrAttempt(db, deps.env, deps.log, operationCtx, {
    operatorId: actor.operatorId,
    branchId: clock.id,
    saleId: null,
    stationId: counter.id,
    businessDate: tradingDay,
    amountSatang: amount,
    methodCode: body.tender.method,
    kind: body.tender.kind ?? 'qr',
    actionId,
    accountId: actor.accountId,
    description: 'OTO Park party deposit',
    payload: {
      partyPayment: true,
      partyDepositQr: true,
      partyEventId: event.id,
      partyPaymentId: body.paymentId,
      takenByAccountId: actor.accountId,
      ...(requestActionId ? { actionId: requestActionId } : {}),
    },
    reserve: assess,
    attach: async (tx, attempt) => {
      await audit.record(tx, {
        actorAccountId: actor.accountId,
        operatorId: actor.operatorId,
        branchId: clock.id,
        action: 'party.deposit_tender',
        entityType: 'payment_attempt',
        entityId: attempt.id,
        actionId: requestActionId,
        requestId: actor.requestId,
        before: { depositSatang: held.depositBefore, stillToPaySatang: held.owed },
        after: {
          eventId: event.id,
          paymentId: body.paymentId,
          amountSatang: amount,
          method: body.tender.method,
          kind: method,
          attemptId: attempt.id,
          businessDate: tradingDay,
          partyDate: held.partyDate,
          stationId: counter.id,
          boxId: counter.boxId,
        },
      });
    },
  });
  return answerOf(result.attempt.id, result.replay);
}

/** What the gateway's confirmation of a QR deposit recorded, for the steps after its commit. */
export interface CounterDepositQrOutcome {
  paymentId: string;
  eventId: string;
  editId: string;
  amountSatang: number;
  /** The party was already settled or cancelled when the money landed: a person must look. */
  partyClosed?: 'settled' | 'cancelled';
}

/**
 * SCRUM-1200 — A QR DEPOSIT RECORDED ON A PARTY ALREADY SETTLED OR CANCELLED,
 * marked taken by a person (`confirmAttempt`): the same critical alert the
 * gateway's confirmation raises (`gateway.ts`, settleWithin), in the same
 * words, so the family who may have paid twice is refunded.
 */
export async function alertDepositOnClosedParty(
  db: Exec,
  attempt: { id: string; invoiceNo: string | null; amountSatang: number; operatorId: string; branchId: string },
  outcome: CounterDepositQrOutcome,
  flapWindowSeconds: number,
): Promise<void> {
  if (!outcome.partyClosed) return;
  await raiseAlert(
    // The alert's writes are plain reads and writes: inside the confirmation's own transaction.
    db as Db,
    {
      key: `payments.party_deposit_on_closed_party:${attempt.id}`,
      category: 'payments.party_deposit_on_closed_party',
      severity: 'critical',
      subject: outcome.partyClosed === 'settled'
        ? 'A party deposit QR was paid after the party was settled'
        : 'A party deposit QR was paid after the party was cancelled',
      summary:
        `Invoice ${attempt.invoiceNo} was paid (${attempt.amountSatang} satang) as a deposit after the party was ` +
        `${outcome.partyClosed}. The money is recorded as the party's deposit, but the party's bill no longer takes it: ` +
        'check the party page and refund the family what they paid twice.',
      detail: {
        attemptId: attempt.id,
        eventId: outcome.eventId,
        paymentId: outcome.paymentId,
        partyClosed: outcome.partyClosed,
        amountSatang: attempt.amountSatang,
        markedTakenByStaff: true,
      },
      operatorId: attempt.operatorId,
      branchId: attempt.branchId,
    },
    { flapWindowSeconds },
  );
}

/**
 * SCRUM-1200 — THE GATEWAY CONFIRMED A QR DEPOSIT: record it, in the
 * settlement's own transaction, exactly as `takePartyDeposit` records a cash
 * deposit — the `pos_deposit` fact (the party's one deposit after this money),
 * the `pos.party_payment` row of kind `deposit`, the `party.deposit` audit —
 * so the money and the deposit commit together or not at all. Null for any
 * other attempt, and for one already recorded. A party that cannot be read
 * throws, which rolls the settlement back with the money still at the gateway:
 * the next notification or inquiry records it (`confirmPartyDepositPaid` does
 * the same for a deposit paid by link).
 *
 * Then its deposit slip, as a cash deposit's: once, on the receipt printer of
 * the counter that showed the QR (the attempt's station, recorded on the
 * deposit), under the slip's own savepoint (`printPartyDepositSlip`), never
 * undoing or failing the money. A repeated confirmation returns above, before
 * anything is recorded or printed.
 */
export async function confirmCounterDepositQr(
  tx: Tx,
  input: { attemptId: string; source: string; requestId?: string | null; now?: Date },
): Promise<CounterDepositQrOutcome | null> {
  const [attempt] = await tx.select().from(paymentAttempt).where(eq(paymentAttempt.id, input.attemptId)).limit(1);
  if (!attempt || attempt.saleId) return null;
  const payload = (attempt.payload ?? {}) as DepositQrPayload;
  if (payload.partyDepositQr !== true || typeof payload.partyEventId !== 'string' || typeof payload.partyPaymentId !== 'string') {
    return null;
  }
  if (!PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(attempt.status)) return null;
  const eventId = payload.partyEventId;
  const paymentId = payload.partyPaymentId;
  const [already] = await tx.select({ id: partyPayment.id }).from(partyPayment).where(eq(partyPayment.id, paymentId)).limit(1);
  if (already) return null;
  const now = input.now ?? new Date();
  const accountId = typeof payload.takenByAccountId === 'string' ? payload.takenByAccountId : null;
  const actionId = typeof payload.actionId === 'string' ? payload.actionId : null;

  await lockParty(tx, eventId);
  const clock = await branchClockOf(tx, attempt.operatorId, attempt.branchId);
  const live = await liveBill(tx, clock.id, eventId);
  const counter = attempt.stationId ? await stationAt(tx, attempt.operatorId, clock.id, attempt.stationId) : null;
  const depositBefore = live.party.depositSatang ?? 0;
  const depositAfter = depositBefore + attempt.amountSatang;
  const depositDate = isoDateInTz(now, clock.timezone);
  const editId = deriveId(paymentId, 'party-deposit:write-back');
  const fields: PartyStoredEditFields = { depositSatang: depositAfter, depositDate, fact: 'pos_deposit' };
  await tx
    .insert(partyEdit)
    .values({
      id: editId,
      operatorId: attempt.operatorId,
      branchId: clock.id,
      otoappEventId: eventId,
      fields,
      syncState: 'pending',
      accountId,
      stationId: counter?.id ?? null,
      boxId: counter?.boxId ?? null,
      actionId: paymentId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
  await tx.insert(partyPayment).values({
    id: paymentId,
    operatorId: attempt.operatorId,
    branchId: clock.id,
    otoappEventId: eventId,
    paymentAttemptId: attempt.id,
    kind: 'deposit',
    writeBackEditId: editId,
    partyDate: live.confirmed.startDate,
    accountId,
    stationId: counter?.id ?? null,
    boxId: counter?.boxId ?? null,
    actionId,
    createdAt: now,
    updatedAt: now,
  });
  const settled = partySettlementLive(live.ledgers.settlement);
  await audit.record(tx, {
    // No person: the gateway said this, confirmed by an inquiry. The person who
    // showed the QR is named in `takenByAccountId` and on `party.deposit_tender`.
    actorAccountId: null,
    operatorId: attempt.operatorId,
    branchId: clock.id,
    action: 'party.deposit',
    entityType: 'party_payment',
    entityId: paymentId,
    actionId,
    requestId: input.requestId ?? null,
    before: { depositSatang: depositBefore },
    after: {
      eventId,
      amountSatang: attempt.amountSatang,
      method: attempt.methodCode ?? attempt.method,
      kind: attempt.method,
      attemptId: attempt.id,
      businessDate: attempt.businessDate,
      partyDate: live.confirmed.startDate,
      depositSatang: depositAfter,
      depositDate,
      writeBackEditId: editId,
      stationId: counter?.id ?? null,
      boxId: counter?.boxId ?? null,
      provider: 'gateway',
      source: input.source,
      invoiceNo: attempt.invoiceNo,
      takenByAccountId: accountId,
      // Money the gateway took is the party's whatever happened since the QR was shown.
      ...(live.party.status === 'cancelled' ? { partyCancelled: true } : {}),
      ...(settled ? { partySettled: true } : {}),
    },
  });
  // The deposit's slip, once, at the counter that showed the QR; never undoes the money.
  // No person asked for it: the gateway's answer did, as the deposit's audit says.
  await printPartyDepositSlip(tx, {
    depositId: paymentId,
    actorAccountId: null,
    actionId,
    requestId: input.requestId ?? null,
    now,
    stationId: counter?.id ?? null,
  });
  const partyClosed = live.party.status === 'cancelled' ? ('cancelled' as const) : settled ? ('settled' as const) : null;
  return { paymentId, eventId, editId, amountSatang: attempt.amountSatang, ...(partyClosed ? { partyClosed } : {}) };
}

/**
 * After a QR deposit's settlement committed, as after a cash deposit's: the
 * fact pushed to the OTO App. Best effort; an edit the app has not taken waits
 * on the Failures page, and the till's own answer under the same id pushes it
 * again. Never undoes the money.
 */
export async function afterCounterDepositQrPaid(
  db: Db,
  log: FastifyBaseLogger,
  outcome: CounterDepositQrOutcome,
  requestId?: string | null,
): Promise<void> {
  const { partyDirectoryNow } = await import('./party-deposit');
  const directory = partyDirectoryNow();
  if (!directory) return;
  try {
    await pushPartyEdit({ db, directory, log }, outcome.editId, { requestId: requestId ?? null });
  } catch (err) {
    log.error({ err, paymentId: outcome.paymentId }, 'a QR deposit could not be written back to the OTO App');
  }
}
