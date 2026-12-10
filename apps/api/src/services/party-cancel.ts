import { and, eq, inArray, or } from 'drizzle-orm';
import { partyCancellation, partyEdit, paymentAttempt } from '@oto/db';
import {
  PARTY_CANCEL_APPROVAL_TYPE,
  PARTY_CANCEL_REFUSALS,
  allocateRefund,
  businessDate,
  deriveId,
  isoDateInTz,
  partySettlementLive,
  type PartyCancelAnswer,
  type PartyCancelBody,
  type PartyStoredEditFields,
  type RefundAllocationEntry,
  type RefundableTender,
} from '@oto/shared';
import type { QrPayment } from '@oto/payments-2c2p';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { cancellationViewOf } from './party-cancellation-read';
import { accountNames } from './refund-slices';
import { branchClockOf, depositQrsWaiting, getParty, liveBill, partyOf, stationAt, type PartyTenderDeps } from './parties';
import { partyBandsOf } from './party-arrivals';
import { lockParty, partyLedgersOf } from './party-tab';
import { attemptChildMerchant } from './payments/attempt';
import { resolveDrawerKick, type DrawerKick } from './payments/drawer';
import { cancelQrAttempt } from './payments/gateway';
import { classify } from './refunds';
import { queuePartyCancelReceipt, type PartyCancelReceiptOutcome } from './party-cancel-receipt';
import type { ActorContext } from './sale';
import { withTx, type OpContext } from './tx';

/**
 * SCRUM-1200 — CANCELLING A PARTY BOOKING AT THE TILL, and what happens to its
 * deposit (the park's rule of 9 December: a manager decides each time; a
 * deposit is a payment towards the party's bill, never a credit).
 *
 * WHO. Staff who may book (`pos:party:book`, the route's guard) cancel a party
 * with no deposit taken at the POS, after a reason. A party with deposits taken
 * at the POS is cancelled only by an account holding the permission a refund
 * takes (`pos:refund:approve`): `mayDecide` is that check at the party's branch.
 * Staff without it send a manager the existing approval request from the till
 * (`party_cancel_deposit`, the bell and popup in the OTO App) carrying the
 * reason and the amounts; once a manager approves it, the same press with its
 * id cancels, exactly as approved (`approvalFor`).
 *
 * WHAT IS REFUSED, with nothing cancelled and nothing handed back: a party that
 * is settled at the POS (its bill is refunded instead), under way or completed,
 * one whose guests already have wristbands, one with money already taken on its
 * bill, a deposit QR a person has to look at, a deposit that moved since the
 * window showed it, an amount over the deposits or not whole baht.
 *
 * THE MONEY. One amount for the deposits taken at the POS together, handed
 * back newest deposit first, each through its own tender, split by the
 * refund's own rule (`allocateRefund`, `classify`): cash out of this till's
 * drawer (the drawer opens; End of Day takes it off the cash line on the day of
 * the cancellation); a gateway QR back through the gateway after the commit,
 * as a sale's refund goes (`settleCancellationGatewaySlices`; a refusal says
 * "hand it back in cash"); a card slip or another tender recorded for staff to
 * reverse by hand (`manual`), as a sale's is. The rest is kept by the park: it
 * stays recorded as the deposit payments it already is, with the reason on the
 * cancellation, and becomes no credit or voucher. A deposit QR still waiting
 * is taken down first (`cancelQrAttempt`), so nothing is left payable.
 *
 * THE OTO APP, FIRST. The party is cancelled in the app through the path the
 * till already writes a party by (the directory's event edit, `status:
 * cancelled`): its calendar slot is freed, the BEO says so and no kitchen or
 * bar slip prints for it. Only once the app has taken it is the money written;
 * an app that cannot be reached cancels nothing and hands nothing back. A retry
 * with the same key finishes it once: the app's cancel is a replay, and a
 * party the app already holds cancelled is not sent again.
 *
 * A PARTY CANCELLED IN THE OTO APP ITSELF keeps its deposits listed as paid on
 * the till; a manager may decide on them afterwards from the party page through
 * this same call, which then writes nothing to the app.
 */

export const PARTY_CANCEL_ACTION = 'party.cancel';

export interface PartyCancelActor extends ActorContext {
  /** The session's station, when it has one. */
  stationId?: string | null;
  /** Whether this account may decide on a deposit at the branch: the permission a refund takes. */
  mayDecide: (branchId: string) => Promise<boolean>;
}

export interface PartyCancelResult {
  answer: PartyCancelAnswer;
  /** The drawer the cash handed back opens, once it has committed. */
  drawerKick: DrawerKick | null;
  /** A gateway QR slice waits for the gateway: the route settles it after the commit. */
  gatewayPending: boolean;
}

const refuse = (status: 400 | 403 | 409 | 502 | 503, r: { code: string; message: string }, details?: Record<string, unknown>) =>
  new AppError(status, r.code, r.message, details);

/** `POST /parties/:id/cancel` — see the header. */
export async function cancelParty(
  deps: PartyTenderDeps,
  ctx: OpContext,
  actor: PartyCancelActor,
  partyId: string,
  body: PartyCancelBody,
  now: Date = new Date(),
): Promise<PartyCancelResult> {
  const db = deps.db;
  const clock = await branchClockOf(db, actor.operatorId, body.branchId);
  await actor.assertBranchAllowed?.(clock.id);
  const event = await partyOf(db, clock.id, partyId);

  const answerOf = async (row: typeof partyCancellation.$inferSelect, replayed: boolean, notes: string[] = []): Promise<PartyCancelAnswer> => {
    const party = (await getParty(db, { operatorId: actor.operatorId, branchId: row.branchId, partyId: event.id, now: new Date() })).event;
    const nameOf = await accountNames(db, [row.createdByAccountId, row.decidedByAccountId].filter((id): id is string => !!id));
    return { replayed, party, cancellation: cancellationViewOf(row, nameOf), ...(notes.length ? { receiptNotes: notes } : {}) };
  };
  const replay = async (row: typeof partyCancellation.$inferSelect): Promise<PartyCancelResult> => {
    if (row.operatorId !== actor.operatorId || row.otoappEventId !== event.id || row.id !== body.cancellationId) {
      if (row.otoappEventId === event.id && row.operatorId === actor.operatorId) {
        throw refuse(409, PARTY_CANCEL_REFUSALS.ALREADY, { cancellationId: row.id });
      }
      throw refuse(409, PARTY_CANCEL_REFUSALS.ID_IN_USE, { cancellationId: row.id });
    }
    await actor.assertBranchAllowed?.(row.branchId);
    // The drawer opened on the first answer; a retry must not open it again.
    return {
      answer: await answerOf(row, true),
      drawerKick: null,
      gatewayPending: row.tenderAllocation.some((s) => s.route === 'gateway_refund' && s.status === 'pending'),
    };
  };
  const priorOf = async () =>
    (
      await db
        .select()
        .from(partyCancellation)
        .where(
          or(
            eq(partyCancellation.id, body.cancellationId),
            and(eq(partyCancellation.operatorId, actor.operatorId), eq(partyCancellation.otoappEventId, event.id)),
          ),
        )
        .limit(1)
    )[0];
  const prior = await priorOf();
  if (prior) return replay(prior);

  const reason = body.reason.trim();
  if (!reason) throw errors.badRequest('Say why the booking is cancelled. Nothing was cancelled.');
  const counter = await stationAt(db, actor.operatorId, clock.id, body.stationId);
  if (!counter) throw errors.badRequest('A booking is cancelled at a till: name the station');

  // --- What the party holds, read before anything is changed -------------------
  const live = await liveBill(db, clock.id, event.id);
  const { party, ledgers } = live;
  if (event.archived) throw errors.conflict('EVENT_ARCHIVED', 'This party has been archived in the OTO App');
  if (partySettlementLive(ledgers.settlement)) throw refuse(409, PARTY_CANCEL_REFUSALS.SETTLED, { settlementId: ledgers.settlement!.id });
  if (party.status === 'completed' || party.status === 'in_progress') throw refuse(409, PARTY_CANCEL_REFUSALS.UNDER_WAY, { status: party.status });
  const liveBands = (await partyBandsOf(db, event.id)).filter((b) => b.status !== 'revoked');
  if (liveBands.length > 0) throw refuse(409, PARTY_CANCEL_REFUSALS.ARRIVED, { bands: liveBands.length });
  if (ledgers.payments.length > 0) throw refuse(409, PARTY_CANCEL_REFUSALS.TAB_MONEY, { payments: ledgers.payments.length });

  const depositSatang = ledgers.deposits.reduce((sum, d) => sum + d.amountSatang, 0);
  const alreadyCancelledInApp = party.status === 'cancelled';
  if (alreadyCancelledInApp && depositSatang === 0) throw refuse(409, PARTY_CANCEL_REFUSALS.ALREADY);

  const handBack = body.handBackSatang ?? 0;
  let decidedBy: string | null = null;
  let approval: { id: string; decidedByName: string | null } | null = null;
  if (depositSatang > 0) {
    if (body.handBackSatang === undefined) throw refuse(400, PARTY_CANCEL_REFUSALS.HAND_BACK_REQUIRED, { depositSatang });
    if (await actor.mayDecide(clock.id)) decidedBy = actor.accountId;
    else if (body.approvalRequestId) {
      approval = await approvalFor(deps, { branchId: clock.id, eventId: event.id, approvalRequestId: body.approvalRequestId, handBack, depositSatang });
    } else throw refuse(403, PARTY_CANCEL_REFUSALS.NEEDS_MANAGER, { depositSatang });
  }
  if (handBack % 100 !== 0) throw refuse(400, PARTY_CANCEL_REFUSALS.HAND_BACK_BAHT, { handBackSatang: handBack });
  if (handBack > depositSatang) throw refuse(409, PARTY_CANCEL_REFUSALS.HAND_BACK_TOO_MUCH, { handBackSatang: handBack, depositSatang });
  if (body.expectedDepositSatang !== undefined && body.expectedDepositSatang !== depositSatang) {
    throw refuse(409, PARTY_CANCEL_REFUSALS.CHANGED, { depositSatang });
  }

  // --- A deposit QR still waiting is taken down: nothing stays payable ---------
  const waiting = await depositQrsWaiting(db, clock.id, event.id);
  if (waiting.some((w) => w.status === 'awaiting_staff_confirmation')) throw refuse(409, PARTY_CANCEL_REFUSALS.QR_NEEDS_A_PERSON);
  const tenderActor = {
    accountId: actor.accountId,
    operatorId: actor.operatorId,
    ...(actor.requestId ? { requestId: actor.requestId } : {}),
    assertBranchAllowed: async (branchId: string) => {
      await actor.assertBranchAllowed?.(branchId);
    },
  };
  for (const w of waiting) {
    try {
      await cancelQrAttempt(db, deps.env, deps.log, ctx, tenderActor, {
        attemptId: w.id,
        reason: 'The party booking was cancelled',
        actionId: body.actionId ?? null,
      });
    } catch (err) {
      // Paid meanwhile: it is a deposit now, and the window showed another figure.
      if (err instanceof AppError && err.code === 'ATTEMPT_ALREADY_PAID') throw refuse(409, PARTY_CANCEL_REFUSALS.CHANGED);
      throw err;
    }
  }

  // --- The OTO App first: an app that cannot be reached cancels nothing --------
  const editId = deriveId(body.cancellationId, 'party-cancel:status');
  let appCancelled = false;
  if (!alreadyCancelledInApp) {
    const outcome = deps.directory?.editEvent
      ? await deps.directory.editEvent(event.id, { id: editId, editedAt: now.toISOString(), fields: { status: 'cancelled' } })
      : null;
    if (!outcome || !outcome.ok) {
      deps.log?.warn({ eventId: event.id, code: outcome?.code ?? null, status: outcome?.status ?? null }, 'party cancel not taken by the OTO App');
      if (!outcome || outcome.retryable) throw refuse(503, PARTY_CANCEL_REFUSALS.UNAVAILABLE);
      throw new AppError(502, PARTY_CANCEL_REFUSALS.REFUSED.code, `${PARTY_CANCEL_REFUSALS.REFUSED.message} ${outcome.message}`, {
        code: outcome.code,
      });
    }
    appCancelled = true;
  }

  // --- The money, and the record: one transaction ------------------------------
  const tradingDay = businessDate(now, clock.timezone, clock.dayStartMinutes);
  const done: {
    raced: typeof partyCancellation.$inferSelect | null;
    row: typeof partyCancellation.$inferSelect | null;
    drawerKick: DrawerKick | null;
    receipt: PartyCancelReceiptOutcome | null;
  } = { raced: null, row: null, drawerKick: null, receipt: null };
  await withTx(db, ctx, PARTY_CANCEL_ACTION, async (tx) => {
    await lockParty(tx, event.id);
    const [again] = await tx
      .select()
      .from(partyCancellation)
      .where(
        or(
          eq(partyCancellation.id, body.cancellationId),
          and(eq(partyCancellation.operatorId, actor.operatorId), eq(partyCancellation.otoappEventId, event.id)),
        ),
      )
      .limit(1);
    if (again) {
      done.raced = again;
      return undefined;
    }
    // The deposits again, under the party's lock: a deposit taken meanwhile is a change.
    const deposits = (await partyLedgersOf(tx, { branchId: clock.id, eventIds: [event.id] })).get(event.id)!.deposits;
    const held = deposits.reduce((sum, d) => sum + d.amountSatang, 0);
    if (held !== depositSatang) throw refuse(409, PARTY_CANCEL_REFUSALS.CHANGED, { depositSatang: held });

    const attempts = deposits.length
      ? await tx.select().from(paymentAttempt).where(inArray(paymentAttempt.id, deposits.map((d) => d.attemptId)))
      : [];
    const tenders: RefundableTender[] = attempts.map((a) => ({
      attemptId: a.id,
      method: a.method,
      methodCode: a.methodCode,
      provider: a.provider,
      channel: classify(a),
      terminalTender: a.method === 'qr' ? 'qr' : 'card',
      amountSatang: a.amountSatang,
      refundedSatang: 0,
      paidAt: (a.paidAt ?? a.createdAt).toISOString(),
    }));
    // A terminal void is queued against a sale; a deposit has none, so a slice
    // that would go back through a terminal is handed back in cash, as a
    // refused void is.
    const slices: RefundAllocationEntry[] = (handBack > 0 ? allocateRefund(handBack, tenders) : []).map((s) =>
      s.route === 'terminal_void'
        ? { ...s, status: 'failed' as const, fallback: 'cash' as const, detail: 'Hand it back in cash: a deposit is not voided on the terminal' }
        : s,
    );

    if (appCancelled) {
      await tx.insert(partyEdit).values({
        id: editId,
        operatorId: actor.operatorId,
        branchId: clock.id,
        otoappEventId: event.id,
        fields: { status: 'cancelled' } satisfies PartyStoredEditFields,
        syncState: 'synced',
        syncAttempts: 1,
        lastSyncAt: now,
        syncedAt: now,
        accountId: actor.accountId,
        stationId: counter.id,
        boxId: counter.boxId,
        actionId: body.cancellationId,
        createdAt: now,
        updatedAt: now,
      });
    }
    const [row] = await tx
      .insert(partyCancellation)
      .values({
        id: body.cancellationId,
        operatorId: actor.operatorId,
        branchId: clock.id,
        otoappEventId: event.id,
        stationId: counter.id,
        businessDate: tradingDay,
        reason,
        depositSatang: held,
        handedBackSatang: handBack,
        keptSatang: held - handBack,
        tenderAllocation: slices,
        decidedByAccountId: decidedBy,
        approvalRequestId: approval?.id ?? null,
        decidedByName: approval?.decidedByName ?? null,
        createdByAccountId: actor.accountId,
        writeBackEditId: appCancelled ? editId : null,
        actionId: body.actionId ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    done.row = row!;
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      action: PARTY_CANCEL_ACTION,
      entityType: 'party',
      entityId: event.id,
      actionId: body.actionId ?? null,
      requestId: actor.requestId,
      before: {
        status: party.status,
        depositSatang: held,
        deposits: deposits.map((d) => ({ id: d.id, amountSatang: d.amountSatang, method: d.method, businessDate: d.businessDate })),
      },
      after: {
        status: 'cancelled',
        cancellationId: body.cancellationId,
        reason,
        handedBackSatang: handBack,
        keptSatang: held - handBack,
        slices,
        decidedByAccountId: decidedBy,
        ...(approval ? { approvalRequestId: approval.id, approvedByName: approval.decidedByName } : {}),
        stationId: counter.id,
        businessDate: tradingDay,
        cancelledInApp: appCancelled ? 'now' : 'before',
        ...(appCancelled ? { writeBackEditId: editId } : {}),
        ...(waiting.length ? { depositQrsTakenDown: waiting.map((w) => w.id) } : {}),
        // Kept money stays the deposit payments it already is: named here, never turned into a credit.
        ...(held - handBack > 0 ? { keptOnCancellation: { amountSatang: held - handBack, depositIds: deposits.map((d) => d.id) } } : {}),
      },
    });
    const cash = slices.filter((s) => (s.route === 'cash' || (s.status === 'failed' && s.fallback === 'cash')) && s.amountSatang > 0);
    if (cash.length) {
      // The cash goes out of this till's drawer: it opens once the money has committed.
      done.drawerKick = await resolveDrawerKick(tx, {
        stationRow: counter,
        saleId: null,
        attemptId: cash[0]!.attemptId ?? deposits[deposits.length - 1]!.attemptId,
        actionId: body.actionId ?? null,
      });
    }
    // The refund receipt, and for cash its signed drawer copy, on this till's printer.
    if (handBack > 0) {
      done.receipt = await queuePartyCancelReceipt(tx, {
        cancellationId: body.cancellationId,
        operatorId: actor.operatorId,
        branchId: clock.id,
        stationId: counter.id,
        actorAccountId: actor.accountId,
        ...(actor.requestId ? { requestId: actor.requestId } : {}),
        now,
        drawerCopy: cash.length > 0,
      });
    }
    return undefined;
  });
  if (done.raced) return replay(done.raced);

  const row = done.row!;
  const notes = done.receipt?.note ? [done.receipt.note] : [];
  return {
    answer: await answerOf(row, false, notes),
    drawerKick: done.drawerKick,
    gatewayPending: row.tenderAllocation.some((s) => s.route === 'gateway_refund' && s.status === 'pending'),
  };
}

/**
 * A MANAGER'S APPROVAL FROM THE OTO APP, standing in for a manager at the till:
 * the request the till sent (`party_cancel_deposit`), read back from the app,
 * approved, at this branch, for this party and exactly these amounts. Anything
 * else is refused in words and nothing is cancelled. A party is cancelled once,
 * so an approval cannot be used twice.
 */
async function approvalFor(
  deps: PartyTenderDeps,
  q: { branchId: string; eventId: string; approvalRequestId: string; handBack: number; depositSatang: number },
): Promise<{ id: string; decidedByName: string | null }> {
  const outcome = deps.directory?.readApprovalRequest
    ? await deps.directory.readApprovalRequest(q.approvalRequestId.toLowerCase())
    : null;
  if (!outcome || !outcome.ok) {
    if (!outcome || outcome.retryable) throw refuse(503, PARTY_CANCEL_REFUSALS.UNAVAILABLE);
    throw refuse(409, PARTY_CANCEL_REFUSALS.APPROVAL_OTHER);
  }
  const r = outcome.body.request;
  const payload = r.payload as { eventId?: unknown; handBackSatang?: unknown; depositSatang?: unknown };
  const same =
    r.requestType === PARTY_CANCEL_APPROVAL_TYPE &&
    (r.coreBranchId ?? '').toLowerCase() === q.branchId.toLowerCase() &&
    String(payload.eventId ?? '').toLowerCase() === q.eventId.toLowerCase() &&
    payload.handBackSatang === q.handBack &&
    payload.depositSatang === q.depositSatang;
  if (!same) throw refuse(409, PARTY_CANCEL_REFUSALS.APPROVAL_OTHER);
  if (r.status === 'pending') throw refuse(409, PARTY_CANCEL_REFUSALS.APPROVAL_WAITING);
  if (r.status === 'refused') throw refuse(409, PARTY_CANCEL_REFUSALS.APPROVAL_REFUSED, { note: r.decisionNote });
  return { id: r.id, decidedByName: r.decidedByName };
}

/**
 * THE GATEWAY'S HALF of a cancellation's hand-back, after it has committed —
 * the sale refund's own steps (`settleGatewayRefunds`): `V` on a payment taken
 * the same calendar day, `R` otherwise, the other once on `4121`; a refusal or
 * an error is the slice's `failed` with "hand it back in cash". Never throws.
 */
export async function settleCancellationGatewaySlices(
  db: PartyTenderDeps['db'],
  ctx: OpContext,
  cancellationId: string,
  qr: QrPayment,
  timezone: string,
): Promise<void> {
  const [row] = await db.select().from(partyCancellation).where(eq(partyCancellation.id, cancellationId)).limit(1);
  if (!row) return;
  const pending = row.tenderAllocation.filter((s) => s.route === 'gateway_refund' && s.status === 'pending' && s.attemptId);
  for (const slice of pending) {
    const [attempt] = await db.select().from(paymentAttempt).where(eq(paymentAttempt.id, slice.attemptId!)).limit(1);
    let update: Partial<RefundAllocationEntry>;
    if (!attempt?.invoiceNo) {
      update = { status: 'failed', fallback: 'cash', detail: 'No gateway invoice to refund — hand it back in cash' };
    } else {
      const sameDay = isoDateInTz(attempt.paidAt ?? attempt.createdAt, timezone) === isoDateInTz(new Date(), timezone);
      const first: 'V' | 'R' = sameDay ? 'V' : 'R';
      let processType: 'V' | 'R' = first;
      const call = async (p: 'V' | 'R') => {
        try {
          return await qr.refund({ invoiceNo: attempt.invoiceNo!, amountSatang: slice.amountSatang, processType: p, childMerchantId: attemptChildMerchant(attempt.payload) });
        } catch (err) {
          return { state: 'failed', respCode: 'ERROR', respDesc: err instanceof AppError ? err.message : 'The gateway could not be reached', providerRefundRef: null };
        }
      };
      let answer = await call(first);
      if (answer.state === 'failed' && answer.respCode === '4121') {
        processType = first === 'V' ? 'R' : 'V';
        answer = await call(processType);
      }
      const ok = answer.respCode === '00' && answer.state !== 'failed';
      update = ok
        ? {
            status: 'done',
            processType,
            providerRef: answer.providerRefundRef,
            respCode: answer.respCode,
            detail: processType === 'V' ? 'Voided at the gateway' : 'Refunded at the gateway',
            settledAt: new Date().toISOString(),
          }
        : {
            status: 'failed',
            fallback: 'cash',
            processType,
            respCode: answer.respCode,
            detail: `The gateway refused (${answer.respDesc ?? answer.respCode}) — hand it back in cash`,
            settledAt: new Date().toISOString(),
          };
    }
    await withTx(db, { ...ctx, idempotency: undefined }, 'party.cancel.gateway', async (tx) => {
      const [live] = await tx.select().from(partyCancellation).where(eq(partyCancellation.id, cancellationId)).for('update').limit(1);
      if (!live) return undefined;
      const next = live.tenderAllocation.map((s) =>
        s.route === 'gateway_refund' && s.attemptId === slice.attemptId && s.status === 'pending' ? { ...s, ...update } : s,
      );
      await tx.update(partyCancellation).set({ tenderAllocation: next, updatedAt: new Date() }).where(eq(partyCancellation.id, cancellationId));
      await audit.record(tx, {
        actorAccountId: ctx.actorAccountId ?? null,
        operatorId: live.operatorId,
        branchId: live.branchId,
        action: update.status === 'done' ? 'party.cancel.gateway_refunded' : 'party.cancel.gateway_refused',
        entityType: 'party_cancellation',
        entityId: cancellationId,
        requestId: ctx.requestId,
        before: { slice },
        after: { slice: { ...slice, ...update } },
      });
      return undefined;
    });
  }
}
