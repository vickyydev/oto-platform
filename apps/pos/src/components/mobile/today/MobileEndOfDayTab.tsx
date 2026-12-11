import { Card } from '@/components/ui/card';
import { GuestTabs } from '@/components/fnb/GuestTabs';
import { FnbTabsAtClose } from '@/components/eod/FnbTabsAtClose';
import { ConfirmCloseDay } from '@/components/eod/ConfirmCloseDay';
import { Textarea } from '@/components/ui/textarea';
import { ReconSummary } from '@/components/eod/ReconSummary';
import { AmountInput } from '@/components/eod/AmountInput';
import { CashMovementList } from '@/components/eod/CashMovementList';
import { EodReceiptCard } from '@/components/eod/EodReceiptCard';
import { ProvisionalBanner } from '@/components/eod/ProvisionalBanner';
import { StrandedList } from '@/components/eod/StrandedList';
import { OpenSalesCard } from '@/components/eod/OpenSalesCard';
import { expectedDrawerCash, partPaidCloseRefusal } from '@oto/shared';
import { PartyTenderBreakdown } from '@/components/eod/PartyTenderBreakdown';
import { ConfirmedCardList } from '@/components/eod/ConfirmedCardList';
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
import { channelLabel, differenceFlag, drawerDifference, drawerDifferenceLabel, lineFlag } from '@/lib/endOfDay';
import { useOperator } from '@/auth/OperatorContext';
import { Lock, Vault, Banknote } from 'lucide-react';
import { cn } from '@/lib/utils';
import { groupedBahtText } from '@/lib/bahtText';

/**
 * Portrait-phone version of the End-of-Day cash-up tab.
 * Reuses the exact same getEndOfDay / recomputeEndOfDay / closeEndOfDay logic as
 * the iPad EndOfDayTab — only the layout differs: per-channel rows become vertical
 * cards with large numeric inputs for one-handed use, and sm: grid breakpoints are
 * replaced with single-column stacks.
 *
 * S2-15a round 1 — the same platform record as the iPad tab (`useEndOfDay`): the
 * expected side, the carried float and the lock from `GET /branches/:id/end-of-day`,
 * Close Day through `POST …/end-of-day/close`, entries recomputed in satang with the
 * platform's own `recomputeEndOfDay`.
 *
 * S2-15a round 2 — the same additions as the iPad tab, stacked for one hand:
 * the provisional banner, who is still counted inside with a resolve per row
 * and the manager's override, and a closed day's receipt with Reprint.
 */
export function MobileEndOfDayTab({ date, branch }: { date: string; branch: string }) {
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
      <Card className="p-4 bg-card/50">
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
  const closeBlocked =
    clockNeedsReview || partPaidRefusal !== null || (stranded.length > 0 && !(canOverride && overrideReason.trim()));
  /** Why Close Day is shut, in words beside it (the owner's rule: never a dead button). */
  const closeBlockedReason = clockNeedsReview
    ? 'Check the clock warning above before closing the day.'
    : partPaidRefusal
      ? partPaidRefusal
      : stranded.length > 0 && !(canOverride && overrideReason.trim())
        ? canOverride
          ? 'Resolve everyone still counted inside, or give a reason to close over them.'
          : 'Resolve everyone still counted inside, or ask a manager to close the day.'
        : null;

  return (
    <div className="space-y-3 pb-4">
      {/* Locked banner */}
      {readOnly && (
        <Card className="p-4 border border-border bg-muted/30 flex items-center gap-3">
          <Lock className="w-5 h-5 text-primary shrink-0" />
          <div className="text-sm">
            <span className="font-semibold">Day closed.</span>{' '}
            <span className="text-muted-foreground">
              Locked by {record.closedBy}
              {closedAt && ` · ${closedAt.toLocaleString('en-US')}`}. Read-only.
            </span>
          </div>
        </Card>
      )}

      {/* S2-15a round 2 — the receipt of a closed day; the provisional banner of an open one */}
      {readOnly && (
        <EodReceiptCard
          compact
          receipt={apiRecord.receipt ?? null}
          reprinting={reprinting}
          error={reprintError}
          onReprint={() => void reprint()}
        />
      )}
      <ProvisionalBanner compact boxes={provisional} canRequestStop={!closeBlocked} onRecheck={() => void recheck()} />
      {/* SCRUM-774 — the day's held and part-paid sales */}
      {!readOnly && <OpenSalesCard openSales={apiRecord.openSales} />}

      {/* Summary verdict */}
      <ReconSummary record={record} />
      {readOnly ? <FnbTabsAtClose tabs={apiRecord.fnbTabsAtClose} /> : <GuestTabs park={apiRecord.branchId} dayClose />}

      <SettlementPanel key={`${apiRecord.branchId}:${date}`} branchId={apiRecord.branchId} date={date} canSettle={can('pos:payment:settle')} />

      {/* Per-channel reconciliation — mobile card stack instead of table */}
      <Card className="p-4 bg-card/50">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground mb-3">
          <Vault className="w-4 h-4 text-primary" />
          Reconciliation by channel
        </div>
        <div className="space-y-3">
          {record.lines.map((line) => {
            const flag = lineFlag(line);
            const label = channelLabel(line.channel, terminals);
            const diffClass =
              flag === 'ok'
                ? 'text-emerald-400'
                : flag === 'off'
                  ? 'text-rose-400'
                  : 'text-muted-foreground';
            const diffText =
              line.actualTHB === null
                ? '—'
                : `${line.differenceTHB > 0 ? '+' : line.differenceTHB < 0 ? '-' : ''}฿${groupedBahtText(Math.abs(line.differenceTHB))}`;

            return (
              <div key={line.channel} className="rounded-xl bg-muted/40 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{label}</span>
                  <span className={cn('text-sm font-semibold tabular-nums', diffClass)}>
                    {diffText}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                  <div>
                    <div>Expected</div>
                    <div className="text-base font-bold tabular-nums text-foreground">
                      ฿{groupedBahtText(line.expectedTHB)}
                    </div>
                  </div>
                  <div>
                    <div>Actual</div>
                    {line.channel === 'cash' ? (
                      <div className="text-base font-bold tabular-nums text-foreground">
                        {line.actualTHB === null
                          ? 'from count'
                          : `฿${groupedBahtText(line.actualTHB)}`}
                      </div>
                    ) : (
                      <AmountInput
                        ariaLabel={`Actual for ${label}`}
                        value={line.actualTHB}
                        disabled={readOnly}
                        onChange={(v) => setActual(line.channel, v)}
                        className="mt-0.5"
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Cash count */}
      <Card className="p-4 bg-card/50">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground mb-3">
          <Banknote className="w-4 h-4 text-primary" />
          Cash count
          <span className="font-normal">· whole branch drawer</span>
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-sm text-muted-foreground">
              Counted cash
              <AmountInput
                ariaLabel="Counted cash"
                value={record.cashCount.countedTHB}
                disabled={readOnly}
                onChange={setCounted}
              />
            </label>
            <div className="flex flex-col gap-1.5 text-sm text-muted-foreground">
              Float (start)
              <div
                className="h-11 rounded-xl bg-muted/30 border border-border/60 px-4 flex items-center justify-end text-base text-foreground tabular-nums"
                aria-label="Start-of-day float"
              >
                ฿{groupedBahtText(record.cashCount.floatTHB ?? 0)}
              </div>
              <span className="text-xs">{floatSourceLabel}</span>
            </div>
          </div>
          {/* Cash income / expected / diff — 3-up row */}
          <div className="grid grid-cols-3 gap-2 text-xs">
            {(() => {
              const income = record.cashCount.cashIncomeTHB;
              const diff = drawerDifference(income, expectedCash);
              const cashFlag = differenceFlag(diff);
              return (
                <>
                  <div className="rounded-xl bg-muted/50 px-3 py-2">
                    <div className="text-muted-foreground">Income</div>
                    <div className="text-base font-bold tabular-nums">
                      {income === null ? '—' : `฿${groupedBahtText(income)}`}
                    </div>
                    <div className="text-[10px] text-muted-foreground">counted − float</div>
                  </div>
                  <div className="rounded-xl bg-muted/50 px-3 py-2">
                    <div className="text-muted-foreground">Expected</div>
                    <div className="text-base font-bold tabular-nums">
                      ฿{groupedBahtText(expectedCash)}
                    </div>
                    <div className="text-[10px] text-muted-foreground">from POS</div>
                  </div>
                  <div className="rounded-xl bg-muted/50 px-3 py-2">
                    <div className="text-muted-foreground">Diff</div>
                    <div
                      className={cn(
                        'text-base font-bold tabular-nums',
                        cashFlag === 'ok' && 'text-emerald-400',
                        cashFlag === 'off' && 'text-rose-400',
                        cashFlag === 'pending' && 'text-muted-foreground',
                      )}
                    >
                      {diff === null
                        ? '—'
                        : `${diff > 0 ? '+' : diff < 0 ? '-' : ''}฿${groupedBahtText(Math.abs(diff))}`}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {drawerDifferenceLabel(diff)}
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
          <PartyTenderBreakdown lines={apiRecord.lines} terminals={terminals} />
          <ConfirmedCardList lines={apiRecord.lines} />
          <CashMovementList movements={apiRecord.cashMovements} />
        </div>
      </Card>

      {/* Voucher counts */}
      <Card className="p-4 bg-card/50">
        <div className="text-sm font-medium text-muted-foreground mb-3">Voucher counts</div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-sm text-muted-foreground">
            Handed out
            <AmountInput
              unit="count"
              ariaLabel="Vouchers handed out"
              value={record.vouchers.handedOut}
              disabled={readOnly}
              onChange={(v) => setVouchers({ handedOut: v })}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm text-muted-foreground">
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

      {/* Notes */}
      <Card className="p-4 bg-card/50">
        <label className="block text-sm font-medium text-muted-foreground mb-2">Notes</label>
        <Textarea
          value={record.notes ?? ''}
          disabled={readOnly}
          placeholder="Explain any discrepancy…"
          onChange={(e) => {
            const notes = e.target.value;
            setRecord((prev) => withNotes(prev, notes));
          }}
          className="min-h-[72px] bg-muted/50 [color-scheme:dark]"
        />
      </Card>

      {/* Close out the drawer */}
      <Card className="p-4 bg-card/50">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground mb-3">
          <Vault className="w-4 h-4 text-primary" />
          Close out the drawer
          <span className="font-normal">· seeds tomorrow's float</span>
        </div>
        <div className="space-y-3">
          <label className="flex flex-col gap-1.5 text-sm text-muted-foreground">
            Float left in drawer (for tomorrow)
            <AmountInput
              ariaLabel="Float left in drawer for tomorrow"
              value={record.floatLeftTHB}
              disabled={readOnly}
              onChange={(v) => setRecord((prev) => withFloatLeft(prev, v))}
            />
          </label>
          <div className="rounded-xl bg-muted/50 px-4 py-3">
            <div className="text-sm text-muted-foreground">Cash to bank tonight</div>
            <div className="text-xl font-bold tabular-nums">
              {banked === null ? '—' : `฿${groupedBahtText(banked)}`}
            </div>
            <div className="text-xs text-muted-foreground">counted − float left</div>
          </div>
        </div>
      </Card>

      {/* S2-15a round 2 — who is still counted inside, resolved here; the override on a closed day */}
      <StrandedList
        compact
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

      {/* Close Day button */}
      {!readOnly && closeError && (
        <p role="alert" className="text-xs text-amber-600">
          {closeError}
        </p>
      )}
      {!readOnly && closeBlockedReason && !closeError && (
        <p role="status" className="text-xs text-amber-600" data-testid="close-day-blocked-reason">
          {closeBlockedReason}
        </p>
      )}
      {!readOnly && (
        <ConfirmCloseDay key={`${branch}:${date}:${operator?.id}`} branch={branch} date={date} expected={record.totalExpectedTHB}
          disabled={!operator || closing || closeBlocked} className="w-full h-14 gap-2 text-base" recheck={recheck} close={close} />
      )}
    </div>
  );
}
