import { and, asc, eq, ne } from 'drizzle-orm';
import { auditLog, branch, operator, partyPayment, paymentAttempt, paymentMethod, printJob, station } from '@oto/db';
import {
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  newId,
  partyDepositSlipDocument,
  partySettleFormDefaults,
  partySettlementLive,
  receiptTenderLabel,
  reprintRootOf,
  type PartyDepositSlipLine,
  type PartyDepositSlipReprintAnswer,
  type PartyDepositSlipReprintBody,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { getEventPackage } from './otoapp-events';
import { liveBill } from './parties';
import {
  PARTY_DEPOSIT_SLIP_ACTION,
  PARTY_DEPOSIT_SLIP_REPRINT_ACTION,
  PARTY_DEPOSIT_SLIP_SUBJECT,
  storedDepositSlipOf,
} from './party-deposit-slip-store';
import { readPartyPlan } from './party-plan';
import { quotePartySettlement } from './party-settlement';
import { lockParty } from './party-tab';
import { accountNames } from './refund-slices';
import { writeJob, type JobScope } from './sale-printing';
import type { ActorContext } from './sale';
import { withTx, type Exec, type OpContext, type Tx } from './tx';

/**
 * SCRUM-1200 — A PARTY DEPOSIT PRINTS ITS SLIP, ONCE.
 *
 * `printPartyDepositSlip` takes a RECORDED deposit (its `pos.party_payment`
 * id, kind `deposit`, its tender taken) and, inside the caller's transaction:
 * composes the slip (`partyDepositSlipDocument` in `@oto/shared`: the branch's
 * receipt heading, "Party deposit", the booking number, the party's date and
 * time, what was taken now and how, the party's total, paid so far and balance
 * after it, the member of staff and the time, and that it is not a tax
 * invoice), keeps it on its audit row (`party-deposit-slip-store.ts`), and
 * queues it to the receipt printer of the station that took the deposit, as a
 * sale's receipt is queued (`writeJob`, kind `receipt`): the box fetches the
 * slip by the job's id and prints it on the receipt template it already has,
 * so no box release is needed.
 *
 * ONCE: a deposit with a slip already gets nothing more, so a retried deposit,
 * or the counter path and a gateway's confirmation both reaching here, print
 * one slip. A copy is "Print again" on the party page
 * (`reprintPartyDepositSlip`).
 *
 * A station with no box, or no receipt printer: the deposit stands, the slip
 * is kept (so "Print again" at a till with a printer prints it) and the note
 * says no slip was printed. Under a savepoint and never throwing: the money is
 * the fact; a slip that could not be made is an audit row and a note.
 */

export interface DepositSlipOutcome {
  status: 'printed' | 'no_printer' | 'already' | 'failed';
  printJobId: string | null;
  /** What the till says when no slip came out; null when one is on its way. */
  note: string | null;
}

export const DEPOSIT_SLIP_NO_PRINTER = 'No deposit slip was printed: this till has no receipt printer.';
export const DEPOSIT_SLIP_FAILED = 'The deposit is recorded, but its slip could not be printed.';

/**
 * What the till says about a recorded deposit's slip when it reads the deposit
 * back (a QR deposit the gateway recorded, a retry after a lost answer): null
 * when its slip went to a receipt printer (or it was recorded before slips),
 * else why none did.
 */
export async function depositSlipNoteOf(db: Exec, operatorId: string, depositId: string): Promise<string | null> {
  const held = await storedDepositSlipOf(db, operatorId, depositId);
  if (!held) {
    const [failed] = await db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.operatorId, operatorId),
          eq(auditLog.action, 'party.deposit_slip_failed'),
          eq(auditLog.entityType, 'party_payment'),
          eq(auditLog.entityId, depositId),
        ),
      )
      .limit(1);
    return failed ? DEPOSIT_SLIP_FAILED : null;
  }
  return held.status === 'printed' ? null : DEPOSIT_SLIP_NO_PRINTER;
}

/**
 * The party's money as the POS party page shows it, before or after a deposit:
 * the package as Settle party would price it on the form's own counts plus what
 * the tab holds, the deposit and the tab's payments, and what is still to pay;
 * else, with no plan the POS can price (or a party the POS settles on its tab),
 * the tab's own bill. `takePartyDeposit`'s ceiling and the slip's figures.
 *
 * SCRUM-1218 — what the party OWES, priced without the party day's door rule
 * (`PartyPricingOptions`): a party booked with children and no adult yet is
 * owed its lines, and a deposit may pay towards them. Settle party still
 * refuses it until an adult is counted.
 */
export async function partyMoneyOf(
  tx: Exec,
  actor: Pick<ActorContext, 'accountId' | 'operatorId'> & Partial<ActorContext>,
  branchId: string,
  live: Awaited<ReturnType<typeof liveBill>>,
): Promise<{ totalSatang: number; paidSatang: number; stillToPaySatang: number; depositRoomSatang: number }> {
  const { party, bill } = live;
  const read = await readPartyPlan(tx, { branchId, eventId: party.id });
  if (read.plan) {
    try {
      const quote = await quotePartySettlement(
        tx,
        { ...(actor as ActorContext), branchId },
        { branchId, event: party, plan: read.plan, body: { branchId, ...partySettleFormDefaults(read.plan, party) } },
        undefined,
        { withoutDoorRule: true },
      );
      const settlesOnTab = quote.walkUps > 0 || bill.paidSatang > bill.chargesSatang;
      if (!settlesOnTab) {
        const totalSatang = quote.totalSatang + bill.chargesSatang;
        // The WHOLE deposit, never the part the package's total caps (`quoteOf`): the rest is carried
        // onto the party's tab as a payment when it is settled.
        // Once a settlement holds the party its carry is already a payment on the tab (`partyLedgersOf`,
        // in `bill.paidSatang`), so it is counted there and only there.
        const carriedSatang = partySettlementLive(live.ledgers.settlement) ? 0 : (quote.depositCarriedSatang ?? 0);
        const paidSatang = quote.depositSatang + carriedSatang + bill.paidSatang;
        const stillToPaySatang = Math.max(0, totalSatang - paidSatang);
        return {
          totalSatang,
          paidSatang,
          stillToPaySatang,
          // SCRUM-1200 — a deposit pays towards the party's whole bill as it stands today: the package's
          // balance and the guests' orders on its tab. What is beyond the package is carried to the tab
          // at the settlement; paying ahead for orders nobody has made yet is not offered.
          depositRoomSatang: stillToPaySatang,
        };
      }
    } catch (err) {
      // The POS cannot price the plan (its own refusal): the tab's bill is what it shows.
      if (!(err instanceof AppError && err.statusCode === 409)) throw err;
    }
  }
  return {
    totalSatang: bill.totalSatang,
    paidSatang: bill.depositSatang + bill.paidSatang,
    stillToPaySatang: bill.outstandingSatang,
    // Settled on the tab: the deposit is applied to the whole bill, the tab's charges included.
    depositRoomSatang: bill.outstandingSatang,
  };
}

type DepositRow = typeof partyPayment.$inferSelect;
type StationRow = typeof station.$inferSelect;

/**
 * SCRUM-1200 — A CUSTOM PARTY'S LINES FOR ITS DEPOSIT SLIP, as they stand when
 * the deposit is taken: the lines the party's total is priced from — the
 * settlement engine's lines for its plan (`quotePartySettlement`, as
 * `partyMoneyOf` prices the total), each free item the plan publishes (a line
 * agreed at ฿0, published by the OTO App as an included line with its name
 * only, so printed as one), and what the party's tab holds. Null — the slip as
 * a fixed package's — for any other party, or when the lines do not add up to
 * the total the slip prints, so the paper always adds up.
 */
async function customPartySlipLinesOf(
  tx: Tx,
  actor: { accountId: string; operatorId: string },
  branchId: string,
  live: Awaited<ReturnType<typeof liveBill>>,
  totalSatang: number,
): Promise<PartyDepositSlipLine[] | null> {
  const { row } = await getEventPackage(tx, { branchId, eventId: live.party.id });
  if ((row?.package as { custom?: unknown } | null | undefined)?.custom !== true) return null;
  const read = await readPartyPlan(tx, { branchId, eventId: live.party.id });
  if (!read.plan) return null;
  const plan = read.plan;
  let quote: Awaited<ReturnType<typeof quotePartySettlement>>;
  try {
    // Under its own savepoint: lines that cannot be priced leave the slip as a fixed package's, never no slip.
    quote = await tx.transaction((sp) =>
      quotePartySettlement(
        sp,
        { ...(actor as ActorContext), branchId },
        { branchId, event: live.party, plan, body: { branchId, ...partySettleFormDefaults(plan, live.party) } },
        undefined,
        // SCRUM-1218 — priced as `partyMoneyOf` prices the total, so the lines add up to it.
        { withoutDoorRule: true },
      ),
    );
  } catch {
    return null;
  }
  const lines: PartyDepositSlipLine[] = quote.lines
    // The Custom Party's own package line carries no price: its lines are the party.
    .filter((l) => !(l.role === 'package' && l.totalSatang === 0))
    .map((l) => ({ name: l.label, quantity: l.quantity, totalSatang: l.totalSatang }));
  for (const free of read.plan.package.includedLines) lines.push({ name: free.label, quantity: 1, totalSatang: 0 });
  if (live.bill.chargesSatang > 0) lines.push({ name: 'On the party tab', quantity: 1, totalSatang: live.bill.chargesSatang });
  const sum = lines.reduce((s, l) => s + l.totalSatang, 0);
  return lines.length > 0 && sum === totalSatang ? lines : null;
}

/** Compose the slip of one recorded deposit, from the record and the party as it stands now. */
async function composeSlip(tx: Tx, deposit: DepositRow, actor: { accountId: string; operatorId: string }) {
  const [attempt] = await tx.select().from(paymentAttempt).where(eq(paymentAttempt.id, deposit.paymentAttemptId)).limit(1);
  if (!attempt || !PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(attempt.status)) {
    throw new AppError(409, 'PARTY_DEPOSIT_NOT_TAKEN', 'the deposit has not been taken');
  }
  const [place] = await tx
    .select({ operatorName: operator.name, branchName: branch.name, legalName: branch.legalName, taxBranchNumber: branch.taxBranchNumber, taxId: branch.taxId, timezone: branch.timezone })
    .from(branch)
    .innerJoin(operator, eq(operator.id, branch.operatorId))
    .where(eq(branch.id, deposit.branchId))
    .limit(1);
  const live = await liveBill(tx, deposit.branchId, deposit.otoappEventId);
  const money = await partyMoneyOf(tx, actor, deposit.branchId, live);
  const code = attempt.methodCode ?? attempt.method;
  const [method] = await tx
    .select({ label: paymentMethod.label })
    .from(paymentMethod)
    .where(and(eq(paymentMethod.operatorId, deposit.operatorId), eq(paymentMethod.code, code)))
    .limit(1);
  const payload = (attempt.payload ?? {}) as { reference?: unknown };
  const reference = attempt.approvalCode
    ? `Approval ${attempt.approvalCode}`
    : typeof payload.reference === 'string' && payload.reference.trim()
      ? payload.reference.trim()
      : null;
  const nameOf = await accountNames(tx, deposit.accountId ? [deposit.accountId] : []);
  // SCRUM-1200 — a Custom Party's slip lists its lines; kept with the slip, so Print again prints them as they were.
  const partyLines = await customPartySlipLinesOf(tx, actor, deposit.branchId, live, money.totalSatang);
  return partyDepositSlipDocument({
    partyLines,
    legalName: place?.legalName ?? null,
    taxBranchNumber: place?.taxBranchNumber ?? null,
    taxId: place?.taxId ?? null,
    operatorName: place?.operatorName ?? null,
    branchName: place?.branchName ?? null,
    partyTitle: live.party.title,
    bookingNumber: live.party.bookingNumber ?? null,
    partyDate: live.confirmed.startDate,
    partyStartTime: live.party.startTime ? live.party.startTime.slice(0, 5) : null,
    amountSatang: attempt.amountSatang,
    methodLabel: method?.label ?? receiptTenderLabel({ method: code, last4: attempt.last4 ?? null }),
    tenderedSatang: attempt.tenderedSatang ?? null,
    changeSatang: attempt.changeSatang ?? null,
    reference,
    totalSatang: money.totalSatang,
    paidSoFarSatang: money.paidSatang,
    balanceSatang: money.stillToPaySatang,
    staffName: deposit.accountId ? nameOf(deposit.accountId) : null,
    takenAt: attempt.paidAt ?? deposit.createdAt,
    timezone: place?.timezone ?? 'Asia/Bangkok',
  });
}

/** Queue one job of the slip on a station's receipt printer; null when the station is on no box. */
async function queueSlip(
  tx: Tx,
  q: {
    operatorId: string;
    branchId: string;
    depositId: string;
    stationRow: StationRow | null;
    actorAccountId: string | null;
    actionId: string;
    requestId?: string;
    now: Date;
    reprintOf?: string | null;
    reprintReason?: string | null;
  },
) {
  if (!q.stationRow?.boxId) return null;
  const scope: JobScope = {
    operatorId: q.operatorId,
    branchId: q.branchId,
    saleId: null,
    stationRow: q.stationRow,
    actorAccountId: q.actorAccountId,
    actionId: q.actionId,
    ...(q.requestId ? { requestId: q.requestId } : {}),
    now: q.now,
  };
  return writeJob(
    tx,
    scope,
    {
      kind: 'receipt',
      subjectType: PARTY_DEPOSIT_SLIP_SUBJECT,
      subjectId: q.depositId,
      ...(q.reprintOf ? { reprintOf: q.reprintOf } : {}),
      ...(q.reprintReason ? { reprintReason: q.reprintReason } : {}),
    },
    0,
  );
}

async function stationRowOf(tx: Exec, operatorId: string, stationId: string | null): Promise<StationRow | null> {
  if (!stationId) return null;
  const [row] = await tx
    .select()
    .from(station)
    .where(and(eq(station.id, stationId), eq(station.operatorId, operatorId)))
    .limit(1);
  return row ?? null;
}

/**
 * THE ONE CALL a recorded deposit makes, wherever it is recorded: the counter
 * (`takePartyDeposit`) and a gateway's confirmation of a QR deposit alike.
 * Inside the caller's transaction; never throws. See the header.
 */
export async function printPartyDepositSlip(
  tx: Tx,
  q: {
    /** The recorded deposit: its `party_payment` id. */
    depositId: string;
    actorAccountId: string | null;
    actionId?: string | null;
    requestId?: string | null;
    now: Date;
    /** The station to print at; the deposit's own when not named. */
    stationId?: string | null;
  },
): Promise<DepositSlipOutcome> {
  let operatorId: string | null = null;
  let branchId: string | null = null;
  try {
    return await tx.transaction(async (sp): Promise<DepositSlipOutcome> => {
      const [deposit] = await sp.select().from(partyPayment).where(eq(partyPayment.id, q.depositId)).limit(1);
      if (!deposit || deposit.kind !== 'deposit') throw new AppError(404, 'PARTY_DEPOSIT_NOT_FOUND', 'no such deposit');
      operatorId = deposit.operatorId;
      branchId = deposit.branchId;
      await lockParty(sp, deposit.otoappEventId);
      const held = await storedDepositSlipOf(sp, deposit.operatorId, deposit.id);
      if (held) return { status: 'already', printJobId: held.printJobId, note: null };
      const actor = { accountId: q.actorAccountId ?? deposit.accountId ?? '', operatorId: deposit.operatorId };
      const document = await composeSlip(sp, deposit, actor);
      const stationRow = await stationRowOf(sp, deposit.operatorId, q.stationId ?? deposit.stationId);
      const job = await queueSlip(sp, {
        operatorId: deposit.operatorId,
        branchId: deposit.branchId,
        depositId: deposit.id,
        stationRow,
        actorAccountId: q.actorAccountId,
        actionId: q.actionId ?? `party-deposit:${deposit.id}:slip`,
        ...(q.requestId ? { requestId: q.requestId } : {}),
        now: q.now,
      });
      const printed = job?.status === 'queued';
      await audit.record(sp, {
        actorAccountId: q.actorAccountId,
        operatorId: deposit.operatorId,
        branchId: deposit.branchId,
        action: PARTY_DEPOSIT_SLIP_ACTION,
        entityType: 'party_payment',
        entityId: deposit.id,
        actionId: q.actionId ?? null,
        requestId: q.requestId ?? undefined,
        after: {
          eventId: deposit.otoappEventId,
          status: printed ? 'printed' : 'no_printer',
          printJobId: job?.id ?? null,
          stationId: stationRow?.id ?? null,
          document,
        },
      });
      return { status: printed ? 'printed' : 'no_printer', printJobId: job?.id ?? null, note: printed ? null : DEPOSIT_SLIP_NO_PRINTER };
    });
  } catch (err) {
    const code = err instanceof AppError ? err.code : 'PARTY_DEPOSIT_SLIP_FAILED';
    if (operatorId) {
      await audit.record(tx, {
        actorAccountId: q.actorAccountId,
        operatorId,
        branchId,
        action: 'party.deposit_slip_failed',
        entityType: 'party_payment',
        entityId: q.depositId,
        actionId: q.actionId ?? null,
        requestId: q.requestId ?? undefined,
        after: { error: code },
      });
    }
    return { status: 'failed', printJobId: null, note: DEPOSIT_SLIP_FAILED };
  }
}

/**
 * `POST /parties/:id/deposits/:paymentId/slip` — "Print again" on the party
 * page's line of a deposit: a copy of the slip as it was composed, on the
 * receipt printer of the till pressing it. A deposit recorded before slips
 * existed gets its first slip here, and one whose slip never reached a printer
 * (taken at a till with none) prints it as the first slip, not a copy. The
 * same action id again answers the job it made and prints nothing.
 */
export async function reprintPartyDepositSlip(
  db: Exec,
  ctx: OpContext,
  actor: ActorContext,
  partyId: string,
  paymentId: string,
  body: PartyDepositSlipReprintBody & { actionId?: string | null },
  now: Date = new Date(),
): Promise<PartyDepositSlipReprintAnswer> {
  const actionId = body.actionId ?? newId();
  return withTx(db, ctx, 'party.deposit_slip_reprint', async (tx): Promise<PartyDepositSlipReprintAnswer> => {
    const [deposit] = await tx.select().from(partyPayment).where(eq(partyPayment.id, paymentId)).limit(1);
    if (
      !deposit ||
      deposit.kind !== 'deposit' ||
      deposit.operatorId !== actor.operatorId ||
      deposit.branchId !== body.branchId ||
      deposit.otoappEventId.toLowerCase() !== partyId.toLowerCase()
    ) {
      throw errors.notFound('No such deposit on this party');
    }
    await actor.assertBranchAllowed?.(deposit.branchId);
    const stationRow = await stationRowOf(tx, actor.operatorId, body.stationId);
    if (!stationRow || stationRow.archivedAt) throw errors.notFound('Station not found');
    if (stationRow.branchId !== deposit.branchId) throw errors.badRequest('That station belongs to another branch');

    // The same press again: the job it made, nothing more.
    const [made] = await tx
      .select({ id: printJob.id, status: printJob.status })
      .from(printJob)
      .where(
        and(
          eq(printJob.subjectType, PARTY_DEPOSIT_SLIP_SUBJECT),
          eq(printJob.subjectId, deposit.id),
          eq(printJob.actionId, actionId),
        ),
      )
      .limit(1);
    if (made) {
      const printed = made.status !== 'skipped';
      return { replayed: true, printed, printJobId: made.id, note: printed ? null : DEPOSIT_SLIP_NO_PRINTER };
    }

    const stored = await storedDepositSlipOf(tx, deposit.operatorId, deposit.id);
    if (!stored) {
      // Recorded before slips: its first slip, at this till.
      const first = await printPartyDepositSlip(tx, {
        depositId: deposit.id,
        actorAccountId: actor.accountId,
        actionId,
        requestId: actor.requestId ?? null,
        now,
        stationId: stationRow.id,
      });
      if (first.status === 'failed') throw errors.conflict('PARTY_DEPOSIT_SLIP_FAILED', first.note ?? 'The slip could not be made');
      return { replayed: false, printed: first.status === 'printed', printJobId: first.printJobId, note: first.note };
    }
    // A copy once a slip has gone to a printer; until then (no printer where it
    // was taken) this is the family's first slip, and it says no "(copy)".
    const [sent] = await tx
      .select({ id: printJob.id, reprintOf: printJob.reprintOf })
      .from(printJob)
      .where(
        and(
          eq(printJob.subjectType, PARTY_DEPOSIT_SLIP_SUBJECT),
          eq(printJob.subjectId, deposit.id),
          ne(printJob.status, 'skipped'),
        ),
      )
      .orderBy(asc(printJob.queuedAt), asc(printJob.id))
      .limit(1);
    const job = await queueSlip(tx, {
      operatorId: deposit.operatorId,
      branchId: deposit.branchId,
      depositId: deposit.id,
      stationRow,
      actorAccountId: actor.accountId,
      actionId,
      ...(actor.requestId ? { requestId: actor.requestId } : {}),
      now,
      ...(sent ? { reprintOf: reprintRootOf(sent), reprintReason: 'Print again from the party page' } : {}),
    });
    const printed = job?.status === 'queued';
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: deposit.operatorId,
      branchId: deposit.branchId,
      action: PARTY_DEPOSIT_SLIP_REPRINT_ACTION,
      entityType: 'party_payment',
      entityId: deposit.id,
      actionId,
      requestId: actor.requestId,
      after: { eventId: deposit.otoappEventId, printJobId: job?.id ?? null, status: printed ? 'printed' : 'no_printer', stationId: stationRow.id },
    });
    return { replayed: false, printed, printJobId: job?.id ?? null, note: printed ? null : DEPOSIT_SLIP_NO_PRINTER };
  });
}
