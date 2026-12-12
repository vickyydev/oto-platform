import { FoodPickupHandoff } from '@/components/fnb/FoodPickupHandoff';
import { MissedPrepNotice } from '@/components/fnb/MissedPrepNotice';
import { useSaleExtensions } from '@/components/history/SaleExtensions';
import { useSupervisionAdditions } from '@/components/history/SupervisionAdditions';
import { useOrderEdit } from '@/components/history/OrderEdit';
import type { BandScanSlot } from '@/lib/tabScan';
import type { StationDisplayHandoff } from '@/lib/displaySession';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GuestTabs } from '@/components/fnb/GuestTabs';
import { useLocation } from 'wouter';
import {
  PAID_ONLINE_TENDER_METHOD,
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  PAYMENT_ATTEMPT_TERMINAL_STATUSES,
  SALE_REPRINT_KINDS,
  PARTY_GUESTS_ARRIVED_AT_COUNTER,
  PARTY_GUESTS_ARRIVED_REFUSAL,
  type PartyRefundNotice,
  type RefundAllocationEntry,
  type RefundMode,
  type SaleReprintKind,
} from '@oto/shared';
import {
  getSale,
  amountLabelOf,
  baht,
  balanceDueSatang,
  bandLabel,
  bookingReferenceOf,
  openSaleBadgeOf,
  isVoucherDiscount,
  newActionId,
  refundItemOptions,
  withChildName,
  lineShownSatang,
  linesShownSatang,
  isPartySettlementSale,
  PARTY_SETTLEMENT_LABEL,
  refundRemainingSatang,
  refundSale,
  readSalePartyArrivals,
  reprintOptions,
  reprintSale,
  bandsToIssue,
  BANDS_TO_ISSUE_LABEL,
  type ApiRefund,
  type ApiSale,
  type ApiSaleBand,
  type ApiSaleDetail,
  type ApiSaleDiscount,
  type ApiSalePrintJob,
  type BadgeStatus,
  type HistoryTxn,
  type PaymentAttemptView,
} from '@/api/history';
import { correctionFromSale, setCorrectedOrder } from '@/lib/correctedOrder';
import { pricedOnDocument } from '@/lib/tierProof';
import { approvedByHandLine } from '@/lib/tierApproval';
import { membersApi, printApi } from '@/api/platform';
import { apiMemberToMember } from '@/api/mappers';
import { scanBand } from '@/api/wallet';
import { NO_TENDER, salesApi } from '@/api/sales';
import { ApiError, NetworkError, isMissingRoute } from '@/api/client';
import { useOperator } from '@/auth/OperatorContext';
import { getDiscountReasons, getTicketTypes, getAddOns, getMenuItems } from '@/store/catalogStore';
import { tierLabel } from '@/lib/membership';
import { RECENT_SALE_MS } from '@/lib/tillVoucher';
import { dispatchPlatformPrinting } from '@/lib/printRouting';
import { NO_ADDRESS_CODE } from '@/lib/salePrinting';
import { ROLES_OF_REPRINT, jobStateOf, type JobState } from '@/lib/printingState';
import {
  bandPrintStates,
  bandsAwaitingPrinter,
  reprintFlash,
  reprintsAwaitingPrinter,
  type ReprintAnswerLike,
} from '@/lib/salePrintStatus';
import {
  PRINT_DRAWER_COPY_AGAIN,
  PRINT_REFUND_RECEIPT_AGAIN,
  REFUND_DRAWER_COPY_LABEL,
  REFUND_RECEIPT_LABEL,
  type RefundPaper,
  printJobLabel,
  refundReceiptStatus,
  refundReceiptsAwaitingPrinter,
  refundReprintFlash,
} from '@/lib/refundReceiptPrint';
import { useReprintGuard } from '@/components/printing/ReprintGuard';
import { useStation } from '@/station/StationContext';
import {
  clearRefundRequests,
  queueRefundRequest,
  refundRequestsFor,
  type RefundRequestNote,
} from '@/lib/refundRequests';
import { stationLinkApi } from '@/station/link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { StatusBadge } from './StatusBadge';
import { LEDGER_ONLY_NOTICE } from './ledgerNotice';
import { RefundModal, type RefundResult } from './RefundModal';
import { ReprintModal } from './ReprintModal';
import { SaleVoucherCodes, usedGiftRefundBlock } from './SaleVoucherCodes';
import { printAgainRefusal } from '@/lib/printAgainRefusal';
import { UndoEntryPanel, offersUndoEntry } from './UndoEntry';
import { SaleBandDiscards } from './SaleBandDiscards';
import {
  AlertTriangle,
  ArrowLeft,
  Baby,
  Ban,
  Banknote,
  Check,
  CreditCard,
  Ticket,
  GlassWater,
  Plus,
  QrCode,
  ShoppingBag,
  Undo2,
  User as UserIcon,
  Users,
  Hash,
  Printer,
  Info,
  WifiOff,
  Wallet,
} from 'lucide-react';
import { satangText } from '@/lib/bahtText';
import { endedWithoutMoney } from '@/lib/paymentEnded';

/**
 * ONE SALE OUT OF THE PLATFORM LEDGER — SCRUM-238.
 *
 * The prototype's `TransactionDetail` reads a mock `Sale` and re-derives its
 * totals in the browser (`lib/pricing`, `lib/tax`). A real sale has none of
 * that to re-derive: the platform priced it, charged it and froze what it
 * charged, so this view READS those figures and computes nothing. Same layout,
 * same cards, same order — contents on the left, money on the right — because
 * §7 says the design stays and only the data source changes.
 *
 * HOW THE MONEY WAS TAKEN — S2-10a. Until this ticket `GET /sales/:id` answered
 * with the sale, its lines and its discounts and no tender at all, so this view
 * said so rather than inventing a payment row. It now answers `attempts`, and
 * the card below shows them: every one, in the order they were taken, the
 * failed ones included. A guest disputing a charge and a manager counting a
 * drawer are both asking about attempts rather than about the total, and a
 * screen that showed only the tender that worked is the one that cannot answer
 * either of them.
 *
 * REFUNDS AND REPRINTS — S2-11 (SCRUM-208). A closed sale can be refunded —
 * whole, by item or a custom amount, clamped to what is left, with a reason,
 * and only with a manager's approval (`pos:refund:approve`; without it the
 * platform refuses in its own words, shown in the dialog) — and reprinted: the
 * receipt, each band group, the F&B pick-up ticket (`RefundModal`,
 * `ReprintModal`, ported from the prototype's `TransactionDetail.tsx` and
 * `mockApi.ts:recordRefund` / `recordReprint`). Both are online only. With the
 * station offline the Refund button says so and its dialog notes the request
 * on this till instead (`lib/refundRequests.ts`), for a manager to make once
 * it is back online. The refunds and the reprints are listed under the money,
 * as the prototype listed its own. Paid time additions use separate charges.
 *
 * ONE ACTION WORKS: VOID, for an unpaid sale that took no money (audit C1, the
 * owner's answer to Q3: any cashier with the till's void permission, giving a
 * reason). It sits where Refund sits, because an unpaid sale has nothing to
 * refund and a void is what undoes it. A sale rung up and then left — the till
 * locked or reloaded mid-payment — otherwise stays `tendering` for ever and
 * keeps any Lucky Wheel voucher on it from being used.
 *
 * A VOIDED SALE SAYS WHO, WHEN AND WHY (SCRUM-430), whichever screen voided
 * it: this one, with the reason just given; a till's Cancel; the offer on a
 * voucher refusal. They are read off the sale where the ledger's read carries
 * them (`voidedByName`, `voidedAt`, `voidReason` in api/history.ts), and the
 * note says as much of them as the read gave — `voidSentence` below has the
 * three forms. Its last clause, that a voucher the sale held is free again, is
 * said only of a sale that held one. Such a sale has nothing to refund, so it
 * shows no Refund button — not even a greyed one — and the void made here is
 * reported to the page (`onVoided`) so its list is read again and stops
 * saying "Unpaid".
 */
/**
 * THE VOID NOTE'S SENTENCE — SCRUM-430, in its three forms:
 *
 *   Voided by Som — wrong tier. It can never be paid.                      (voided on this screen)
 *   Voided by Som, 25 Sept, 14:02 — wrong tier. It can never be paid.      (read back, voider named)
 *   Voided 25 Sept, 14:02 — wrong tier. It can never be paid.              (read back, no name)
 *
 * The voucher clause — ", and a voucher it held is free again" — is said only
 * of a sale that held one. Said of every void, it sent reception looking for
 * a slip that was never on the sale.
 */
export function voidSentence(
  record: { reason: string | null; at: string | null; byName: string | null },
  voucherHeld: boolean,
  fmt: (iso: string) => string,
): string {
  const who = record.byName ? ` by ${record.byName}` : '';
  const when = record.at ? `${who ? ',' : ''} ${fmt(record.at)}` : '';
  const why = record.reason ? ` — ${record.reason}` : '';
  const voucher = voucherHeld ? ', and a voucher it held is free again' : '';
  return `Voided${who}${when}${why}. It can never be paid${voucher}.`;
}

/** Where a voucher line's label turns from the type's name to the code. */
const VOUCHER_PART = ' (voucher ';

/**
 * SCRUM-433 — A VOUCHER LINE KEEPS ITS LAST FOUR IN VIEW.
 *
 * The platform labels a voucher's discount line with the type's name and the
 * last four characters of the code, "Free Bracelet Workshop (voucher …WXYZ)"
 * (`voucherLineLabel` in apps/api/src/services/vouchers.ts), and the four are
 * what match the line to the slip in the guest's hand. The label is one row
 * beside its amount, cut with an ellipsis when it does not fit; at 1600 wide a
 * name that long already fills the row, and a longer one pushed the four off
 * its end. So the label is split where its voucher part starts: the name is
 * what gets cut, and "(voucher …WXYZ)" never is. Null for a label with no
 * voucher part, which keeps the one run it always was.
 */
export function voucherLabelParts(label: string | null): { name: string; tail: string } | null {
  if (!label || !label.endsWith(')')) return null;
  const at = label.lastIndexOf(VOUCHER_PART);
  return at > 0 ? { name: label.slice(0, at), tail: label.slice(at) } : null;
}

/**
 * One discount's words on the money card: its label and, on a discount aimed
 * at a line, what it was aimed at. A voucher's line is split by
 * `voucherLabelParts` — the name truncates, the voucher part after it does not
 * — and reads as one run whenever it fits. Every other line is the single
 * truncating run it always was.
 */
export function DiscountLabel({
  discount: d,
}: {
  discount: Pick<ApiSaleDiscount, 'kind' | 'label' | 'targetLabel'>;
}) {
  const parts = isVoucherDiscount(d) ? voucherLabelParts(d.label) : null;
  if (!parts) {
    return (
      <span className="block truncate">
        {d.label ?? (d.kind === 'promo' ? 'Promo' : 'Discount')}
        {d.targetLabel ? ` · ${d.targetLabel}` : ''}
      </span>
    );
  }
  // `whitespace-pre` keeps the space that opens the voucher part, which a flex
  // item would otherwise drop at its start; a no-break space opens the target.
  return (
    <span className="flex min-w-0">
      <span className="min-w-0 truncate">{parts.name}</span>
      <span className="shrink-0 whitespace-pre">{parts.tail}</span>
      {d.targetLabel ? <span className="min-w-0 truncate">&nbsp;· {d.targetLabel}</span> : null}
    </span>
  );
}

/** "less than a minute", "1 minute", "12 minutes". */
function minutesAgo(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'less than a minute';
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

/**
 * THE VOID OF AN UNPAID SALE — the refund dialog's clothes (`RefundModal`), with
 * the one thing a void needs: a reason, which the platform requires and the
 * voids report shows. A sale rung up less than `RECENT_SALE_MS` ago says it may
 * still be being paid for at its till. The platform decides: money taken, a
 * tender in progress or a sale closed since are refused in its words, here.
 */
export function VoidSaleDialog({
  open,
  onOpenChange,
  txn,
  stationName,
  operatorName,
  fmt,
  onVoided,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  txn: HistoryTxn;
  stationName: string | null;
  operatorName: string;
  fmt: (iso: string) => string;
  /** The reason the void was given, and the vouchers it let go (none, for most sales). */
  onVoided: (voided: { reason: string; releasedVoucherIds: string[] }) => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A clean slate each time it opens.
  useEffect(() => {
    if (open) {
      setReason('');
      setBusy(false);
      setError(null);
    }
  }, [open]);

  const sale = txn.ledger;
  const age = Date.now() - new Date(sale.occurredAt).getTime();
  const recent = !Number.isNaN(age) && age < RECENT_SALE_MS;
  const trimmed = reason.trim();

  const confirm = async () => {
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await salesApi.voidSale(sale.id, trimmed);
      onVoided({
        reason: answer.void.reason ?? trimmed,
        releasedVoucherIds: answer.releasedVoucherIds,
      });
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof NetworkError
          ? 'No connection to the platform, so the sale was not voided.'
          : err instanceof Error
            ? err.message
            : 'The sale could not be voided.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Ban className="w-5 h-5 text-rose-400" />
            Void unpaid sale
          </DialogTitle>
          <DialogDescription>
            By {operatorName} · it can never be paid afterwards · logged for the voids report.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          <div className="rounded-lg bg-muted p-4 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Amount due</span>
              <span className="text-2xl font-black tabular-nums">฿{satangText(sale.totals.grossSatang)}</span>
            </div>
            <div className="text-sm text-muted-foreground">
              Rung up {fmt(sale.occurredAt)}
              {stationName ? ` at ${stationName}` : ''} · no money taken
            </div>
          </div>

          {recent && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>
                Rung up {minutesAgo(Math.max(0, age))} ago. If it is being paid for
                {stationName ? ` at ${stationName}` : ' at its till'} right now, finish it there
                instead of voiding it here.
              </span>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-sm font-medium text-muted-foreground">
              Reason <span className="text-destructive">*</span>
            </p>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this sale being voided?"
              maxLength={120}
              rows={2}
              aria-label="Reason for the void"
            />
          </div>

          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}

          <Button
            className="w-full h-14 text-lg bg-rose-500 hover:bg-rose-600 text-white"
            disabled={!trimmed || busy}
            onClick={() => void confirm()}
          >
            {busy ? 'Voiding…' : trimmed ? 'Void this sale' : 'Give a reason to void'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
/**
 * WHAT EACH TENDER IS CALLED ON A SCREEN A PERSON READS.
 *
 * The ledger's own six words (`PAYMENT_METHODS` in `@oto/shared`) are what the
 * money is filed under; these are what the counter calls them. `transfer` is
 * named here because the column allows it, not because anything writes one
 * yet.
 */
const METHOD_LABEL: Record<PaymentAttemptView['method'], string> = {
  cash: 'Cash',
  card: 'Card',
  qr: 'QR',
  // S2-14a round 2 — the only writer of a `wallet` attempt is the platform's
  // stored-value tender; the counter calls it credit (the prototype's word).
  wallet: 'Credit',
  voucher: 'Voucher',
  transfer: 'Transfer',
  other: 'Other',
};

/**
 * S2-14a round 2 — WHAT A REFUND CAN STILL PUT BACK ON THE WALLET: the credit
 * this sale's wallet tenders took, less what earlier refunds already restored
 * (the prototype's restorable rule, `TransactionDetail.tsx:134-138`). The
 * platform applies the same cap; this is the figure the Refund dialog shows.
 */
export function restorableCreditSatang(
  attempts: readonly Pick<PaymentAttemptView, 'method' | 'status' | 'amountSatang'>[],
  refunds: readonly { tenderAllocation: readonly Pick<RefundAllocationEntry, 'route' | 'status' | 'amountSatang'>[] }[],
): number {
  const used = attempts
    .filter((a) => a.method === 'wallet' && PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status))
    .reduce((sum, a) => sum + a.amountSatang, 0);
  const restored = refunds
    .flatMap((r) => r.tenderAllocation)
    .filter((slice) => slice.route === 'wallet' && slice.status === 'done')
    .reduce((sum, slice) => sum + slice.amountSatang, 0);
  return Math.max(0, used - restored);
}

/**
 * WHAT ONE TENDER IS CALLED ON THE SALE — SCRUM-477.
 *
 * The money that settles a booking's redemption sale is the money the family
 * paid on the booking site, filed under the paid-online tender as `transfer`
 * (`PAID_ONLINE_TENDER_METHOD`, `@oto/shared`), and the attempt view does not
 * carry the tender's own code. Nothing else writes a transfer today, so on a
 * sale that redeemed a booking (`bookingReferenceOf`) the transfer is that
 * money, and the row says "Paid online" rather than "Transfer". Everywhere
 * else the ledger's word stands.
 */
export function tenderLabel(
  attempt: Pick<PaymentAttemptView, 'method' | 'partyDeposit'>,
  sale: Pick<ApiSale, 'note'>,
): string {
  // SCRUM-917 — a party's deposit on its settlement, as the platform names it.
  if (attempt.partyDeposit) return 'Party deposit';
  if (attempt.method === PAID_ONLINE_TENDER_METHOD && bookingReferenceOf(sale)) return 'Paid online';
  return METHOD_LABEL[attempt.method];
}

/**
 * The ten states an attempt can be in, in the words staff use for them.
 *
 * Only `approved` is money in the till. Everything else is said plainly rather
 * than dressed up: "waiting" on a screen where a guest is standing is worth
 * more than a green tick that turns out to have been a guess.
 */
const STATUS_LABEL: Record<PaymentAttemptView['status'], { label: string; tone: string }> = {
  approved: { label: 'Approved', tone: 'text-emerald-400' },
  awaiting_settlement: { label: 'Taken, not settled', tone: 'text-amber-400' },
  declined: { label: 'Declined', tone: 'text-rose-400' },
  cancelled: { label: 'Cancelled', tone: 'text-muted-foreground' },
  not_found: { label: 'Not on the terminal', tone: 'text-rose-400' },
  created: { label: 'Not sent', tone: 'text-muted-foreground' },
  sent_to_terminal: { label: 'Waiting', tone: 'text-amber-400' },
  inquiring: { label: 'Checking', tone: 'text-amber-400' },
  unknown: { label: 'No answer', tone: 'text-rose-400' },
  awaiting_staff_confirmation: { label: 'Needs confirming', tone: 'text-amber-400' },
};

/**
 * SCRUM-953 — a party's deposit whose record on a settlement was cancelled
 * with the settlement (`refunds.ts`, a part-paid settlement refunded whole, and
 * `sale.ts`'s void, SCRUM-804 / 876): the platform closes the settlement and
 * cancels the record of the deposit on it, but the deposit itself was paid in
 * the OTO App and stays the party's, held for its next settlement. The row
 * says so, not "Cancelled", which read as if the deposit had been given back.
 */
export const DEPOSIT_KEPT_LABEL = 'Stays with the party';

/** The words and tone of one tender's state on the sale. */
export function tenderStatusOf(attempt: Pick<PaymentAttemptView, 'status' | 'partyDeposit'>): { label: string; tone: string } {
  if (attempt.partyDeposit && attempt.status === 'cancelled') return { label: DEPOSIT_KEPT_LABEL, tone: 'text-muted-foreground' };
  return STATUS_LABEL[attempt.status];
}

/**
 * One tender: what kind, how much, and whether the money is ours.
 *
 * The second line carries only what that particular instrument actually
 * produced — change on cash, the last four and the approval code on a card,
 * the gateway's reference on a QR — so the row is short on the tenders that
 * have nothing to say and complete on the ones that do. No PAN and no part of
 * one beyond the four digits the ledger is allowed to hold.
 */
export function PaymentRow({
  attempt,
  sale,
  fmt,
  retainedPartyDepositSatang,
}: {
  attempt: PaymentAttemptView;
  retainedPartyDepositSatang?: number;
  /** The sale the tender settled: a booking's redemption names its money "Paid online". */
  sale: Pick<ApiSale, 'note'>;
  fmt: (iso: string) => string;
}) {
  const status = tenderStatusOf(attempt);
  const shownAmount = attempt.partyDeposit && attempt.status === 'cancelled' ? retainedPartyDepositSatang ?? attempt.amountSatang : attempt.amountSatang;
  // SCRUM-979 — a tender that took no money (a declined card, a cancelled QR)
  // has no amount in the money column, which reads as money taken: what was
  // asked goes into the line's words, greyed. A party's deposit kept with the
  // party keeps its amount (SCRUM-953).
  const noMoney = endedWithoutMoney(attempt) && !attempt.partyDeposit;
  const Icon =
    attempt.method === 'cash' ? Banknote : attempt.method === 'qr' ? QrCode : attempt.method === 'wallet' || attempt.method === 'other' ? Wallet : CreditCard;
  const detail = [
    attempt.changeSatang !== null && attempt.changeSatang > 0
      ? `฿${satangText(attempt.tenderedSatang ?? 0)} given, ฿${satangText(attempt.changeSatang)} change`
      : null,
    attempt.last4 ? `•••• ${attempt.last4}` : null,
    // SCRUM-1238 — a card confirmed by hand keeps the reference from its payment receipt where the approval code was.
    attempt.approvalCode ? `${attempt.method === 'card' && attempt.provider === 'manual' ? 'Reference' : 'Approval'} ${attempt.approvalCode}` : null,
    attempt.terminalRef ?? attempt.tranRef ?? attempt.invoiceNo,
    shownAmount !== attempt.amountSatang ? `Original allocation THB ${satangText(attempt.amountSatang)}` : null,
    attempt.offline ? 'Taken offline' : null,
  ].filter(Boolean) as string[];

  return (
    <div className="flex items-start justify-between gap-3">
      <span className="flex items-start gap-2 min-w-0">
        <Icon className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0">
          <span className="block text-[13px] font-bold">
            {tenderLabel(attempt, sale)}
            <span className={`font-normal text-sm ${status.tone}`}> · {status.label}</span>
            {noMoney && <span className="font-normal text-sm text-muted-foreground"> (฿{satangText(attempt.amountSatang)} asked)</span>}
          </span>
          <span className="block text-[11px] text-muted-foreground">
            {attempt.paidAt ? fmt(attempt.paidAt) : fmt(attempt.createdAt)}
            {detail.length > 0 ? ` · ${detail.join(' · ')}` : ''}
          </span>
        </span>
      </span>
      {!noMoney && <span className="tabular-nums shrink-0 text-sm font-bold">฿{satangText(shownAmount)}</span>}
    </div>
  );
}

/**
 * HOW ONE SLICE OF A REFUND WENT BACK, in the words the counter uses — S2-11.
 *
 * The platform splits a refund across the tenders that took the money, wallet
 * → same tender → cash (`allocateRefund` in `@oto/shared`), and says where each
 * slice stands. Its own sentence (`detail`) wins where it wrote one — "The
 * terminal refused the void (…) — hand it back in cash" is the thing staff act
 * on; these are the words for a slice that has none yet.
 */
export function refundSliceWords(
  entry: Pick<RefundAllocationEntry, 'method' | 'route' | 'status' | 'detail'>,
): { text: string; tone: string } {
  const method = METHOD_LABEL[entry.method as PaymentAttemptView['method']] ?? entry.method;
  const tone =
    entry.status === 'failed'
      ? 'text-rose-400'
      : entry.status === 'pending'
        ? 'text-amber-400'
        : 'text-muted-foreground';
  if (entry.detail) return { text: `${method} — ${entry.detail}`, tone };
  const words: Record<RefundAllocationEntry['route'], Record<RefundAllocationEntry['status'], string>> = {
    cash: { done: 'hand it back in cash', pending: 'hand it back in cash', failed: 'hand it back in cash' },
    terminal_void: {
      done: 'voided on the terminal',
      pending: 'void sent to the terminal',
      failed: 'the terminal refused the void — hand it back in cash',
    },
    gateway_refund: {
      done: 'refunded through the payment gateway',
      pending: 'refund sent to the payment gateway',
      failed: 'the gateway refused the refund — hand it back in cash',
    },
    wallet: {
      done: 'back on the wallet',
      pending: 'going back on the wallet',
      failed: 'the wallet refused it — hand it back in cash',
    },
    manual: {
      done: 'reverse it on the terminal it was taken on',
      pending: 'reverse it on the terminal it was taken on',
      failed: 'reverse it on the terminal it was taken on',
    },
  };
  return { text: `${method} — ${words[entry.route][entry.status]}`, tone };
}

/** SCRUM-1209 — a refund receipt's state, in the reprint list's tones. */
function refundReceiptTone(state: string): string {
  return state === 'printed'
    ? 'text-emerald-400'
    : state === 'waiting'
      ? 'text-amber-400'
      : state === 'sent_unconfirmed'
        ? 'text-sky-400'
        : 'text-rose-400';
}

/** The prototype's "Refund history" card (`TransactionDetail.tsx`), from the platform's refunds. */
export function RefundHistory({
  refunds,
  fmt,
  jobs = [],
  onPrintAgain,
  printingRefundId = null,
}: {
  refunds: readonly ApiRefund[];
  fmt: (iso: string) => string;
  /** SCRUM-1209 — the sale's print jobs, which carry each refund's receipt. */
  jobs?: readonly ApiSalePrintJob[];
  /** SCRUM-1209 — "Print refund receipt again" (or the drawer copy's); absent where the till may not reprint. */
  onPrintAgain?: (refundId: string, rootJobId: string, paper: RefundPaper) => void;
  /** The refund whose copy is being asked for now: its button waits. */
  printingRefundId?: string | null;
}) {
  if (refunds.length === 0) return null;
  return (
    <Card className="p-4 shrink-0 bg-card/50" data-testid="refund-history">
      <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">
        Refund history
      </div>
      <div className="space-y-2">
        {refunds.map((r) => {
          const by = r.createdBy.name ?? 'Unknown';
          const approver = r.approvedBy.name ?? 'Unknown';
          return (
            <div key={r.id} className="text-sm border-l-2 border-rose-500/40 pl-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-rose-400 tabular-nums">−฿{satangText(r.amountSatang)}</span>
                <span className="text-xs text-muted-foreground">{fmt(r.createdAt)}</span>
              </div>
              <div className="text-muted-foreground">
                {r.reason} · {r.number}
              </div>
              {r.lines.filter(line => line.stockUnitsAdded !== undefined).map(line =>
                <div key={line.saleLineId} className="text-xs">
                  {line.label} · {line.quantity} returned · Stock ledger +{line.stockUnitsAdded}
                </div>
              )}
              {r.note && <div className="text-xs text-muted-foreground italic">“{r.note}”</div>}
              <div className="mt-1 space-y-0.5">
                {r.tenderAllocation.map((slice, i) => {
                  const words = refundSliceWords(slice);
                  return (
                    <div key={i} className={`flex items-start justify-between gap-2 text-xs ${words.tone}`}>
                      <span className="min-w-0">{words.text}</span>
                      <span className="tabular-nums shrink-0">฿{satangText(slice.amountSatang)}</span>
                    </div>
                  );
                })}
              </div>
              {(r.retainedPartyDepositSatang ?? 0) > 0 && <p className="text-sm text-muted-foreground">Deposit stays with the party: THB {satangText(r.retainedPartyDepositSatang!)}</p>}
              {/* SCRUM-1209 — the customer's receipt, and a cash refund's signed drawer copy, each with its own Print again. */}
              {(['refund', 'refund_drawer'] as const).map((which) => {
                const paper = refundReceiptStatus(jobs, r.id, which);
                if (!paper) return null;
                const drawer = which === 'refund_drawer';
                const pressing = printingRefundId === (drawer ? `${r.id}:drawer` : r.id);
                return (
                  <div
                    key={which}
                    className="mt-1 flex items-center justify-between gap-2"
                    data-testid={drawer ? 'refund-drawer-copy-status' : 'refund-receipt-status'}
                  >
                    <span className={`text-xs ${refundReceiptTone(paper.view.state)}`}>
                      {drawer ? REFUND_DRAWER_COPY_LABEL : REFUND_RECEIPT_LABEL}: {paper.view.text}
                    </span>
                    {onPrintAgain && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs shrink-0"
                        disabled={printingRefundId !== null}
                        onClick={() => onPrintAgain(r.id, paper.rootJobId, which)}
                        data-testid={drawer ? 'refund-drawer-copy-print-again' : 'refund-receipt-print-again'}
                      >
                        {pressing ? 'Sending…' : drawer ? PRINT_DRAWER_COPY_AGAIN : PRINT_REFUND_RECEIPT_AGAIN}
                      </Button>
                    )}
                  </div>
                );
              })}
              <div className="text-xs text-muted-foreground">
                by {by}
                {r.approvedBy.accountId === r.createdBy.accountId
                  ? ' · manager approval'
                  : ` · approved by ${approver}`}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** SCRUM-1208 — how often the reprint list reads the sale again while a copy is pending. */
export const REPRINT_REFRESH_MS = 4_000;

/** SCRUM-1208 — a job's state in the reprint list's colours; the sale's band lines use the same (SCRUM-1210). */
export function jobStateTone(job: Pick<ApiSalePrintJob, 'status' | 'errorCode'>, state: JobState): string {
  return state === 'printed'
    ? 'text-emerald-400'
    : state === 'waiting'
      ? 'text-amber-400'
      : state === 'sent_unconfirmed'
        ? 'text-sky-400'
        : job.status === 'skipped' && job.errorCode !== NO_ADDRESS_CODE && job.errorCode !== 'CLEARED_AT_TILL'
          ? 'text-muted-foreground'
          : 'text-rose-400';
}

/**
 * The prototype's "Reprint history" card, from the platform's print jobs: a
 * reprint is a job whose `reprintOf` names the job it copies. What, when,
 * where it went and how it ended; and who asked for it — the platform's own
 * `requestedByName` where the read carries it (SCRUM-208), the name this screen
 * just made a copy under until then, and nothing where neither has one.
 */
export function ReprintHistory({
  jobs,
  bands,
  madeBy,
  fmt,
  onRefresh,
}: {
  jobs: readonly ApiSalePrintJob[];
  bands: readonly ApiSaleBand[];
  madeBy: Readonly<Record<string, string>>;
  fmt: (iso: string) => string;
  /** SCRUM-1208 — read the sale again now; the list also does so by itself while a copy is pending. */
  onRefresh?: () => void;
}) {
  const reprints = jobs.filter((j) => j.reprintOf !== null).reverse();
  if (reprints.length === 0) return null;
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const bandOf = new Map(bands.map((b) => [b.id, b]));
  // SCRUM-1208 — the four states in words (`jobStateOf`). SCRUM-1231: a band
  // the box reported printed is Printed; a band the printer went silent after
  // is "Sent, not confirmed". SCRUM-899's two skipped sentences read as before.
  const status = (job: ApiSalePrintJob): { text: string; tone: string } => {
    const view = jobStateOf(job);
    return { text: view.text, tone: jobStateTone(job, view.state) };
  };
  return (
    <Card className="p-4 shrink-0 bg-card/50" data-testid="reprint-history">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Reprint history</div>
        {onRefresh && (
          <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={onRefresh} data-testid="reprint-history-refresh">
            Refresh
          </Button>
        )}
      </div>
      <div className="space-y-2">
        {reprints.map((job) => {
          const original = job.reprintOf ? byId.get(job.reprintOf) : undefined;
          const band = job.subjectType === 'band' && job.subjectId ? bandOf.get(job.subjectId) : undefined;
          const what = `${printJobLabel(job)}${band ? ` ${bandLabel(band)}` : ''}`;
          const state = status(job);
          // SCRUM-208 — the platform's own attribution first, so "by Som"
          // survives a reload; the name this screen just made a copy under is
          // the fallback until the read carries it, and nothing where neither has one.
          const who = job.requestedByName ?? madeBy[job.id];
          return (
            <div key={job.id} className="text-sm border-l-2 border-primary/40 pl-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium flex items-center gap-1.5 min-w-0">
                  <Printer className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span className="truncate">{what}</span>
                </span>
                <span className="text-xs text-muted-foreground shrink-0">{fmt(job.queuedAt)}</span>
              </div>
              <div className={`text-xs ${state.tone}`}>
                {state.text}
                {job.deviceLabel ? ` · ${job.deviceLabel}` : ''}
              </div>
              <div className="text-xs text-muted-foreground">
                {original
                  ? `Copy of the ${printJobLabel(original).toLowerCase()} requested ${fmt(original.queuedAt)}`
                  : 'Copy of an earlier print'}
                {job.reprintReason ? ` · ${job.reprintReason}` : ''}
                {who ? ` · by ${who}` : ''}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** Refunds asked for while the station was offline, kept on this till until one is made. */
export function RefundRequests({
  requests,
  fmt,
  onClear,
}: {
  requests: readonly RefundRequestNote[];
  fmt: (iso: string) => string;
  onClear: () => void;
}) {
  if (requests.length === 0) return null;
  return (
    <Card className="p-4 shrink-0 bg-card/50 border-amber-500/40" data-testid="refund-requests">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400">
          Refund requested offline
        </span>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onClear}>
          Clear
        </Button>
      </div>
      <div className="space-y-2">
        {requests.map((r) => (
          <div key={r.id} className="text-sm border-l-2 border-amber-500/40 pl-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold tabular-nums">฿{satangText(r.amountSatang)}</span>
              <span className="text-xs text-muted-foreground">{fmt(r.requestedAt)}</span>
            </div>
            <div className="text-muted-foreground">{r.reason}</div>
            {r.note && <div className="text-xs text-muted-foreground italic">“{r.note}”</div>}
            <div className="text-xs text-muted-foreground">noted by {r.requestedBy}</div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Noted on this till only — nothing has been refunded. Make the refund here once the station is
        back online.
      </p>
    </Card>
  );
}

/** Whether the browser itself knows it has no network. */
const browserOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

export interface SaleDetailProps {
  txn: HistoryTxn;
  timeZone?: string;
  onBack: () => void;
  onVoided?: (saleId: string) => void;
  onRefunded?: (saleId: string, sale: ApiSale) => void;
  /** SCRUM-802 — reread History after the separate time charge is paid. */
  onExtensionPaid?: () => void;
  layout?: 'columns' | 'stacked';
  /** Where History's station channel hands a band while Add time is open. */
  bandScans?: BandScanSlot;
  /** SCRUM-797 — History's customer display, for an Add time QR or card tender. */
  displayHandoff?: StationDisplayHandoff;
  /**
   * SCRUM-1222 — the bracelet staff scanned to find this sale: Edit order's
   * additions at the food station and the shop offer its credit.
   */
  scannedBand?: string | null;
}

/** Desktop and phone share the same ledger reads and financial actions. */
export function useSaleDetail({ txn, timeZone, onRefunded }: SaleDetailProps) {
  const { operator, can, offlineUnlock, locked } = useOperator();
  const [, setLocation] = useLocation();
  const activeSaleRef = useRef<string | null>(txn.id);
  const [correcting, setCorrecting] = useState(false);
  const [issuingReceipt, setIssuingReceipt] = useState(false);
  const [detail, setDetail] = useState<ApiSaleDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The void this screen just made: the reason it was given, and the vouchers it let go. */
  const [voided, setVoided] = useState<{ reason: string; releasedVoucherIds: string[] } | null>(
    null,
  );
  const [showVoid, setShowVoid] = useState(false);

  // S2-11 — refunds, reprints and the offline note.
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  /** One per dialog: a retry of the same press replays the refund it recorded. */
  const [refundActionId, setRefundActionId] = useState('');
  const [justRefunded, setJustRefunded] = useState<ApiRefund | null>(null);
  /** SCRUM-1204 — Edit order opens the item refund on the item it chose; null opens it as before. */
  const [refundInitialLineId, setRefundInitialLineId] = useState<string | null>(null);
  /** SCRUM-1200 — a party settlement's guests: banded, still active, and on the party's tab. Null for any other sale. */
  const [partyArrivals, setPartyArrivals] = useState<PartyRefundNotice | null>(null);
  const [reprintOpen, setReprintOpen] = useState(false);
  const reprintKeys = useRef(new Map<SaleReprintKind, string>());
  const [reprintBusy, setReprintBusy] = useState(false);
  const [flash, setFlash] = useState<{ text: string; tone: 'ok' | 'bad' } | null>(null);
  /** Who made each reprint on this screen — the fallback until the read carries `requestedByName` (SCRUM-208). */
  const [madeBy, setMadeBy] = useState<Record<string, string>>({});
  const [requests, setRequests] = useState<RefundRequestNote[]>([]);
  /** The station's box is working without the cloud (`/me/station/link`), or a press found it so. */
  const [stationOffline, setStationOffline] = useState(false);

  useEffect(() => {
    let cancelled = false;
    activeSaleRef.current = txn.id;
    setCorrecting(false);
    setDetail(null);
    setError(null);
    setVoided(null);
    setShowVoid(false);
    setJustRefunded(null);
    setRefundOpen(false);
    setRefundBusy(false);
    setPartyArrivals(null);
    setReprintBusy(false);
    setReprintOpen(false);
    reprintKeys.current.clear();
    setStationOffline(false);
    setFlash(null);
    setMadeBy({});
    setRequests(refundRequestsFor(txn.id));
    getSale(txn.id)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof NetworkError) {
          setError('No connection to the platform, so this sale cannot be opened.');
        } else if (isMissingRoute(err)) {
          setError('This deployment cannot read a sale back yet (SCRUM-203).');
        } else {
          setError(err instanceof ApiError ? err.message : 'This sale could not be read.');
        }
      });
    return () => {
      cancelled = true;
      activeSaleRef.current = null;
    };
  }, [txn.id]);

  /**
   * Whether the station is offline, asked once when a sale opens: a box taken
   * offline in the Console is a station the platform refuses to change a sale
   * at, and the Refund button says "online only" before anybody presses it. A
   * deployment without the route, or no answer, says nothing — the press finds
   * out, and the dialog turns to the note then.
   */
  useEffect(() => {
    let cancelled = false;
    stationLinkApi
      .read()
      .then((link) => {
        if (!cancelled) setStationOffline(link.offline);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [txn.id]);

  /** Read the sale again after it changed here, without blanking the screen. */
  const refresh = useCallback(() => {
    getSale(txn.id)
      .then((next) => setDetail((current) => current?.sale.id === next.sale.id ? next : current))
      .catch(() => undefined);
  }, [txn.id]);

  /**
   * SCRUM-1208 — the reprint list reads the sale again by itself while one of
   * its copies is Waiting or was just Sent, not confirmed, so "Waiting" turns
   * to what the box reported without leaving the sale. It stops when nothing
   * is pending, and when the sale is closed on screen (the effect's cleanup).
   * SCRUM-1231 — the sale's own band lines too: while a band's newest job is
   * Waiting the sale reads again, so the line turns to Printed by itself; and
   * nothing is read while the till is locked.
   */
  const reprintsPending =
    reprintsAwaitingPrinter(detail?.printJobs ?? [], Date.now()) ||
    refundReceiptsAwaitingPrinter(detail?.printJobs ?? [], Date.now()) ||
    bandsAwaitingPrinter(
      (detail?.bands ?? []).filter((b) => b.status !== 'revoked'),
      detail?.printJobs ?? [],
      Date.now(),
    );
  useEffect(() => {
    if (!reprintsPending || locked) return;
    const timer = setInterval(refresh, REPRINT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [reprintsPending, locked, refresh]);

  const sale = txn.ledger;
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      ...(timeZone ? { timeZone } : {}),
    });

  const kind = txn.isDropOff ? 'dropoff' : txn.kind;
  // SCRUM-917 — a party's settlement is headed as one, not "Ticket sale".
  const heading =
    detail?.timeExtension ? 'Extra-time charge' : isPartySettlementSale(txn.ledger) ? PARTY_SETTLEMENT_LABEL : kind === 'dropoff'
      ? 'Drop-off charge'
      : kind === 'merch'
        ? 'Retail sale'
        : kind === 'fnb'
          ? 'F&B order'
          : 'Ticket sale';

  // One box per cart line, the way the till rang it up: the platform's lines
  // are the COMPONENTS of that cart line (kids, adults, socks), which is
  // exactly the breakdown the prototype's detail view shows inside each box.
  const groups = new Map<string, ApiSaleDetail['lines']>();
  for (const line of detail?.lines ?? []) {
    const group = groups.get(line.cartLineId) ?? [];
    group.push(line);
    groups.set(line.cartLineId, group);
  }
  const packageName = (packageId: string | null): string | null =>
    packageId ? (getTicketTypes().find((t) => t.id === packageId)?.name ?? null) : null;

  const attempts = detail?.attempts ?? [];
  /**
   * Where the sale stands NOW: the detail is read when it opens, so a sale paid,
   * voided or refunded at a till since the list loaded says so here; a void or
   * a refund made on this screen says so at once.
   */
  const status = voided ? 'voided' : (detail?.sale.status ?? sale.status);
  /** The money as the platform holds it now — the detail's, once read; a refund here moves it. */
  const totals = detail?.sale.totals ?? sale.totals;
  const badge: BadgeStatus =
    status === 'voided'
      ? 'voided'
      : status === 'refunded'
        ? 'refunded'
      : status === 'on_tab' ? 'on_tab' : status === 'tendering'
        // SCRUM-890 — money taken on it and still open: partly paid, not unpaid
        // (the list row's word until the detail's tenders are read).
        ? detail ? openSaleBadgeOf(attempts) : sale.partPaid ? 'part_paid' : 'unpaid'
        : totals.refundedSatang > 0
          ? totals.refundedSatang >= totals.grossSatang
            ? 'refunded'
            : 'partially_refunded'
          : 'paid';
  /**
   * AN UNPAID SALE THAT TOOK NO MONEY — the one kind History may void: rung up,
   * still `tendering`, no tender that took money and none still in progress. Read
   * from the detail's own attempts, so nothing is offered before they are known;
   * the platform checks the same again when the void is sent.
   */
  /**
   * SCRUM-876 — a party's deposit on its settlement sale (`partyDeposit`, named
   * by the platform) is not money this sale's till took: a settlement left at
   * its balance step with only the deposit on it is voided here, as the
   * platform's void treats it — the deposit stays the party's, nothing is
   * refunded.
   */
  const tookMoney = (a: PaymentAttemptView) =>
    PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status) && !a.partyDeposit;
  const noneInFlight = attempts.every((a) => PAYMENT_ATTEMPT_TERMINAL_STATUSES.includes(a.status));
  const tookNoMoney = detail !== null && status === 'tendering' && !attempts.some(tookMoney) && noneInFlight;
  const mayVoid = can('pos:sale:void');
  /**
   * THE VOID ON THIS SALE, from whichever side knows it (SCRUM-430): the one
   * this screen just made, by this account and with the reason it was given;
   * else the one the ledger's read carries, when it does — a sale voided at
   * its till, from a voucher refusal's offer, or on another screen — with the
   * voider's name where the read gives one.
   */
  const voidRecord = voided
    ? { reason: voided.reason, at: null, byName: operator?.name ?? 'you' }
    : status === 'voided'
      ? {
          reason: detail?.sale.voidReason ?? sale.voidReason ?? null,
          at: detail?.sale.voidedAt ?? sale.voidedAt ?? null,
          byName: detail?.sale.voidedByName ?? sale.voidedByName ?? null,
        }
      : null;
  /**
   * WHETHER THE SALE HELD A VOUCHER, for the one clause of the void note that
   * is about it. The ledger does not flag a voucher's discount row — it is a
   * `promo` row like a park code's — and what tells them apart is the label
   * the platform writes on it (`isVoucherDiscount`, api/history.ts). A void
   * made here also answers with the vouchers it let go, and that is read too,
   * so the clause is right on a deployment whose labels predate the rule.
   */
  const voucherHeld =
    (detail?.discounts ?? []).some(isVoucherDiscount) ||
    (voided !== null && voided.releasedVoucherIds.length > 0);
  const tierClaim = detail?.sale.tierClaim ?? sale.tierClaim ?? null;
  const taxTotal = totals.taxInclusiveSatang + totals.taxExclusiveSatang;
  /** SCRUM-890 — the figure under the badge: a part-paid sale's balance, else its gross. */
  const amountShownSatang =
    badge !== 'part_paid'
      ? totals.grossSatang
      : detail
        ? balanceDueSatang(totals.grossSatang, attempts)
        : (sale.partPaid?.balanceSatang ?? totals.grossSatang);
  const taxName =
    detail?.taxBreakdown?.categories?.find((c) => c.taxName)?.taxName ?? 'VAT';

  // --- S2-11: refunds, reprints and the offline note ---------------------------

  /**
   * A CLOSED SALE, the only kind with anything to refund or reprint — the
   * platform refuses both otherwise (`SALE_NOT_FINALISED`). `refunded` is a
   * closed sale refunded in full; it can still be reprinted.
   */
  const closed = detail !== null && (status === 'finalised' || status === 'refunded');
  /**
   * SCRUM-877 — A PART-PAID SALE: rung up, still `tendering`, money taken on
   * it and no tender in flight. It cannot be voided (the platform refuses
   * `SALE_HAS_PAYMENT`); History refunds it WHOLE — everything taken goes back
   * the way the platform decides, credit to its wallet, cash as cash — and the
   * platform closes the sale as void in the same call. That is the way out the
   * End of Day names for a restaurant or shop order; a settlement part-paid
   * in cash goes the same way, its deposit untouched.
   */
  const partPaidOpen = detail !== null && status === 'tendering' && attempts.some(tookMoney) && noneInFlight;
  const paidWithoutReceipt = partPaidOpen && amountShownSatang === 0 && !detail.sale.receiptNumber
    && (detail.sale.salesChannel === 'fnb' || detail.sale.salesChannel === 'shop');
  const refundable = (closed || partPaidOpen) && status !== 'refunded' && !detail?.partyDepositReviewRequired && !detail?.additionalBillReceipt;
  const takenSatang = attempts.filter(tookMoney).reduce((sum, a) => sum + a.amountSatang, 0);
  const remainingSatang = partPaidOpen
    ? Math.max(0, takenSatang - totals.refundedSatang)
    : refundRemainingSatang(detail, totals);
  const mayRefund = can('pos:refund:create');
  const issuePaidReceipt = async () => {
    if (!paidWithoutReceipt || issuingReceipt || !can('pos:sale:update')) return;
    setIssuingReceipt(true);
    try {
      const result = await salesApi.finalise(sale.id, {
        ...NO_TENDER, tender: NO_TENDER, actionId: `receipt:${sale.id}`,
      });
      if (activeSaleRef.current !== sale.id) return;
      const latest = await getSale(sale.id);
      if (activeSaleRef.current !== sale.id) return;
      setDetail(latest);
      onRefunded?.(sale.id, latest.sale);
      setFlash({ tone: 'ok', text: `Receipt ${result.sale.receiptNumber} issued for the existing payment.` });
    } catch (err) {
      if (activeSaleRef.current === sale.id) {
        setFlash({ tone: 'bad', text: err instanceof Error ? err.message : 'The receipt could not be issued. Check History before trying again.' });
      }
    } finally {
      setIssuingReceipt(false);
    }
  };
  const mayReprint = can('pos:print:reprint');
  /**
   * OFFLINE, AS FAR AS THIS SCREEN CAN TELL: the browser has no network, the
   * till was unlocked offline, the station's box is working alone, or a press
   * just now got no answer or the platform's offline refusal. Refunds are
   * online only, so offline the dialog notes the request instead.
   */
  const offline = browserOffline() || offlineUnlock !== null || stationOffline;
  // A part-paid sale is refunded whole only: no lines to pick, no custom amount.
  const refundOptions = detail && !partPaidOpen
    ? refundItemOptions(detail, (line) => packageName(line.ticketPackageId))
    : [];
  // Walk 2, X4 — a Golden Ticket sold here for later and already used: said in the refund window, its rows off.
  const usedGift = detail
    ? usedGiftRefundBlock(detail.issuedVouchers, refundOptions.map((option) => ({
        id: option.id,
        productIds: detail.lines.filter((line) => option.lineIds.includes(line.id)).map((line) => line.productId ?? null),
      })))
    : null;
  const reprintItems = detail && closed ? reprintOptions(detail, txn.kind) : [];
  // SCRUM-1203 — a ticket sale with none of its bands yet issues them once.
  const issueKinds = detail ? bandsToIssue(detail, status) : [];
  /**
   * The hint under the refund amount (`RefundModal`'s `refundMode`). Only said
   * where it is certain: a sale paid in cash alone is handed back in cash. A
   * card or QR payment goes back through the terminal or the gateway only for
   * the whole of it — a part is handed back in cash — so for those the refund's
   * own record says how the money went, rather than a promise made here first.
   */
  const takenMethods = attempts
    .filter((a) => PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status))
    .map((a) => a.method);
  const refundHint =
    takenMethods.length > 0 && takenMethods.every((m) => m === 'cash') ? ('manual' as const) : undefined;

  /**
   * SCRUM-1200 — A PARTY'S SETTLEMENT: its guests, read for the refund window
   * (`GET /sales/:id/party-arrivals`), when the sale opens and each time the
   * window opens or a band is discarded from it. Never asked for any other
   * sale, so its refund window is exactly as before; a read that fails leaves
   * the window as before too, and the platform still refuses the refund in
   * words until the warning is read.
   */
  const settlementSale = isPartySettlementSale(txn.ledger);
  const reloadPartyArrivals = useCallback(() => {
    if (!settlementSale) return;
    const saleId = txn.id;
    readSalePartyArrivals(saleId)
      .then((answer) => {
        if (activeSaleRef.current === saleId) setPartyArrivals(answer.party ?? null);
      })
      .catch(() => undefined);
  }, [txn.id, settlementSale]);
  const detailSaleId = detail?.sale.id ?? null;
  useEffect(() => {
    if (detailSaleId && mayRefund) reloadPartyArrivals();
  }, [detailSaleId, mayRefund, reloadPartyArrivals]);

  const openRefund = (lineId?: unknown) => {
    // A button's click passes its event: only Edit order names an item.
    setRefundInitialLineId(typeof lineId === 'string' ? lineId : null);
    setRefundError(null);
    setRefundActionId(newActionId());
    setFlash(null);
    reloadPartyArrivals();
    setRefundOpen(true);
  };

  const confirmRefund = async (result: RefundResult) => {
    if (!detail) return;
    const mode: RefundMode =
      result.mode === 'item' ? 'items' : result.mode === 'custom' ? 'custom' : 'whole';
    const amountSatang = result.amountSatang ?? Math.round(result.amountTHB * 100);
    const reason = result.reason.trim();
    if (offline) {
      const kept = queueRefundRequest({
        id: newActionId(),
        saleId: sale.id,
        receiptNumber: sale.receiptNumber,
        mode,
        amountSatang,
        reason,
        note: result.note ?? null,
        requestedBy: operator?.name ?? 'Unknown',
        requestedAt: new Date().toISOString(),
      });
      if (!kept) {
        setRefundError(
          'This till could not keep the note — write the request down and make the refund once the station is back online.',
        );
        return;
      }
      setRequests(refundRequestsFor(sale.id));
      setRefundOpen(false);
      setFlash({ text: 'Refund request noted on this till — nothing has been refunded yet', tone: 'ok' });
      return;
    }
    const selected = mode === 'items' ? refundOptions.filter(option => result.lineIds?.includes(option.id)) : [];
    const returnedUnits = selected.filter(option => option.units);
    const quantities = Object.fromEntries(returnedUnits.map(option => [option.lineIds[0]!, result.quantities?.[option.id] ?? 1]));
    setRefundBusy(true);
    setRefundError(null);
    try {
      const answer = await refundSale(sale.id, {
        mode,
        ...(mode === 'items' ? { lineIds: selected.flatMap(option => option.lineIds) } : {}),
        ...(returnedUnits.length ? { quantities, amountSatang } : {}),
        ...(mode === 'custom' ? { amountSatang } : {}),
        reason,
        note: result.note ?? null,
        actionId: refundActionId || newActionId(),
        ...(result.arrivalsAcknowledged ? { arrivalsAcknowledged: true } : {}),
      });
      if (activeSaleRef.current !== sale.id) return;
      clearRefundRequests(sale.id);
      setRequests([]);
      setJustRefunded(answer.refund);
      // SCRUM-900 — what the kitchen and the bar were not sent, said the way
      // a sale's printing notes are: "Some items not printed".
      if (answer.printing?.notes.length) dispatchPlatformPrinting([], answer.printing.notes);
      setRefundOpen(false);
      refresh();
      onRefunded?.(sale.id, answer.sale);
    } catch (err) {
      if (activeSaleRef.current !== sale.id) return;
      if (err instanceof NetworkError || (err instanceof ApiError && err.code === 'STATION_FORCED_OFFLINE')) {
        // Refunds are online only: the dialog turns to the note.
        setStationOffline(true);
        setRefundError(
          err instanceof ApiError
            ? `${err.message} Refunds are online only — you can note the request on this till instead.`
            : 'No connection to the platform, so nothing was refunded. Refunds are online only — you can note the request on this till instead.',
        );
      } else {
        // SCRUM-1200 — the party's guests arrived since the window read them: it reads them again and warns.
        if (err instanceof ApiError && err.code === PARTY_GUESTS_ARRIVED_REFUSAL.code) reloadPartyArrivals();
        // The platform's words send a phone till to a counter; this IS the counter, so it says what to do here.
        setRefundError(
          err instanceof ApiError && err.code === PARTY_GUESTS_ARRIVED_REFUSAL.code
            ? PARTY_GUESTS_ARRIVED_AT_COUNTER
            : err instanceof Error
              ? err.message
              : 'The refund could not be recorded.',
        );
      }
    } finally {
      if (activeSaleRef.current === sale.id) setRefundBusy(false);
    }
  };

  const openReprint = () => {
    reprintKeys.current.clear();
    setFlash(null);
    setReprintOpen(true);
  };

  const confirmReprint = async (labels: string[], ids: string[]) => {
    const kinds = ids.filter((id): id is SaleReprintKind =>
      (SALE_REPRINT_KINDS as readonly string[]).includes(id),
    );
    if (kinds.length === 0) return;
    setReprintBusy(true);
    setFlash(null);
    const jobs: ApiSalePrintJob[] = [];
    const notes: string[] = [];
    const answers: ReprintAnswerLike[] = [];
    const refused: string[] = [];
    for (const reprintKind of kinds) {
      try {
        const answer = await reprintSale(sale.id, reprintKind, (() => {
          const key = reprintKeys.current.get(reprintKind) ?? newActionId();
          reprintKeys.current.set(reprintKind, key);
          return key;
        })());
        if (activeSaleRef.current !== sale.id) return;
        jobs.push(...answer.jobs);
        notes.push(...answer.notes);
        answers.push(answer);
      } catch (err) {
        if (activeSaleRef.current !== sale.id) return;
        refused.push(
          err instanceof NetworkError
            ? 'No connection to the platform, so nothing was sent to the printer.'
            : printAgainRefusal(err, 'The reprint could not be sent.'),
        );
      }
    }
    setReprintBusy(false);
    if (jobs.length > 0 || notes.length > 0) dispatchPlatformPrinting(jobs, notes);
    if (jobs.length > 0 && operator?.name) {
      const name = operator.name;
      setMadeBy((prev) => ({ ...prev, ...Object.fromEntries(jobs.map((j) => [j.id, name])) }));
    }
    const sent = kinds.length - refused.length;
    setFlash(
      refused.length > 0
        ? { text: [...new Set(refused)].join(' '), tone: 'bad' }
        : // SCRUM-1208 — asked for, not printed: whether it came out is the
          // Printing panel's to say (the printer button in the header).
          // SCRUM-1210 — "sent" only for what was handed to a printer; what
          // was skipped is "not printed", with why.
          reprintFlash(answers),
    );
    if (sent > 0) refresh();
    if (refused.length === 0) setReprintOpen(false);
  };

  const startCorrectedOrder = async () => {
    if (!detail || detail.timeExtension || correcting || txn.kind === 'merch') return;
    setCorrecting(true);
    setFlash(null);
    try {
      const correction = correctionFromSale(detail, txn.kind, { tickets: getTicketTypes(), addOns: getAddOns(), menu: getMenuItems() });
      if (correction.kind === 'ticket' && correction.memberId) {
        const member = apiMemberToMember((await membersApi.get(correction.memberId)).member);
        correction.member = member;
        correction.customerPhone = member.phone;
        correction.customerNickname = member.nickname;
      }
      if (correction.kind === 'fnb' && detail.correctionBandShortCode) {
        try {
          const wristband = await scanBand(detail.correctionBandShortCode, detail.sale.branchId);
          if (wristband) correction.wristband = wristband;
        } catch {
          correction.notice = [correction.notice, 'The original bracelet could not be reloaded. Scan it again before using its credit or prepaid food.'].filter(Boolean).join(' ');
        }
      }
      if (activeSaleRef.current !== txn.id) return;
      setCorrectedOrder(correction);
      setLocation(txn.kind === 'fnb' ? '/order-station' : '/');
    } catch (err) {
      if (activeSaleRef.current === txn.id) setFlash({ tone: 'bad', text: err instanceof Error ? err.message : 'The corrected order could not be opened.' });
    } finally {
      if (activeSaleRef.current === txn.id) setCorrecting(false);
    }
  };

  const newSale = () =>
    setLocation(txn.kind === 'merch' ? '/merch-station' : txn.kind === 'fnb' ? '/order-station' : '/');

  const bands = (detail?.bands ?? []).filter((b) => b.status !== 'revoked');
  const kidBands = bands.filter((b) => b.kind === 'kid');
  const adultBands = bands.filter((b) => b.kind === 'adult');
  // SCRUM-1210 — each band's own print state, as the sale's jobs say it.
  const bandPrint = bandPrintStates(bands, detail?.printJobs ?? []);

  return {
    correcting,
    refresh,
    startCorrectedOrder,
    operator,
    detail,
    error,
    voided,
    setVoided,
    showVoid,
    setShowVoid,
    refundOpen,
    setRefundOpen,
    refundInitialLineId,
    partyArrivals,
    reloadPartyArrivals,
    mayDiscardBands: can('pos:band:discard'),
    refundBusy,
    refundError,
    justRefunded,
    reprintOpen,
    setReprintOpen,
    reprintBusy,
    flash,
    setFlash,
    madeBy,
    requests,
    setRequests,
    sale,
    fmt,
    kind,
    heading,
    groups,
    packageName,
    attempts,
    status,
    totals,
    badge,
    tookNoMoney,
    mayVoid,
    voidRecord,
    voucherHeld,
    tierClaim,
    taxTotal,
    amountShownSatang,
    taxName,
    closed,
    remainingSatang,
    partPaidOpen,
    refundable,
    mayRefund,
    mayReprint,
    paidWithoutReceipt, issuePaidReceipt, issuingReceipt, mayIssueReceipt: can('pos:sale:update'),
    offline,
    refundOptions,
    usedGift,
    reprintItems,
    issueKinds,
    refundHint,
    openRefund,
    openReprint,
    confirmRefund,
    confirmReprint,
    newSale,
    bands,
    kidBands,
    adultBands,
    bandPrint,
  };
}

export function SaleDetail(props: SaleDetailProps) {
  const { txn, onBack, onVoided, layout = 'columns' } = props;
  const stacked = layout === 'stacked';
  // SCRUM-1208 — a reprint to a printer in a fault, or with earlier jobs still
  // waiting or not confirmed, asks first (`useReprintGuard`); SCRUM-1231: a
  // band the box reported printed is not counted.
  const { station: reprintStation } = useStation();
  const reprintGuard = useReprintGuard(reprintStation?.stationId ?? null);
  // SCRUM-1209 — "Print refund receipt again": a copy of the refund's first
  // receipt through the print job's own reprint route, one press at a time.
  const [refundReprinting, setRefundReprinting] = useState<string | null>(null);
  const refundReprintHeld = useRef(false);
  const {
    correcting,
    refresh,
    startCorrectedOrder,
    operator,
    detail,
    error,
    setVoided,
    showVoid,
    setShowVoid,
    refundOpen,
    setRefundOpen,
    refundInitialLineId,
    partyArrivals,
    reloadPartyArrivals,
    mayDiscardBands,
    refundBusy,
    refundError,
    justRefunded,
    reprintOpen,
    setReprintOpen,
    reprintBusy,
    flash,
    setFlash,
    madeBy,
    requests,
    setRequests,
    sale,
    fmt,
    kind,
    heading,
    groups,
    packageName,
    attempts,
    status,
    totals,
    badge,
    tookNoMoney,
    mayVoid,
    voidRecord,
    voucherHeld,
    tierClaim,
    taxTotal,
    amountShownSatang,
    taxName,
    closed,
    remainingSatang,
    partPaidOpen,
    refundable,
    mayRefund,
    mayReprint,
    paidWithoutReceipt, issuePaidReceipt, issuingReceipt, mayIssueReceipt,
    offline,
    refundOptions,
    usedGift,
    reprintItems,
    issueKinds,
    refundHint,
    openRefund,
    openReprint,
    confirmRefund,
    confirmReprint,
    newSale,
    bands,
    kidBands,
    adultBands,
    bandPrint,
  } = useSaleDetail(props);
  const printRefundReceiptAgain = (refundId: string, rootJobId: string, paper: RefundPaper = 'refund') => {
    if (refundReprintHeld.current) return;
    refundReprintHeld.current = true;
    let sent = false;
    const drawer = paper === 'refund_drawer';
    void reprintGuard
      .guard(['receipt'], () => {
        sent = true;
        refundReprintHeld.current = true;
        setRefundReprinting(drawer ? `${refundId}:drawer` : refundId);
        setFlash(null);
        void printApi
          .reprintJob(rootJobId, drawer ? PRINT_DRAWER_COPY_AGAIN : PRINT_REFUND_RECEIPT_AGAIN)
          .then((answer) => {
            setFlash(refundReprintFlash(answer.printJob, paper));
            refresh();
          })
          .catch((err: unknown) => {
            setFlash({
              tone: 'bad',
              text: printAgainRefusal(err, drawer ? 'The drawer copy could not be printed again.' : 'The refund receipt could not be printed again.'),
            });
          })
          .finally(() => {
            refundReprintHeld.current = false;
            setRefundReprinting(null);
          });
      })
      .finally(() => {
        // The guard asked first and nothing was sent yet: the button is free again.
        if (!sent) refundReprintHeld.current = false;
      });
  };
  const extensions = useSaleExtensions({
    saleId: sale.id,
    enabled: txn.kind === 'ticket' && Boolean(detail) && !detail?.timeExtension && bands.length > 0,
    eligible: sale.status === 'finalised',
    offline,
    fmt,
    bandScans: props.bandScans,
    displayHandoff: props.displayHandoff,
    onPaid: props.onExtensionPaid,
  });
  // SCRUM-1204 — the parent leaves: a child of this admission stays on Drop-Off.
  const supervisionAdditions = useSupervisionAdditions({
    saleId: sale.id,
    enabled: txn.kind === 'ticket' && Boolean(detail) && !detail?.timeExtension && !isPartySettlementSale(txn.ledger) && !detail?.additionalBillReceipt,
    hasChildTicket: detail?.lines.some(line => line.kind === 'kids' && line.quantity > 0) ?? false,
    offline,
    fmt,
  });
  // SCRUM-1204 — Edit order: remove an item (the item refund), add to the
  // order (a new linked sale), or replace an item (the refund, then the add).
  const orderEdit = useOrderEdit({
    saleId: sale.id,
    detail,
    enabled: Boolean(detail) && !detail?.timeExtension,
    closed,
    offline,
    refundable,
    mayRefund,
    items: refundOptions,
    openRefund,
    refundOpen,
    justRefundedId: justRefunded?.id ?? null,
    onCorrected: refresh,
    fmt,
    scannedBand: props.scannedBand ?? null,
    editNanny: supervisionAdditions.editNanny,
  });

  const contents = error ? (
    <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
      {error}
    </div>
  ) : !detail ? (
    <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
      Reading this sale…
    </div>
  ) : (
    <div className="space-y-2">
      {[...groups.entries()].map(([cartLineId, lines]) => {
        const first = lines[0]!;
        // SCRUM-934 — a drop-off or nanny child's card names the child.
        const name = withChildName(packageName(first.ticketPackageId) ?? first.stayDurationLabel ?? 'Items', lines);
        // SCRUM-953 — each line as the order panel showed it, so the cards add up to the Subtotal.
        const groupTotal = linesShownSatang(lines);
        return (
          // SCRUM-1236 — each item group as its own white card, as the owner's page draws it.
          <div key={cartLineId} className="rounded-[12px] border bg-card px-3.5 py-2.5">
            <div className="flex items-baseline justify-between gap-3 font-bold text-[15px]">
              <span>
                {name}
                <span className="text-muted-foreground font-medium text-xs">
                  {' '}
                  · {tierLabel(first.customerTier)}
                </span>
              </span>
              <span className="tabular-nums">฿{satangText(groupTotal)}</span>
            </div>
            <div className="mt-0.5">
              {lines.map((line) => (
                <div key={line.id} className="flex justify-between gap-3 min-h-[22px] items-center text-[13px] text-muted-foreground">
                  <span>
                    {line.label} {line.quantity}× ฿{satangText(line.unitSatang)}
                  </span>
                  <span className="tabular-nums">฿{satangText(lineShownSatang(line))}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );

  /**
   * THE PROTOTYPE'S ISSUED SUMMARY (`TransactionDetail.tsx`, "Bracelets
   * printed"), from the platform's bands — with their short codes, which are
   * what staff read out or type into the search when paper fails. And, for an
   * F&B order, the pick-up ticket's code.
   */
  const issued =
    bands.length > 0 ? (
      <div className="shrink-0 rounded-[12px] border bg-card px-3.5 py-2.5 flex flex-col gap-1.5" data-testid="bracelets-printed">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            <Users className="w-3.5 h-3.5" />
            {/* SCRUM-1210 — the sale's bracelets; whether each printed is on its own line. */}
            Bracelets on this sale
          </div>
          {/* SCRUM-1236 — the count and its split on the heading's row, as the owner's page has them. */}
          <div className="text-xs text-muted-foreground text-right tabular-nums">
            <span className="font-bold text-foreground">{bands.length}</span>
            {kidBands.length > 0 && <span> · {kidBands.length} child</span>}
            {adultBands.length > 0 && <span> · {adultBands.length} adult</span>}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {bands.map((b) => {
            const printed = bandPrint.get(b.id);
            return (
              <span key={b.id} className="min-w-0">
                <span className="font-mono font-semibold text-foreground">{b.shortCode ?? 'No code'}</span>
                {b.childName && <span className="text-muted-foreground"> {b.childName}</span>}
                {printed && <span className={jobStateTone(printed.job, printed.view.state)}> · {printed.view.label}</span>}
              </span>
            );
          })}
        </div>
      </div>
    ) : null;
  const foodPickup = detail?.pickupCode && (txn.kind === 'fnb' || detail.takeaway || detail.noServe) ? (
      <div className="shrink-0 rounded-[12px] border bg-card px-3.5 py-3 flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
          <Hash className="w-4 h-4 text-primary" />
          Pickup ticket
        </div>
        <span className="text-3xl font-black tabular-nums">#{detail.pickupCode}</span>
        {detail.takeaway && <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-bold">Takeaway</span>}
        {detail.noServe && <span className="rounded-full bg-muted px-2 py-1 text-xs font-bold">No Serve</span>}
        <div className="ml-auto">
          <FoodPickupHandoff key={txn.id} saleId={txn.id} />
        </div>
      </div>
    ) : null;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header */}
      <div className="shrink-0 flex items-center justify-between gap-3 mb-2.5">
        <Button variant="ghost" className="h-11 gap-2 -ml-3 px-3 text-sm font-semibold" onClick={onBack}>
          <ArrowLeft className="w-[18px] h-[18px]" />
          Back to history
        </Button>
        <StatusBadge status={badge} />
      </div>

      <div
        className={
          stacked
            ? 'flex-1 min-h-0 overflow-y-auto flex flex-col gap-4 pb-4'
            : 'flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-3.5'
        }
      >
        {/* Left: contents. SCRUM-1236 — the owner's page: the sale's own card,
            then each group and the bracelets as cards of their own, the column
            scrolling as one (no scroll inside a card). */}
        <div className={`flex flex-col gap-2 ${stacked ? 'shrink-0' : 'min-h-0 overflow-y-auto pb-1'}`}>
          <div className="flex items-start gap-3.5 shrink-0 rounded-2xl border bg-card px-4 py-3.5">
            <div
              className={`w-12 h-12 rounded-[12px] flex items-center justify-center shrink-0 ${
                kind === 'fnb' ? 'bg-sky-500/15 text-sky-700 dark:text-sky-400' : 'bg-primary/15 text-primary'
              }`}
            >
              {kind === 'dropoff' ? (
                <Baby className="w-6 h-6" />
              ) : kind === 'merch' ? (
                <ShoppingBag className="w-6 h-6" />
              ) : kind === 'fnb' ? (
                <GlassWater className="w-6 h-6" />
              ) : (
                <Ticket className="w-6 h-6" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xl font-extrabold leading-tight tracking-tight">
                {/* SCRUM-953 — a settlement with no receipt number yet is referred to by the
                    heading's own words (history.ts), so they are written once. */}
                {heading}
                {txn.reference !== heading && <> <span className="text-primary">{txn.reference}</span></>}
              </div>
              <div className="text-sm font-semibold flex items-center gap-1.5 mt-1">
                <UserIcon className="w-4 h-4 text-primary shrink-0" />
                <span className="truncate">{txn.customerLabel ?? 'Walk-in'}</span>
                {sale.member?.phone && (
                  <span className="shrink-0">
                    · {sale.member.phone}
                  </span>
                )}
              </div>
              <div className="text-xs text-muted-foreground flex items-center gap-1.5 mt-1">
                {fmt(sale.occurredAt)} · sold by {txn.operatorName}
              </div>
              <div className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                {sale.stationName ?? 'Unknown station'} · trading day {sale.businessDate} ·{' '}
                {tierLabel(sale.customerTier)} · {sale.pricingModeReason}
                {/* WHY THIS SALE WAS CHARGED AT THAT TIER, where a document
                    check chose it — SCRUM-333. It sits on the tier's own line
                    because it is the rest of that sentence: "Expat" alone does
                    not say who decided, and the discounted rate is the one
                    figure on this page somebody may have to defend. Absent on
                    the sales priced from a member's record or the default,
                    which is almost all of them. The detail read is preferred
                    over the list row only because it lands second; both carry
                    it, so the line does not appear and then move.

                    A STRING AND NOT A SPAN: this row is a flex container, so
                    an element here would be a second flex item and split the
                    row into two columns. Text stays in the run beside the tier
                    it is explaining. */}
                {/* SCRUM-772 — a rate approved by hand says who and why
                    instead of a document: "Thai rate approved by hand by
                    Som: Thai child with a foreign parent". */}
                {tierClaim
                  ? tierClaim.approval
                    ? ` · ${approvedByHandLine(tierClaim)}, ${fmt(tierClaim.verifiedAt)}`
                    : ` · Priced on ${pricedOnDocument(tierClaim.documentKind, tierClaim.documentNote)}, checked ${fmt(tierClaim.verifiedAt)}`
                  : ''}
              </div>
            </div>
          </div>

          {contents}

          {issued}
          {foodPickup}
        </div>

        {/* Right: money + refunds + actions. In the two-column layout this column
            scrolls by itself: its cards (payments, reprints, time added, Drop-Off
            added, the actions) can be taller than the screen, and the page around
            it does not scroll. The stacked layout scrolls as a whole, above. */}
        {/* SCRUM-1236 — the owner's page keeps the actions at the foot of this
            column: on the counter the cards above them scroll and the actions
            stay in view; the stacked layout still scrolls as a whole. */}
        <div className="flex flex-col min-h-0 gap-1.5">
        <div className={`flex flex-col gap-1.5 ${stacked ? '' : 'flex-1 min-h-0 overflow-y-auto pr-1 pb-1'}`}>
          <Card className="px-3.5 py-3 shrink-0 bg-card shadow-none rounded-[12px] space-y-1">
            <div className="pb-1 border-b text-[13px]">
              <div className="flex items-center justify-between min-h-[26px] text-muted-foreground">
                <span>Subtotal</span>
                <span className="tabular-nums font-semibold text-foreground">฿{satangText(totals.subtotalSatang)}</span>
              </div>
              {(detail?.discounts ?? []).map((d) => (
                <div key={d.id} className="flex items-start justify-between text-emerald-400">
                  <span className="min-w-0">
                    <DiscountLabel discount={d} />
                    {(d.reason || d.appliedByName) && (
                      <span className="block text-xs text-muted-foreground">
                        {d.reason ?? ''}
                        {d.note ? ` — ${d.note}` : ''}
                        {d.appliedByName ? ` · by ${d.appliedByName}` : ''}
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums shrink-0">−฿{satangText(d.amountSatang)}</span>
                </div>
              ))}
              {totals.serviceChargeSatang > 0 && (
                <div className="flex items-center justify-between min-h-[26px] text-muted-foreground">
                  <span>Service charge</span>
                  <span className="tabular-nums font-semibold text-foreground">฿{satangText(totals.serviceChargeSatang)}</span>
                </div>
              )}
              {taxTotal > 0 && (
                <div className="flex items-center justify-between min-h-[26px] text-muted-foreground">
                  <span>
                    {taxName}
                    {totals.taxInclusiveSatang > 0 ? ' (included)' : ''}
                  </span>
                  <span className="tabular-nums font-semibold text-foreground">฿{satangText(taxTotal)}</span>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 min-h-[30px] pt-1">
              <span className="text-[13px] text-muted-foreground">
                {amountLabelOf(badge)}
              </span>
              <span className="text-xl font-extrabold tabular-nums leading-none" data-testid="sale-amount-shown">
                ฿{satangText(amountShownSatang)}
              </span>
            </div>
            {totals.refundedSatang > 0 && (
              <div className="border-t pt-1.5 flex items-center justify-between text-[13px] text-rose-700 dark:text-rose-400 font-semibold">
                <span>Refunded</span>
                <span className="tabular-nums">−฿{satangText(totals.refundedSatang)}</span>
              </div>
            )}
            {detail?.timeExtension && <p className="border-t pt-1.5 text-xs text-muted-foreground">
              Separate charge for {detail.timeExtension.minutesAdded} minutes × {detail.timeExtension.braceletCount} bracelets. The original admission receipt stays unchanged.
            </p>}
            {sale.note && (
              <div className="text-xs text-muted-foreground">{sale.note}</div>
            )}
          </Card>

          {/* S2-10a — the tenders, under the money they settled.
              ONE INSERTION COVERS BOTH LAYOUTS: `columns` and `stacked` differ
              in which element owns the scrollbar, not in what hangs off this
              column, so the card follows the totals on the counter and on the
              handheld alike. */}
          {attempts.length > 0 && (
            <Card className="px-3.5 py-2 shrink-0 bg-card shadow-none rounded-[12px] space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                {attempts.length === 1 ? 'Payment' : 'Payments'}
              </div>
              <div className="space-y-2 pb-1">
                {attempts.map((attempt) => (
                  <PaymentRow key={attempt.id} attempt={attempt} sale={sale} fmt={fmt} retainedPartyDepositSatang={detail?.refunds?.some((r) => (r.retainedPartyDepositSatang ?? 0) > 0) ? detail.refunds.reduce((n, r) => n + (r.retainedPartyDepositSatang ?? 0), 0) : undefined} />
                ))}
              </div>
            </Card>
          )}

          {/* SCRUM-1203 — the Golden Tickets this sale sold, their codes for staff who may reprint. */}
          {mayReprint && <SaleVoucherCodes vouchers={detail?.issuedVouchers} />}

          {/* S2-11 — the prototype's refund and reprint histories, and the
              refunds asked for while the station was offline. */}
          <RefundRequests
            requests={requests}
            fmt={fmt}
            onClear={() => {
              clearRefundRequests(sale.id);
              setRequests([]);
            }}
          />
          <RefundHistory
            refunds={detail?.refunds ?? []}
            fmt={fmt}
            jobs={detail?.printJobs ?? []}
            {...(mayReprint ? { onPrintAgain: printRefundReceiptAgain } : {})}
            printingRefundId={refundReprinting}
          />
          {status === 'on_tab' && <GuestTabs park={sale.branchId} saleId={sale.id} />}
          <MissedPrepNotice key={sale.id} saleId={sale.id} jobs={detail?.printJobs ?? []} mayReprint={mayReprint} onChange={refresh} />
          <ReprintHistory
            jobs={detail?.printJobs ?? []}
            bands={detail?.bands ?? []}
            madeBy={madeBy}
            fmt={fmt}
            onRefresh={refresh}
          />
          <SaleBandDiscards bands={detail?.bands ?? []} fmt={fmt} onChange={refresh} />

          {extensions.card}
          {extensions.dialogs}
          {supervisionAdditions.card}
          {supervisionAdditions.dialogs}
          {orderEdit.card}
          {orderEdit.dialogs}

          {/* Flash confirmation for a reprint or a noted request */}
          {flash && (
            <div
              className={`shrink-0 rounded-lg border p-3 text-sm font-medium flex items-center gap-2 ${
                flash.tone === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-destructive/40 bg-destructive/10 text-destructive'
              }`}
              role={flash.tone === 'bad' ? 'alert' : undefined}
            >
              {flash.tone === 'ok' ? (
                <Check className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              {flash.text}
            </div>
          )}

          {!justRefunded && (
            <div className="shrink-0 rounded-[10px] border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-foreground flex items-start gap-2.5 dark:border-amber-500/40 dark:bg-amber-500/10">
              <Info className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-300" />
              <span>{LEDGER_ONLY_NOTICE}</span>
            </div>
          )}
        </div>

          {/* Actions — every one of these changes a recorded sale. A closed sale
              can be reprinted and refunded (S2-11), and a ticket sale with bracelets
              can take paid extra time; an unpaid sale that took no money can
              be voided, in Refund's place; a voided sale has nothing to refund
              and shows neither (SCRUM-430). */}
          {detail?.partyDepositReviewRequired && <p role="alert">This party has an unresolved deposit refund. Review its payment records before refunding it.</p>}
          {justRefunded ? (
            <Card className="p-4 bg-card/50 space-y-2" data-testid="refund-recorded">
              <div className="text-sm font-semibold flex items-center gap-2 text-emerald-400">
                <Check className="w-4 h-4" />
                Refund recorded · {justRefunded.number} · −฿{satangText(justRefunded.amountSatang)}
              </div>
              {(() => {
                // SCRUM-1209 — the refund's own receipt, in the Printing panel's words.
                const paper = refundReceiptStatus(detail?.printJobs ?? [], justRefunded.id);
                // SCRUM-1209 — a cash refund's second paper: the drawer copy the guest and staff sign.
                const drawer = refundReceiptStatus(detail?.printJobs ?? [], justRefunded.id, 'refund_drawer');
                return (
                  <>
                    {paper && (
                      <div className={`text-sm ${refundReceiptTone(paper.view.state)}`} data-testid="refund-recorded-receipt">
                        {REFUND_RECEIPT_LABEL}: {paper.view.text}
                      </div>
                    )}
                    {drawer && (
                      <div className={`text-sm ${refundReceiptTone(drawer.view.state)}`} data-testid="refund-recorded-drawer-copy">
                        {REFUND_DRAWER_COPY_LABEL}: {drawer.view.text}
                      </div>
                    )}
                  </>
                );
              })()}
              {(justRefunded.retainedPartyDepositSatang ?? 0) > 0 && <p>Deposit stays with the party: THB {satangText(justRefunded.retainedPartyDepositSatang!)}</p>}
              {justRefunded.tenderAllocation.map((slice, i) => {
                const words = refundSliceWords(slice);
                return (
                  <div key={i} className={`flex items-start justify-between gap-2 text-sm ${words.tone}`}>
                    <span className="min-w-0">{words.text}</span>
                    <span className="tabular-nums shrink-0">฿{satangText(slice.amountSatang)}</span>
                  </div>
                );
              })}
              {txn.kind !== 'merch' && !detail?.timeExtension && <Button className="w-full h-12 gap-2" disabled={correcting} onClick={() => void startCorrectedOrder()}>
                {correcting ? 'Opening…' : 'Start corrected order'}
              </Button>}
              <Button variant="outline" className="w-full h-12 gap-2" onClick={newSale}>
                <Plus className="w-4 h-4" />
                New sale
              </Button>
              <Button variant="ghost" className="w-full h-12" onClick={onBack}>
                Done
              </Button>
            </Card>
          ) : (
            <div className="shrink-0 space-y-2 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  className="h-11 rounded-[12px] bg-card text-sm font-semibold gap-2"
                  disabled={!closed || !mayReprint || reprintBusy || reprintItems.length === 0}
                  title={!mayReprint ? 'Reprinting needs the till’s reprint permission.' : undefined}
                  onClick={openReprint}
                  data-testid="reprint-sale"
                >
                  <Printer className="w-4 h-4" />
                  {reprintBusy ? 'Sending…' : 'Reprint'}
                </Button>
                {extensions.button}
                {supervisionAdditions.button}
                {orderEdit.button}
              </div>
              {issueKinds.length > 0 && (
                <Button
                  className="w-full h-12 rounded-[12px] text-[15px] font-bold gap-2"
                  disabled={!mayReprint || reprintBusy}
                  title={!mayReprint ? 'Printing wristbands needs the till’s reprint permission.' : undefined}
                  onClick={() =>
                    void reprintGuard.guard(
                      issueKinds.flatMap((id) => ROLES_OF_REPRINT[id as keyof typeof ROLES_OF_REPRINT] ?? []),
                      () => void confirmReprint(issueKinds.map((kind) => BANDS_TO_ISSUE_LABEL[kind] ?? 'Wristbands'), issueKinds),
                    )
                  }
                  data-testid="print-missing-bands"
                >
                  <Printer className="w-5 h-5" />
                  {reprintBusy ? 'Sending…' : 'Print wristbands'}
                </Button>
              )}
              {paidWithoutReceipt && (
                <Button disabled={offline || issuingReceipt || !mayIssueReceipt} onClick={issuePaidReceipt}>
                  {issuingReceipt ? 'Issuing receipt…' : 'Issue receipt for approved payment'}
                </Button>
              )}
              {tookNoMoney ? (
                <>
                  <Button
                    className="w-full h-12 rounded-[12px] text-[15px] font-bold gap-2 bg-rose-500 hover:bg-rose-600 text-white"
                    disabled={!mayVoid}
                    onClick={() => setShowVoid(true)}
                    data-testid="void-sale"
                  >
                    <Ban className="w-5 h-5" />
                    Void unpaid sale
                  </Button>
                  {!mayVoid && (
                    <p className="text-sm text-muted-foreground">
                      Voiding a sale needs the till&apos;s void permission.
                    </p>
                  )}
                </>
              ) : detail && !detail.additionalBillReceipt && offersUndoEntry({ status, grossSatang: totals.grossSatang, refundedSatang: totals.refundedSatang ?? 0 }) ? (
                // SCRUM-1203 — a ฿0 entry has no money to refund: it is undone instead.
                <UndoEntryPanel saleId={sale.id} mayUndo={mayRefund} offline={offline} onDone={refresh} />
              ) : status === 'voided' ? null : closed && remainingSatang <= 0 && !detail?.canCloseWithRetainedDeposit && !detail?.partyDepositReviewRequired ? (
                <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                  {detail?.additionalBillReceipt && detail.sale.status !== 'refunded'
                    ? 'Additional party bill receipts cannot be refunded.'
                    : 'Fully refunded — nothing left to refund.'}
                </div>
              ) : (
                <>
                  <Button
                    className={`w-full h-12 rounded-[12px] text-[15px] font-bold gap-2 text-white ${
                      offline ? 'bg-amber-600 hover:bg-amber-700' : 'bg-rose-500 hover:bg-rose-600'
                    }`}
                    disabled={!refundable || !mayRefund}
                    onClick={openRefund}
                    data-testid="refund-sale"
                  >
                    {offline ? <WifiOff className="w-5 h-5" /> : <Undo2 className="w-5 h-5" />}
                    {detail?.canCloseWithRetainedDeposit
                      ? 'Close settlement; deposit stays with party'
                      : detail?.additionalBillReceipt ? 'Additional bill · refunds unavailable'
                      : !refundable
                      ? 'Refund'
                      : offline
                        ? `Refund — online only (฿${satangText(remainingSatang)} left)`
                        : `Refund (฿${satangText(remainingSatang)} left)`}
                  </Button>
                  {partPaidOpen && !paidWithoutReceipt && (
                    <p className="text-sm text-muted-foreground" data-testid="refund-part-paid-note">
                      Partly paid — the refund gives back everything taken and closes the sale.
                    </p>
                  )}
                  {refundable && !mayRefund && (
                    <p className="text-sm text-muted-foreground">
                      Refunding a sale needs the till&apos;s refund permission.
                    </p>
                  )}
                </>
              )}
              {voidRecord && (
                <div
                  className="rounded-lg border p-3 text-sm text-muted-foreground flex items-start gap-2"
                  data-testid="sale-voided"
                >
                  <Ban className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{voidSentence(voidRecord, voucherHeld, fmt)}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <VoidSaleDialog
        open={showVoid}
        onOpenChange={setShowVoid}
        txn={txn}
        stationName={sale.stationName}
        operatorName={operator?.name ?? 'this account'}
        fmt={fmt}
        onVoided={(v) => {
          setVoided(v);
          onVoided?.(sale.id);
        }}
      />

      <RefundModal
        open={refundOpen}
        onOpenChange={setRefundOpen}
        maxRefund={baht(remainingSatang)}
        restorableCredit={baht(restorableCreditSatang(attempts, detail?.refunds ?? []))}
        lines={refundOptions.map((option) => ({
          id: option.id,
          label: option.label,
          amount: baht(option.amountSatang),
          parentId: option.parentId,
          units: option.units,
        }))}
        reasons={getDiscountReasons()}
        operatorName={operator?.name ?? 'this account'}
        {...(refundHint ? { refundMode: refundHint } : {})}
        {...(refundInitialLineId ? { initialLineId: refundInitialLineId } : {})}
        wholeOnly={partPaidOpen || detail?.canCloseWithRetainedDeposit}
        usedGift={usedGift}
        retainedPartyDeposit={baht(detail?.partyDepositRetainableSatang ?? 0)}
        allowRetainedClosure={detail?.canCloseWithRetainedDeposit ?? false}
        onConfirm={(result) => void confirmRefund(result)}
        closeOnConfirm={false}
        busy={refundBusy}
        error={refundError}
        offline={offline}
        partyArrivals={partyArrivals}
        mayDiscardBands={mayDiscardBands}
        onBandDiscarded={reloadPartyArrivals}
      />

      <ReprintModal
        open={reprintOpen}
        onOpenChange={setReprintOpen}
        items={reprintItems.map((option) => ({
          id: option.kind,
          label: option.label,
          ...(option.sublabel ? { sublabel: option.sublabel } : {}),
        }))}
        operatorName={operator?.name ?? 'this account'}
        onConfirm={(labels, ids) =>
          void reprintGuard.guard(
            ids.flatMap((id) => ROLES_OF_REPRINT[id as keyof typeof ROLES_OF_REPRINT] ?? []),
            () => void confirmReprint(labels, ids),
          )
        }
      />
      {reprintGuard.dialog}
    </div>
  );
}
