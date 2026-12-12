import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { assertPartyDepositHistory, partyRefundBalanceOf } from './party-deposit-balance';
import { assertNoPendingExtensions, assertExtensionRefund, cancelSaleExtension } from './sale-extension-lifecycle';
import { branch, device, paymentAttempt, product, refund, sale, saleLine, station } from '@oto/db';
import {
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  PAYMENT_ATTEMPT_TERMINAL_STATUSES,
  isPartyDepositAttempt,
  isPaymentReversalPending,
  PARTY_GUESTS_ARRIVED_REFUSAL,
  partyGuestsArrived,
  WALLET_TENDER_CODE,
  WALLET_TENDER_METHOD,
  allocateRefund,
  businessDate,
  parseDayStart,
  isoDateInTz,
  newId,
  refundScopeOf,
  refundUnitAmount,
  refundStatusOf,
  saleRefundStatusOf,
  refundableSatang,
  resolveRefundAmount,
  restockLineIds,
  type RefundAllocationEntry,
  type RefundLineEntry,
  type RefundMode,
  type RefundableTender,
} from '@oto/shared';
import { roleForTender, type TerminalTender } from '@oto/box-agent';
import type { QrPayment } from '@oto/payments-2c2p';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { revokeSaleBands } from './bands';
import { releaseSaleBenefits } from './benefit-checkout';
import { releaseRefundedStays } from './checkin-paid-at-till';
import { restoreTierClaimOf } from './sale-tier';
import { isAdditionalBillReceipt } from './party-additional-bills';
import { auditVoidReleases, lockVouchersHeldFor } from './vouchers';
import { attemptChildMerchant, failAttempt } from './payments/attempt';
import { queueTerminalCommand } from './payments/terminal';
import { accountNames, refundViewOf, settleRefundSlice, type RefundView } from './refund-slices';
import { allocateReceipt, saleViewOf, type SaleView } from './sale';
import {
  restoreForRefund,
  sharedCreditRefundPolicy,
  takeBackPrepaidForRefund,
  takeBackSharedCreditForRefund,
  walletTenderOf,
} from './wallet';
import { restockForRefund } from './stock';
import { effectiveSaleLines } from './sale-free-socks';
import { releaseOpenHold } from './sale-hold-release';
import { releaseEventPassHold } from './event-pass-hold';
import { queueRefundPrepSlips, refundPrepSlipNotes } from './prep-slips';
import { queueRefundReceipt, refundGivesCash, refundReceiptNotes } from './refund-receipt';
import { assertEntryUndoable, paperTicketsOf, returnGoldenTicketsOfEntry } from './entry-undo';
import { withTx, type Exec, type OpContext, type Tx } from './tx';
import { voidSoldVouchersForRefund } from './voucher-sale-issue';
import { assertGoldenSoldNowRefundWhole } from './golden-sold-now';
import { partyRefundNoticeOf } from './party-refund-notice';

/**
 * S2-11 — REFUND A FINALISED SALE, online, with a manager's approval.
 *
 * THE RULES ARE THE PROTOTYPE'S (`mockApi.ts:recordRefund`,
 * `components/history/RefundModal.tsx`):
 *
 *   - three modes — the whole sale, by item, or a custom amount — and a reason
 *     every time;
 *   - "never refund more than is left": whatever is asked is CLAMPED to what
 *     the sale has not yet refunded, and the answer says when it was;
 *   - the sale walks `paid → partially_refunded → refunded` on the running
 *     total (`statusForRefunds`). The ledger's own status stays `finalised`
 *     until the last satang goes back and then becomes `refunded` — the
 *     `pos.sale` comment's rule, so no other reader of a finalised sale has to
 *     learn a new word;
 *   - which lines go back to stock (`restockLineIds`) — and, since S2-14b,
 *     they go back: a refund movement per line, to the place each unit was
 *     taken from (`restockForRefund`).
 *
 * WHAT THE PLAN ADDS, and each is recorded on the ticket:
 *
 *   - APPROVAL: `pos:refund:approve`, a manager's. Reception without it is
 *     refused `REFUND_APPROVAL_REQUIRED` by the route; the approver is the
 *     account that pressed it, and the row keeps asker and approver apart;
 *   - its OWN NUMBER from the station's `refund` series (`allocateReceipt`);
 *   - the money goes back WALLET → SAME TENDER → CASH (`allocateRefund`), and
 *     each tender back through what its adapter can actually do: a whole card
 *     tender is VOIDED on the terminal it was taken on — the terminal decides
 *     whether its window is still open, by its own clock, and a refusal falls
 *     back to cash; a gateway QR goes back through `QrPayment.refund`, after
 *     this transaction commits; cash is handed back at once;
 *   - ONLINE ONLY. The route is `stationTrading`, so a station forced offline
 *     is refused before anything is claimed; the till itself only queues a
 *     "refund requested" note while it is offline.
 */

type SaleRow = typeof sale.$inferSelect;
type AttemptRow = typeof paymentAttempt.$inferSelect;

export interface RefundActor {
  accountId: string;
  operatorId: string;
  /** The station the refund is made at — its refund series numbers it. */
  stationId: string | null;
  requestId?: string;
  /** `pos:refund:create` at the sale's branch — checked once the sale is loaded. */
  assertBranchAllowed: (branchId: string) => Promise<void>;
  /** `pos:refund:approve` at the sale's branch; throws `REFUND_APPROVAL_REQUIRED`. */
  assertCanApprove: (branchId: string) => Promise<void>;
}

export interface RefundSaleInput {
  mode: RefundMode;
  /** `items`: the sale lines, by id, as the detail lists them. */
  lineIds?: string[];
  /** Physical merchandise units returned for each selected sale line. */
  quantities?: Record<string, number>;
  /** Custom amount, or the reviewed cash value of a physical item return. */
  amountSatang?: number;
  reason: string;
  note?: string | null;
  actionId?: string | null;
  /**
   * SCRUM-1203 — History's "Undo this entry": the whole refund of a closed ฿0
   * sale, with nothing to give back (`entry-undo.ts`). Refused on a sale that
   * took money; prints nothing; gives back the entry's Golden Ticket.
   */
  undoZeroEntry?: boolean;
  /**
   * SCRUM-1200 — the refund window's tick: staff read that the party's guests
   * have already arrived. A party's settlement with any guest wristband issued
   * is refused without it (`PARTY_GUESTS_ARRIVED`); every other sale ignores it.
   */
  arrivalsAcknowledged?: boolean;
}

export interface RefundSaleResult {
  /** True when this press had already been recorded and nothing was written. */
  replay: boolean;
  refund: RefundView;
  sale: SaleView;
  refundStatus: 'none' | 'partially_refunded' | 'refunded';
  refundableSatang: number;
  /** What was asked for, before the clamp; `clamped` says whether it was cut down. */
  requestedSatang: number;
  clamped: boolean;
  /**
   * SCRUM-900 — what the kitchen and the bar were not sent, in the shape of a
   * sale's `printing.notes`: "Void slip for the bar not printed — no bar
   * printer at …". Empty when every slip was queued or none was due. A replay
   * says what the first answer said.
   */
  printing: { notes: string[] };
}

/**
 * How a tender that took money can be reversed.
 *
 * S2-14a round 2 — STORED VALUE IS TOLD APART BY METHOD AND CODE. Only the
 * platform-written tender (method `wallet`, code `wallet_credit`, no device)
 * is the wallet channel. The terminal's Alipay / WeChat "wallet" is `qr` money
 * on a device with `payload.tender = 'wallet'`: it goes back through the
 * terminal (or cash), never onto a stored-value wallet.
 */
export function classify(row: Pick<AttemptRow, 'method' | 'methodCode' | 'deviceId' | 'invoiceNo' | 'provider'>): RefundableTender['channel'] {
  if (row.method === WALLET_TENDER_METHOD && row.methodCode === WALLET_TENDER_CODE && !row.deviceId) return 'wallet';
  if (row.method === WALLET_TENDER_METHOD) return 'manual';
  if (row.method === 'cash') return 'cash';
  if (row.deviceId) return 'terminal';
  if (row.invoiceNo && (row.provider === '2c2p' || row.provider === 'simulator')) return 'gateway';
  return 'manual';
}

function terminalTenderOf(row: AttemptRow): TerminalTender {
  const tender = ((row.payload ?? {}) as { tender?: string }).tender;
  if (tender === 'card' || tender === 'qr' || tender === 'wallet') return tender;
  return row.method === 'qr' ? 'qr' : 'card';
}

/** Which kind of sale this is, for the restock rule: the shop, the food counter, or tickets. */
function saleKindOf(row: SaleRow, lines: readonly (typeof saleLine.$inferSelect)[]): 'ticket' | 'fnb' | 'merch' {
  if (row.salesChannel === 'shop' || lines.every((l) => l.kind === 'merch_item')) return 'merch';
  if (row.salesChannel === 'fnb' || lines.every((l) => l.kind === 'fnb_item')) return 'fnb';
  return 'ticket';
}

/** Lines that hold stock at all; admission and fees never go back on a shelf. */
const STOCKED_KINDS = new Set(['socks', 'addon', 'merch_item', 'fnb_item']);

async function viewOfRefund(db: Exec, row: typeof refund.$inferSelect): Promise<RefundView> {
  return refundViewOf(row, await accountNames(db, [row.approvedByAccountId, row.createdByAccountId]));
}

async function answerFor(
  db: Exec,
  saleRow: SaleRow,
  refundRow: typeof refund.$inferSelect,
  extra: { replay: boolean; requestedSatang: number; clamped: boolean },
): Promise<Omit<RefundSaleResult, 'printing'>> {
  const party = await partyRefundBalanceOf(db, saleRow.id);
  let refundable = party ? party.reviewRequired ? 0 : party.remainingSatang : refundableSatang(saleRow.grossSatang, saleRow.refundedSatang);
  if (saleRow.status === 'voided' || saleRow.status === 'refunded') refundable = 0;
  return {
    replay: extra.replay,
    refund: await viewOfRefund(db, refundRow),
    sale: await saleViewOf(db, saleRow),
    // A part-paid sale closed by its refund gave back everything it took (SCRUM-891: as the sale read says).
    refundStatus: saleRefundStatusOf(saleRow),
    refundableSatang: refundable,
    requestedSatang: extra.requestedSatang,
    clamped: extra.clamped,
  };
}

/**
 * Write one refund, whole: the number, the row, the running total on the sale,
 * the terminal voids it needs queued, and the audit row — one transaction.
 */
export async function refundSale(
  tx: Tx,
  actor: RefundActor,
  saleId: string,
  input: RefundSaleInput,
  now: Date = new Date(),
): Promise<RefundSaleResult> {
  const [row] = await tx.select().from(sale).where(eq(sale.id, saleId)).for('update').limit(1);
  if (!row || row.operatorId !== actor.operatorId) throw errors.notFound('Sale not found');
  await actor.assertBranchAllowed(row.branchId);
  await actor.assertCanApprove(row.branchId);

  // Pressing Refund twice: the press is the key, as a tender's is.
  if (input.actionId) {
    const [already] = await tx
      .select()
      .from(refund)
      .where(and(eq(refund.operatorId, row.operatorId), eq(refund.actionId, input.actionId)))
      .limit(1);
    if (already) {
      if (already.saleId !== saleId) {
        throw errors.conflict('ACTION_ID_REUSED', 'That action id already recorded a refund of another sale', {
          saleId: already.saleId,
        });
      }
      return {
        ...(await answerFor(tx, row, already, {
          replay: true,
          requestedSatang: already.amountSatang,
          clamped: false,
        })),
        printing: {
          notes: [
            ...(await refundPrepSlipNotes(tx, { saleId, refundId: already.id })),
            ...(await refundReceiptNotes(tx, already.id)),
          ],
        },
      };
    }
  }

  if (await isAdditionalBillReceipt(tx, row.operatorId, saleId)) {
    throw errors.conflict('ADDITIONAL_BILL_REFUND_BLOCKED', 'Additional party bill receipts cannot be refunded.');
  }
  if (row.status === 'voided') {
    throw errors.conflict('SALE_VOIDED', 'This sale was voided — there is nothing to refund');
  }
  if (row.status === 'refunded') {
    throw errors.conflict('SALE_FULLY_REFUNDED', 'This sale is already fully refunded');
  }
  const notClosed = () =>
    errors.conflict(
      'SALE_NOT_FINALISED',
      'This sale is not closed — a sale that took no money is voided, not refunded',
    );
  /**
   * SCRUM-416 — A PART-PAID SALE. Money was taken on it (cash, or wallet credit
   * spent before a declined remainder) and the rest never came: it cannot be
   * voided (`SALE_HAS_PAYMENT`) and it never closed, so without this it held
   * its voucher, its benefit and its document check for ever. A manager's
   * refund of EVERYTHING taken is the way out: the money goes back through the
   * same allocation as any refund, and the sale is closed as void in the same
   * transaction — which lets its vouchers go (the trigger in 0021), gives the
   * benefit and the document check back, exactly as `voidSale` does.
   */
  const partPaid = row.status === 'tendering';
  const undo = input.undoZeroEntry === true;
  if (undo && input.mode !== 'whole') throw errors.badRequest('An entry is undone whole');
  // SCRUM-1203 — a ฿0 entry only, refused in words before anything is written.
  if (undo) await assertEntryUndoable(tx, row);
  if (row.status !== 'finalised' && !partPaid) throw notClosed();
  const reason = input.reason.trim();
  await assertNoPendingExtensions(tx, row.id);
  if (!reason) throw errors.badRequest('A refund needs a reason');

  const party = await partyRefundBalanceOf(tx, saleId);
  if (party) assertPartyDepositHistory(party);
  /**
   * SCRUM-1200 — A SETTLED PARTY WHOSE GUESTS HAVE ARRIVED is not normally
   * refunded: the refund window warns, lists the guests on the party's tab and
   * asks for one tick that the warning was read. Refused without that tick, in
   * words that send staff to that window; nothing is discarded here, and the
   * audit row says what the warning said.
   */
  const arrivals = await partyRefundNoticeOf(tx, saleId);
  const guestsArrived = partyGuestsArrived(arrivals) ? arrivals : null;
  if (guestsArrived && input.arrivalsAcknowledged !== true) {
    throw errors.conflict(PARTY_GUESTS_ARRIVED_REFUSAL.code, PARTY_GUESTS_ARRIVED_REFUSAL.message, {
      bandsIssued: guestsArrived.bandsIssued,
      bandsActive: guestsArrived.bandsActive,
      guestsOnTab: guestsArrived.onTab.length,
    });
  }
  let remaining = party?.remainingSatang ?? refundableSatang(row.grossSatang, row.refundedSatang);
  let heldVouchers: { id: string; code: string }[] = [];
  /**
   * SCRUM-876 — a party's deposit on a part-paid settlement (`isPartyDepositAttempt`)
   * is not money this sale took: it was paid in the OTO App and stays the
   * party's, held for the next settlement. It is neither refunded nor counted
   * here; its record is cancelled with the sale below, as `voidSale` does.
   */
  let deposits: { id: string; payload: unknown }[] = [];
  if (partPaid) {
    const tried = await tx
      .select({ id: paymentAttempt.id, status: paymentAttempt.status, amountSatang: paymentAttempt.amountSatang, methodCode: paymentAttempt.methodCode, payload: paymentAttempt.payload })
      .from(paymentAttempt)
      .where(eq(paymentAttempt.saleId, saleId));
    const inFlight = tried.filter(
      (a) => !PAYMENT_ATTEMPT_TERMINAL_STATUSES.includes(a.status) || isPaymentReversalPending(a.payload),
    );
    if (inFlight.length > 0) {
      throw errors.conflict(
        'PAYMENT_IN_FLIGHT',
        'A payment on this sale is still in progress — finish or cancel it before refunding the sale',
        { attempts: inFlight.map((a) => ({ id: a.id, status: a.status })) },
      );
    }
    deposits = tried.filter((a) => PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status) && isPartyDepositAttempt(a));
    const takenSatang = tried
      .filter((a) => PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status) && !isPartyDepositAttempt(a))
      .reduce((sum, a) => sum + a.amountSatang, 0);
    if (takenSatang <= 0) throw notClosed();
    if (input.mode !== 'whole') {
      throw errors.conflict(
        'PART_PAID_REFUND_WHOLE_ONLY',
        'This sale was never fully paid — refund everything taken on it, and the sale is closed',
        { takenSatang },
      );
    }
    remaining = party?.remainingSatang ?? Math.max(0, takenSatang - row.refundedSatang);
    // Sale first, its vouchers next: the order the payment path and the void take.
    heldVouchers = await lockVouchersHeldFor(tx, { saleId, operatorId: row.operatorId });
  }
  const retainOnly = !partPaid && input.mode === 'whole' && remaining === 0 && (party?.retainableSatang ?? 0) > 0;
  if (remaining <= 0 && !retainOnly && !undo) throw errors.conflict('NOTHING_TO_REFUND', 'Nothing is left to refund on this sale');
  if (party && !partPaid) {
    const tried = await tx.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, saleId));
    if (tried.some((a) => !PAYMENT_ATTEMPT_TERMINAL_STATUSES.includes(a.status) || isPaymentReversalPending(a.payload))) {
      throw errors.conflict('PAYMENT_IN_FLIGHT', 'A payment is still in progress. Resolve it before refunding this settlement.');
    }
  }

  const lines = await effectiveSaleLines(tx, saleId);
  const earlier = await tx.select().from(refund).where(eq(refund.saleId, saleId));
  const refundedUnits = new Map<string, number>();
  const returnedUnits = new Map<string, number>();
  for (const previous of earlier.flatMap((r) => r.lines ?? [])) {
    if (!previous.restockOnly) refundedUnits.set(previous.saleLineId, (refundedUnits.get(previous.saleLineId) ?? 0) + previous.quantity);
    if (previous.restock) returnedUnits.set(previous.saleLineId, (returnedUnits.get(previous.saleLineId) ?? 0) + previous.quantity);
  }
  const saleKind = saleKindOf(row, lines);
  const earlierLines = new Set(lines.filter(l => (refundedUnits.get(l.id) ?? 0) >= l.quantity).map(l => l.id));
  const restocked = new Set(lines.filter((l) => (returnedUnits.get(l.id) ?? 0) >= l.quantity).map((l) => l.id));
  const withQuantity = (line: (typeof lines)[number]) => {
    const previous = refundedUnits.get(line.id) ?? 0;
    const available = line.quantity - previous;
    const quantity = input.quantities?.[line.id] ?? available;
    if (quantity <= 0 || !Number.isInteger(quantity) || quantity > available) {
      throw errors.conflict('REFUND_QUANTITY_UNAVAILABLE', 'The requested units are no longer available to return. Refresh this receipt.');
    }
    return {
      ...line, quantity,
      grossSatang: refundUnitAmount(line.grossSatang, line.quantity, previous, quantity),
      taxSatang: refundUnitAmount(line.taxSatang, line.quantity, previous, quantity),
    };
  };
  for (const id of Object.keys(input.quantities ?? {})) {
    if (input.mode !== 'items' || saleKind !== 'merch' || !input.lineIds?.includes(id) || !lines.some(l => l.id === id && l.kind === 'merch_item')) {
      throw errors.badRequest('Return quantities must name merchandise items selected on this receipt.');
    }
  }

  let picked: (typeof saleLine.$inferSelect)[] = [];
  if (input.mode === 'items') {
    const ids = [...new Set(input.lineIds ?? [])];
    if (ids.length === 0) throw errors.badRequest('Pick at least one line to refund');
    const byId = new Map(lines.map((l) => [l.id, l]));
    const unknown = ids.filter((id) => !byId.has(id));
    if (unknown.length) throw errors.badRequest('Those lines are not on this sale', { lineIds: unknown });
    const again = ids.filter((id) => earlierLines.has(id));
    if (again.length) {
      throw errors.conflict('REFUND_LINE_ALREADY_REFUNDED', 'An earlier refund already covered those lines', {
        lineIds: again,
      });
    }
    const selectedLines = ids.map(id => byId.get(id)!);
    const childGroups = new Set(selectedLines.filter(line => line.kind === 'kids').map(line => line.cartLineId));
    const selectedIds = new Set(ids);
    for (const line of lines) {
      if (childGroups.has(line.cartLineId) && line.grossSatang > 0 && !earlierLines.has(line.id)) selectedIds.add(line.id);
    }
    picked = [...selectedIds].map(id => withQuantity(byId.get(id)!));
  }
  const amount = resolveRefundAmount({
    mode: input.mode,
    remainingSatang: remaining,
    itemsSatang: picked.reduce((sum, l) => sum + l.grossSatang, 0),
    customSatang: input.amountSatang,
  });
  // SCRUM-1203 — a Golden Ticket sold and used on this sale goes back only with the whole sale.
  if (!partPaid && input.mode === 'items') {
    const pickedIds = new Set(picked.map((l) => l.id));
    const picksEveryLine = lines.every((l) => l.quantity <= 0 || earlierLines.has(l.id) || pickedIds.has(l.id));
    await assertGoldenSoldNowRefundWhole(tx, row, picked, picksEveryLine);
  }
  if (input.mode === 'items' && Object.keys(input.quantities ?? {}).length > 0 &&
      input.amountSatang !== undefined && input.amountSatang !== amount.amountSatang) {
    throw errors.conflict('REFUND_AMOUNT_CHANGED', 'The refundable amount changed. Refresh this receipt and review the units and amount again.');
  }
  if (amount.amountSatang <= 0 && !retainOnly && !undo) throw errors.badRequest('A refund has to give something back');
  const closesParty = party !== null && amount.amountSatang >= remaining;
  const retainedPartyDepositSatang = closesParty ? party.retainableSatang : 0;
  await assertExtensionRefund(tx, row.id, amount.amountSatang, remaining);

  // --- The lines it covers, and what goes back to stock ---------------------
  // A part-paid sale's money is not its lines' money: no line is carried, and
  // any stock it took goes back below as returned-to-stock only.
  const covered = partPaid
    ? []
    : input.mode === 'whole'
      ? lines.filter((l) => l.quantity > (refundedUnits.get(l.id) ?? 0)).map(withQuantity)
      : picked;
  // The design's scope: full when this refund takes everything still left, in
  // any mode. Earlier refunds were full-scope only if they emptied the sale,
  // which the status checks above already refuse to refund again.
  const scope = refundScopeOf(amount.amountSatang, remaining);
  const restock = new Set(
    restockLineIds({
      saleKind,
      mode: input.mode,
      scope,
      coveredLineIds: covered.map((l) => l.id),
      allLineIds: lines.filter((l) => l.quantity > 0).map((l) => l.id),
      alreadyRestocked: restocked,
      // SCRUM-1203 — a ฿0 entry has had no refund at all: its free items (the socks) go back on the shelf.
      earlierFullScope: !undo && row.refundedSatang >= row.grossSatang,
    }),
  );
  if (saleKind === 'ticket') {
    const addOnIds = covered.flatMap(line => line.kind === 'addon' && line.productId && line.grossSatang > 0 ? [line.productId] : []);
    const sockProducts = addOnIds.length ? await tx.select({ id: product.id }).from(product)
      .where(and(eq(product.operatorId, row.operatorId), or(eq(product.branchId, row.branchId), isNull(product.branchId)),
        inArray(product.id, addOnIds), inArray(product.code, ['AO-SOCKS', 'AO-GRIPSOCKS']))) : [];
    const sockIds = new Set(sockProducts.map(item => item.id));
    for (const line of covered) {
      const socks = line.kind === 'socks' || (line.kind === 'addon' && line.productId && sockIds.has(line.productId));
      if (socks && line.grossSatang > 0 && !restocked.has(line.id)) restock.add(line.id);
    }
  }
  const coveredIds = new Set(covered.map((l) => l.id));
  const lineEntries: RefundLineEntry[] = covered.map((l) => ({
    saleLineId: l.id,
    label: l.label,
    quantity: l.quantity,
    grossSatang: l.grossSatang,
    ...(saleKind === 'ticket' && input.mode === 'items' && { taxSatang: l.taxSatang }),
    restock: restock.has(l.id) && STOCKED_KINDS.has(l.kind),
  }));
  // A full-scope refund also returns stocked lines whose money it does not
  // carry — a custom amount, or a line an earlier partial refund covered. Each
  // is named on this refund as returned to stock only, so `restocked` above
  // finds it and no later read counts its money twice.
  for (const l of lines) {
    if (coveredIds.has(l.id) || !restock.has(l.id) || !STOCKED_KINDS.has(l.kind)) continue;
    lineEntries.push({
      saleLineId: l.id,
      label: l.label,
      quantity: l.quantity - (returnedUnits.get(l.id) ?? 0),
      grossSatang: 0,
      restock: true,
      restockOnly: true,
    });
  }

  // --- Where the money goes back ---------------------------------------------
  const attempts = (
    await tx.select().from(paymentAttempt).where(eq(paymentAttempt.saleId, saleId))
  ).filter((a) => PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status) && !isPartyDepositAttempt(a));
  const sentBack = new Map<string, number>();
  for (const earlierRefund of earlier) {
    for (const entry of earlierRefund.tenderAllocation ?? []) {
      if (entry.attemptId) sentBack.set(entry.attemptId, (sentBack.get(entry.attemptId) ?? 0) + entry.amountSatang);
    }
  }
  const tenders: RefundableTender[] = [];
  for (const a of attempts) {
    const channel = classify(a);
    let refundedSatang = sentBack.get(a.id) ?? 0;
    if (channel === 'wallet') {
      // S2-14a — the ledger's word on what this credit tender can still take
      // back: credit actually used, less what earlier refunds restored.
      const spent = await walletTenderOf(tx, row.operatorId, a.id);
      refundedSatang = spent ? Math.max(refundedSatang, a.amountSatang - (spent.usedSatang - spent.restoredSatang)) : a.amountSatang;
    }
    tenders.push({
      attemptId: a.id,
      method: a.method,
      methodCode: a.methodCode,
      provider: a.provider,
      channel,
      terminalTender: a.deviceId ? terminalTenderOf(a) : null,
      amountSatang: a.amountSatang,
      refundedSatang,
      paidAt: (a.paidAt ?? a.createdAt).toISOString(),
    });
  }
  const allocation = allocateRefund(amount.amountSatang, tenders);

  // --- The number, from the station's refund series --------------------------
  const refundStationId = actor.stationId ?? row.stationId;
  const [st] = await tx.select().from(station).where(eq(station.id, refundStationId)).limit(1);
  const numberingStation = st && st.branchId === row.branchId && st.codePrefix ? st : null;
  const series = numberingStation ?? (await tx.select().from(station).where(eq(station.id, row.stationId)).limit(1))[0];
  if (!series?.codePrefix) {
    throw errors.badRequest('This station has no code prefix, so it cannot number a refund — set one on the station');
  }
  const number = await allocateReceipt(
    tx,
    { operatorId: row.operatorId, branchId: row.branchId, stationId: series.id, series: `${series.codePrefix}-R` },
    'refund',
  );

  const refundId = newId();
  // A terminal void is queued now, in this transaction, so it cannot exist
  // without the refund it serves; its answer finds the slice by action id.
  const byAttempt = new Map(attempts.map((a) => [a.id, a]));
  const slices: RefundAllocationEntry[] = [];
  for (const entry of allocation) {
    if (entry.route !== 'terminal_void' || !entry.attemptId) {
      slices.push(entry);
      continue;
    }
    const attempt = byAttempt.get(entry.attemptId)!;
    const queued = await queueRefundVoid(tx, { attempt, refundId, amountSatang: entry.amountSatang, actor });
    slices.push(
      queued
        ? { ...entry, actionId: queued, detail: 'Void sent to the terminal' }
        : {
            ...entry,
            route: 'cash',
            status: 'done',
            detail: 'The terminal cannot be reached for a void — handed back in cash',
          },
    );
  }

  const [written] = await tx
    .insert(refund)
    .values({
      id: refundId,
      operatorId: row.operatorId,
      branchId: row.branchId,
      saleId,
      stationId: series.id,
      number: number.number,
      amountSatang: amount.amountSatang,
      retainedPartyDepositSatang,
      mode: input.mode,
      reason,
      note: input.note?.trim() || null,
      approvedByAccountId: actor.accountId,
      createdByAccountId: actor.accountId,
      lines: lineEntries,
      tenderAllocation: slices,
      actionId: input.actionId ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (!written) throw new Error('the refund was not written');

  /**
   * S2-14a round 2 — THE WALLET SLICES SETTLE NOW, in this transaction (plan
   * §2.4): each credits back to the SAME wallet its tender spent, capped at
   * what that tender used less what was already restored, keyed by this
   * refund and the attempt so a replay restores once. Whatever the cap holds
   * back is handed over in cash, as its own slice. After the row exists,
   * because the wallet's entry names it.
   */
  let finalRow = written;
  if (slices.some((s) => s.route === 'wallet' && s.status === 'pending')) {
    const settled: RefundAllocationEntry[] = [];
    let cashTopUp = 0;
    for (const slice of slices) {
      if (slice.route !== 'wallet' || slice.status !== 'pending' || !slice.attemptId) {
        settled.push(slice);
        continue;
      }
      const restored = await restoreForRefund(
        tx,
        { accountId: actor.accountId, operatorId: actor.operatorId, requestId: actor.requestId ?? null },
        {
          refundId,
          saleId,
          attemptId: slice.attemptId,
          amountSatang: slice.amountSatang,
          branchId: row.branchId,
          stationId: actor.stationId,
          now,
        },
      );
      const back = restored?.restoredSatang ?? 0;
      if (back > 0) {
        settled.push({
          ...slice,
          amountSatang: back,
          status: 'done',
          detail: 'Put back on the wallet it was spent from',
          settledAt: now.toISOString(),
        });
      }
      cashTopUp += slice.amountSatang - back;
    }
    if (cashTopUp > 0) {
      settled.push({
        attemptId: null,
        method: 'cash',
        methodCode: null,
        provider: null,
        route: 'cash',
        amountSatang: cashTopUp,
        status: 'done',
        detail: 'More than the wallet tender can take back — handed back in cash',
      });
    }
    const [updated] = await tx
      .update(refund)
      .set({ tenderAllocation: settled, updatedAt: now })
      .where(eq(refund.id, refundId))
      .returning();
    if (updated) finalRow = updated;
    slices.splice(0, slices.length, ...settled);
  }

  // SCRUM-481 — a refunded prepaid-food line takes its unspent credit off the
  // child's band here, or refuses the whole refund once that credit is spent.
  const prepaidTakenBack = await takeBackPrepaidForRefund(
    tx,
    { accountId: actor.accountId, operatorId: actor.operatorId, requestId: actor.requestId ?? null },
    { refundId, saleId, lines: covered, branchId: row.branchId, stationId: actor.stationId, now },
  );

  const refundedSatang = row.refundedSatang + amount.amountSatang;
  const full = closesParty || refundedSatang >= row.grossSatang;

  /**
   * SCRUM-798 — a refund that pays back a Golden Ticket takes its code back
   * here (void, audited), or refuses the whole refund once that code has been
   * used or is on a sale. The lines it pays back are the ones it covers, and
   * every line still unrefunded when it empties the sale (a custom amount
   * carries no line). A part-paid sale never closed, so it issued no code.
   */
  const soldVouchersVoided = partPaid
    ? []
    : await voidSoldVouchersForRefund(
        tx,
        { accountId: actor.accountId, requestId: actor.requestId ?? null },
        {
          saleRow: row,
          refundId,
          reason,
          lines: full ? lines.filter((l) => l.quantity > 0 && !earlierLines.has(l.id)) : covered,
          now,
          wholeSale: full,
        },
      );

  /**
   * SCRUM-1205 — a refunded ticket keeps the credit it granted (OD-W4), except
   * the order's one Eat & Play credit: with `sharedCreditRefundPolicy` on (it
   * is, since 10 Dec 2026) a refunded Eat & Play pass takes its share of that
   * credit back from what is still unspent, never below ฿0, and the refund is
   * never refused for credit already eaten (`takeBackSharedCreditForRefund`).
   * A part-paid sale never closed, so it granted nothing.
   */
  if (!partPaid && sharedCreditRefundPolicy.takeBack) {
    await takeBackSharedCreditForRefund(
      tx,
      { accountId: actor.accountId, operatorId: actor.operatorId, requestId: actor.requestId ?? null },
      {
        refundId,
        saleId,
        // The units each line still had to refund: a ticket line is refunded whole, once.
        lines: full
          ? lines
              .filter((l) => l.quantity > 0 && !earlierLines.has(l.id))
              .map((l) => ({ ...l, quantity: l.quantity - (refundedUnits.get(l.id) ?? 0) }))
          : covered,
        branchId: row.branchId,
        stationId: actor.stationId,
        now,
      },
    );
  }

  /**
   * S2-14b — THE STOCK GOES BACK, in this transaction: each line the restock
   * decision returns, to the place its units left from (the sale's own
   * movements, read back). Keyed by the sale line, so whichever refund carries
   * a line, it is put back once. A line sold before the ledger existed took
   * nothing off a shelf and puts nothing back (OD-S5).
   */
  // SCRUM-1010: the trading day the refund falls on is the park's day NOW,
  // read from the park's current setting. The sale's frozen copy of the day
  // start answers which day the SALE was on; a refund made after the park's
  // day start changed (05:00 to midnight) must not be dated by the old rule.
  const [park] = await tx
    .select({ timezone: branch.timezone, dayStart: branch.businessDayStart })
    .from(branch)
    .where(and(eq(branch.id, row.branchId), eq(branch.operatorId, row.operatorId)))
    .limit(1);
  const restockedMovements = await restockForRefund(tx, {
    operatorId: row.operatorId,
    branchId: row.branchId,
    saleId,
    refundId,
    saleLineIds: lineEntries.filter((l) => l.restock).map((l) => l.saleLineId),
    partialUnits: new Map(lineEntries.flatMap(entry => {
      const original = lines.find(line => line.id === entry.saleLineId);
      if (!entry.restock || !original || entry.quantity === original.quantity) return [];
      return [[entry.saleLineId, { sold: original.quantity, previous: returnedUnits.get(entry.saleLineId) ?? 0, returning: entry.quantity }]];
    })),
    businessDate: businessDate(
      now,
      park?.timezone ?? row.timezone,
      parseDayStart(park?.dayStart ?? row.businessDayStart),
    ),
    stationId: series.id,
    actorAccountId: actor.accountId,
    requestId: actor.requestId ?? null,
    now,
  });

  if (saleKind === 'merch' && lineEntries.some(entry => entry.restock)) {
    for (const entry of lineEntries.filter(line => line.restock)) {
      entry.stockUnitsAdded = restockedMovements.filter(m => m.saleLineId === entry.saleLineId)
        .reduce((total, movement) => total + movement.quantity, 0);
    }
    const [updated] = await tx.update(refund).set({ lines: lineEntries }).where(eq(refund.id, refundId)).returning();
    if (updated) finalRow = updated;
  }

  const [after] = await tx
    .update(sale)
    .set({
      refundedSatang,
      ...(partPaid
        ? {
            // Closed as void: it never finished, and a voided sale is the one
            // closed state that needs no receipt number. The status change
            // fires 0021's trigger, which releases `heldVouchers` with their
            // ledger rows; the document check is let go in the same statement,
            // as `voidSale` does.
            status: 'voided' as const,
            voidedAt: now,
            voidedByAccountId: actor.accountId,
            voidReason: reason,
            tierClaimId: null,
          }
        : full
          ? { status: 'refunded' as const, refundedAt: now }
          : {}),
    })
    .where(eq(sale.id, saleId))
    .returning();
  if (!after) throw new Error('the sale was not updated');
  // SCRUM-876 — the deposit's record goes with the closed settlement; the deposit stays the party's.
  if (closesParty && !partPaid && party.depositAttemptId && retainedPartyDepositSatang > 0) {
    deposits = await tx.select({ id: paymentAttempt.id, payload: paymentAttempt.payload }).from(paymentAttempt).where(eq(paymentAttempt.id, party.depositAttemptId));
  }
  for (const deposit of deposits) {
    await failAttempt(tx, deposit.id, {
      status: 'cancelled',
      payload: {
        ...((deposit.payload as Record<string, unknown> | null) ?? {}),
        cancelledWithSale: { at: now.toISOString(), accountId: actor.accountId, reason, refundId, retainedPartyDepositSatang },
      },
    });
  }
  if (full || partPaid) await cancelSaleExtension(tx, after, actor, now);
  // SCRUM-909 — a waiting drop-off child whose own line this refund paid back
  // is unfiled from the sale: unpaid again, never stranded on a refunded line.
  // The lines are the ones the Golden Ticket void reads above.
  const releasedStayIds = partPaid
    ? []
    : await releaseRefundedStays(
        tx,
        { accountId: actor.accountId, operatorId: actor.operatorId, requestId: actor.requestId ?? null },
        {
          saleRow: row,
          lines: full ? lines.filter((l) => l.quantity > 0 && !earlierLines.has(l.id)) : covered,
          refundId,
          now,
        },
      );

  let partPaidClose: { releasedVoucherIds: string[]; releasedBenefitApplicationIds: string[]; restoredTierClaimId: string | null } | null = null;
  if (partPaid) {
    // SCRUM-774 — a part-paid sale refunded whole from Held sales leaves the list closed.
    await releaseOpenHold(tx, saleId, 'refunded', actor, now);
    // SCRUM-913 — closed as void, as `voidSale` closes one: an event pass it was
    // waiting to pay for is let go with it, never landed on the roster later.
    await releaseEventPassHold(tx, after, actor, now);
    const voucherScope = { saleId, operatorId: row.operatorId, branchId: row.branchId, stationId: row.stationId };
    await auditVoidReleases(tx, voucherScope, heldVouchers, { accountId: actor.accountId, requestId: actor.requestId }, reason);
    const benefitActor = { accountId: actor.accountId, operatorId: actor.operatorId, requestId: actor.requestId ?? null };
    partPaidClose = {
      releasedVoucherIds: heldVouchers.map((v) => v.id),
      releasedBenefitApplicationIds: await releaseSaleBenefits(tx, saleId, benefitActor, 'voided', now),
      restoredTierClaimId: await restoreTierClaimOf(
        tx,
        { accountId: actor.accountId, operatorId: actor.operatorId, requestId: actor.requestId },
        saleId,
        row.branchId,
      ),
    };
  }

  // A refund that empties the sale kills its bands: the admission it paid for
  // is gone, so the bands go with it in the same transaction, and the box's
  // deny list refuses them. A partial refund leaves the bands of every line
  // still standing — some of the party is still inside. SCRUM-1206: but a line
  // it pays back in full (a refund by item: Edit order's Remove or Replace)
  // loses its bands, with the same event.
  const revokedBandIds = full
    ? await revokeSaleBands(tx, saleId, {
        refundId,
        reason,
        stationId: actor.stationId,
        accountId: actor.accountId,
      })
    : await revokeSaleBands(tx, saleId, {
        refundId,
        reason,
        stationId: actor.stationId,
        accountId: actor.accountId,
        saleLineIds: covered
          .filter((l) => {
            const sold = lines.find((s) => s.id === l.id)?.quantity ?? 0;
            return sold > 0 && (refundedUnits.get(l.id) ?? 0) + l.quantity >= sold;
          })
          .map((l) => l.id),
      });

  /**
   * SCRUM-861 — the kitchen and the bar are told: each station that printed
   * a ticket for this sale gets a VOID slip of the lines this refund
   * cancelled there and, when some of its lines stand, an UPDATED slip of what
   * is still to make. Under its own savepoint, never throwing: a slip that
   * cannot be queued is an audit row, and the refund stands.
   */
  const slips = await queueRefundPrepSlips(tx, {
    saleRow: after,
    refund: {
      id: refundId,
      number: finalRow.number,
      coveredLineIds: covered.map((l) => l.id),
      earlierLineIds: [...earlierLines],
      full,
    },
    actor: { accountId: actor.accountId, operatorId: actor.operatorId, requestId: actor.requestId },
    actionId: input.actionId ?? null,
    now,
  });

  /**
   * SCRUM-1209 — the refund's own receipt, on the receipt printer of the
   * station it was made at, in this transaction: no refund without its paper
   * queued, no paper without its refund. Under its own savepoint, never
   * throwing, as the slips above.
   */
  // SCRUM-1203 — an undone ฿0 entry hands nothing back and prints nothing.
  const receipt = undo ? { job: null, drawerJob: null, note: null } : await queueRefundReceipt(tx, {
    refundId,
    operatorId: row.operatorId,
    branchId: row.branchId,
    // The till that pressed Refund. A session at no till prints nothing.
    stationId: actor.stationId,
    actorAccountId: actor.accountId,
    ...(actor.requestId ? { requestId: actor.requestId } : {}),
    now,
    // A cash refund's second, signed paper for the drawer; a card or QR refund prints one.
    drawerCopy: refundGivesCash(slices),
  });

  // SCRUM-1203 — the undone entry's Golden Ticket is unused again; a collected paper ticket is handed back.
  const goldenTicketsReturned = undo
    ? await returnGoldenTicketsOfEntry(tx, { accountId: actor.accountId, requestId: actor.requestId ?? null }, row, actor.stationId, now)
    : [];
  const paperTicketsHandedBack = undo ? paperTicketsOf(lines) : [];

  await audit.record(tx, {
    actorAccountId: actor.accountId,
    operatorId: actor.operatorId,
    branchId: row.branchId,
    action: undo ? 'sale.entry_undo' : 'sale.refund',
    entityType: 'sale',
    entityId: saleId,
    actionId: input.actionId ?? null,
    requestId: actor.requestId,
    before: {
      status: row.status,
      refundedSatang: row.refundedSatang,
      refundStatus: refundStatusOf(row.grossSatang, row.refundedSatang),
      ...(partPaid ? { tierClaimId: row.tierClaimId } : {}),
    },
    after: {
      status: after.status,
      refundedSatang,
      refundStatus: saleRefundStatusOf({ status: after.status, grossSatang: after.grossSatang, refundedSatang }),
      refundId,
      number: number.number,
      amountSatang: amount.amountSatang,
      requestedSatang: amount.requestedSatang,
      retainedPartyDepositSatang,
      mode: input.mode,
      reason,
      approvedByAccountId: actor.accountId,
      slices: slices.map((s) => ({ attemptId: s.attemptId, route: s.route, amountSatang: s.amountSatang, status: s.status })),
      revokedBandIds,
      receiptPrintJobId: receipt.job?.id ?? null,
      ...(receipt.drawerJob ? { drawerCopyPrintJobId: receipt.drawerJob.id } : {}),
      ...(undo ? { undoZeroEntry: true, goldenTicketsReturned, paperTicketsHandedBack } : {}),
      ...(prepaidTakenBack.length ? { prepaidCreditTakenBack: prepaidTakenBack } : {}),
      ...(soldVouchersVoided.length ? { soldVouchersVoided } : {}),
      ...(releasedStayIds.length ? { releasedStayIds } : {}),
      ...(partPaidClose ? { partPaid: true, ...partPaidClose } : {}),
      ...(guestsArrived
        ? {
            partyGuestsArrived: {
              acknowledged: true,
              bandsIssued: guestsArrived.bandsIssued,
              bandsActive: guestsArrived.bandsActive,
              chargesLeftOnTab: guestsArrived.onTab.length,
              unpaidChargesLeftOnTab: guestsArrived.onTab.filter((g) => g.unpaid).length,
              unpaidLeftOnTabSatang: guestsArrived.onTab.filter((g) => g.unpaid).reduce((n, g) => n + g.priceSatang, 0),
            },
          }
        : {}),
      restocked: restockedMovements.map((m) => ({
        stockItemId: m.stockItemId,
        stockLocationId: m.stockLocationId,
        quantity: m.quantity,
      })),
    },
  });

  return {
    ...(await answerFor(tx, after, finalRow, {
      replay: false,
      requestedSatang: amount.requestedSatang,
      clamped: amount.clamped,
    })),
    printing: { notes: [...slips.notes, ...(receipt.note ? [receipt.note] : [])] },
  };
}

/**
 * Queue the terminal void a card slice needs: `payload.void` on the attempt,
 * so the box's answer is read as a VOID (`phaseOf` in `payments/terminal.ts`)
 * and routed back to this refund, and the command itself. Keyed on what each
 * vendor voids by — the transaction reference, and a GHL card's approval code
 * beside it — exactly as the partial-approval rescue is (`refuseAndVoid`).
 *
 * Null when the void cannot be sent: no transaction reference was ever
 * recorded, or the terminal is not on a box. The slice is then cash.
 */
async function queueRefundVoid(
  tx: Tx,
  input: { attempt: AttemptRow; refundId: string; amountSatang: number; actor: RefundActor },
): Promise<string | null> {
  const { attempt } = input;
  const tranRef = attempt.tranRef ?? attempt.invoiceNo ?? attempt.terminalRef;
  if (!tranRef || !attempt.deviceId) return null;
  const [deviceRow] = await tx.select().from(device).where(eq(device.id, attempt.deviceId)).limit(1);
  if (!deviceRow?.boxId) return null;
  const payload = (attempt.payload ?? {}) as Record<string, unknown> & { wallet?: string | null };
  const tender = terminalTenderOf(attempt);
  const actionId = newId();
  await tx
    .update(paymentAttempt)
    .set({
      payload: {
        ...payload,
        void: {
          actionId,
          queuedAt: new Date().toISOString(),
          amountSatang: input.amountSatang,
          reason: 'refund',
          refundId: input.refundId,
        },
      } as never,
    })
    .where(eq(paymentAttempt.id, attempt.id));
  await queueTerminalCommand(tx, {
    boxId: deviceRow.boxId,
    branchId: attempt.branchId,
    operatorId: attempt.operatorId,
    actorAccountId: input.actor.accountId,
    actionId,
    requestId: input.actor.requestId,
    payload: {
      mode: 'void',
      attemptId: attempt.id,
      deviceId: deviceRow.id,
      stationId: attempt.stationId,
      role: roleForTender(tender),
      amountSatang: input.amountSatang,
      tender,
      ...(payload.wallet ? { wallet: payload.wallet } : {}),
      tranRef,
      ...(attempt.approvalCode ? { approvalCode: attempt.approvalCode } : {}),
    },
  });
  return actionId;
}

/**
 * THE GATEWAY'S HALF, after the refund has committed: each pending gateway
 * slice goes to `QrPayment.refund`, and its answer is stamped on the slice.
 *
 * After, not inside: this is a call to somebody else's server, and holding the
 * sale's row lock across it would stop the counter while 2C2P thinks. The cost
 * is stated rather than hidden — a crash between the commit and this call
 * leaves the slice `pending`, visible on the History detail, for a person to
 * finish; nothing is paid twice, because the slice is only ever sent from here.
 *
 * `V` first on a payment taken the same trading day (a void, before the
 * acquirer's cut-off) and `R` otherwise; an answer that the other one was
 * needed (`4121`) is tried the other way once. Never throws: a failure is the
 * slice's `failed`, and staff hand the money back in cash.
 */
export async function settleGatewayRefunds(
  db: Parameters<typeof withTx>[0],
  ctx: OpContext,
  refundId: string,
  qr: QrPayment,
): Promise<void> {
  const [row] = await db.select().from(refund).where(eq(refund.id, refundId)).limit(1);
  if (!row) return;
  const pending = (row.tenderAllocation ?? []).filter(
    (entry) => entry.route === 'gateway_refund' && entry.status === 'pending' && entry.attemptId,
  );
  for (const slice of pending) {
    const [attempt] = await db.select().from(paymentAttempt).where(eq(paymentAttempt.id, slice.attemptId!)).limit(1);
    const invoiceNo = attempt?.invoiceNo;
    let update: Partial<RefundAllocationEntry>;
    if (!attempt || !invoiceNo) {
      update = { status: 'failed', fallback: 'cash', detail: 'No gateway invoice to refund — hand it back in cash' };
    } else {
      const [saleRow] = await db.select().from(sale).where(eq(sale.id, row.saleId)).limit(1);
      const sameDay = saleRow
        ? sameDayAs(attempt.paidAt ?? attempt.createdAt, new Date(), saleRow.timezone)
        : false;
      const first: 'V' | 'R' = sameDay ? 'V' : 'R';
      const second: 'V' | 'R' = first === 'V' ? 'R' : 'V';
      let processType = first;
      let answer = await callRefund(qr, invoiceNo, slice.amountSatang, first, attemptChildMerchant(attempt.payload));
      if (answer.state === 'failed' && answer.respCode === '4121') {
        processType = second;
        answer = await callRefund(qr, invoiceNo, slice.amountSatang, second, attemptChildMerchant(attempt.payload));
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
    await withTx(db, { ...ctx, idempotency: undefined }, 'refund.gateway', (tx) =>
      settleRefundSlice(tx, {
        refundId,
        match: (entry) => entry.route === 'gateway_refund' && entry.attemptId === slice.attemptId,
        update,
        actorAccountId: ctx.actorAccountId ?? null,
        requestId: ctx.requestId,
        action: update.status === 'done' ? 'refund.gateway_refunded' : 'refund.gateway_refused',
      }),
    );
  }
}

/**
 * Whether the payment was taken on the calendar day, in the branch's zone,
 * that the refund is being made — inside the acquirer's same-day cut-off, so a
 * void (`V`) rather than a refund (`R`). The gateway has the last word: a `4121`
 * answer sends the other one.
 */
function sameDayAs(paidAt: Date, at: Date, timezone: string): boolean {
  return isoDateInTz(paidAt, timezone) === isoDateInTz(at, timezone);
}

async function callRefund(
  qr: QrPayment,
  invoiceNo: string,
  amountSatang: number,
  processType: 'V' | 'R',
  childMerchantId?: string,
): Promise<{ state: string; respCode: string; respDesc: string | null; providerRefundRef: string | null }> {
  try {
    return await qr.refund({ invoiceNo, amountSatang, processType, childMerchantId });
  } catch (err) {
    return {
      state: 'failed',
      respCode: 'ERROR',
      respDesc: err instanceof AppError ? err.message : 'The gateway could not be reached',
      providerRefundRef: null,
    };
  }
}
