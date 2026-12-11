import { Card } from '@/components/ui/card';
import { GREGORIAN } from '@/lib/gregorian';
import { ConfirmCloseDay } from '@/components/eod/ConfirmCloseDay';
import { Textarea } from '@/components/ui/textarea';
import { ReconTable } from '@/components/eod/ReconTable';
import { CashCountCard } from '@/components/eod/CashCountCard';
import { CashMovementList } from '@/components/eod/CashMovementList';
import { ReconSummary } from '@/components/eod/ReconSummary';
import { AmountInput } from '@/components/eod/AmountInput';
import { EodReceiptCard } from '@/components/eod/EodReceiptCard';
import { ProvisionalBanner } from '@/components/eod/ProvisionalBanner';
import { StrandedList } from '@/components/eod/StrandedList';
import { OpenSalesCard } from '@/components/eod/OpenSalesCard';
import { PayLaterOwedCard } from '@/components/eod/PayLaterOwedCard';
import { GuestTabs } from '@/components/fnb/GuestTabs';
import { FnbTabsAtClose } from './FnbTabsAtClose';
import { SettlementPanel } from '@/components/eod/SettlementPanel';
import { useEndOfDay } from '@/components/eod/useEndOfDay';
import {
  edcTerminalsOf,
  floatSourceLabelOf,
  screenEndOfDay,
  withActual,
  withCounted,
  withFloatLeft,
  withNotes,
  withVouchers,
} from '@/api/endOfDay';
import { expectedDrawerCash, partPaidCloseRefusal } from '@oto/shared';
import { PartyTenderBreakdown } from '@/components/eod/PartyTenderBreakdown';
import { ConfirmedCardList } from '@/components/eod/ConfirmedCardList';
import { useOperator } from '@/auth/OperatorContext';
import { Lock, Ticket, Vault } from 'lucide-react';
import { cn } from '@/lib/utils';
import { groupedBahtText } from '@/lib/bahtText';

/**
 * End of Day tab of the "Today" section: staff cash-up that matches the POS's recorded
 * revenue (expected, auto) against what's physically counted / read off the EDC
 * terminals (actual), per channel, flags discrepancies, records the float to leave for
 * tomorrow, and locks the day. Any logged-in operator can run and close it; closed days
 * are read-only. (Date/branch are owned by the Today section, not this tab.)
 *
 * S2-15a round 1 — on the platform's records (`useEndOfDay`, `api/endOfDay.ts`): the
 * expected side, the carried float, the branch's terminals and the lock all come from
 * `GET /branches/:id/end-of-day`, and Close Day is `POST …/end-of-day/close`. The
 * entries are kept in satang and recomputed with the platform's own
 * `recomputeEndOfDay`, so what is on screen is what gets locked. One combined cash
 * count for the whole branch, as the prototype has it.
 *
 * S2-15a round 2 — UI additions in the same cards and words: the provisional
 * banner (a box still holding records, or an uncorrected clock, refuses the
 * close), the list of who is still counted inside with a resolve per row and
 * the manager's override reason, and on a closed day the End of Day receipt
 * with Reprint and the override it was closed under.
 */
export function EndOfDayTab({ date, branch }: { date: string; branch: string }) {
  const { operator, can } = useOperator();
  const {
    record: apiRecord,
    setRecord,
    error,
    closeError,
    closing,
    close,
    overrideReason,
    setOverrideReason,
    resolving,
    resolveError,
    resolve,
    recheck,
    reprinting,
    reprintError,
    reprint,
  } = useEndOfDay(date, branch, operator?.id);

  if (!apiRecord) {
    return (
      <Card className={TILL_CARD}>
        <p role="status" className={error ? 'text-sm text-amber-600' : 'text-sm text-muted-foreground'}>
          {error ? `The End of Day could not be read from the platform — ${error}` : 'Loading End of Day…'}
        </p>
      </Card>
    );
  }

  const record = screenEndOfDay(apiRecord);
  const terminals = edcTerminalsOf(apiRecord);
  const readOnly = record.status === 'closed';

  const setActual = (channel: string, value: number | null) => setRecord((prev) => withActual(prev, channel, value));

  const setCounted = (countedTHB: number | null) => setRecord((prev) => withCounted(prev, countedTHB));

  const setVouchers = (patch: Partial<{ handedOut: number | null; redeemed: number | null }>) =>
    setRecord((prev) => withVouchers(prev, patch));

  const expectedCash = expectedDrawerCash(apiRecord.lines) / 100;
  const closedAt = record.closedAt ? new Date(record.closedAt) : null;

  const floatSourceLabel = floatSourceLabelOf(apiRecord);

  const counted = record.cashCount.countedTHB;
  const banked =
    counted !== null && record.floatLeftTHB !== null ? counted - record.floatLeftTHB : null;

  const provisional = readOnly ? [] : (apiRecord.provisional ?? []);
  const stranded = readOnly ? [] : (apiRecord.stranded ?? []);
  const canOverride = can('pos:cash:approve');
  // SCRUM-774 — a part-paid sale of the day refuses the close until it is resolved.
  const partPaidRefusal = readOnly ? null : partPaidCloseRefusal(apiRecord.openSales?.rows ?? []);
  const clockNeedsReview = provisional.some(box => box.reason === 'clock');
  // SCRUM-1223 — Pay later still owed refuses the close until it is paid or marked not collected.
  const payLaterOwed = !readOnly && (apiRecord.payLater?.totalSatang ?? 0) > 0;
  const closeBlocked =
    clockNeedsReview || partPaidRefusal !== null || payLaterOwed || (stranded.length > 0 && !(canOverride && overrideReason.trim()));
  /** Why Close Day is shut, in words beside it (the owner's rule: never a dead button). */
  const closeBlockedReason = clockNeedsReview
    ? 'Check the clock warning above before closing the day.'
    : partPaidRefusal
      ? partPaidRefusal
      : payLaterOwed
        ? canOverride
          ? 'Pay later is still owed: take it at pick-up, or mark it not collected with a reason.'
          : 'Pay later is still owed: take it at pick-up, or ask a manager to mark it not collected.'
      : stranded.length > 0 && !(canOverride && overrideReason.trim())
        ? canOverride
          ? 'Resolve everyone still counted inside, or give a reason to close over them.'
          : 'Resolve everyone still counted inside, or ask a manager to close the day.'
        : null;

  // SCRUM-1236 — AS THE OWNER'S DESIGN DRAWS IT: the cards scroll as one
  // column — held sales beside the bottom line, the settlement, the channels,
  // the cash count beside the voucher counts and the drawer's close-out, the
  // notes, who is still counted inside — and Close Day stays at the foot of
  // the screen with the reason it is shut beside it. Cards the design does not
  // draw (the locked banner and receipt, the provisional banner, Owed, Pay
  // later) keep their places in the column.
  return (
    <div className="@container/eod flex-1 min-h-0 flex flex-col gap-2.5">
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2.5 pb-1">
        {/* Locked banner */}
        {readOnly && (
          <Card className={cn(TILL_CARD, 'flex items-center gap-3')}>
            <Lock className="w-5 h-5 text-primary shrink-0" />
            <div className="text-sm">
              <span className="font-semibold">Day closed.</span>{' '}
              <span className="text-muted-foreground">
                Locked by {record.closedBy}
                {closedAt && ` · ${closedAt.toLocaleString(undefined, GREGORIAN)}`}. Read-only.
              </span>
            </div>
          </Card>
        )}

        {/* S2-15a round 2 — the receipt of a closed day; the provisional banner of an open one */}
        {readOnly && (
          <EodReceiptCard receipt={apiRecord.receipt ?? null} reprinting={reprinting} error={reprintError} onReprint={() => void reprint()} />
        )}
        <ProvisionalBanner boxes={provisional} canRequestStop={!closeBlocked} onRecheck={() => void recheck()} />

        {/* SCRUM-774 — the day's held and part-paid sales, beside the summary bar */}
        <div className={cn('grid gap-2.5 [&>*:only-child]:col-span-full', !readOnly && '@3xl/eod:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]')}>
          {!readOnly && <OpenSalesCard openSales={apiRecord.openSales} />}
          <ReconSummary record={record} look="till" />
        </div>

        {/* SCRUM-1223 — Owed, Pay later */}
        {readOnly ? <FnbTabsAtClose tabs={apiRecord.fnbTabsAtClose} /> : <GuestTabs park={apiRecord.branchId} dayClose />}
        {!readOnly && (
          <PayLaterOwedCard payLater={apiRecord.payLater} branchApiId={apiRecord.branchId} canMark={canOverride}
            onChanged={() => void recheck()} />
        )}

        <SettlementPanel key={`${apiRecord.branchId}:${date}`} branchId={apiRecord.branchId} date={date} canSettle={can('pos:payment:settle')} look="till" />

        {/* Reconciliation table */}
        <Card className={TILL_CARD}>
          <div className={CARD_HEAD}>
            <Vault className="w-4 h-4 text-primary" />
            Reconciliation by channel
            <span className={CARD_HEAD_NOTE}>· each EDC terminal listed by TID</span>
          </div>
          <ReconTable
            lines={record.lines}
            terminals={terminals}
            readOnly={readOnly}
            onActual={setActual}
          />
        </Card>

        <div className="grid gap-2.5 items-start @3xl/eod:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          {/* Cash count */}
          <CashCountCard
            cashCount={record.cashCount}
            expectedCashTHB={expectedCash}
            floatSourceLabel={floatSourceLabel}
            readOnly={readOnly}
            onCounted={setCounted}
          >
            <PartyTenderBreakdown lines={apiRecord.lines} terminals={terminals} />
            <ConfirmedCardList lines={apiRecord.lines} />
            <CashMovementList movements={apiRecord.cashMovements} />
          </CashCountCard>

          <div className="flex flex-col gap-2.5">
            {/* Voucher counts */}
            <Card className={TILL_CARD}>
              <div className={CARD_HEAD}>
                <Ticket className="w-4 h-4 text-primary" />
                Voucher counts
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className={FIELD_LABEL}>
                  Handed out
                  <AmountInput
                    unit="count"
                    ariaLabel="Vouchers handed out"
                    value={record.vouchers.handedOut}
                    disabled={readOnly}
                    onChange={(v) => setVouchers({ handedOut: v })}
                  />
                </label>
                <label className={FIELD_LABEL}>
                  Redeemed
                  <AmountInput
                    unit="count"
                    ariaLabel="Vouchers redeemed"
                    value={record.vouchers.redeemed}
                    disabled={readOnly}
                    onChange={(v) => setVouchers({ redeemed: v })}
                  />
                </label>
              </div>
            </Card>

            {/* Close out the drawer */}
            <Card className={TILL_CARD}>
              <div className={CARD_HEAD}>
                <Vault className="w-4 h-4 text-primary" />
                Close out the drawer
                <span className={CARD_HEAD_NOTE}>· seeds tomorrow's float</span>
              </div>
              <div className="grid grid-cols-2 gap-2 items-end">
                <label className={FIELD_LABEL}>
                  Float left in drawer (for tomorrow)
                  <AmountInput
                    ariaLabel="Float left in drawer for tomorrow"
                    value={record.floatLeftTHB}
                    disabled={readOnly}
                    onChange={(v) => setRecord((prev) => withFloatLeft(prev, v))}
                  />
                </label>
                <div className="rounded-[10px] bg-background px-3 py-2.5">
                  <div className="text-xs text-muted-foreground">Cash to bank tonight</div>
                  <div className="text-xl font-extrabold tabular-nums">
                    {banked === null ? '—' : `฿${groupedBahtText(banked)}`}
                  </div>
                  <div className="text-[11px] text-muted-foreground">counted − float left</div>
                </div>
              </div>
            </Card>
          </div>
        </div>

        {/* Notes */}
        <Card className={TILL_CARD}>
          <label className={cn(CARD_HEAD, 'block')}>Notes</label>
          <Textarea
            value={record.notes ?? ''}
            disabled={readOnly}
            placeholder="Explain any discrepancy (e.g. ฿500 over on EDC 2 — duplicate settlement)…"
            onChange={(e) => {
              const notes = e.target.value;
              setRecord((prev) => withNotes(prev, notes));
            }}
            className="min-h-[56px] rounded-[10px] bg-card text-[13px] [color-scheme:dark]"
          />
        </Card>

        {/* S2-15a round 2 — who is still counted inside, resolved here; the override on a closed day */}
        <StrandedList
          rows={stranded}
          override={apiRecord.override ?? null}
          readOnly={readOnly}
          resolving={resolving}
          error={resolveError}
          canOverride={canOverride}
          overrideReason={overrideReason}
          onOverrideReason={setOverrideReason}
          onResolve={(row, reason) => void resolve(row, reason)}
        />
      </div>

      {/* Close day — at the foot of the screen, its reason beside it */}
      {!readOnly && (
        <div className="shrink-0 flex flex-wrap items-center justify-end gap-x-3.5 gap-y-1 border-t pt-2">
          {closeError && (
            <p role="alert" className="min-w-0 flex-1 text-right text-xs text-amber-600">
              {closeError}
            </p>
          )}
          {closeBlockedReason && !closeError && (
            <p role="status" className="min-w-0 flex-1 max-w-xl text-right text-xs text-amber-600" data-testid="close-day-blocked-reason">
              {closeBlockedReason}
            </p>
          )}
          <ConfirmCloseDay key={`${branch}:${date}:${operator?.id}`} branch={branch} date={date} expected={record.totalExpectedTHB}
            disabled={!operator || closing || closeBlocked} className="h-12 px-5 gap-2 rounded-[12px] text-[15px] font-bold" recheck={recheck} close={close} />
        </div>
      )}
    </div>
  );
}

/** SCRUM-1236 — a card of the End of Day as the owner's design draws it. */
const TILL_CARD = 'rounded-[14px] bg-card shadow-none px-4 pt-3 pb-3.5';
const CARD_HEAD = 'flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-bold mb-2.5';
const CARD_HEAD_NOTE = 'text-xs font-medium text-muted-foreground';
const FIELD_LABEL = 'flex flex-col gap-1 text-xs text-muted-foreground';
