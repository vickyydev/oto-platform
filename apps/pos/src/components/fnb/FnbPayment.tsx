import { useEffect, useRef, useState } from 'react';
import type { Wristband } from '@/types';
import { OrderCreditBands } from '@/components/OrderCreditBands';
import type { CreditBandList } from '@/lib/creditBands';
import { isCreditSettlement, type PaymentSettlement, type usePaymentStage } from '@/lib/usePaymentStage';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/hooks/use-toast';
import { formatTHB } from '@oto/shared';
import { itemPartPaidExit } from '@/lib/itemPartPaid';
import { PaymentTenderPanel } from '@/components/till/PaymentTenderPanel';
import { cn } from '@/lib/utils';
import { bahtText, groupedSatangText } from '@/lib/bahtText';
import { getEnabledPaymentMethods, paymentMethodIcon } from '@/lib/payments';
import { ArrowLeft, Check, CheckCircle2, Hash, Wallet } from 'lucide-react';

export interface FnbPaymentResult {
  creditUsed: number;
  cash: number;
  card: number;
  promptpay: number;
  /** The configured tokens and actual amounts remain on the local receipt record. */
  tenders: readonly PaymentSettlement[];
}

/**
 * Legacy receipt totals come only from settled, deduplicated platform tenders.
 * S2-14a round 2 — the credit the platform took is its own figure
 * (`creditUsed`), never cash, card or QR.
 */
export function fnbPaymentResult(settlements: readonly PaymentSettlement[]): FnbPaymentResult {
  const amount = (kind: string) => settlements
    .filter((part) => part.kind === kind && !isCreditSettlement(part))
    .reduce((sum, part) => sum + part.amountSatang, 0) / 100;
  const creditUsed = settlements.filter(isCreditSettlement).reduce((sum, part) => sum + part.amountSatang, 0) / 100;
  return { creditUsed, cash: amount('cash'), card: amount('card'), promptpay: amount('qr'), tenders: settlements };
}

/** S2-14a — what the wallet held after this order's credit, the platform's figure; null with no credit. */
export function walletBalanceAfter(settlements: readonly PaymentSettlement[]): number | null {
  const credit = [...settlements].reverse().find((part) => isCreditSettlement(part) && part.walletWasOrderGuest !== false && part.walletBalanceAfterSatang !== undefined);
  return credit?.walletBalanceAfterSatang !== undefined ? credit.walletBalanceAfterSatang / 100 : null;
}

interface FnbPaymentProps {
  payLaterAction?: React.ReactNode;
  total: number;
  wristband: Wristband | null;
  pickupCode: string;
  stage: ReturnType<typeof usePaymentStage>;
  onBack: () => void;
  creditLabel?: string;
  creditBalanceOverride?: number;
  creditBands?: CreditBandList;
  /**
   * S2-14a round 2 — whether this order spends the scanned wallet. Preselected
   * by the station when the balance is above zero (the prototype's tender
   * card); without a handler the station cannot take credit and says so.
   */
  useCredit?: boolean;
  onUseCreditChange?: (useCredit: boolean) => void;
  /**
   * SCRUM-960 — leave a part-paid order as it is and start afresh
   * (`itemPartPaidExit`): the station's own reset, nothing voided or written.
   * Without it the button is not offered.
   */
  onSavePartPaid?: () => void;
  /**
   * The station's sale writer is writing or finalising (`saleWriter.state.kind`):
   * Save as partly paid is shut then, as the ticket till's is.
   */
  saleWriting?: boolean;
  /**
   * SCRUM-963 — what this counter calls what it sells: F&B an order, the Shop
   * a sale ("Guest sale", "Your Sale"). The Save as partly paid dialog says it.
   */
  saleWord?: 'order' | 'sale';
}

/**
 * SCRUM-960 / SCRUM-963 — the Save as partly paid dialog's words, in the counter's own word for what it sells.
 * SCRUM-969 — and that End of Day's Close Day waits for that refund (`partPaidCloseRefusal`).
 */
export function partPaidDialogWords(paid: string, balance: string, saleWord: 'order' | 'sale' = 'order'): string {
  return `${paid} paid, balance ${balance}. The ${saleWord} is left as it is: History lists it as Partly paid with its balance, and a manager can refund what was paid from there. Close Day waits until a manager has refunded it from History. Nothing is printed for it, and this screen starts a new ${saleWord}.`;
}

/**
 * SCRUM-960 — "Save as partly paid" on the F&B and shop payment screen: the
 * ticket till's button and dialog (`HoldSaleButtons`, `HoldSaleDialog`), in
 * their words and style, for an order that has had a part paid. The dialog
 * says what becomes of the order, as the till's does.
 */
function SavePartPaid({ stage, saleWriting, onSave, saleWord }: {
  stage: FnbPaymentProps['stage']; saleWriting: boolean; onSave: () => void; saleWord: 'order' | 'sale';
}) {
  const [open, setOpen] = useState(false);
  const exit = itemPartPaidExit(stage, saleWriting);
  if (!exit.shown) return null;
  const paid = formatTHB(exit.paidSatang);
  const balance = formatTHB(exit.balanceSatang);
  const save = () => {
    setOpen(false);
    toast({ title: 'Saved as partly paid', description: `${paid} paid, balance ${balance}. In History as Partly paid.` });
    onSave();
  };
  return (
    <div className="mt-6 flex flex-col gap-1" data-testid="item-part-paid">
      <Button variant="outline" size="lg" className="h-14 gap-2" disabled={exit.reason !== null} onClick={() => setOpen(true)}>
        <Wallet className="h-5 w-5" />
        Save as partly paid
      </Button>
      {exit.reason && <p className="text-xs text-muted-foreground" data-testid="item-part-paid-reason">{exit.reason}</p>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md" data-testid="item-part-paid-dialog">
          <DialogHeader>
            <DialogTitle>Save as partly paid</DialogTitle>
            <DialogDescription>
              {partPaidDialogWords(paid, balance, saleWord)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Back</Button>
            <Button disabled={exit.reason !== null} onClick={save}>Save as partly paid</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function FnbPayment({ total, wristband, pickupCode, stage, onBack, creditLabel = 'Credit', creditBalanceOverride, creditBands, useCredit = false, onUseCreditChange, onSavePartPaid, saleWriting = false, saleWord = 'order', payLaterAction }: FnbPaymentProps) {
  const methods = getEnabledPaymentMethods().filter((method) => ['cash', 'card', 'qr'].includes(method.kind));
  const balance = creditBands?.balance ?? creditBalanceOverride ?? wristband?.creditBalanceTHB ?? 0;
  const outstandingSatang = stage.state.outstandingSatang;
  const free = total === 0 && outstandingSatang === 0;

  // The prototype's credit card (`FnbPayment.tsx`, credit first), on the platform's figures.
  const canTakeCredit = Boolean(onUseCreditChange) && balance > 0;
  const creditApplied = stage.state.creditSatang > 0;
  const creditPending = stage.creditPendingSatang;
  const creditSelected = canTakeCredit && useCredit && !creditApplied;
  const creditUsedSatang = creditApplied ? stage.state.creditSatang : creditPending;
  const remainderSatang = creditSelected ? Math.max(0, outstandingSatang - creditPending) : outstandingSatang;
  const creditCoversAll = creditSelected && stage.creditCoversAll;
  const defaultRemainder = methods.find((method) => method.kind === 'card');
  const wasCreditSelected = useRef(false);
  /**
   * The method staff chose for the rest while credit was selected: the
   * approved design's `payRemainder`, card until staff choose, kept across the
   * credit toggle and started afresh with each payment screen.
   */
  const remainderChoice = useRef<string | null>(null);
  const chooseMethod = (id: string) => {
    if (creditSelected) remainderChoice.current = id;
    stage.selectMethod(id);
  };

  /**
   * The approved design preselects card for the part credit did not cover
   * (`useState<FnbRemainder>('card')`, register entry 17, OD-W3); with no card
   * tender configured nothing is preselected and staff choose. Selecting
   * credit puts the rest back on that choice. Otherwise the default fills only
   * an empty method — which is what the screen first meets: the station's
   * stage starts afresh in its own effect after this one has run (React runs
   * the screen's effects before the station's), and its first figures are
   * the ones from before the payment screen opened. A method staff chose is
   * never replaced, and nothing is picked over a payment error.
   *
   * SCRUM-796 — the payment is the rest after credit unless staff chose
   * Partial payment: then the part they type is the payment and is left as
   * typed (the press takes the credit first, then that part, up to the rest).
   * Full amount turns the choice off and the payment is the rest again.
   */
  useEffect(() => {
    if (!creditSelected) { wasCreditSelected.current = false; return; }
    if (stage.locked) return;
    if (remainderSatang > 0) {
      const entering = !wasCreditSelected.current;
      wasCreditSelected.current = true;
      const preferred = remainderChoice.current ?? defaultRemainder?.id ?? null;
      const unchosen = stage.state.method === null && stage.state.error === null;
      if (preferred && (entering || unchosen)) stage.selectMethod(preferred);
    }
    if (!stage.state.partial && stage.state.amountSatang !== remainderSatang) stage.setAmountSatang(remainderSatang);
    // The stage's own setters read current refs; every new stage state is a
    // trigger, so a stage that starts afresh is filled again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.state, creditSelected, remainderSatang, stage.locked, defaultRemainder?.id]);

  /**
   * S2-14a round 2 — CREDIT REFUSED ON THE BOX LANE: the stage said so before
   * any call (`creditRefusal`, in the lane's own words). The toggle comes off
   * so the next press takes the money, the whole amount is owed, and the words
   * stay on the card; staff may put the toggle back, and the press refuses
   * again rather than calling anything.
   *
   * S2-14a round 3 — THE PLATFORM'S REFUSALS TOO (`WALLET_EMPTY`,
   * `WALLET_INSUFFICIENT`, `WALLET_EXPIRED`): nothing was taken, so the toggle
   * comes off exactly as it does for the lane, with the platform's words on
   * the card. Every refusal counts (`creditRefusalSeq`), so staff who put the
   * toggle back and are refused again in the same words see it come off again.
   */
  const creditRefusal = stage.creditRefusal;
  const refusalSeq = stage.state.creditRefusalSeq ?? 0;
  useEffect(() => {
    if (!creditRefusal || !useCredit || !onUseCreditChange) return;
    onUseCreditChange(false);
    stage.setAmountSatang(outstandingSatang);
    // The refusal is the trigger; the setters read current refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creditRefusal, refusalSeq]);

  const toggleCredit = () => {
    if (!onUseCreditChange || stage.locked || creditApplied) return;
    const next = !useCredit;
    onUseCreditChange(next);
    if (!next) stage.setAmountSatang(outstandingSatang);
  };

  const chosenLabel = !free && !creditCoversAll && stage.state.method
    ? methods.find((method) => method.id === stage.state.method)?.label ?? null : null;
  return (
    /* SCRUM-1236 — the F&B and Shop payment as the owner's design draws it, the
       ticket payment's look so staff learn one screen: a title row, Amount due
       in a card, the method tiles three to a row with their sub-lines, the
       till's tender workspace (`look="till"`). From the panel's @xl; narrower
       (the phone) the tiles stand one under another as before. */
    <div className="@container min-h-full flex flex-col p-5 animate-in fade-in duration-300">
      <div className="mx-auto w-full max-w-xl @3xl:max-w-none">
        <div className="mb-3 flex min-h-9 items-baseline gap-2.5">
          <span className="text-[22px] font-bold leading-tight">Payment</span>
          {chosenLabel && <span className="ml-1.5 text-sm text-muted-foreground">{chosenLabel}</span>}
        </div>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 rounded-2xl border bg-card px-[18px] py-3.5">
          <div className="min-w-0">
            <div className="text-xs font-bold uppercase tracking-[0.5px] text-muted-foreground">Amount due</div>
            {/* SCRUM-948 — grouped as it always was ("1,605"), an amount with satang to two places. */}
            <div className="text-[40px] font-extrabold leading-none text-primary tabular-nums">฿{groupedSatangText(outstandingSatang)}</div>
            {outstandingSatang !== Math.round(total * 100) && outstandingSatang > 0 && (
              <div className="mt-1.5 text-sm text-muted-foreground">Order total ฿{bahtText(total)}; the amount above is still unpaid.</div>
            )}
          </div>
          {pickupCode && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border bg-background text-sm text-muted-foreground">
              <Hash className="w-3.5 h-3.5" />Pick-up code
              <span className="font-bold text-foreground tabular-nums tracking-widest">{pickupCode}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 @xl:gap-2.5">
          {canTakeCredit && !free && (
            <Card
              role="button"
              tabIndex={stage.locked || creditApplied ? -1 : 0}
              aria-disabled={stage.locked || creditApplied}
              aria-pressed={creditSelected || creditApplied}
              onClick={toggleCredit}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  toggleCredit();
                }
              }}
              className={cn(
                'p-5 select-none transition-all rounded-[14px] shadow-none col-span-full',
                stage.locked || creditApplied ? 'cursor-default' : 'cursor-pointer active:scale-[0.99]',
                creditSelected || creditApplied ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'hover:border-primary/50',
              )}
            >
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-primary/20 text-primary flex items-center justify-center shrink-0">
                  <Wallet className="w-6 h-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-lg">{creditBands && creditBands.rows.length > 1 ? `Credit from ${creditBands.rows.length} wristbands` : creditLabel}</div>
                  <div className="text-sm text-muted-foreground tabular-nums">
                    {creditApplied
                      ? `฿${groupedSatangText(stage.state.creditSatang)} taken from credit`
                      : creditRefusal
                        ? `Balance ฿${bahtText(balance)} — ${creditRefusal}`
                        : `Balance ฿${bahtText(balance)}${creditCoversAll ? ' — covers full order' : ` — applies ฿${groupedSatangText(creditPending || Math.min(balance * 100, outstandingSatang))}`}`}
                  </div>
                </div>
                {(creditSelected || creditApplied) && (
                  <div className="w-7 h-7 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                    <Check className="w-5 h-5" />
                  </div>
                )}
              </div>
              {creditSelected && remainderSatang > 0 && (
                <div className="mt-4 border-t pt-4">
                  <div className="mb-3 text-sm text-muted-foreground">Credit covers ฿{groupedSatangText(creditUsedSatang)}. Collect remaining{' '}
                    <span className="font-bold text-foreground tabular-nums">฿{groupedSatangText(remainderSatang)}</span> by:</div>
                  <div className="grid grid-cols-3 gap-3">
                    {methods.map((method) => {
                      const Icon = paymentMethodIcon(method.kind);
                      return <button key={method.id} type="button" disabled={stage.locked}
                        onClick={(event) => { event.stopPropagation(); chooseMethod(method.id); }}
                        className={cn('flex h-12 items-center justify-center gap-2 rounded-xl border font-bold transition-all active:scale-95',
                          stage.state.method === method.id ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:border-primary/50')}
                      ><Icon className="h-5 w-5" />{method.label}</button>;
                    })}
                  </div>
                </div>
              )}
            </Card>
          )}
          {/*
            Staging F3 — a tab the counter's box answered with no credit it can
            take here (the day's offline cap reached, the credit expired, no copy
            of the wallet): the box's words on the credit card, nothing to press.
          */}
          {creditBands && !free && <div className="col-span-full"><OrderCreditBands bands={creditBands} onAdded={() => onUseCreditChange?.(true)}
            disabled={stage.busy || stage.locked || Boolean(stage.state.creditSaleId) || Boolean(stage.state.attempt && !stage.canBack)} /></div>}
          {!canTakeCredit && !free && balance === 0 && wristband?.creditNote && (
            <Card className="p-5 bg-muted/30 rounded-[14px] shadow-none col-span-full" data-testid="credit-note">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-muted text-muted-foreground flex items-center justify-center shrink-0">
                  <Wallet className="w-6 h-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-lg">{creditLabel}</div>
                  <div className="text-sm text-muted-foreground">{wristband.creditNote}</div>
                </div>
              </div>
            </Card>
          )}
          {free || creditCoversAll ? (
            <Card className="p-5 border-primary/40 bg-primary/5 rounded-2xl shadow-none col-span-full">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-primary/20 text-primary flex items-center justify-center shrink-0"><CheckCircle2 className="w-6 h-6" /></div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-lg">{creditCoversAll ? 'Pay with wristband credit' : 'No payment needed'}</div>
                  {creditCoversAll && <div className="text-sm text-muted-foreground">
                    Confirm to use ฿{groupedSatangText(creditPending)} in wristband credit.
                  </div>}
                </div>
              </div>
              <Button className="mt-4 w-full" size="lg" disabled={!stage.canSubmit} onClick={() => void stage.submit()}>Complete Order</Button>
            </Card>
          ) : methods.map((method) => {
            const Icon = paymentMethodIcon(method.kind);
            const selected = stage.state.method === method.id;
            return (
              <Card
                key={method.id}
                role="button"
                tabIndex={stage.locked ? -1 : 0}
                aria-disabled={stage.locked}
                onClick={() => { if (!stage.locked) chooseMethod(method.id); }}
                onKeyDown={(event) => {
                  if (!stage.locked && (event.key === 'Enter' || event.key === ' ')) {
                    event.preventDefault();
                    chooseMethod(method.id);
                  }
                }}
                className={cn('relative min-w-0 p-2 select-none transition-all rounded-[14px] shadow-none @xl:flex @xl:min-h-16 @xl:items-center @xl:px-3.5 @xl:py-2', stage.locked ? 'cursor-default' : 'cursor-pointer active:scale-[0.99]', selected ? 'border-[1.5px] border-primary bg-primary/10' : 'hover:border-primary/50')}
              >
                <div className="flex w-full flex-col items-center gap-1 text-center @xl:flex-row @xl:gap-2.5 @xl:text-left">
                  <div className={cn('w-12 h-12 rounded-[12px] bg-muted flex items-center justify-center shrink-0 @xl:h-auto @xl:w-auto @xl:bg-transparent', selected ? 'text-primary' : 'text-muted-foreground')}><Icon className="w-6 h-6 @xl:h-[22px] @xl:w-[22px]" /></div>
                  <div className="min-w-0 flex-1">
                    <div className="break-words font-bold text-sm @xl:text-[15px] @xl:leading-tight">{method.label}</div>
                    <div className="break-words text-xs text-muted-foreground @xl:text-xs @xl:leading-snug">
                      {method.kind === 'cash' ? `Collect ฿${groupedSatangText(remainderSatang)} in cash` : method.kind === 'card' ? `Charge ฿${groupedSatangText(remainderSatang)} to card` : `Customer scans to pay ฿${groupedSatangText(remainderSatang)}`}
                    </div>
                  </div>
                  {selected && <div className="absolute right-1 top-1 h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center @xl:right-2 @xl:top-2"><Check className="w-5 h-5 @xl:h-3 @xl:w-3" /></div>}
                </div>
              </Card>
            );
          })}
          {!free && !creditCoversAll && methods.length === 0 && <p role="alert" className="text-sm text-destructive col-span-full">No enabled payment method is available.</p>}
          {balance > 0 && !canTakeCredit && (
            <Card className="p-4 bg-muted/30 rounded-[14px] shadow-none col-span-full">
              <div className="flex items-center gap-3 text-muted-foreground"><Wallet className="w-5 h-5" /><span>{creditLabel} balance ฿{bahtText(balance)}</span></div>
              <p className="mt-1 text-sm text-muted-foreground">Credit payments are not available at this station.</p>
            </Card>
          )}
        </div>

        <div className="mt-1"><PaymentTenderPanel stage={stage} showSubmit={!free && !creditCoversAll} look="till" /></div>
        {payLaterAction}
        {onSavePartPaid && <SavePartPaid stage={stage} saleWriting={saleWriting} onSave={onSavePartPaid} saleWord={saleWord} />}
        <div className="mt-4">
          <Button variant="outline" size="lg" className="h-14 px-6 gap-2 rounded-[14px] font-semibold" disabled={!stage.canBack && !stage.canCancel}
            onClick={stage.canCancel ? () => { void stage.cancel(); } : onBack}><ArrowLeft className="w-5 h-5" />Back</Button>
        </div>
      </div>
    </div>
  );
}
