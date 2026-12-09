import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PartyBooking, PartyPaymentMethod } from '@/types';
import { PARTY_TENDER_HINT, startPartyDepositTenderOnPlatform, type PartyWriteIds } from '@/api/parties';
import { bahtText } from '@/lib/bahtText';
import { partyTenderShown, usePartyTender } from '@/lib/usePartyTender';
import type { PaymentStageController } from '@/lib/usePaymentStage';
import { PaymentTenderPanel, paymentSubmitLabel } from '@/components/till/PaymentTenderPanel';
import type { PartyDepositConfirmation } from './PartyDepositModal';

/** What "Take deposit" froze for a deposit: the amount and tender, and the deposit the page showed, in baht. */
export interface PartyDepositFrozen {
  amount: number;
  method: PartyPaymentMethod;
  deposit: number;
}

interface PartyDepositQrOptions {
  party: PartyBooking;
  stationId: string | null | undefined;
  /** What "Take deposit" froze, or null before it. */
  frozen: PartyDepositFrozen | null;
  /** The QR is the tender on screen: the collect step of a QR deposit. */
  active: boolean;
  /** The staff lock is up: a QR waiting for its answer is not polled meanwhile. */
  paused?: boolean;
  /** The gateway confirmed the money: the deposit the platform recorded, read back under the ids the QR was opened with. */
  record: (ids: PartyWriteIds) => Promise<PartyDepositConfirmation>;
  onRecorded: (amount: number) => void;
  onRefused: () => void;
  /** A QR this collect step opened before its screen went away (a lock), kept by the caller (`usePartyTender`'s `press`). */
  press?: PartyWriteIds | null;
  onPress?: (ids: PartyWriteIds | null) => void;
}

/**
 * SCRUM-1200 — A QR DEPOSIT: the same collection a party balance's QR takes
 * (`usePartyTender`, the payment step's panel, the customer display's QR),
 * opened as a deposit. Nothing is recorded until the gateway confirms the
 * money; then the platform has recorded the deposit and the record call reads
 * it back under the same ids. A cancel or an expiry records nothing. The deposit
 * window (`PartyDepositModal`) and the Booked step of the birthday booking in
 * the till (`BirthdayDepositStep`) both take a QR deposit through this one piece.
 */
export function usePartyDepositQr({ party, stationId, frozen, active, paused, record, onRecorded, onRefused, press, onPress }: PartyDepositQrOptions) {
  const tender = usePartyTender({
    scope: `party-deposit:${party.id}:${frozen ? `${frozen.method}:${frozen.amount}:${frozen.deposit}` : 'none'}`,
    active,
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
    record: async (press) => (frozen ? record(press.ids) : { recorded: false, retry: false }),
    onRecorded,
    onRefused,
    ...(press !== undefined ? { press } : {}),
    ...(onPress ? { onPress } : {}),
  });
  // Staff cannot leave a QR that is waiting for its answer, as at the ticket till.
  const collecting = active && tender.locked;
  const shown = active && frozen ? partyTenderShown(tender, frozen.amount, frozen.method) : null;
  return { tender, collecting, shown };
}

/** The QR on the staff screen while it waits: the amount, the hint, and the payment step's own panel. */
export function PartyDepositQrPanel({ tender, amount }: { tender: PaymentStageController; amount: number }) {
  return (
    <div className="flex flex-col items-center text-center py-2">
      <div className="text-4xl font-black tabular-nums mb-2">฿{bahtText(amount)}</div>
      <p className="text-muted-foreground mb-3">{PARTY_TENDER_HINT.qr}</p>
      <div className="w-full text-left">
        <PaymentTenderPanel stage={tender} showSubmit={false} fixedAmount />
      </div>
    </div>
  );
}

/** The QR's two buttons: Cancel QR while it may be cancelled (else Back to the form), and Show QR. */
export function PartyDepositQrActions({ tender, onBack }: { tender: PaymentStageController; onBack: () => void }) {
  return (
    <>
      <Button
        variant="outline"
        className="gap-2"
        disabled={!tender.canBack && !tender.canCancel}
        onClick={() => {
          if (tender.canCancel) void tender.cancel();
          else onBack();
        }}
        data-testid="party-deposit-qr-back"
      >
        <ArrowLeft className="w-4 h-4" />
        {tender.canCancel ? 'Cancel QR' : 'Back'}
      </Button>
      <Button className="gap-2" disabled={!tender.canSubmit} onClick={() => void tender.submit()} data-testid="party-deposit-qr-show">
        {paymentSubmitLabel(tender)}
      </Button>
    </>
  );
}
