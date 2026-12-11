import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, PiggyBank } from 'lucide-react';
import { CARD_REFERENCE_MAX_LENGTH, cardReferenceOf, newId } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import type { PartyBooking, PartyPaymentMethod } from '@/types';
import {
  CARD_REFERENCE_LABEL,
  CARD_REFERENCE_NEEDED,
  PARTY_CARD_CONFIRM_HINT,
  PARTY_DEPOSIT_NOT_CONFIRMED,
  cardConfirmedByStaff,
  partyCardConfirmCollect,
  partyDepositPress,
  partyDepositTenderOrder,
  partyWriteBlocker,
  takePartyDepositOnPlatform,
  type PartyWriteIds,
} from '@/api/parties';
import { getEnabledPaymentMethods, paymentMethodIcon, paymentMethodKind, paymentMethodLabel } from '@/lib/payments';
import { bahtText } from '@/lib/bahtText';
import { useStation } from '@/station/StationContext';
import type { PartyDepositConfirmation } from '../PartyDepositModal';
import { PartyDepositQrActions, PartyDepositQrPanel, usePartyDepositQr } from '../PartyDepositQr';
import type { BirthdayDepositState } from './birthdaySaleStore';

/**
 * SCRUM-1200 — what the booking's deposit step says about its ceiling: what the
 * party owes today (at booking, its package), and where a deposit above the
 * package goes once guests' orders are on the party's tab.
 */
export const BIRTHDAY_DEPOSIT_CEILING_NOTE =
  "At most what the party owes today. Once guests' orders are on the party's tab, a deposit on the party page may cover them too: what is above the package is carried to the tab when the party is settled.";

/** The words staff read for a deposit with a problem, or null when "Take deposit" may be pressed. */
export function depositProblemOf(d: BirthdayDepositState, stillToPay: number): string | null {
  const typed = d.amountText.trim() === '' ? null : Number(d.amountText);
  if (typed === null) return 'Type the deposit, in baht.';
  if (!Number.isFinite(typed) || !Number.isInteger(typed) || typed < 1) return 'A deposit is whole baht, at least ฿1.';
  if (typed > stillToPay) return `At most ฿${bahtText(stillToPay)}, what is still to pay.`;
  if (!d.method) return 'Choose how it was paid.';
  // SCRUM-1238 — a card waits for the reference number from its payment receipt.
  if (paymentMethodKind(d.method) === 'card' && !cardReferenceOf(d.cardReference)) return CARD_REFERENCE_NEEDED;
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
  /** The deposit as the booking holds it at the moment of the change: what a QR's answer, arriving later, changes. */
  onUpdate: (change: (current: BirthdayDepositState) => BirthdayDepositState) => void;
  onClose: () => void;
}

/**
 * SCRUM-1200 — THE DEPOSIT, TAKEN INSIDE THE BOOKED STEP, not in a window
 * over it. The deposit window's own rules and call (`PartyDepositModal`,
 * `takePartyDepositOnPlatform`): its methods in its order, QR first
 * (`partyDepositTenderOrder`), whole baht no more than still to pay, a card
 * confirmed by staff with "Deposit received" once the card machine shows it
 * approved (SCRUM-1224, nothing typed), nothing recorded before that press, and the
 * same press again (nothing answered) sent under the same ids, so a deposit is
 * never taken twice. A QR is the window's own QR (`usePartyDepositQr`): shown
 * here and on the customer display, and recorded only once the payment gateway
 * confirms the money, never on a press. What staff entered is kept with the
 * booking (`birthdaySaleStore`), the QR's ids too, so a lock in the middle of
 * it loses nothing and records nothing twice.
 */
export function BirthdayDepositStep({ eventId, branchSlug, partyTitle, stillToPay, deposit, onChange, onUpdate, onClose }: BirthdayDepositStepProps) {
  // QR first: the park's main way to pay, as in the deposit window.
  const methods = useMemo(() => partyDepositTenderOrder(getEnabledPaymentMethods()), []);
  const { station } = useStation();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<BirthdayDepositState>) => onChange({ ...deposit, ...patch });
  const party = { id: eventId, branchId: branchSlug, title: partyTitle } as PartyBooking;

  const problem = depositProblemOf(deposit, stillToPay);
  const typed = deposit.amountText.trim() === '' ? null : Number(deposit.amountText);
  const isCash = deposit.method !== '' && paymentMethodKind(deposit.method) === 'cash';
  const isCard = deposit.method !== '' && paymentMethodKind(deposit.method) === 'card';
  const isQr = deposit.method !== '' && paymentMethodKind(deposit.method) === 'qr';
  // On an iPad held sideways the step's area is short and "Take ฿… by …" stood
  // under its foot, beside Done: the step is brought into view when it opens,
  // and the button once it can be pressed (`nearest`: only where it is not).
  const stepRef = useRef<HTMLElement>(null);
  const takeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { stepRef.current?.scrollIntoView?.({ block: 'nearest' }); }, []);
  const takeReady = deposit.stage === 'form' && problem === null;
  useEffect(() => { if (takeReady) takeRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [takeReady, deposit.method]);

  const toCollect = () => {
    if (problem || typed === null || !deposit.method) return;
    set({
      stage: 'collect',
      qrIds: null,
      qrPayment: null,
      frozen: {
        amount: typed,
        method: deposit.method,
        deposit: deposit.recordedBaht,
        reference: isCash || isCard || isQr ? '' : deposit.reference.trim(),
        ...(isCard ? { slip: cardConfirmedByStaff(deposit.cardReference) } : {}),
      },
    });
  };

  /**
   * The deposit's call, as the party page makes it (`handleTakeDeposit`): the
   * party page's own check first (not linked, no connection or the box lane,
   * not a platform till: nothing is sent, the press stays), then the deposit
   * under `ids`. For a QR, the ids it was opened with: the platform recorded
   * the deposit when the gateway confirmed, and this reads it back.
   */
  const takeDeposit = async (frozen: NonNullable<BirthdayDepositState['frozen']>, ids: PartyWriteIds): Promise<PartyDepositConfirmation> => {
    if (!station) {
      toast({ title: 'Deposit not taken', description: 'This device is not set up as a till, so it cannot take a deposit.' });
      return { recorded: false, retry: true };
    }
    const blocked = partyWriteBlocker({ branchSlug, stationId: station.stationId, needsStation: true });
    if (blocked) {
      toast(blocked);
      return { recorded: false, retry: true };
    }
    const outcome = await takePartyDepositOnPlatform({
      party,
      amount: frozen.amount,
      method: frozen.method as PartyPaymentMethod,
      shownDeposit: frozen.deposit,
      ...(frozen.reference ? { reference: frozen.reference } : {}),
      ...(frozen.slip ? { slip: frozen.slip } : {}),
      stationId: station.stationId,
      ids,
    });
    if (!outcome.ok) {
      if (outcome.retryable) toast(PARTY_DEPOSIT_NOT_CONFIRMED);
      else toast({ title: 'Deposit not taken', description: outcome.message });
      return { recorded: false, retry: outcome.retryable };
    }
    const sync = outcome.answer.edit;
    if (sync && sync.syncState !== 'synced') {
      toast({
        title: 'Deposit taken — the BEO has not confirmed it yet',
        description: 'The deposit is counted here. It is written to the BEO again from Failures.',
      });
    }
    const takenSatang = outcome.answer.deposit?.amountSatang;
    return { recorded: true, amount: takenSatang === undefined ? frozen.amount : takenSatang / 100 };
  };

  const recordedNow = (amount: number) => (d: BirthdayDepositState): BirthdayDepositState => ({
    ...d,
    ids: null,
    qrIds: null,
    qrPayment: null,
    stage: 'done',
    frozen: null,
    lastBaht: amount,
    recordedBaht: d.recordedBaht + amount,
  });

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
      const result = await takeDeposit(frozen, { id: ids.id, actionId: ids.actionId });
      if (result.recorded) onUpdate(recordedNow(result.amount));
      else if (!result.retry) onUpdate((d) => ({ ...d, ids: null, stage: 'form' }));
    } finally {
      setBusy(false);
    }
  };

  /**
   * A QR DEPOSIT: the deposit window's own QR (`usePartyDepositQr`). Nothing
   * is recorded until the gateway confirms the money; a cancel or an expiry
   * records nothing. Its ids stay with the booking: after a lock the same
   * press comes back as the same request, so the QR it opened returns and its
   * money is recorded once.
   */
  const qrFrozen = deposit.stage === 'collect' && deposit.frozen !== null && paymentMethodKind(deposit.frozen.method) === 'qr';
  const { tender, shown: shownQr } = usePartyDepositQr({
    party,
    stationId: station?.stationId ?? null,
    frozen: deposit.frozen,
    active: qrFrozen,
    press: deposit.qrIds,
    onPress: (ids) => onUpdate((d) => (d.qrIds === ids ? d : { ...d, qrIds: ids })),
    record: (ids) => (deposit.frozen ? takeDeposit(deposit.frozen, ids) : Promise.resolve({ recorded: false, retry: false })),
    onRecorded: (amount) => onUpdate(recordedNow(amount)),
    onRefused: () => onUpdate((d) => ({ ...d, qrIds: null, qrPayment: null, stage: 'form' })),
  });
  // The QR the customer display shows while it waits; none once it is paid, cancelled or expired.
  const attempt = tender.state.attempt;
  const qrShown = qrFrozen && attempt !== null && tender.state.phase !== 'complete' && Boolean(tender.display.qrPayload || tender.display.qrImageUrl);
  const qrPayment = qrShown ? JSON.stringify(tender.display) : null;
  useEffect(() => {
    if (!qrFrozen) return;
    const next = qrPayment ? (JSON.parse(qrPayment) as BirthdayDepositState['qrPayment']) : null;
    onUpdate((d) => (JSON.stringify(d.qrPayment) === JSON.stringify(next) ? d : { ...d, qrPayment: next }));
    // Only the QR on screen moves this; the updater reads the deposit as the booking holds it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrFrozen, qrPayment]);
  // Back from a lock with a QR open: the same press again, the same request, so the same QR returns.
  useEffect(() => {
    if (qrFrozen && deposit.qrIds) void tender.submit();
    // Once, when the step comes back on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section
      ref={stepRef}
      aria-label="Take a deposit"
      className="w-full rounded-2xl border bg-card px-4 pt-3 pb-4 flex flex-col gap-3 text-left"
      data-testid="birthday-deposit-step"
    >
      {/* SCRUM-1236 — the heading, and on the form what is paid and what is left, on one row. */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h3 className="flex items-center gap-2 text-[15px] font-bold">
          <PiggyBank className="w-5 h-5 text-primary" />
          Take a deposit
        </h3>
        {deposit.stage === 'form' && (
          <span className="text-[13px] text-muted-foreground">
            Deposit paid so far <span className="font-semibold text-foreground tabular-nums">฿{bahtText(deposit.recordedBaht)}</span> · Still to pay{' '}
            <span className="font-bold text-foreground tabular-nums">฿{bahtText(stillToPay)}</span>
          </span>
        )}
      </div>

      {deposit.stage === 'form' && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="birthday-deposit-amount" className="text-sm font-semibold">Deposit (baht)</Label>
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
              className="h-12 rounded-[12px] bg-card text-lg tabular-nums"
            />
            {/* SCRUM-1200 — the ceiling is the party's whole bill as it stands; at booking that is the package. */}
            <p className="text-xs text-muted-foreground" data-testid="birthday-deposit-ceiling-note">
              {BIRTHDAY_DEPOSIT_CEILING_NOTE}
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-semibold text-muted-foreground">How it was paid</p>
            {methods.length === 0 ? (
              <p className="text-sm text-muted-foreground">This park has no QR, cash, card or bank transfer tender set up.</p>
            ) : (
              // SCRUM-1236 — the ways to pay in one row (four at most to a row).
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(methods.length, 4)}, minmax(0, 1fr))` }}>
                {methods.map((m) => {
                  const Icon = paymentMethodIcon(m.kind);
                  return (
                    <Button
                      key={m.id}
                      type="button"
                      variant={deposit.method === m.id ? 'default' : 'outline'}
                      className="h-12 gap-2 rounded-[12px]"
                      aria-pressed={deposit.method === m.id}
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
            <div className="rounded-[12px] border border-sky-500/30 bg-sky-500/10 px-3 py-2.5" data-testid="birthday-deposit-card-note">
              <p className="text-[13px]">{PARTY_CARD_CONFIRM_HINT}</p>
              <div className="mt-2 space-y-1.5">
                <Label htmlFor="birthday-deposit-card-reference">{CARD_REFERENCE_LABEL}</Label>
                <Input
                  id="birthday-deposit-card-reference"
                  data-testid="birthday-deposit-card-reference"
                  value={deposit.cardReference}
                  maxLength={CARD_REFERENCE_MAX_LENGTH}
                  autoComplete="off"
                  onChange={(e) => set({ cardReference: e.target.value })}
                />
              </div>
            </div>
          )}
          {deposit.method !== '' && !isCash && !isCard && !isQr && (
            <div className="space-y-1.5">
              <Label htmlFor="birthday-deposit-reference">Transfer reference (optional)</Label>
              <Input id="birthday-deposit-reference" value={deposit.reference} maxLength={120} onChange={(e) => set({ reference: e.target.value })} />
            </div>
          )}
          {/* Always said, also before anything is typed: a held button names what it waits for. */}
          {problem && <p className={typed === null ? 'text-xs text-amber-500' : 'text-xs text-muted-foreground'} data-testid="birthday-deposit-problem">{problem}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" className="h-12 px-5 rounded-[12px]" onClick={onClose}>Not now</Button>
            <Button ref={takeRef} className="h-12 px-6 rounded-[12px] font-bold" disabled={problem !== null} onClick={toCollect} data-testid="birthday-deposit-take">
              {typed !== null && deposit.method && !problem
                ? `Take ฿${bahtText(typed)} by ${paymentMethodLabel(deposit.method)}`
                : 'Take deposit'}
            </Button>
          </div>
        </div>
      )}

      {deposit.stage === 'collect' && deposit.frozen && qrFrozen && shownQr && (
        <div className="space-y-4" data-testid="birthday-deposit-qr">
          <PartyDepositQrPanel tender={tender} amount={shownQr.amount} />
          <div className="flex justify-end gap-2">
            <PartyDepositQrActions tender={tender} onBack={() => onUpdate((d) => ({ ...d, qrIds: null, qrPayment: null, stage: 'form' }))} />
          </div>
        </div>
      )}

      {deposit.stage === 'collect' && deposit.frozen && !qrFrozen && (
        <div className="space-y-4">
          <div className="flex flex-col items-center text-center py-2">
            <div className="text-4xl font-black tabular-nums mb-2">฿{bahtText(deposit.frozen.amount)}</div>
            <p className="text-muted-foreground">
              {paymentMethodKind(deposit.frozen.method) === 'cash'
                ? 'Collect the cash from the family, then press Deposit received.'
                : deposit.frozen.slip
                  ? partyCardConfirmCollect(deposit.frozen.slip)
                  : `Check the ${paymentMethodLabel(deposit.frozen.method)} has arrived, then press Deposit received.`}
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" className="h-12 px-5 rounded-[12px] gap-2" disabled={busy} onClick={() => set({ stage: 'form' })}>
              <ArrowLeft className="w-4 h-4" />
              Back
            </Button>
            <Button className="h-12 px-6 rounded-[12px] gap-2 font-bold" disabled={busy} onClick={() => void received()} data-testid="birthday-deposit-received">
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
    </section>
  );
}
