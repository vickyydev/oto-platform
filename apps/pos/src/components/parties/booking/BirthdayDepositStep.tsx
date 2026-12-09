import { useMemo, useState } from 'react';
import { ArrowLeft, Check, PiggyBank } from 'lucide-react';
import { newId } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import type { PartyBooking, PartyPaymentMethod } from '@/types';
import {
  PARTY_DEPOSIT_NOT_CONFIRMED,
  isPartyDepositTender,
  partyDepositPress,
  partyWriteBlocker,
  takePartyDepositOnPlatform,
} from '@/api/parties';
import { getEnabledPaymentMethods, paymentMethodIcon, paymentMethodKind, paymentMethodLabel } from '@/lib/payments';
import { bahtText } from '@/lib/bahtText';
import { useStation } from '@/station/StationContext';
import type { BirthdayDepositState } from './birthdaySaleStore';

/** The words staff read for a deposit with a problem, or null when "Take deposit" may be pressed. */
export function depositProblemOf(d: BirthdayDepositState, stillToPay: number): string | null {
  const typed = d.amountText.trim() === '' ? null : Number(d.amountText);
  if (typed === null) return 'Type the deposit, in baht.';
  if (!Number.isFinite(typed) || !Number.isInteger(typed) || typed < 1) return 'A deposit is whole baht, at least ฿1.';
  if (typed > stillToPay) return `At most ฿${bahtText(stillToPay)}, what is still to pay.`;
  if (!d.method) return 'Choose how it was paid.';
  if (paymentMethodKind(d.method) === 'card' && (!d.approvalCode.trim() || !d.tid.trim())) {
    return 'Type the approval code and the TID from the card slip.';
  }
  return null;
}

interface BirthdayDepositStepProps {
  eventId: string;
  /** The till's branch slug, as the party pages name it. */
  branchSlug: string;
  partyTitle: string;
  /** What is still to pay, in baht: the most a deposit may be. */
  stillToPay: number;
  deposit: BirthdayDepositState;
  onChange: (next: BirthdayDepositState) => void;
  onClose: () => void;
}

/**
 * SCRUM-1200 — THE DEPOSIT, TAKEN INSIDE THE BOOKED STEP, not in a window
 * over it. The deposit window's own rules and call (`PartyDepositModal`,
 * `takePartyDepositOnPlatform`): its methods (`isPartyDepositTender`), whole
 * baht no more than still to pay, a card's approval code and TID, nothing
 * recorded before "Deposit received", and the same press again (nothing
 * answered) sent under the same ids, so a deposit is never taken twice. What
 * staff entered is kept with the booking (`birthdaySaleStore`), so a lock in
 * the middle of it loses nothing.
 */
export function BirthdayDepositStep({ eventId, branchSlug, partyTitle, stillToPay, deposit, onChange, onClose }: BirthdayDepositStepProps) {
  // A QR deposit is recorded only once the payment gateway confirms it, which
  // the deposit window does (`usePartyTender`); this step records on "Deposit
  // received", so it offers the window's other methods and never QR.
  const methods = useMemo(() => getEnabledPaymentMethods().filter((m) => isPartyDepositTender(m.kind) && m.kind !== 'qr'), []);
  const { station } = useStation();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<BirthdayDepositState>) => onChange({ ...deposit, ...patch });

  const problem = depositProblemOf(deposit, stillToPay);
  const typed = deposit.amountText.trim() === '' ? null : Number(deposit.amountText);
  const isCash = deposit.method !== '' && paymentMethodKind(deposit.method) === 'cash';
  const isCard = deposit.method !== '' && paymentMethodKind(deposit.method) === 'card';

  const toCollect = () => {
    if (problem || typed === null || !deposit.method) return;
    set({
      stage: 'collect',
      frozen: {
        amount: typed,
        method: deposit.method,
        deposit: deposit.recordedBaht,
        reference: isCash || isCard ? '' : deposit.reference.trim(),
        ...(isCard ? { slip: { approvalCode: deposit.approvalCode.trim(), tid: deposit.tid.trim() } } : {}),
      },
    });
  };

  const received = async () => {
    const frozen = deposit.frozen;
    if (!frozen || busy) return;
    if (!station) {
      toast({ title: 'Deposit not taken', description: 'This device is not set up as a till, so it cannot take a deposit.' });
      return;
    }
    // The party page's own check before a deposit (`PartyDetail`): not linked,
    // no connection or the box lane, or not a platform till: nothing is sent, the press stays.
    const blocked = partyWriteBlocker({ branchSlug, stationId: station.stationId, needsStation: true });
    if (blocked) {
      toast(blocked);
      return;
    }
    // The same press keeps its ids, with the booking: a retry is a replay, never a second deposit.
    const press = partyDepositPress(frozen.amount, frozen.method, frozen.deposit, frozen.reference, frozen.slip);
    const ids = deposit.ids?.press === press ? deposit.ids : { press, id: newId(), actionId: newId() };
    if (ids !== deposit.ids) onChange({ ...deposit, ids });
    setBusy(true);
    try {
      const party = { id: eventId, branchId: branchSlug, title: partyTitle } as PartyBooking;
      const outcome = await takePartyDepositOnPlatform({
        party,
        amount: frozen.amount,
        method: frozen.method as PartyPaymentMethod,
        shownDeposit: frozen.deposit,
        ...(frozen.reference ? { reference: frozen.reference } : {}),
        ...(frozen.slip ? { slip: frozen.slip } : {}),
        stationId: station.stationId,
        ids: { id: ids.id, actionId: ids.actionId },
      });
      if (!outcome.ok) {
        if (outcome.retryable) {
          toast(PARTY_DEPOSIT_NOT_CONFIRMED);
        } else {
          toast({ title: 'Deposit not taken', description: outcome.message });
          onChange({ ...deposit, ids: null, stage: 'form' });
        }
        return;
      }
      const sync = outcome.answer.edit;
      if (sync && sync.syncState !== 'synced') {
        toast({
          title: 'Deposit taken — the BEO has not confirmed it yet',
          description: 'The deposit is counted here. It is written to the BEO again from Failures.',
        });
      }
      const takenSatang = outcome.answer.deposit?.amountSatang;
      const taken = takenSatang === undefined ? frozen.amount : takenSatang / 100;
      onChange({ ...deposit, ids: null, stage: 'done', frozen: null, lastBaht: taken, recordedBaht: deposit.recordedBaht + taken });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-full rounded-xl border p-4 space-y-4 text-left" data-testid="birthday-deposit-step">
      <div className="flex items-center gap-2 font-semibold">
        <PiggyBank className="w-5 h-5 text-primary" />
        Take a deposit
      </div>

      {deposit.stage === 'form' && (
        <div className="space-y-4">
          <div className="rounded-lg border p-3 space-y-1.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Deposit paid so far</span>
              <span className="tabular-nums">฿{bahtText(deposit.recordedBaht)}</span>
            </div>
            <div className="flex items-center justify-between font-semibold">
              <span>Still to pay</span>
              <span className="tabular-nums">฿{bahtText(stillToPay)}</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="birthday-deposit-amount">Deposit (baht)</Label>
            <Input
              id="birthday-deposit-amount"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              max={stillToPay}
              placeholder={`Up to ฿${bahtText(stillToPay)}`}
              value={deposit.amountText}
              onChange={(e) => set({ amountText: e.target.value })}
              className="h-12 text-lg tabular-nums"
            />
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-muted-foreground">How it was paid</p>
            {methods.length === 0 ? (
              <p className="text-sm text-muted-foreground">This park has no cash, bank transfer or card tender set up.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {methods.map((m) => {
                  const Icon = paymentMethodIcon(m.kind);
                  return (
                    <Button
                      key={m.id}
                      type="button"
                      variant={deposit.method === m.id ? 'default' : 'outline'}
                      className="h-12 gap-2"
                      onClick={() => set({ method: m.id as PartyPaymentMethod })}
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
                <Label htmlFor="birthday-deposit-approval">Approval code</Label>
                <Input id="birthday-deposit-approval" value={deposit.approvalCode} maxLength={12} onChange={(e) => set({ approvalCode: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="birthday-deposit-tid">Terminal ID (TID)</Label>
                <Input id="birthday-deposit-tid" value={deposit.tid} maxLength={32} onChange={(e) => set({ tid: e.target.value })} />
              </div>
            </div>
          )}
          {deposit.method !== '' && !isCash && !isCard && (
            <div className="space-y-1.5">
              <Label htmlFor="birthday-deposit-reference">Transfer reference (optional)</Label>
              <Input id="birthday-deposit-reference" value={deposit.reference} maxLength={120} onChange={(e) => set({ reference: e.target.value })} />
            </div>
          )}
          {problem && typed !== null && <p className="text-xs text-muted-foreground">{problem}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Not now</Button>
            <Button disabled={problem !== null} onClick={toCollect} data-testid="birthday-deposit-take">
              {typed !== null && deposit.method && !problem
                ? `Take ฿${bahtText(typed)} by ${paymentMethodLabel(deposit.method)}`
                : 'Take deposit'}
            </Button>
          </div>
        </div>
      )}

      {deposit.stage === 'collect' && deposit.frozen && (
        <div className="space-y-4">
          <div className="flex flex-col items-center text-center py-2">
            <div className="text-4xl font-black tabular-nums mb-2">฿{bahtText(deposit.frozen.amount)}</div>
            <p className="text-muted-foreground">
              {paymentMethodKind(deposit.frozen.method) === 'cash'
                ? 'Collect the cash from the family, then press Deposit received.'
                : deposit.frozen.slip
                  ? `Check the card slip says approved (code ${deposit.frozen.slip.approvalCode}), then press Deposit received.`
                  : `Check the ${paymentMethodLabel(deposit.frozen.method)} has arrived, then press Deposit received.`}
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" className="gap-2" disabled={busy} onClick={() => set({ stage: 'form' })}>
              <ArrowLeft className="w-4 h-4" />
              Back
            </Button>
            <Button className="gap-2" disabled={busy} onClick={() => void received()} data-testid="birthday-deposit-received">
              <Check className="w-4 h-4" />
              {busy ? 'Recording…' : 'Deposit received'}
            </Button>
          </div>
        </div>
      )}

      {deposit.stage === 'done' && (
        <div className="flex flex-col items-center text-center py-2">
          <div className="w-12 h-12 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center mb-2">
            <Check className="w-6 h-6" />
          </div>
          <p className="font-semibold">Deposit recorded</p>
          <div className="rounded-lg border p-3 w-full space-y-1.5 text-sm mt-3">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Taken now</span>
              <span className="tabular-nums font-semibold text-emerald-500">฿{bahtText(deposit.lastBaht)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Deposit paid</span>
              <span className="tabular-nums">฿{bahtText(deposit.recordedBaht)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
