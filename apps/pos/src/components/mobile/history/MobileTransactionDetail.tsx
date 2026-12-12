import { FoodPickupHandoff } from '@/components/fnb/FoodPickupHandoff';
import { SaleBandDiscards } from '@/components/history/SaleBandDiscards';
import { MissedPrepNotice } from '@/components/fnb/MissedPrepNotice';
import { useSaleExtensions } from '@/components/history/SaleExtensions';
import { useOrderEdit } from '@/components/history/OrderEdit';
import { useSupervisionAdditions } from '@/components/history/SupervisionAdditions';
import { useState } from 'react';
import {
  ArrowLeft,
  Baby,
  ChevronDown,
  ChevronUp,
  Clock,
  Printer,
  Undo2,
  User as UserIcon,
  Ban,
  Plus,
  Check,
} from 'lucide-react';
import { isPartySettlementSale, amountLabelOf, baht, lineShownSatang, linesShownSatang, withChildName } from '@/api/history';
import { PARTY_GUESTS_ARRIVED_REFUSAL, partyGuestsArrived } from '@oto/shared';
import { getDiscountReasons } from '@/store/catalogStore';
import { tierLabel } from '@/lib/membership';
import { pricedOnDocument } from '@/lib/tierProof';
import { approvedByHandLine } from '@/lib/tierApproval';
import { clearRefundRequests } from '@/lib/refundRequests';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/history/StatusBadge';
import {
  DiscountLabel,
  PaymentRow,
  RefundHistory,
  RefundRequests,
  ReprintHistory,
  VoidSaleDialog,
  restorableCreditSatang,
  refundSliceWords,
  voidSentence,
  jobStateTone,
  useSaleDetail,
  type SaleDetailProps,
} from '@/components/history/SaleDetail';
import { MobileRefundFlow } from './MobileRefundFlow';
import { MobileReprintFlow } from './MobileReprintFlow';
import { satangText } from '@/lib/bahtText';

/** Phone presentation; all amounts and mutations come from the shared ledger controller. */
export function MobileTransactionDetail(props: SaleDetailProps) {
  const { txn, onBack, onVoided } = props;
  const state = useSaleDetail(props);
  const [linesExpanded, setLinesExpanded] = useState(true);
  const {
    detail,
    sale,
    totals,
    badge,
    fmt,
    operator,
    groups,
    attempts,
    closed,
    refundable,
    remainingSatang,
    offline,
  } = state;
  const extensions = useSaleExtensions({
    saleId: sale.id,
    enabled: txn.kind === 'ticket' && Boolean(detail) && !detail?.timeExtension && state.bands.length > 0,
    eligible: sale.status === 'finalised',
    offline,
    fmt,
    compact: true,
    onPaid: props.onExtensionPaid,
  });
  const care = useSupervisionAdditions({
    saleId: sale.id, enabled: txn.kind === 'ticket' && Boolean(detail) && !detail?.timeExtension && !isPartySettlementSale(txn.ledger) && !detail?.additionalBillReceipt,
    hasChildTicket: detail?.lines.some(line => line.kind === 'kids' && line.quantity > 0) ?? false,
    offline, fmt, compact: true,
  });
  const orderEdit = useOrderEdit({
    saleId: sale.id, detail, enabled: Boolean(care.editNanny?.needsChild), closed, offline, refundable,
    mayRefund: state.mayRefund, items: state.refundOptions, openRefund: state.openRefund,
    refundOpen: state.refundOpen, justRefundedId: state.justRefunded?.id ?? null,
    onCorrected: state.refresh, fmt, editNanny: care.editNanny, compact: true,
  });
  const nannyBlocked = care.editNanny?.needsChild ? orderEdit.addItems?.blocked : care.editNanny?.blocked;
  if (state.refundOpen)
    return (
      <MobileRefundFlow
        maxRefund={baht(remainingSatang)}
        retainedPartyDeposit={baht(detail?.partyDepositRetainableSatang ?? 0)}
        allowRetainedClosure={detail?.canCloseWithRetainedDeposit ?? false}
        restorableCredit={baht(restorableCreditSatang(attempts, detail?.refunds ?? []))}
        lines={state.refundOptions.map((option) => ({
          id: option.id,
          ...(option.parentId ? { parentId: option.parentId } : {}),
          label: option.label,
          amount: baht(option.amountSatang),
          units: option.units,
        }))}
        reasons={getDiscountReasons()}
        operatorName={operator?.name ?? 'this account'}
        refundMode={state.refundHint}
        onConfirm={(result) => void state.confirmRefund(result)}
        onCancel={() => state.setRefundOpen(false)}
        busy={state.refundBusy}
        error={state.refundError}
        offline={offline}
      />
    );
  if (state.reprintOpen)
    return (
      <MobileReprintFlow
        items={state.reprintItems.map((option) => ({
          id: option.kind,
          label: option.label,
          sublabel: option.sublabel,
        }))}
        operatorName={operator?.name ?? 'this account'}
        onConfirm={(labels, ids) => void state.confirmReprint(labels, ids)}
        onCancel={() => state.setReprintOpen(false)}
        busy={state.reprintBusy}
        error={state.flash?.tone === 'bad' ? state.flash.text : null}
      />
    );
  return (
    <div className="flex flex-col h-full bg-background text-foreground">
      <div className="shrink-0 flex items-center gap-3 px-4 h-14 border-b bg-card/30">
        <button
          type="button"
          aria-label="Back to history"
          onClick={onBack}
          className="w-9 h-9 flex items-center justify-center rounded-md text-muted-foreground"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="font-bold truncate">{state.heading}</div>
          {/* SCRUM-953 — not the heading's words a second time (a settlement with no receipt number yet). */}
          {txn.reference !== state.heading && <div className="text-xs text-primary font-mono">{txn.reference}</div>}
        </div>
        <StatusBadge status={badge} />
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="p-4 space-y-4 pb-6">
          <div className="space-y-1 text-sm">
            <div className="flex items-center gap-1.5 flex-wrap">
              <UserIcon className="w-4 h-4 text-muted-foreground" />
              <span className="font-medium">{txn.customerLabel ?? 'Walk-in'}</span>
              {sale.member?.phone && (
                <span className="text-muted-foreground">· {sale.member.phone}</span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="w-3.5 h-3.5" />
              {fmt(sale.occurredAt)} · by {txn.operatorName}
            </div>
            <div className="text-xs text-muted-foreground">
              {sale.stationName ?? 'Unknown station'} · {sale.businessDate} ·{' '}
              {tierLabel(sale.customerTier)}
            </div>
            {state.tierClaim && (
              <div className="text-xs text-muted-foreground">
                {/* SCRUM-772 — approved by hand: who and why, not a document. */}
                {state.tierClaim.approval ? (
                  <>
                    {approvedByHandLine(state.tierClaim)}, {fmt(state.tierClaim.verifiedAt)}
                  </>
                ) : (
                  <>
                    Priced on {pricedOnDocument(state.tierClaim.documentKind, state.tierClaim.documentNote)}, checked{' '}
                    {fmt(state.tierClaim.verifiedAt)}
                  </>
                )}
              </div>
            )}
          </div>
          {state.error ? (
            <p role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          ) : !detail ? (
            <p className="text-sm text-muted-foreground">Reading this sale…</p>
          ) : (
            <Card className="bg-card/50 overflow-hidden">
              <button
                type="button"
                aria-expanded={linesExpanded}
                onClick={() => setLinesExpanded((value) => !value)}
                className="w-full flex items-center justify-between p-4 text-left"
              >
                <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  {txn.kind === 'ticket'
                    ? 'Ticket lines'
                    : txn.kind === 'merch'
                      ? 'Retail items'
                      : 'Order lines'}
                </span>
                {linesExpanded ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
              {linesExpanded && (
                <div className="px-4 pb-4 space-y-3">
                  {[...groups.entries()].map(([id, lines]) => (
                    <div key={id} className="rounded-xl border bg-background/40 p-3">
                      <div className="flex items-center justify-between gap-2 font-bold">
                        <span>
                          {withChildName(state.packageName(lines[0]?.ticketPackageId ?? null) ?? lines[0]?.label ?? '', lines)}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {/* SCRUM-953 — as the order panel showed it: the cards add up to the Subtotal. */}
                          ฿{satangText(linesShownSatang(lines))}
                        </span>
                      </div>
                      {lines.map((line) => (
                        <div
                          key={line.id}
                          className="flex justify-between text-xs text-muted-foreground mt-1"
                        >
                          <span>
                            {line.label} · {line.quantity}× ฿{satangText(line.unitSatang)}
                            {!!line.modifiers?.length && <span className="block">{line.modifiers.map((choice) => `${choice.groupName}: ${choice.optionName}`).join(', ')}</span>}
                            {line.note && <span className="block italic">{line.note}</span>}
                          </span>
                          <span className="tabular-nums">฿{satangText(lineShownSatang(line))}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
          {state.bands.length > 0 && (
            <Card className="p-4 bg-card/50">
              <div className="text-xs uppercase font-bold text-muted-foreground">
                {/* SCRUM-1210 — the sale's bracelets; whether each printed is on its own line. */}
                Bracelets on this sale
              </div>
              <div className="text-3xl font-black">{state.bands.length}</div>
              <div className="text-sm text-muted-foreground">
                {state.kidBands.length} child · {state.adultBands.length} adult
              </div>
              <div className="flex gap-x-3 flex-wrap text-xs font-mono mt-2">
                {state.bands.map((band) => {
                  const printed = state.bandPrint.get(band.id);
                  return (
                    <span key={band.id}>
                      {band.shortCode ?? 'No code'}
                      {band.childName ? ` ${band.childName}` : ''}
                      {printed && <span className={`font-sans ${jobStateTone(printed.job, printed.view.state)}`}> · {printed.view.label}</span>}
                    </span>
                  );
                })}
              </div>
            </Card>
          )}
          {detail?.pickupCode && (
            <Card className="p-4 bg-card/50 flex flex-wrap items-center justify-between gap-2">
              <span>Pickup ticket</span>
              <strong>#{detail.pickupCode}</strong>
              {detail.takeaway && <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-bold">Takeaway</span>}
              {detail.noServe && <span className="rounded-full bg-muted px-2 py-1 text-xs font-bold">No Serve</span>}
              <FoodPickupHandoff key={txn.id} saleId={txn.id} />
            </Card>
          )}
          <Card className="p-4 bg-card/50 space-y-2 text-sm">
            <div className="flex justify-between text-muted-foreground">
              <span>Subtotal</span>
              <span>฿{satangText(totals.subtotalSatang)}</span>
            </div>
            {detail?.discounts.map((discount) => (
              <div key={discount.id} className="flex justify-between gap-2 text-emerald-400">
                <div className="min-w-0">
                  <DiscountLabel discount={discount} />
                  {(discount.reason || discount.appliedByName) && (
                    <div className="text-xs text-muted-foreground">
                      {discount.reason}
                      {discount.note ? ` — ${discount.note}` : ''}
                      {discount.appliedByName ? ` · by ${discount.appliedByName}` : ''}
                    </div>
                  )}
                </div>
                <span className="shrink-0">−฿{satangText(discount.amountSatang)}</span>
              </div>
            ))}
            {totals.serviceChargeSatang > 0 && (
              <div className="flex justify-between">
                <span>Service charge</span>
                <span>฿{satangText(totals.serviceChargeSatang)}</span>
              </div>
            )}
            {state.taxTotal > 0 && (
              <div className="flex justify-between text-muted-foreground">
                <span>
                  {state.taxName}
                  {totals.taxInclusiveSatang > 0 ? ' (included)' : ''}
                </span>
                <span>฿{satangText(state.taxTotal)}</span>
              </div>
            )}
            <div className="border-t pt-3 flex items-end justify-between">
              <span className="font-semibold text-muted-foreground">
                {amountLabelOf(badge)}
              </span>
              <span className="text-3xl font-black">฿{satangText(state.amountShownSatang)}</span>
            </div>
            {totals.refundedSatang > 0 && (
              <div className="flex justify-between text-rose-400 font-semibold">
                <span>Refunded</span>
                <span>−฿{satangText(totals.refundedSatang)}</span>
              </div>
            )}
            {detail?.timeExtension && <p className="border-t pt-2 text-muted-foreground">
              Separate charge for {detail.timeExtension.minutesAdded} minutes × {detail.timeExtension.braceletCount} bracelets. The original admission receipt stays unchanged.
            </p>}
            {sale.note && <p className="border-t pt-2 text-muted-foreground">{sale.note}</p>}
          </Card>
          {attempts.length > 0 && (
            <Card className="p-4 bg-card/50 space-y-3">
              <div className="text-xs uppercase font-bold text-muted-foreground">Payment</div>
              {attempts.map((attempt) => (
                <PaymentRow key={attempt.id} attempt={attempt} sale={sale} fmt={fmt} retainedPartyDepositSatang={detail?.refunds?.some((r) => (r.retainedPartyDepositSatang ?? 0) > 0) ? detail.refunds.reduce((n, r) => n + (r.retainedPartyDepositSatang ?? 0), 0) : undefined} />
              ))}
            </Card>
          )}
          <RefundRequests
            requests={state.requests}
            fmt={fmt}
            onClear={() => {
              clearRefundRequests(sale.id);
              state.setRequests([]);
            }}
          />
          <RefundHistory refunds={detail?.refunds ?? []} fmt={fmt} jobs={detail?.printJobs ?? []} />
          <MissedPrepNotice key={sale.id} saleId={sale.id} jobs={detail?.printJobs ?? []} mayReprint={state.mayReprint} onChange={state.refresh} />
          <ReprintHistory
            jobs={detail?.printJobs ?? []}
            bands={detail?.bands ?? []}
            madeBy={state.madeBy}
            fmt={fmt}
            onRefresh={state.refresh}
          />
          <SaleBandDiscards bands={detail?.bands ?? []} fmt={fmt} onChange={state.refresh} />
          {extensions.card}
          {care.card}
          {care.dialogs}
          {orderEdit.dialogs}
          {extensions.dialogs}

          {state.flash && (
            <p
              role="status"
              className={`rounded-xl border p-3 text-sm ${state.flash.tone === 'bad' ? 'text-destructive' : 'text-emerald-400'}`}
            >
              {state.flash.text}
            </p>
          )}
          {state.voidRecord && (
            <p className="rounded-xl border p-3 text-sm text-muted-foreground">
              {voidSentence(state.voidRecord, state.voucherHeld, fmt)}
            </p>
          )}
          {detail?.partyDepositReviewRequired && <p role="alert" className="text-sm text-destructive">This party has an unresolved deposit refund. Review its payment records before refunding it.</p>}
          {state.justRefunded ? (
            <Card className="p-4 space-y-3" data-testid="refund-recorded">
              <div className="text-sm text-emerald-400 font-semibold flex gap-2">
                <Check className="w-4 h-4" />
                Refund recorded · {state.justRefunded.number} · −฿
                {satangText(state.justRefunded.amountSatang)}
              </div>
              {(state.justRefunded.retainedPartyDepositSatang ?? 0) > 0 && <p>Deposit stays with the party: THB {satangText(state.justRefunded.retainedPartyDepositSatang!)}</p>}
              {state.justRefunded.tenderAllocation.map((slice, index) => (
                <div
                  key={index}
                  className={`text-sm flex justify-between ${refundSliceWords(slice).tone}`}
                >
                  <span>{refundSliceWords(slice).text}</span>
                  <span>฿{satangText(slice.amountSatang)}</span>
                </div>
              ))}
              {txn.kind !== 'merch' && !detail?.timeExtension && (
                <Button
                  className="w-full h-12"
                  disabled={state.correcting}
                  onClick={() => void state.startCorrectedOrder()}
                >
                  {state.correcting ? 'Opening…' : 'Start corrected order'}
                </Button>
              )}
              <Button variant="outline" className="w-full h-12 gap-2" onClick={state.newSale}>
                <Plus className="w-4 h-4" />
                New sale
              </Button>
              <Button variant="ghost" className="w-full h-12" onClick={onBack}>
                Done
              </Button>
            </Card>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  className="h-12 gap-2"
                  disabled={
                    !closed ||
                    !state.mayReprint ||
                    state.reprintBusy ||
                    state.reprintItems.length === 0
                  }
                  onClick={state.openReprint}
                >
                  <Printer className="w-4 h-4" />
                  Reprint
                </Button>
                {extensions.button}
                {care.editNanny && <Button variant="outline" className="h-12 gap-2" disabled={Boolean(nannyBlocked)}
                  onClick={care.editNanny.needsChild ? orderEdit.addItems?.open : care.editNanny.open} data-testid="edit-order-nanny">
                  <Baby className="w-4 h-4" /><span>Add nanny
                    {(nannyBlocked || care.editNanny.needsChild) && <small className="block whitespace-normal">{nannyBlocked ?? 'Add a child ticket first'}</small>}
                  </span>
                </Button>}
              </div>
              {state.paidWithoutReceipt && (
                <Button className="w-full" disabled={offline || state.issuingReceipt || !state.mayIssueReceipt} onClick={state.issuePaidReceipt}>
                  {state.issuingReceipt ? 'Issuing receipt…' : 'Issue receipt for approved payment'}
                </Button>
              )}
              {state.tookNoMoney ? (
                <Button
                  className="w-full h-14 gap-2 bg-rose-500"
                  disabled={!state.mayVoid}
                  onClick={() => state.setShowVoid(true)}
                >
                  <Ban className="w-4 h-4" />
                  Void unpaid sale
                </Button>
              ) : state.status === 'voided' ? null : closed && remainingSatang <= 0 && !detail?.canCloseWithRetainedDeposit && !detail?.partyDepositReviewRequired ? (
                <p className="text-sm text-muted-foreground text-center py-3">
                  {detail?.additionalBillReceipt && detail.sale.status !== 'refunded'
                    ? 'Additional party bill receipts cannot be refunded.'
                    : 'Fully refunded — nothing left to refund.'}
                </p>
              ) : (
                <Button
                  className={`w-full h-14 gap-2 ${offline ? 'bg-amber-600' : 'bg-rose-500'}`}
                  disabled={!refundable || !state.mayRefund || partyGuestsArrived(state.partyArrivals)}
                  onClick={state.openRefund}
                >
                  <Undo2 className="w-4 h-4" />
                  {detail?.canCloseWithRetainedDeposit ? 'Close settlement; deposit stays with party' : <>{offline ? 'Refund — online only' : 'Refund'} (฿{satangText(remainingSatang)} left)</>}
                </Button>
              )}
              {state.partPaidOpen && !state.paidWithoutReceipt && (
                <p className="text-xs text-muted-foreground">
                  Partly paid — the refund gives back everything taken and closes the sale.
                </p>
              )}
              {refundable && !state.mayRefund && (
                <p className="text-xs text-muted-foreground">
                  Refunding a sale needs the till's refund permission.
                </p>
              )}
              {/* SCRUM-1200 — a settled party whose guests arrived is refunded at a counter till, where its window warns. */}
              {refundable && state.mayRefund && partyGuestsArrived(state.partyArrivals) && (
                <p className="text-xs text-amber-700 dark:text-amber-300" data-testid="mobile-refund-party-arrived">
                  {PARTY_GUESTS_ARRIVED_REFUSAL.message}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
      <VoidSaleDialog
        open={state.showVoid}
        onOpenChange={state.setShowVoid}
        txn={txn}
        stationName={sale.stationName}
        operatorName={operator?.name ?? 'this account'}
        fmt={fmt}
        onVoided={(answer) => {
          state.setVoided(answer);
          onVoided?.(sale.id);
        }}
      />
    </div>
  );
}
