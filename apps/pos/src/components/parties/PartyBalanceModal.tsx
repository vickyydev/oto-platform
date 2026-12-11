import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PartyBooking, PartyPaymentMethod } from '@/types';
import {
  computePartyTotal,
  computePartyOutstanding,
  partyExtraChargesTotal,
  partyExtraChargeGroups,
  partyPaymentsTotal,
} from '@/lib/party';
import { useCustomerDisplayPref } from '@/lib/customerDisplayPref';
import { useCustomerTheme } from '@/lib/themePref';
import {
  getEnabledPaymentMethods,
  paymentMethodLabel,
  paymentMethodIcon,
  paymentMethodKind,
} from '@/lib/payments';
import { PARTY_TENDER_HINT, type PartyPaymentConfirmation, type PartyTenderPress } from '@/api/parties';
import { partyTenderShown, usePartyTender } from '@/lib/usePartyTender';
import { useTenderPresentation } from '@/lib/tenderDisplay';
import type { StationDisplayHandoff } from '@/lib/displaySession';
import { PaymentTenderPanel, paymentSubmitLabel } from '@/components/till/PaymentTenderPanel';
import { PartySettlementCustomerScreen } from './PartySettlementCustomerScreen';
import {
  Wallet,
  ArrowLeft,
  Check,
  Monitor,
  PartyPopper,
} from 'lucide-react';
import { bahtText } from '@/lib/bahtText';
import { additionalBillChoices, additionalBillName, additionalBillParty, openAdditionalBillId } from '@/lib/partyAdditionalBills';
import { AdditionalBillSummary } from './AdditionalBillSummary';
import { AdditionalBillReceipt } from './AdditionalBillReceipt';

interface PartyBalanceModalProps {
  displayHandoff?: StationDisplayHandoff;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  party: PartyBooking;
  operatorName: string;
  /**
   * S2-20 E4: on the platform this is a request, so it may answer later — and
   * may answer no. It is sent with the balance shown when the amount was
   * fixed, frozen with it. The thank-you stage follows only a payment that was
   * recorded, and shows the money the platform recorded; nothing answered
   * keeps staff on the collect stage for the same press again; a definite no
   * takes them back to the bill as it now reads.
   */
  onConfirm: (
    amount: number,
    method: PartyPaymentMethod,
    shownOutstanding: number,
    tender?: PartyTenderPress,
    additionalBillId?: string,
  ) => void | PartyPaymentConfirmation | Promise<PartyPaymentConfirmation>;
  /** SCRUM-732 — the counter a QR or a card is taken at, routed by its own setup. */
  stationId?: string | null;
  /** The staff lock is up: a tender waiting for its answer is not polled meanwhile. */
  paused?: boolean;
  /** The bill moved under a tender: read it again before staff go back to it. */
  onBillMoved?: () => void;
}

// Staff-side helper copy keyed by tender kind while waiting for the money to land.
const collectHint = (method: PartyPaymentMethod): string => {
  switch (paymentMethodKind(method)) {
    case 'cash':
      return 'Collect the cash from the customer, then confirm.';
    case 'card':
    case 'qr':
      return PARTY_TENDER_HINT[paymentMethodKind(method) === 'qr' ? 'qr' : 'card'];
    default:
      return `Collect the ${paymentMethodLabel(method)} payment, then confirm.`;
  }
};

export function PartyBalanceModal({
  open,
  onOpenChange,
  party,
  operatorName,
  onConfirm,
  stationId,
  paused,
  onBillMoved,
  displayHandoff,
}: PartyBalanceModalProps) {
  const [selectedBillId, setSelectedBillId] = useState(() => openAdditionalBillId(party.additionalBills));
  const selectedBill = party.additionalBills?.find((bill) => bill.id === selectedBillId);
  const selectedBillName = additionalBillName(party.additionalBills, selectedBill?.id);
  const billingParty = additionalBillParty(party, selectedBillId);
  const total = selectedBill ? selectedBill.totalSatang / 100 : computePartyTotal(party);
  const outstanding = selectedBill ? selectedBill.outstandingSatang / 100 : computePartyOutstanding(party);
  const extras = partyExtraChargesTotal(billingParty);
  const extraGroups = partyExtraChargeGroups(billingParty);
  const paid = selectedBill ? selectedBill.paidSatang / 100 : partyPaymentsTotal(party);
  const [collectBillId, setCollectBillId] = useState<string | undefined>();
  // SCRUM-1002 — the bill this payment went to, as the platform now reads it.
  const doneBill = collectBillId ? party.additionalBills?.find((bill) => bill.id === collectBillId) : undefined;

  // Tenders come from the store (admin-configurable); disabled ones never render.
  const methods = getEnabledPaymentMethods();

  // The whole settlement runs in a full-screen split harness (staff left,
  // customer display right) driven by ONE shared state — the same dual-screen
  // pattern as the till / F&B station, so the customer can review the bill
  // before paying and watch the payment + thank-you stages live.
  const [stage, setStage] = useState<'review' | 'collect' | 'done'>('review');
  const [mode, setMode] = useState<'full' | 'partial'>('full');
  const [partialText, setPartialText] = useState('');
  const [method, setMethod] = useState<PartyPaymentMethod | ''>('');
  // Frozen the moment we leave the review stage so the amount/method shown to
  // the customer and the amount we finalize can never drift from live data.
  const [collectAmount, setCollectAmount] = useState(0);
  const [collectMethod, setCollectMethod] = useState<PartyPaymentMethod>('cash');
  // S2-20 E4 — the balance the amount was fixed against, frozen with it: a
  // re-read of the party under the collect stage never changes what is sent.
  const [collectOutstanding, setCollectOutstanding] = useState(0);
  const [showCustomerDisplay, setShowCustomerDisplay] = useCustomerDisplayPref();
  const [customerTheme] = useCustomerTheme();
  // S2-20 E4 — the payment is on its way to the platform: not pressed twice meanwhile.
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (open) {
      setSelectedBillId(openAdditionalBillId(party.additionalBills));
      setCollectBillId(undefined);
      setStage('review');
      setMode('full');
      setPartialText('');
      setMethod('');
      setCollectAmount(0);
      setCollectMethod('cash');
      setCollectOutstanding(0);
      setRecording(false);
    }
    // A live party refresh must not reset an active collection session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || stage !== 'review') return;
    setSelectedBillId((selected) => openAdditionalBillId(party.additionalBills, selected));
  }, [open, party.id, party.additionalBills, stage]);

  const amount = useMemo(() => {
    if (mode === 'full') return outstanding;
    const n = selectedBill ? Math.round(Number(partialText) * 100) / 100 : Math.floor(Number(partialText));
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(n, outstanding);
  }, [mode, partialText, outstanding, selectedBill]);

  const canContinue = !!method && amount > 0 && outstanding > 0;

  const handleContinue = () => {
    if (!method || amount <= 0) return;
    setCollectBillId(selectedBill?.id);
    setCollectAmount(amount);
    setCollectMethod(method);
    setCollectOutstanding(outstanding);
    setStage('collect');
  };

  // SCRUM-732 — a QR or a card is taken, not reported: the tender decides when
  // the money is in, and only then does the platform's record of it come back.
  const routed = ['card', 'qr'].includes(paymentMethodKind(collectMethod));
  const tender = usePartyTender({
    scope: `party-balance:${party.id}:${collectBillId ?? "tab"}:${collectMethod}:${collectAmount}:${collectOutstanding}`,
    additionalBillId: collectBillId,
    active: open && stage === 'collect' && routed,
    paused: Boolean(paused),
    party,
    stationId,
    amount: collectAmount,
    method: collectMethod,
    outstanding: collectOutstanding,
    record: async (press) =>
      (await onConfirm(collectAmount, collectMethod, collectOutstanding, press, collectBillId)) ?? { recorded: true, amount: collectAmount },
    onRecorded: (recorded) => {
      setCollectAmount(recorded);
      setStage('done');
    },
    onRefused: () => {
      onBillMoved?.();
      setStage('review');
    },
  });
  // Staff cannot leave a tender that is waiting for its answer, as at the ticket till.
  const collecting = open && stage === 'collect' && routed && tender.locked;
  // A tender a reload left waiting comes back as itself, not as the press that found it.
  const shown = routed ? partyTenderShown(tender, collectAmount, collectMethod) : { amount: collectAmount, method: collectMethod };
  useTenderPresentation(displayHandoff, 'party_balance', shown.method, tender.display, open && stage === 'collect');

  const handleReceived = async () => {
    if (collectAmount <= 0 || recording) return;
    setRecording(true);
    try {
      const result = await onConfirm(collectAmount, collectMethod, collectOutstanding, undefined, collectBillId);
      if (result && !result.recorded) {
        if (!result.retry) setStage('review');
        return;
      }
      if (result) setCollectAmount(result.amount);
      setStage('done');
    } finally {
      setRecording(false);
    }
  };

  // Customer display stage derives from the staff stage — one shared source.
  const customerStage = stage === 'review' ? 'review' : stage === 'collect' ? 'payment' : 'thankyou';

  const harnessLabel =
    stage === 'review'
      ? 'Reviewing the bill'
      : stage === 'collect'
        ? `Collecting ฿${bahtText(shown.amount)} by ${paymentMethodLabel(shown.method)}`
        : 'Payment recorded';

  // SCRUM-1236 — the bill as the design page's right column lists it: an additional bill's own
  // (SCRUM-1001), else the tab's; the same rows, and the same words, as before.
  const billSummary =
    selectedBill && selectedBillName ? (
      <AdditionalBillSummary bill={selectedBill} name={selectedBillName} />
    ) : (
      <div className="rounded-[12px] border bg-background px-3 py-2.5 space-y-1.5 text-[13px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Package total</span>
          <span className="tabular-nums font-semibold">฿{bahtText(total - extras)}</span>
        </div>
        {extraGroups.length > 0 && (
          <div className="border-t pt-1.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-primary font-semibold">
              <PartyPopper className="w-4 h-4" />
              Added on the day
            </div>
            {extraGroups.map((g) => (
              <div key={g.kind} className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{g.label}</span>
                <span className="tabular-nums font-semibold">+฿{bahtText(g.total)}</span>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between gap-2 border-t pt-1.5">
          <span className="text-muted-foreground">Deposit paid</span>
          <span className="tabular-nums font-semibold">−฿{bahtText(party.availableDeposit ?? party.deposit)}</span>
        </div>
        {paid > 0 && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Payments taken</span>
            <span className="tabular-nums font-semibold">−฿{bahtText(paid)}</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 border-t pt-1.5">
          <span className="text-xl font-bold">Outstanding</span>
          <span className="text-2xl font-extrabold tabular-nums text-primary">฿{bahtText(outstanding)}</span>
        </div>
      </div>
    );

  // SCRUM-1236 — the design page's big buttons at the foot of the bill column: 56px, 14px corners.
  const FOOT_MAIN = 'flex-1 min-w-0 h-auto min-h-14 py-3 px-2 whitespace-normal rounded-[14px] text-[15px] font-bold gap-2';
  const FOOT_BACK = 'w-[84px] shrink-0 h-14 min-h-14 rounded-[14px] px-2 text-[15px] font-semibold gap-2 bg-card';

  return (
    <Dialog open={open} onOpenChange={(next) => { if (next || !collecting) onOpenChange(next); }}>
      {/* SCRUM-1236 — the dialog's own close (X) drawn as the design page's 40px header button. */}
      <DialogContent className="max-w-none w-screen h-[100dvh] p-0 gap-0 border-0 rounded-none overflow-hidden flex flex-col bg-background [&>button:last-child]:top-3 [&>button:last-child]:right-4 [&>button:last-child]:h-10 [&>button:last-child]:w-10 [&>button:last-child]:rounded-[12px] [&>button:last-child]:border [&>button:last-child]:bg-card [&>button:last-child]:opacity-100 [&>button:last-child]:flex [&>button:last-child]:items-center [&>button:last-child]:justify-center">
        <DialogTitle className="sr-only">Take balance payment for {party.title}</DialogTitle>
        <DialogDescription className="sr-only">
          Staff settlement controls on the left and the customer-facing bill / payment display on
          the right, driven by one shared settlement state.
        </DialogDescription>

        {/* SCRUM-1236 — the design page's 64px header: the screen's name and what is happening under it,
            the customer display's switch at the right (the dialog's close beside it). */}
        <div className="shrink-0 h-16 flex items-center justify-between gap-3 pl-5 pr-[4.5rem] bg-card border-b">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-[12px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </span>
            <span className="flex flex-col min-w-0">
              <span className="text-base font-extrabold truncate">Take balance payment</span>
              <span className="text-xs text-muted-foreground truncate">
                Balance settlement for {party.title} — staff station (left) + customer display (right).
                {' '}
                {harnessLabel}. Taken by {operatorName}.
              </span>
            </span>
          </div>
          <Button
            variant="outline"
            className="h-9 min-h-9 shrink-0 gap-1.5 rounded-[10px] px-3 text-[13px] font-semibold bg-card"
            onClick={() => setShowCustomerDisplay((v) => !v)}
          >
            <Monitor className="w-4 h-4" />
            {showCustomerDisplay ? 'Hide' : 'Show'} customer display
          </Button>
        </div>

        <div className="flex-1 flex min-h-0">
          <div
            className={`${showCustomerDisplay ? 'w-1/2 border-r border-foreground/10' : 'w-full'} h-full min-w-0`}
          >
            {/* Staff station — SCRUM-1236: the stage at the left, the bill and its buttons in a 344px column
                at the right; on a narrow half (the customer display shown) the column stands under the stage. */}
            <div className="@container h-full bg-background text-foreground">
              <div className="h-full overflow-y-auto @3xl:overflow-hidden flex flex-col @3xl:flex-row">
                <div className="flex-1 min-w-0 @3xl:overflow-y-auto px-5 pt-3.5 pb-5 flex flex-col gap-2.5">
                {stage === 'review' && (
                  <>
                    {party.additionalBills && party.additionalBills.length > 0 && <div className="space-y-2">
                      <label className="block text-sm font-medium" htmlFor="additional-party-bill">Additional bill linked to {party.title}</label>
                      <select id="additional-party-bill" className="w-full h-11 rounded-[10px] border px-2 bg-card" value={selectedBillId} onChange={(event) => setSelectedBillId(event.target.value)}>
                        {additionalBillChoices(party.additionalBills).map((choice) => <option key={choice.value || 'tab'} value={choice.value} disabled={choice.disabled}>{choice.label}</option>)}
                      </select>
                      <p className="text-xs text-muted-foreground">The original paid receipt stays unchanged. This payment applies only to the selected bill.</p>
                    </div>}
                    <p className="text-sm text-muted-foreground">
                      {party.title} · by {operatorName}
                    </p>

                    {outstanding <= 0 ? (
                      <div className="rounded-2xl bg-emerald-500/10 text-emerald-500 p-4 text-center font-semibold">
                        This party is fully paid.
                      </div>
                    ) : (
                      <>
                        {/* Amount — in the design page's Amount Due card */}
                        <div className="rounded-2xl border bg-card px-[18px] py-3.5 space-y-2.5">
                          <p className="text-xs font-bold uppercase tracking-[0.5px] text-muted-foreground">
                            How much to collect?
                          </p>
                          <div className="grid grid-cols-2 gap-2.5">
                            <Button
                              type="button"
                              variant={mode === 'full' ? 'default' : 'outline'}
                              className="h-14 rounded-[14px] text-[15px] font-bold"
                              onClick={() => setMode('full')}
                            >
                              Full ฿{bahtText(outstanding)}
                            </Button>
                            <Button
                              type="button"
                              variant={mode === 'partial' ? 'default' : 'outline'}
                              className="h-14 rounded-[14px] text-[15px] font-bold"
                              onClick={() => setMode('partial')}
                            >
                              Partial amount
                            </Button>
                          </div>
                          {mode === 'partial' && (
                            <Input
                              type="number"
                              inputMode={selectedBill ? "decimal" : "numeric"}
                              min={selectedBill ? 0.01 : 1}
                              step={selectedBill ? 0.01 : 1}
                              max={outstanding}
                              autoFocus
                              placeholder={`Up to ฿${bahtText(outstanding)}`}
                              value={partialText}
                              onChange={(e) => setPartialText(e.target.value)}
                              className="h-14 text-lg tabular-nums rounded-[14px]"
                            />
                          )}
                          <div className="flex items-end justify-between gap-3 border-t pt-2.5">
                            <span className="text-xs font-bold uppercase tracking-[0.5px] text-muted-foreground">Amount to collect</span>
                            <span className="text-[40px] leading-none font-extrabold tabular-nums text-primary">฿{bahtText(amount)}</span>
                          </div>
                        </div>

                        {/* Payment method — the design page's tiles */}
                        <p className="text-[13px] font-bold uppercase tracking-[0.5px] text-muted-foreground pt-1">
                          Payment method <span className="text-destructive">*</span>
                        </p>
                        <div className="grid grid-cols-2 @xl:grid-cols-3 gap-3">
                          {methods.map((m) => {
                            const Icon = paymentMethodIcon(m.kind);
                            const chosen = method === m.id;
                            return (
                              <Button
                                key={m.id}
                                type="button"
                                variant="outline"
                                className={`h-24 @xl:h-[120px] flex-col gap-2.5 rounded-[14px] shadow-none text-base font-bold whitespace-normal ${
                                  chosen ? 'border-[1.5px] border-primary bg-primary/10 text-foreground' : 'bg-card'
                                }`}
                                onClick={() => setMethod(m.id)}
                              >
                                <Icon style={{ width: 30, height: 30 }} className={chosen ? 'text-primary' : 'text-muted-foreground'} />
                                <span>{m.label}</span>
                              </Button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </>
                )}

                {stage === 'collect' && (
                  <>
                    {/* The amount being collected, in the design page's Amount Due card */}
                    <div className="rounded-2xl border bg-card px-[18px] py-3.5 flex items-center gap-4">
                      <div className="w-14 h-14 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        {(() => {
                          const Icon = paymentMethodIcon(paymentMethodKind(shown.method));
                          return <Icon className="w-7 h-7" />;
                        })()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xs font-bold uppercase tracking-[0.5px] text-muted-foreground">
                          {paymentMethodLabel(shown.method)} payment
                        </h2>
                        <div className="text-[40px] leading-none font-extrabold tabular-nums text-primary mt-1">฿{bahtText(shown.amount)}</div>
                        <p className="text-xs text-muted-foreground mt-1 truncate">{party.title}</p>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {collectHint(shown.method)}
                    </p>
                    {routed && (
                      <PaymentTenderPanel stage={tender} showSubmit={false} fixedAmount look="till" />
                    )}
                  </>
                )}

                {stage === 'done' && (
                  <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 rounded-2xl border bg-card p-5">
                    <div className="w-16 h-16 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                      <Check className="w-8 h-8" />
                    </div>
                    <h2 className="text-2xl font-bold">Payment recorded</h2>
                    <p className="text-muted-foreground">{party.title}</p>
                    <div className="rounded-[12px] border bg-background p-4 w-full max-w-sm space-y-2 text-sm mt-2">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Collected now</span>
                        <span className="tabular-nums font-semibold text-emerald-500">
                          ฿{bahtText(collectAmount)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-t pt-2 mt-1 font-bold">
                        <span>Outstanding</span>
                        <span
                          className={`tabular-nums ${
                            outstanding > 0 ? 'text-amber-500' : 'text-emerald-500'
                          }`}
                        >
                          ฿{bahtText(outstanding)}
                        </span>
                      </div>
                    </div>
                    {/* SCRUM-1002 — the bill paid in full: its own receipt, as it printed. */}
                    {doneBill?.receipt && (
                      <AdditionalBillReceipt
                        receipt={doneBill.receipt}
                        name={additionalBillName(party.additionalBills, doneBill.id) ?? 'Additional bill'}
                        className="w-full max-w-sm"
                      />
                    )}
                  </div>
                )}
                </div>

                {/* The bill and the stage's buttons — the design page's right column. */}
                <aside
                  aria-label="Party bill"
                  className="shrink-0 w-full @3xl:w-[344px] bg-card border-t @3xl:border-t-0 @3xl:border-l px-5 pt-4 pb-5 flex flex-col gap-2 @3xl:min-h-0"
                >
                  <div className="@3xl:flex-1 @3xl:min-h-0 @3xl:overflow-y-auto">{billSummary}</div>
                  <div className="flex gap-2.5 pt-1 sticky bottom-0 bg-card @3xl:static">
                    {stage === 'review' && outstanding > 0 && (
                      <Button
                        className={FOOT_MAIN}
                        disabled={!canContinue}
                        onClick={handleContinue}
                      >
                        {!method
                          ? 'Choose a payment method'
                          : amount <= 0
                            ? 'Enter an amount'
                            : `Take ฿${bahtText(amount)} by ${paymentMethodLabel(method)}`}
                      </Button>
                    )}
                    {stage === 'collect' && (
                      <>
                        <Button
                          variant="outline"
                          className={FOOT_BACK}
                          disabled={routed && !tender.canBack && !tender.canCancel}
                          onClick={() => {
                            if (routed && tender.canCancel) void tender.cancel();
                            else setStage('review');
                          }}
                        >
                          <ArrowLeft className="w-5 h-5" />
                          Back
                        </Button>
                        {routed ? (
                          <Button
                            className={FOOT_MAIN}
                            disabled={!tender.canSubmit}
                            onClick={() => void tender.submit()}
                          >
                            {paymentSubmitLabel(tender)}
                          </Button>
                        ) : (
                          <Button
                            className={FOOT_MAIN}
                            disabled={recording}
                            onClick={() => void handleReceived()}
                          >
                            <Check className="w-5 h-5" />
                            Payment received
                          </Button>
                        )}
                      </>
                    )}
                    {stage === 'done' && (
                      <Button
                        className={FOOT_MAIN}
                        onClick={() => onOpenChange(false)}
                      >
                        Done
                      </Button>
                    )}
                  </div>
                </aside>
              </div>
            </div>
          </div>

          {showCustomerDisplay && (
            <div className={`w-1/2 h-full min-w-0 ${customerTheme === 'dark' ? 'dark' : 'light'}`}>
              <PartySettlementCustomerScreen
                stage={customerStage}
                party={billingParty}
                billName={selectedBillName ?? undefined}
                amount={stage === 'review' ? amount : stage === 'collect' ? shown.amount : collectAmount}
                method={stage === 'review' ? (method || undefined) : stage === 'collect' ? shown.method : collectMethod}
                qr={tender.display}
              />
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
