import { useEffect, useState } from 'react';
import { Ban } from 'lucide-react';
import { partyCancelSummaryOf, type PartyCancellationView } from '@oto/shared';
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
import type { PartyBooking } from '@/types';
import { paymentMethodKind, paymentMethodLabel } from '@/lib/payments';
import { satangText } from '@/lib/bahtText';

/**
 * SCRUM-1200 — "CANCEL BOOKING" on the till's party page, and what happens to
 * its deposit (the park's rule of 9 December: a manager decides each time).
 *
 * A party with no deposit taken at the till: a reason, then Cancel booking.
 * A party with deposits taken at the till: a manager (the permission a refund
 * takes) chooses one amount to hand back for the deposits together, from ฿0 to
 * all of them; the rest is kept by the park. The window says in plain words
 * what will happen: how much goes back and how, newest deposit first, and how
 * much the park keeps. Staff without that permission choose the amount they
 * propose and ask a manager from the till (the approval request: the bell and
 * popup in the OTO App); the booking is cancelled, exactly as proposed, only
 * once a manager approves. Or a manager signs in at this till and decides.
 *
 * Small enough for the iPad held sideways (1133 x 660): one column, the
 * reason, the amount and a few lines of what will happen.
 */

export const PARTY_CANCEL_TITLE = 'Cancel booking';
export const PARTY_CANCEL_ASK_MANAGER =
  'This party has a deposit, so a manager decides what happens to it. Choose the amount to propose and ask a manager from the till: the booking is cancelled only once a manager approves. Or ask a manager to sign in at this till.';


const satang = (baht: number) => Math.round(baht * 100);
const baht = (s: number) => `฿${satangText(s)}`;

/** What the manager reads in the bell and popup, and the till shows while it waits. */
export function partyCancelApprovalLabel(party: Pick<PartyBooking, 'title'>, press: { handBack?: number; shownDeposit: number }): string {
  const back = satang(press.handBack ?? 0);
  const deposit = satang(press.shownDeposit);
  return `Cancel ${party.title}: hand back ${baht(back)} of the ${baht(deposit)} deposit, the park keeps ${baht(Math.max(0, deposit - back))}`;
}

/** How a deposit's money goes back, in the till's words. */
export function handBackWords(method: string): string {
  const kind = paymentMethodKind(method);
  if (kind === 'cash') return 'cash, from this till’s drawer';
  if (kind === 'qr') return 'QR, back through the payment gateway';
  return `${paymentMethodLabel(method)}, handed back by hand where it was paid`;
}

/** The deposits taken at the till, newest first, as the money goes back. */
function depositsNewestFirst(party: PartyBooking) {
  return [...(party.partyDeposits ?? [])]
    .sort((a, b) => b.takenAt.localeCompare(a.takenAt))
    .map((d) => ({ amountSatang: satang(d.amount), tender: handBackWords(d.method) }));
}

/**
 * What the window says for a party and an amount typed (whole baht, as text):
 * the deposit taken at the till, the part of the one deposit paid elsewhere,
 * whether the amount may be sent, and the lines of what will happen.
 */
export function partyCancelWindowOf(party: PartyBooking, handBackText: string) {
  const deposits = depositsNewestFirst(party);
  const depositSatang = deposits.reduce((sum, d) => sum + d.amountSatang, 0);
  const typed = handBackText.trim() === '' ? null : Number(handBackText);
  const handBackValid = typed !== null && Number.isInteger(typed) && typed >= 0 && satang(typed) <= depositSatang;
  const said = partyCancelSummaryOf({ depositSatang, handBackSatang: handBackValid ? satang(typed!) : 0, deposits, baht });
  return {
    depositSatang,
    hasDeposit: depositSatang > 0,
    // The rest of the party's one deposit: paid by link or entered in the OTO App, not handed back here.
    elsewhereSatang: Math.max(0, satang(party.deposit ?? 0) - depositSatang),
    typed,
    handBackValid,
    back: said.back,
    kept: said.kept,
  };
}

export interface PartyCancelPress {
  reason: string;
  /** Whole baht; undefined for a party with no deposit taken at the till. */
  handBack?: number;
  /** The deposits taken at the till, together, as the window showed them, in baht. */
  shownDeposit: number;
}

interface Props {
  open: boolean;
  party: PartyBooking;
  /** Whether the account at the till may decide on a deposit (the permission a refund takes). */
  mayDecide: boolean;
  /** Why nothing can be sent from this device, when nothing can. */
  blocker: string | null;
  busy: boolean;
  error: string | null;
  onConfirm: (press: PartyCancelPress) => void;
  /** Staff without the permission: the amount proposed goes to a manager as an approval request. */
  onAskManager: (press: PartyCancelPress) => void;
  onClose: () => void;
}

export function PartyCancelBookingDialog({ open, party, mayDecide, blocker, busy, error, onConfirm, onAskManager, onClose }: Props) {
  const [reason, setReason] = useState('');
  const [handBack, setHandBack] = useState('');
  useEffect(() => {
    if (!open) return;
    setReason('');
    setHandBack('');
  }, [open]);

  const { depositSatang, hasDeposit, elsewhereSatang, typed, handBackValid, back, kept } = partyCancelWindowOf(party, handBack);
  const alreadyCancelled = party.status === 'cancelled';
  const ready = !busy && !blocker && reason.trim() !== '' && (!hasDeposit || handBackValid);
  const asks = hasDeposit && !mayDecide;
  const press = (): PartyCancelPress => ({
    reason: reason.trim(),
    ...(hasDeposit ? { handBack: typed ?? 0 } : {}),
    shownDeposit: depositSatang / 100,
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent className="max-w-md" data-testid="party-cancel-booking">
        <DialogHeader>
          <DialogTitle>{alreadyCancelled ? 'Decide on the deposit' : PARTY_CANCEL_TITLE}</DialogTitle>
          <DialogDescription>
            {alreadyCancelled
              ? `${party.title} was cancelled in the OTO App. Decide what happens to the deposit taken at the till.`
              : `${party.title}: the booking is cancelled in the OTO App, its time is freed on the calendar and no kitchen or bar slip prints for it.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="party-cancel-reason">Reason</Label>
            <Input
              id="party-cancel-reason"
              value={reason}
              maxLength={200}
              disabled={busy}
              onChange={(event) => setReason(event.target.value)}
              autoFocus
            />
            {reason.trim() === '' && <p className="text-xs text-muted-foreground">A reason is required.</p>}
          </div>
          {asks && (
            <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm" role="note" data-testid="party-cancel-ask-manager">
              {`Deposit taken at the till: ${baht(depositSatang)}. ${PARTY_CANCEL_ASK_MANAGER}`}
            </p>
          )}
          {hasDeposit && (
            <div className="space-y-1.5">
              <Label htmlFor="party-cancel-hand-back">
                {asks ? 'Hand back, as proposed to the manager' : 'Hand back'} (of {baht(depositSatang)} deposit taken at the till)
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id="party-cancel-hand-back"
                  inputMode="numeric"
                  value={handBack}
                  disabled={busy}
                  placeholder="0"
                  onChange={(event) => setHandBack(event.target.value.replace(/[^\d]/g, ''))}
                  className="tabular-nums"
                />
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setHandBack('0')}>
                  Nothing
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setHandBack(String(depositSatang / 100))}>
                  All
                </Button>
              </div>
              {typed !== null && !handBackValid && (
                <p className="text-xs text-destructive">At most {baht(depositSatang)}, in whole baht.</p>
              )}
              {handBackValid && (
                <ul className="text-sm space-y-0.5" data-testid="party-cancel-summary">
                  {back.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                  {back.length === 0 && <li>Nothing goes back.</li>}
                  {kept && <li className="font-semibold">{kept}, recorded as the deposit it already is.</li>}
                </ul>
              )}
            </div>
          )}
          {elsewhereSatang > 0 && (
            <p className="text-xs text-muted-foreground">
              {`${baht(elsewhereSatang)} of the deposit was paid by link or entered in the OTO App: it is not handed back here.`}
            </p>
          )}
          {blocker && <p className="text-sm text-destructive">{blocker}</p>}
          {error && (
            <p className="text-sm text-destructive" role="alert" data-testid="party-cancel-error">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Back
          </Button>
          {asks ? (
            <Button disabled={!ready} onClick={() => onAskManager(press())} data-testid="party-cancel-ask-manager-send">
              {busy ? 'Cancelling…' : 'Ask a manager'}
            </Button>
          ) : (
            <Button variant="destructive" disabled={!ready} onClick={() => onConfirm(press())}>
              {busy ? 'Cancelling…' : alreadyCancelled ? 'Confirm' : PARTY_CANCEL_TITLE}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** How a slice went back, in the till's words. */
function sliceWords(s: PartyCancellationView['slices'][number]): string {
  const tender = paymentMethodLabel(s.methodCode ?? s.method);
  if (s.status === 'failed' && s.fallback === 'cash') return `${tender}: ${s.detail ?? 'hand it back in cash'}`;
  if (s.route === 'cash') return `${tender}, from the drawer`;
  if (s.route === 'gateway_refund') return `${tender}, ${s.status === 'done' ? 'refunded through the payment gateway' : 'refund sent to the payment gateway'}`;
  return `${tender}, handed back by hand where it was paid`;
}

/** SCRUM-1200 — a booking cancelled at the till: Cancelled, what went back, what was kept, who decided and when. */
export function PartyCancellationCard({ cancellation, when }: { cancellation: PartyCancellationView; when: (iso: string) => string }) {
  const c = cancellation;
  return (
    <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm space-y-1" data-testid="party-cancellation">
      <div className="flex items-center gap-2 font-semibold">
        <Ban className="w-4 h-4 text-destructive" />
        Cancelled · {when(c.cancelledAt)}
        {c.cancelledBy ? ` · by ${c.cancelledBy}` : ''}
      </div>
      <div className="text-muted-foreground">Reason: {c.reason}</div>
      {c.depositSatang > 0 && (
        <>
          <div>
            Handed back <span className="font-semibold tabular-nums">฿{satangText(c.handedBackSatang)}</span>
            {c.slices.length > 0 && <> ({c.slices.map((s) => `฿${satangText(s.amountSatang)} ${sliceWords(s)}`).join('; ')})</>}
          </div>
          <div>
            Kept by the park <span className="font-semibold tabular-nums">฿{satangText(c.keptSatang)}</span>
            {c.keptSatang > 0 ? ', kept on cancellation as the deposit paid' : ''}
          </div>
          {c.decidedBy && <div className="text-muted-foreground">Decided by {c.decidedBy}</div>}
        </>
      )}
    </div>
  );
}

