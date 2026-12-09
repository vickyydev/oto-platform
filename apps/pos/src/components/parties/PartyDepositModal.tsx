import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, PiggyBank } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { PartyBooking, PartyPaymentMethod } from '@/types';
import {
  PARTY_TENDER_HINT,
  partyDepositMethodWords,
  partyDepositTenderOrder,
  startPartyDepositTenderOnPlatform,
  type PartySlip,
  type PartyWriteIds,
} from '@/api/parties';
import { getEnabledPaymentMethods, paymentMethodIcon, paymentMethodKind, paymentMethodLabel } from '@/lib/payments';
import { bahtText } from '@/lib/bahtText';
import { partyTenderShown, usePartyTender } from '@/lib/usePartyTender';
import { useTenderPresentation } from '@/lib/tenderDisplay';
import type { StationDisplayHandoff } from '@/lib/displaySession';
import { PaymentTenderPanel, paymentSubmitLabel } from '@/components/till/PaymentTenderPanel';

/**
 * What came of "Deposit received": recorded (with the amount the platform took,
 * and SCRUM-1200 why no deposit slip printed, when none did), or not, and
 * whether the same press may go again.
 */
export type PartyDepositConfirmation = { recorded: true; amount: number; slipNote?: string } | { recorded: false; retry: boolean };

interface PartyDepositModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  party: PartyBooking;
  operatorName: string;
  /** The deposit the party page shows now, in baht: sent with the press, so a deposit that moved is refused. */
  deposit: number;
  /** What is still to pay as the party page shows it, in baht: the most a deposit may be. */
  stillToPay: number;
  onConfirm: (
    amount: number,
    method: PartyPaymentMethod,
    shownDeposit: number,
    reference: string,
    /** SCRUM-1200 — a card's approval code and TID, off the terminal's slip. */
    slip?: PartySlip,
    /** SCRUM-1200 — a QR the gateway confirmed: the ids it was opened under, whose deposit the platform recorded. */
    ids?: PartyWriteIds,
  ) => Promise<PartyDepositConfirmation>;
  /** SCRUM-1200 — the counter a QR deposit is shown at, through its payment gateway. */
  stationId?: string | null;
  /** The staff lock is up: a QR waiting for its answer is not polled meanwhile. */
  paused?: boolean;
  /** The customer display the QR is shown on, as a sale's QR is. */
  displayHandoff?: StationDisplayHandoff;
}

/**
 * SCRUM-1100 (H1, D32 A) — "TAKE A DEPOSIT" on the POS party page: a deposit
 * paid in cash or by bank transfer before the party is settled, taken at this
 * counter. SCRUM-1200 — or by card on the counter's terminal, recorded with
 * the approval code and TID off its slip, as the till records a card by hand;
 * or by QR, first in the list, shown through the payment gateway as a sale's
 * QR is and recorded only once the gateway confirms the money.
 * The money is counted where the cash is: cash opens the drawer, End
 * of Day counts it on the party prepayments line on the day it is taken, and
 * the BEO shows it as part of the party's one deposit ("at the POS"). Settle
 * party then records it as the deposit paid in advance.
 *
 * Three steps, as the balance screen takes money: the amount and the tender;
 * "Collect it, then press Deposit received" (nothing is recorded before that
 * press); and the deposit as the platform recorded it. SCRUM-1200 — the
 * platform prints a deposit slip on this till's receipt printer (not a tax
 * invoice: the money is on the settlement's receipt as "Deposit (paid in
 * advance)"); a till with no receipt printer says no slip was printed. A press
 * nothing answered stays on the collect step and the same press goes again,
 * never taking the deposit twice.
 */
export function PartyDepositModal({
  open,
  onOpenChange,
  party,
  operatorName,
  deposit,
  stillToPay,
  onConfirm,
  stationId,
  paused,
  displayHandoff,
}: PartyDepositModalProps) {
  // SCRUM-1200 — QR first: the park's main way to pay.
  const methods = useMemo(() => partyDepositTenderOrder(getEnabledPaymentMethods()), []);
  // What this window offers at this till, in its own words: never a fixed list.
  const methodWords = useMemo(() => partyDepositMethodWords(methods), [methods]);
  const [stage, setStage] = useState<'form' | 'collect' | 'done'>('form');
  const [amountText, setAmountText] = useState('');
  const [method, setMethod] = useState<PartyPaymentMethod | ''>('');
  const [reference, setReference] = useState('');
  const [approvalCode, setApprovalCode] = useState('');
  const [tid, setTid] = useState('');
  const [frozen, setFrozen] = useState<{ amount: number; method: PartyPaymentMethod; deposit: number; reference: string; slip?: PartySlip } | null>(null);
  const [recorded, setRecorded] = useState(0);
  const [slipNote, setSlipNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStage('form');
    setAmountText('');
    setMethod('');
    setReference('');
    setApprovalCode('');
    setTid('');
    setFrozen(null);
    setRecorded(0);
    setSlipNote(null);
    setBusy(false);
  }, [open]);

  const typed = amountText.trim() === '' ? null : Number(amountText);
  const problem =
    typed === null
      ? 'Type the deposit, in baht.'
      : !Number.isFinite(typed) || !Number.isInteger(typed) || typed < 1
        ? 'A deposit is whole baht, at least ฿1.'
        : typed > stillToPay
          ? `At most ฿${bahtText(stillToPay)}, what is still to pay.`
          : !method
            ? 'Choose how it was paid.'
            : method && paymentMethodKind(method) === 'card' && (!approvalCode.trim() || !tid.trim())
              ? 'Type the approval code and the TID from the card slip.'
              : null;
  const isCash = method !== '' && paymentMethodKind(method) === 'cash';
  const isCard = method !== '' && paymentMethodKind(method) === 'card';
  const isQr = method !== '' && paymentMethodKind(method) === 'qr';

  const toCollect = () => {
    if (problem || typed === null || !method) return;
    setFrozen({
      amount: typed,
      method,
      deposit,
      reference: isCash || isCard || isQr ? '' : reference.trim(),
      ...(isCard ? { slip: { approvalCode: approvalCode.trim(), tid: tid.trim() } } : {}),
    });
    setStage('collect');
  };

  const received = async () => {
    if (!frozen || busy) return;
    setBusy(true);
    try {
      const result = await onConfirm(frozen.amount, frozen.method, frozen.deposit, frozen.reference, frozen.slip);
      if (result.recorded) {
        setRecorded(result.amount);
        setSlipNote(result.slipNote ?? null);
        setStage('done');
      } else if (!result.retry) {
        setStage('form');
      }
    } finally {
      setBusy(false);
    }
  };

  /**
   * SCRUM-1200 — A QR DEPOSIT: the same collection a party balance's QR takes
   * (`usePartyTender`, the payment step's panel, the customer display's QR),
   * opened as a deposit. Nothing is recorded until the gateway confirms the
   * money; then the platform has recorded the deposit and "Deposit received"
   * reads it back under the same ids. A cancel or an expiry records nothing.
   */
  const qrFrozen = frozen !== null && paymentMethodKind(frozen.method) === 'qr';
  const tender = usePartyTender({
    scope: `party-deposit:${party.id}:${frozen ? `${frozen.method}:${frozen.amount}:${frozen.deposit}` : 'none'}`,
    active: open && stage === 'collect' && qrFrozen,
    paused: Boolean(paused),
    party,
    stationId,
    amount: frozen?.amount ?? 0,
    method: frozen?.method ?? null,
    outstanding: frozen?.deposit ?? 0,
    start: (args) =>
      startPartyDepositTenderOnPlatform({
        party: args.party,
        amount: args.amount,
        method: args.method,
        shownDeposit: args.outstanding,
        stationId: args.stationId,
        ids: args.ids,
      }),
    record: async (press) => {
      if (!frozen) return { recorded: false, retry: false };
      const result = await onConfirm(frozen.amount, frozen.method, frozen.deposit, '', undefined, press.ids);
      // The slip printed when the gateway confirmed the money: why none did, when none did, as for cash.
      if (result.recorded) setSlipNote(result.slipNote ?? null);
      return result;
    },
    onRecorded: (amount) => {
      setRecorded(amount);
      setStage('done');
    },
    onRefused: () => setStage('form'),
  });
  // Staff cannot leave a QR that is waiting for its answer, as at the ticket till.
  const collecting = open && stage === 'collect' && qrFrozen && tender.locked;
  const shownQr = qrFrozen && frozen ? partyTenderShown(tender, frozen.amount, frozen.method) : null;
  useTenderPresentation(displayHandoff, 'party_deposit', shownQr?.method ?? null, tender.display, open && stage === 'collect' && qrFrozen);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy && (next || !collecting)) onOpenChange(next); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PiggyBank className="w-5 h-5 text-primary" />
            Take a deposit
          </DialogTitle>
          <DialogDescription>
            {party.title} · by {operatorName}. {methodWords ? `By ${methodWords}, before` : 'Before'} the party is settled. It
            is added to the party&apos;s deposit in the BEO and counted at End of Day today.
          </DialogDescription>
        </DialogHeader>

        {stage === 'form' && (
          <div className="space-y-4">
            <div className="rounded-lg border p-3 space-y-1.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Deposit paid so far</span>
                <span className="tabular-nums">฿{bahtText(deposit)}</span>
              </div>
              <div className="flex items-center justify-between font-semibold">
                <span>Still to pay</span>
                <span className="tabular-nums">฿{bahtText(stillToPay)}</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="party-deposit-amount">Deposit (baht)</Label>
              <Input
                id="party-deposit-amount"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                max={stillToPay}
                autoFocus
                placeholder={`Up to ฿${bahtText(stillToPay)}`}
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                className="h-12 text-lg tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-medium text-muted-foreground">How it was paid</p>
              {methods.length === 0 ? (
                <p className="text-sm text-muted-foreground">This park has no QR, cash, card or bank transfer tender set up.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {methods.map((m) => {
                    const Icon = paymentMethodIcon(m.kind);
                    return (
                      <Button
                        key={m.id}
                        type="button"
                        variant={method === m.id ? 'default' : 'outline'}
                        className="h-12 gap-2"
                        onClick={() => setMethod(m.id)}
                      >
                        <Icon className="w-4 h-4" />
                        {m.label}
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>
            {isCard && (
              <div className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                <p className="text-xs text-muted-foreground">Take the card on the terminal first, then type what the slip says.</p>
                <div className="space-y-1.5">
                  <Label htmlFor="party-deposit-approval">Approval code</Label>
                  <Input id="party-deposit-approval" value={approvalCode} maxLength={12} onChange={(e) => setApprovalCode(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="party-deposit-tid">Terminal ID (TID)</Label>
                  <Input id="party-deposit-tid" value={tid} maxLength={32} onChange={(e) => setTid(e.target.value)} />
                </div>
              </div>
            )}
            {method !== '' && !isCash && !isCard && !isQr && (
              <div className="space-y-1.5">
                <Label htmlFor="party-deposit-reference">Transfer reference (optional)</Label>
                <Input
                  id="party-deposit-reference"
                  value={reference}
                  maxLength={120}
                  onChange={(e) => setReference(e.target.value)}
                />
              </div>
            )}
            {problem && typed !== null && <p className="text-xs text-muted-foreground">{problem}</p>}
          </div>
        )}

        {stage === 'collect' && frozen && qrFrozen && shownQr && (
          <div className="flex flex-col items-center text-center py-2">
            <div className="text-4xl font-black tabular-nums mb-2">฿{bahtText(shownQr.amount)}</div>
            <p className="text-muted-foreground mb-3">{PARTY_TENDER_HINT.qr}</p>
            <div className="w-full text-left">
              <PaymentTenderPanel stage={tender} showSubmit={false} fixedAmount />
            </div>
          </div>
        )}

        {stage === 'collect' && frozen && !qrFrozen && (
          <div className="flex flex-col items-center text-center py-2">
            <div className="text-4xl font-black tabular-nums mb-2">฿{bahtText(frozen.amount)}</div>
            <p className="text-muted-foreground">
              {paymentMethodKind(frozen.method) === 'cash'
                ? 'Collect the cash from the family, then press Deposit received.'
                : frozen.slip
                  ? `Check the card slip says approved (code ${frozen.slip.approvalCode}), then press Deposit received.`
                  : `Check the ${paymentMethodLabel(frozen.method)} has arrived, then press Deposit received.`}
            </p>
          </div>
        )}

        {stage === 'done' && (
          <div className="flex flex-col items-center text-center py-2">
            <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center mb-3">
              <Check className="w-7 h-7" />
            </div>
            <p className="font-semibold">Deposit recorded</p>
            <div className="rounded-lg border p-3 w-full space-y-1.5 text-sm mt-3">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Taken now</span>
                <span className="tabular-nums font-semibold text-emerald-500">฿{bahtText(recorded)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Deposit paid</span>
                <span className="tabular-nums">฿{bahtText(deposit)}</span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-3" data-testid="party-deposit-slip-note">
              {slipNote ?? 'The deposit slip is printing on this till.'}
            </p>
          </div>
        )}

        <DialogFooter>
          {stage === 'form' && (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button disabled={problem !== null} onClick={toCollect}>
                {typed !== null && method && !problem ? `Take ฿${bahtText(typed)} by ${paymentMethodLabel(method)}` : 'Take deposit'}
              </Button>
            </>
          )}
          {stage === 'collect' && qrFrozen && (
            <>
              <Button
                variant="outline"
                className="gap-2"
                disabled={!tender.canBack && !tender.canCancel}
                onClick={() => {
                  if (tender.canCancel) void tender.cancel();
                  else setStage('form');
                }}
              >
                <ArrowLeft className="w-4 h-4" />
                {tender.canCancel ? 'Cancel QR' : 'Back'}
              </Button>
              <Button className="gap-2" disabled={!tender.canSubmit} onClick={() => void tender.submit()}>
                {paymentSubmitLabel(tender)}
              </Button>
            </>
          )}
          {stage === 'collect' && !qrFrozen && (
            <>
              <Button variant="outline" className="gap-2" disabled={busy} onClick={() => setStage('form')}>
                <ArrowLeft className="w-4 h-4" />
                Back
              </Button>
              <Button className="gap-2" disabled={busy} onClick={() => void received()}>
                <Check className="w-4 h-4" />
                {busy ? 'Recording…' : 'Deposit received'}
              </Button>
            </>
          )}
          {stage === 'done' && <Button onClick={() => onOpenChange(false)}>Done</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
