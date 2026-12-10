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
import { CARD_REFERENCE_MAX_LENGTH, cardReferenceOf } from '@oto/shared';
import {
  CARD_REFERENCE_LABEL,
  CARD_REFERENCE_NEEDED,
  PARTY_CARD_CONFIRM_HINT,
  cardConfirmedByStaff,
  partyCardConfirmCollect,
  partyDepositMethodWords,
  partyDepositTenderOrder,
  type PartySlip,
  type PartyWriteIds,
} from '@/api/parties';
import { getEnabledPaymentMethods, paymentMethodIcon, paymentMethodKind, paymentMethodLabel } from '@/lib/payments';
import { bahtText } from '@/lib/bahtText';
import { useTenderPresentation } from '@/lib/tenderDisplay';
import type { StationDisplayHandoff } from '@/lib/displaySession';
import { PartyDepositQrActions, PartyDepositQrPanel, usePartyDepositQr } from './PartyDepositQr';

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
    /** SCRUM-1200 — a card on the counter's terminal; SCRUM-1224 — confirmed approved by staff, nothing typed. */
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
  /**
   * SCRUM-1200 — the guests' orders on the party's tab, in baht, inside
   * `stillToPay`: a deposit above the package's balance pays them, carried onto
   * the tab as a payment when the party is settled, and the window says so.
   */
  tabOwed?: number;
}

/**
 * SCRUM-1200 — what the deposit window says when guests' orders on the party's
 * tab are part of what is still to pay: a deposit may cover them too, and what
 * is above the package's balance is carried onto the tab as a payment.
 */
export function partyDepositTabNote(stillToPay: number, tabOwed: number): string {
  const packageLeft = Math.max(0, Math.round((stillToPay - tabOwed) * 100) / 100);
  return (
    `Still to pay includes ฿${bahtText(tabOwed)} of guests' orders on the party's tab. ` +
    `A deposit above the package's ฿${bahtText(packageLeft)} is carried to the tab as a payment when the party is settled.`
  );
}

/**
 * SCRUM-1100 (H1, D32 A) — "TAKE A DEPOSIT" on the POS party page: a deposit
 * paid in cash or by bank transfer before the party is settled, taken at this
 * counter. SCRUM-1200 — or by card on the counter's terminal, recorded as the
 * till records a card by hand: SCRUM-1224, staff confirm it once the card
 * machine shows it approved, nothing typed off its slip;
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
  tabOwed = 0,
}: PartyDepositModalProps) {
  // SCRUM-1200 — QR first: the park's main way to pay.
  const methods = useMemo(() => partyDepositTenderOrder(getEnabledPaymentMethods()), []);
  // What this window offers at this till, in its own words: never a fixed list.
  const methodWords = useMemo(() => partyDepositMethodWords(methods), [methods]);
  const [stage, setStage] = useState<'form' | 'collect' | 'done'>('form');
  const [amountText, setAmountText] = useState('');
  const [method, setMethod] = useState<PartyPaymentMethod | ''>('');
  const [reference, setReference] = useState('');
  // SCRUM-1238 — the reference number from the card machine's payment receipt, required on a card.
  const [cardReference, setCardReference] = useState('');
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
    setCardReference('');
    setFrozen(null);
    setRecorded(0);
    setSlipNote(null);
    setBusy(false);
  }, [open]);

  const isCash = method !== '' && paymentMethodKind(method) === 'cash';
  const isCard = method !== '' && paymentMethodKind(method) === 'card';
  const isQr = method !== '' && paymentMethodKind(method) === 'qr';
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
            : isCard && !cardReferenceOf(cardReference)
              ? CARD_REFERENCE_NEEDED
              : null;

  const toCollect = () => {
    if (problem || typed === null || !method) return;
    setFrozen({
      amount: typed,
      method,
      deposit,
      reference: isCash || isCard || isQr ? '' : reference.trim(),
      ...(isCard ? { slip: cardConfirmedByStaff(cardReference) } : {}),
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
   * SCRUM-1200 — A QR DEPOSIT, through the one piece the birthday booking's
   * Booked step takes it with too (`usePartyDepositQr`): nothing is recorded
   * until the gateway confirms the money; then the platform has recorded the
   * deposit and "Deposit received" reads it back under the same ids. A cancel
   * or an expiry records nothing.
   */
  const qrFrozen = frozen !== null && paymentMethodKind(frozen.method) === 'qr';
  const { tender, collecting, shown: shownQr } = usePartyDepositQr({
    party,
    stationId,
    frozen,
    active: open && stage === 'collect' && qrFrozen,
    paused,
    record: async (ids) => {
      if (!frozen) return { recorded: false, retry: false };
      const result = await onConfirm(frozen.amount, frozen.method, frozen.deposit, '', undefined, ids);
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
              {tabOwed > 0 && (
                <p className="text-xs text-muted-foreground" data-testid="party-deposit-tab-note">
                  {partyDepositTabNote(stillToPay, tabOwed)}
                </p>
              )}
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
              <div className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3" data-testid="party-deposit-card-note">
                <p className="text-xs text-muted-foreground">{PARTY_CARD_CONFIRM_HINT}</p>
                <div className="space-y-1.5">
                  <Label htmlFor="party-deposit-card-reference">{CARD_REFERENCE_LABEL}</Label>
                  <Input
                    id="party-deposit-card-reference"
                    data-testid="party-deposit-card-reference"
                    value={cardReference}
                    maxLength={CARD_REFERENCE_MAX_LENGTH}
                    autoComplete="off"
                    onChange={(e) => setCardReference(e.target.value)}
                  />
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

        {stage === 'collect' && frozen && qrFrozen && shownQr && <PartyDepositQrPanel tender={tender} amount={shownQr.amount} />}

        {stage === 'collect' && frozen && !qrFrozen && (
          <div className="flex flex-col items-center text-center py-2">
            <div className="text-4xl font-black tabular-nums mb-2">฿{bahtText(frozen.amount)}</div>
            <p className="text-muted-foreground">
              {paymentMethodKind(frozen.method) === 'cash'
                ? 'Collect the cash from the family, then press Deposit received.'
                : frozen.slip
                  ? partyCardConfirmCollect(frozen.slip)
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
          {stage === 'collect' && qrFrozen && <PartyDepositQrActions tender={tender} onBack={() => setStage('form')} />}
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
