import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { findPaymentMethod } from '@/lib/payments';
import { CASH_SHORT_REFUSAL, isCreditSettlement, paymentStageText as label, type PaymentStageController } from '@/lib/usePaymentStage';
import { NumberKeypad } from './NumberKeypad';
import { PaymentExpiry, PaymentQr } from './PaymentQr';

const format = (amount: number) => (amount / 100).toFixed(2);
/**
 * SCRUM-917 — the party's deposit on its settlement, as the platform names it
 * (`partyDeposit`): "Party deposit", not the ledger's "other".
 */
export const PARTY_DEPOSIT_LABEL = 'Party deposit';
export function paymentSubmitLabel(stage: PaymentStageController, confirmationLabel?: string): string {
  if (stage.busy) return label('pending');
  // S2-14a — credit expected to cover the order: the press needs no tender.
  if (stage.state.outstandingSatang === 0 || stage.creditCoversAll) return label('complete');
  const kind = stage.state.method ? findPaymentMethod(stage.state.method)?.kind : null;
  if (confirmationLabel && (kind === 'cash' || !stage.state.method)) return confirmationLabel;
  if (kind === 'other') return confirmationLabel ?? 'Confirm Payment Received';
  return label(kind === 'cash' ? 'recordCash' : kind === 'qr' ? 'startQr' : kind === 'card' ? 'startCard' : 'selectMethod');
}

/**
 * `fixedAmount` — the screen has already fixed what this tender takes (a pass is
 * paid in one tender; a party's collect step froze its amount), so no part
 * amount is offered here.
 *
 * SCRUM-796 — THE AMOUNT IS THE BALANCE UNLESS STAFF SAY OTHERWISE. A tender
 * takes the whole amount due and no amount is asked for; "Partial payment"
 * (where the amount field stood) opens the field, filled with the amount due
 * for staff to reduce, and "Full amount" closes it again. Cash received starts
 * at the amount being paid — exact cash — so the common case is the method and
 * the button; tapping the field brings the keypad, whose first key replaces
 * the figure instead of adding to it.
 */
export function PaymentTenderPanel({ stage, showSubmit = true, fixedAmount = false, errorShownElsewhere = false }: {
  stage: PaymentStageController; showSubmit?: boolean; fixedAmount?: boolean;
  /** The screen draws `state.error` itself, beside its own Confirm (`StepPayment`'s foot). */
  errorShownElsewhere?: boolean;
}) {
  const { state } = stage;
  const kind = state.method ? findPaymentMethod(state.method)?.kind : null;
  // A person answering a gateway QR has no terminal to read: it says what they do have.
  const review = (key: string) => label(state.route === 'gateway' ? `${key}Qr` : key);
  const [field, setField] = useState<'amount' | 'cash' | null>(null);
  // Null until staff type into the open field: it shows the stage's figure, and the first key replaces it.
  const [text, setText] = useState<string | null>(null);
  const [approvalCode, setApprovalCode] = useState('');
  const [tid, setTid] = useState('');
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    setField(null); setText(null); setApprovalCode(''); setTid(''); setNote(''); setChecked(false);
  }, [state.saleId, state.attempt?.id, state.outstandingSatang, state.method]);
  // On an iPad held sideways the methods, the amount and the cash fields fill
  // the screen and the submit (the Shop's and F&B's "Record cash") stood under
  // them: once a method is chosen it is scrolled into view, where it is not
  // already (`nearest`).
  const submitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (showSubmit && state.method) submitRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [showSubmit, state.method]);
  const partial = Boolean(state.partial) && Boolean(stage.setPartial);
  const enter = (next: string) => {
    if (!field || !/^\d*(\.\d{0,2})?$/.test(next)) return;
    const [whole = '', fraction = ''] = next.split('.');
    const amount = Number(whole || 0) * 100 + Number(fraction.padEnd(2, '0'));
    if (!Number.isSafeInteger(amount)) return;
    setText(next);
    if (field === 'cash') stage.setTenderedSatang(amount); else stage.setAmountSatang(amount);
  };
  const chooseField = (next: 'amount' | 'cash') => {
    if (field === next) return;
    setField(next); setText(null);
  };
  const choosePartial = (on: boolean) => {
    stage.setPartial?.(on);
    setText(null);
    setField(on ? 'amount' : null);
  };
  const shown = (which: 'amount' | 'cash', satang: number) => (field === which && text !== null ? text : format(satang));
  const cashShort = kind === 'cash' && state.amountSatang > 0 && state.tenderedSatang < state.amountSatang;
  return <div className="mt-6 space-y-4" data-testid="payment-stage">
    {!stage.online && <p role="alert" className="rounded-xl border border-amber-500/40 p-4">{label('reconnect')}</p>}
    {state.settlements.length > 0 && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
      <p className="font-semibold">{label('recorded')}</p>
      {state.settlements.map((part) => <p key={part.attemptId} className="text-sm">{part.partyDeposit ? PARTY_DEPOSIT_LABEL : isCreditSettlement(part) ? 'Credit' : findPaymentMethod(part.method)?.label ?? part.method} · ฿{format(part.amountSatang)}</p>)}
      <p className="mt-2 font-bold">{label('balance')} ฿{format(state.outstandingSatang)}</p>
    </div>}
    {!fixedAmount && state.method && !stage.locked && state.phase !== 'manual' && state.outstandingSatang > 0 && <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {partial ? <div>
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="payment-part-amount">{label('amount')}</Label>
            <Button type="button" variant="link" size="sm" className="h-auto min-h-0 p-0" data-testid="payment-full-amount"
              onClick={() => choosePartial(false)}>{label('fullAmount')}</Button>
          </div>
          <Input id="payment-part-amount" inputMode="decimal" value={shown('amount', state.amountSatang)}
            onFocus={(event) => { chooseField('amount'); event.currentTarget.select(); }} onChange={(event) => enter(event.target.value)} />
        </div> : stage.setPartial ? <div className="flex items-end">
          <Button type="button" variant="outline" className="w-full" data-testid="payment-partial"
            onClick={() => choosePartial(true)}>{label('partial')}</Button>
        </div> : <div />}
        {kind === 'cash' && <div><Label htmlFor="payment-cash-received">{label('cashReceived')}</Label>
          <Input id="payment-cash-received" inputMode="decimal" value={shown('cash', state.tenderedSatang)}
            onFocus={(event) => { chooseField('cash'); event.currentTarget.select(); }} onChange={(event) => enter(event.target.value)} />
        </div>}
      </div>
      {kind === 'cash' && <p className="text-lg font-bold">{label('change')} ฿{format(Math.max(0, state.tenderedSatang - state.amountSatang))}</p>}
      {cashShort && <p className="text-sm text-muted-foreground" data-testid="payment-cash-short">{CASH_SHORT_REFUSAL}</p>}
      {field && <><NumberKeypad value={text ?? ''} onChange={enter} maxLength={10} />
        <Button type="button" variant="outline" className="w-full h-12" disabled={(text ?? '').includes('.')} onClick={() => enter(`${text || '0'}.`)}>{label('decimalPoint')}</Button></>}
    </div>}
    {state.attempt && <div className="rounded-xl border p-4" data-testid="payment-attempt-status">
      {/* SCRUM-979 — a card the terminal was never asked for is not "declined". */}
      <p className="font-bold">{label(state.notStarted ? 'status.notStarted' : `status.${state.attempt.status}`)}</p>
      <p className="text-sm text-muted-foreground">{state.attempt.provider} · ฿{format(state.attempt.amountSatang)}</p>
      {state.attempt.offline && <p className="mt-2 font-semibold">{label('offlineRecorded')}</p>}
    </div>}
    {(state.qr.qrPayload || state.qr.qrImageUrl) && <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-4 text-center">
      <PaymentQr payload={state.qr.qrPayload} imageUrl={state.qr.qrImageUrl} className="w-48 h-48 mx-auto rounded-lg" />
      <p className="mt-2 font-bold">฿{format(state.attempt?.amountSatang ?? state.amountSatang)} · <PaymentExpiry expiresAt={state.qr.expiresAt} /></p>
      <p className="text-sm text-muted-foreground">{label('timeExpired')}</p>
    </div>}
    {state.phase === 'manual' && <div className="rounded-xl border p-4 space-y-3">
      <p className="font-bold">{label('manualTitle')}</p>
      <Label htmlFor="payment-approval">{label('approval')}</Label><Input id="payment-approval" value={approvalCode} onChange={(event) => setApprovalCode(event.target.value)} maxLength={12} />
      <Label htmlFor="payment-tid">{label('tid')}</Label><Input id="payment-tid" value={tid} onChange={(event) => setTid(event.target.value)} maxLength={32} />
      <Button className="w-full h-14" disabled={!approvalCode.trim() || !tid.trim() || stage.busy || !stage.online}
        onClick={() => { void stage.manual({ approvalCode, tid }); }}>{label('manualRecord')}</Button>
    </div>}
    {state.error && !errorShownElsewhere && <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4" role="alert">{state.error}</div>}
    {state.cancelRefusal && <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4" role="alert" data-testid="payment-cancel-refusal">{state.cancelRefusal}</div>}
    <div className="flex flex-wrap gap-3">
      {state.retryable && <Button variant="outline" disabled={stage.busy || !stage.online} onClick={() => { void stage.retry(); }}>{label('checkAgain')}</Button>}
      {stage.canCancel && <Button variant="outline" data-testid="payment-cancel-qr" onClick={() => { void stage.cancel(); }}>{label('cancelQr')}</Button>}
      {stage.canInquire && <Button variant="outline" onClick={() => { void stage.inquire(); }}>{label('askTerminal')}</Button>}
      {stage.canConfirm && <AlertDialog><AlertDialogTrigger asChild><Button variant="outline">{review('review')}</Button></AlertDialogTrigger>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{review('confirmTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{review('confirmDescription')}</AlertDialogDescription></AlertDialogHeader>
          <Label htmlFor="payment-confirm-note">{label('checkNote')}</Label><Input id="payment-confirm-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} />
          <label className="flex gap-2 items-center"><input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />{review('checkBox')}</label>
          <AlertDialogFooter><AlertDialogCancel>{label('back')}</AlertDialogCancel>
            <AlertDialogAction disabled={!checked || !note.trim()} onClick={() => { void stage.confirm(false, { note }); }}>{label('noMoney')}</AlertDialogAction>
            <AlertDialogAction disabled={!checked || !note.trim()} onClick={() => { void stage.confirm(true, { note }); }}>{label('moneyTaken')}</AlertDialogAction>
          </AlertDialogFooter></AlertDialogContent></AlertDialog>}
    </div>
    {showSubmit && <Button ref={submitRef} className="w-full h-16 text-xl font-bold" disabled={!stage.canSubmit} onClick={() => { void stage.submit(); }}>{paymentSubmitLabel(stage)}</Button>}
  </div>;
}
