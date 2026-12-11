import { useEffect, useRef, useState } from 'react';
import { CARD_REFERENCE_MAX_LENGTH, cardReferenceOf } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { findPaymentMethod } from '@/lib/payments';
import { CASH_SHORT_REFUSAL, isCreditSettlement, paymentStageText as label, type PaymentStageController } from '@/lib/usePaymentStage';
import { NumberKeypad } from './NumberKeypad';
import { QrCode as QrCodeIcon } from 'lucide-react';
import { PaymentExpiry, PaymentExpiryBar, PaymentQr } from './PaymentQr';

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
export function PaymentTenderPanel({ stage, showSubmit = true, fixedAmount = false, errorShownElsewhere = false, look = 'stack' }: {
  stage: PaymentStageController; showSubmit?: boolean; fixedAmount?: boolean;
  /** The screen draws `state.error` itself, beside its own Confirm (`StepPayment`'s foot). */
  errorShownElsewhere?: boolean;
  /**
   * SCRUM-1236 — 'till': the counter till's payment step as the owner's design
   * draws it, from the step's @xl (a panel 576px wide and more): Cash received
   * large beside a keypad that is always there (its first key replaces the
   * figure, as a tapped field's does), "Partial payment" a small link, the
   * change in a green band. Under @xl, and for every other caller ('stack'),
   * the panel is drawn as before. Layout only: the stage, its amounts and its
   * presses are the same either way.
   */
  look?: 'stack' | 'till';
}) {
  const { state } = stage;
  const kind = state.method ? findPaymentMethod(state.method)?.kind : null;
  // A person answering a gateway QR has no terminal to read: it says what they do have.
  const review = (key: string) => label(state.route === 'gateway' ? `${key}Qr` : key);
  const [field, setField] = useState<'amount' | 'cash' | null>(null);
  // Null until staff type into the open field: it shows the stage's figure, and the first key replaces it.
  const [text, setText] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  // SCRUM-1238 — the reference number from the card machine's payment receipt, asked before Confirm.
  const [cardReference, setCardReference] = useState('');
  useEffect(() => {
    setField(null); setText(null); setNote(''); setChecked(false); setCardReference('');
  }, [state.saleId, state.attempt?.id, state.outstandingSatang, state.method]);
  const referenceReady = cardReferenceOf(cardReference) !== null;
  // On an iPad held sideways the methods, the amount and the cash fields fill
  // the screen and the submit (the Shop's and F&B's "Record cash") stood under
  // them: once a method is chosen it is scrolled into view, where it is not
  // already (`nearest`).
  const submitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (showSubmit && state.method) submitRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [showSubmit, state.method]);
  const partial = Boolean(state.partial) && Boolean(stage.setPartial);
  const enter = (next: string, into: 'amount' | 'cash' | null = field) => {
    if (!into || !/^\d*(\.\d{0,2})?$/.test(next)) return;
    const [whole = '', fraction = ''] = next.split('.');
    const amount = Number(whole || 0) * 100 + Number(fraction.padEnd(2, '0'));
    if (!Number.isSafeInteger(amount)) return;
    if (into !== field) setField(into);
    setText(next);
    if (into === 'cash') stage.setTenderedSatang(amount); else stage.setAmountSatang(amount);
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
  const till = look === 'till';
  /** The till's keypad types into the open field, or into Cash received when none is open yet. */
  const padInto = field ?? (till && kind === 'cash' ? 'cash' : null);
  const methodLabel = state.method ? findPaymentMethod(state.method)?.label ?? state.method : '';
  const hasQr = Boolean(state.qr.qrPayload || state.qr.qrImageUrl);
  /** SCRUM-1236 — on the till a PromptPay sale's QR, its status and its Cancel live in one card. */
  const qrCard = till && kind === 'qr' && state.phase !== 'manual'
    && ((!stage.locked && state.outstandingSatang > 0) || hasQr || Boolean(state.attempt));
  const attemptStatus = state.attempt && <div className={till ? 'rounded-[12px] border bg-background px-3 py-2.5' : 'rounded-[12px] border p-4'} data-testid="payment-attempt-status">
    {/* SCRUM-979 — a card the terminal was never asked for is not "declined". */}
    <p className="font-bold">{label(state.notStarted ? 'status.notStarted' : `status.${state.attempt.status}`)}</p>
    <p className="text-sm text-muted-foreground">{state.attempt.provider} · ฿{format(state.attempt.amountSatang)}</p>
    {state.attempt.offline && <p className="mt-2 font-semibold">{label('offlineRecorded')}</p>}
  </div>;
  const reviewDialog = <AlertDialog><AlertDialogTrigger asChild><Button variant="outline">{review('review')}</Button></AlertDialogTrigger>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{review('confirmTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{review('confirmDescription')}</AlertDialogDescription></AlertDialogHeader>
          <Label htmlFor="payment-confirm-note">{label('checkNote')}</Label><Input id="payment-confirm-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} />
          <label className="flex gap-2 items-center"><input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />{review('checkBox')}</label>
          <AlertDialogFooter><AlertDialogCancel>{label('back')}</AlertDialogCancel>
            <AlertDialogAction disabled={!checked || !note.trim()} onClick={() => { void stage.confirm(false, { note }); }}>{label('noMoney')}</AlertDialogAction>
            <AlertDialogAction disabled={!checked || !note.trim()} onClick={() => { void stage.confirm(true, { note }); }}>{label('moneyTaken')}</AlertDialogAction>
          </AlertDialogFooter></AlertDialogContent></AlertDialog>;
  const cancelQr = stage.canCancel && <Button variant="outline" data-testid="payment-cancel-qr" onClick={() => { void stage.cancel(); }}>{label('cancelQr')}</Button>;
  if (till) return <div className="mt-3 space-y-3 @xl:flex @xl:flex-1 @xl:flex-col" data-testid="payment-stage">
    {!stage.online && <p role="alert" className="rounded-[12px] border border-amber-500/40 p-4">{label('reconnect')}</p>}
    {state.settlements.length > 0 && <div className="rounded-2xl border border-emerald-600/30 bg-emerald-500/10 px-4 py-3">
      <p className="font-semibold">{label('recorded')}</p>
      {state.settlements.map((part) => <p key={part.attemptId} className="text-sm">{part.partyDeposit ? PARTY_DEPOSIT_LABEL : isCreditSettlement(part) ? 'Credit' : findPaymentMethod(part.method)?.label ?? part.method} · ฿{format(part.amountSatang)}</p>)}
      <p className="mt-1 font-bold">{label('balance')} ฿{format(state.outstandingSatang)}</p>
    </div>}
    {!fixedAmount && state.method && !stage.locked && state.phase !== 'manual' && state.outstandingSatang > 0 && <div
      className={kind === 'cash' ? 'space-y-3 @xl:grid @xl:flex-1 @xl:grid-cols-[minmax(0,1fr)_var(--numpad)] @xl:gap-3.5 @xl:space-y-0' : 'space-y-3'}>
      <div className="flex min-w-0 flex-col gap-2.5">
        {partial && <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="payment-part-amount" className="text-[13px] font-semibold">{label('amount')}</Label>
            <Button type="button" variant="outline" size="sm" className="h-6 min-h-0 rounded-md bg-background px-2 text-[11px] font-semibold text-primary" data-testid="payment-full-amount"
              onClick={() => choosePartial(false)}>{label('fullAmount')}</Button>
          </div>
          <Input id="payment-part-amount" inputMode="decimal" value={shown('amount', state.amountSatang)}
            className="h-12 rounded-[12px] bg-card text-right text-xl font-bold md:text-xl @xl:h-[52px]"
            onFocus={(event) => { chooseField('amount'); event.currentTarget.select(); }} onChange={(event) => enter(event.target.value)} />
        </div>}
        {kind === 'cash' ? <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="payment-cash-received" className="text-[13px] font-semibold">{label('cashReceived')}</Label>
            {!partial && stage.setPartial && <Button type="button" variant="outline" size="sm" className="h-6 min-h-0 rounded-md bg-background px-2 text-[11px] font-semibold text-primary" data-testid="payment-partial"
              onClick={() => choosePartial(true)}>{label('partial')}</Button>}
          </div>
          <Input id="payment-cash-received" inputMode="decimal" value={shown('cash', state.tenderedSatang)}
            className="h-[60px] rounded-[14px] border-[1.5px] border-primary bg-card px-4 text-right text-[28px] font-bold tabular-nums md:text-[28px]"
            onFocus={(event) => { chooseField('cash'); event.currentTarget.select(); }} onChange={(event) => enter(event.target.value)} />
        </div> : !partial && stage.setPartial && <div className="flex justify-end">
          <Button type="button" variant="outline" size="sm" className="h-7 min-h-0 rounded-md bg-background px-2.5 text-xs font-semibold text-primary" data-testid="payment-partial"
            onClick={() => choosePartial(true)}>{label('partial')}</Button>
        </div>}
        {cashShort && <p className="text-sm text-muted-foreground" data-testid="payment-cash-short">{CASH_SHORT_REFUSAL}</p>}
        {kind === 'cash' && <p className="flex items-center justify-between gap-3 rounded-[14px] border border-emerald-600/25 bg-emerald-500/15 px-4 py-3 text-emerald-800 @xl:mt-auto dark:text-emerald-300">
          <span className="text-sm font-bold">{label('change')}</span>
          <span className="text-[26px] font-extrabold tabular-nums"> ฿{format(Math.max(0, state.tenderedSatang - state.amountSatang))}</span>
        </p>}
      </div>
      {padInto && <div className={field ? 'flex flex-col gap-2' : 'hidden @xl:flex @xl:flex-col @xl:gap-2'}>
        <div className="min-h-0 flex-1"><NumberKeypad size="fill" value={text ?? ''} onChange={(next) => enter(next, padInto)} maxLength={10} /></div>
        <Button type="button" variant="outline" className="h-10 compact:h-9 w-full rounded-[12px] bg-background" disabled={(text ?? '').includes('.')} onClick={() => enter(`${text || '0'}.`, padInto)}>{label('decimalPoint')}</Button>
      </div>}
    </div>}
    {qrCard && <section aria-label="PromptPay QR" className="flex flex-col items-center gap-4 rounded-2xl border bg-card p-4 @xl:flex-1 @xl:flex-row @xl:gap-6 @xl:px-6 @xl:py-5">
      {hasQr ? <div className="flex shrink-0 flex-col items-center gap-2">
        <PaymentQr payload={state.qr.qrPayload} imageUrl={state.qr.qrImageUrl} className="h-48 w-48 rounded-[14px] border bg-white p-2 @xl:h-(--qr) @xl:w-(--qr) @xl:p-3.5" />
      </div> : <div className="flex h-40 w-40 shrink-0 flex-col items-center justify-center gap-2.5 rounded-[14px] border-[1.5px] border-dashed bg-background @xl:h-(--qr) @xl:w-(--qr)">
        <QrCodeIcon aria-hidden="true" className="h-10 w-10 text-muted-foreground/60" />
      </div>}
      <div className="flex w-full min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-[13px] font-bold uppercase tracking-[0.5px] text-muted-foreground">{methodLabel}</span>
          <span className="text-[30px] font-extrabold leading-tight tabular-nums">฿{format(state.attempt?.amountSatang ?? state.amountSatang)}</span>
        </div>
        {attemptStatus}
        {hasQr && state.qr.expiresAt && <div className="flex flex-col gap-1.5">
          <span className="flex items-center justify-between text-xs text-muted-foreground"><span>QR expires in</span><span className="font-bold text-foreground"><PaymentExpiry expiresAt={state.qr.expiresAt} /></span></span>
          <PaymentExpiryBar expiresAt={state.qr.expiresAt} windowMs={state.qr.expiryTimerMs} />
        </div>}
        {hasQr && <p className="text-[13px] leading-snug text-muted-foreground">{label('timeExpired')}</p>}
        {!hasQr && !state.attempt && <p className="text-[13px] leading-snug text-muted-foreground">Press “{paymentSubmitLabel(stage)}” to show the code.</p>}
        {cancelQr && <div>{cancelQr}</div>}
      </div>
    </section>}
    {!qrCard && attemptStatus}
    {state.phase === 'manual' && <div className="space-y-3 rounded-2xl border bg-card p-4 @xl:px-6 @xl:py-5" data-testid="payment-manual-card">
      <p className="font-bold">{label('manualTitle')}</p>
      <p className="text-sm text-muted-foreground">{label('manualHint')}</p>
      <Label htmlFor="payment-card-reference">{label('cardReference')}</Label>
      <Input id="payment-card-reference" data-testid="payment-card-reference" value={cardReference} autoComplete="off" className="h-12 rounded-[12px] bg-card text-lg md:text-lg"
        maxLength={CARD_REFERENCE_MAX_LENGTH} onChange={(event) => setCardReference(event.target.value)} />
      <Button className="h-(--btn) w-full rounded-[14px] text-base font-bold" disabled={stage.busy || !stage.online || !referenceReady} data-testid="payment-manual-confirm"
        onClick={() => { void stage.manual(cardReference); }}>{label('manualRecord')}</Button>
      {!referenceReady && <p className="text-sm text-amber-600 dark:text-amber-400" data-testid="payment-card-reference-needed">{label('cardReferenceNeeded')}</p>}
    </div>}
    {state.error && !errorShownElsewhere && <div className="rounded-[12px] border border-amber-500/40 bg-amber-500/5 p-4" role="alert">{state.error}</div>}
    {state.cancelRefusal && <div className="rounded-[12px] border border-amber-500/40 bg-amber-500/5 p-4" role="alert" data-testid="payment-cancel-refusal">{state.cancelRefusal}</div>}
    {(state.retryable || (stage.canCancel && !qrCard) || stage.canInquire || stage.canConfirm) && <div className="flex flex-wrap gap-3">
      {state.retryable && <Button variant="outline" disabled={stage.busy || !stage.online} onClick={() => { void stage.retry(); }}>{label('checkAgain')}</Button>}
      {!qrCard && cancelQr}
      {stage.canInquire && <Button variant="outline" onClick={() => { void stage.inquire(); }}>{label('askTerminal')}</Button>}
      {stage.canConfirm && reviewDialog}
    </div>}
    {showSubmit && <Button ref={submitRef} className="w-full h-(--btn) rounded-[14px] text-base font-bold @xl:text-lg" disabled={!stage.canSubmit} onClick={() => { void stage.submit(); }}>{paymentSubmitLabel(stage)}</Button>}
  </div>;
  return <div className="mt-6 space-y-4" data-testid="payment-stage">
    {!stage.online && <p role="alert" className="rounded-[12px] border border-amber-500/40 p-4">{label('reconnect')}</p>}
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
    {/* SCRUM-1224 — a card on the counter's own card machine: one Confirm once it shows approved. SCRUM-1238 — with
        the reference number from its payment receipt, required: until it is typed a line says so under Confirm.
        The platform records who confirmed it and when. Offline, the reconnect line above says why it waits. */}
    {state.phase === 'manual' && <div className="rounded-xl border p-4 space-y-3" data-testid="payment-manual-card">
      <p className="font-bold">{label('manualTitle')}</p>
      <p className="text-sm text-muted-foreground">{label('manualHint')}</p>
      <Label htmlFor="payment-card-reference">{label('cardReference')}</Label>
      <Input id="payment-card-reference" data-testid="payment-card-reference" value={cardReference} autoComplete="off"
        maxLength={CARD_REFERENCE_MAX_LENGTH} onChange={(event) => setCardReference(event.target.value)} />
      <Button className="w-full h-14" disabled={stage.busy || !stage.online || !referenceReady} data-testid="payment-manual-confirm"
        onClick={() => { void stage.manual(cardReference); }}>{label('manualRecord')}</Button>
      {!referenceReady && <p className="text-sm text-amber-600 dark:text-amber-400" data-testid="payment-card-reference-needed">{label('cardReferenceNeeded')}</p>}
    </div>}
    {state.error && !errorShownElsewhere && <div className="rounded-[12px] border border-amber-500/40 bg-amber-500/5 p-4" role="alert">{state.error}</div>}
    {state.cancelRefusal && <div className="rounded-[12px] border border-amber-500/40 bg-amber-500/5 p-4" role="alert" data-testid="payment-cancel-refusal">{state.cancelRefusal}</div>}
    <div className="flex flex-wrap gap-3">
      {state.retryable && <Button variant="outline" disabled={stage.busy || !stage.online} onClick={() => { void stage.retry(); }}>{label('checkAgain')}</Button>}
      {stage.canCancel && <Button variant="outline" data-testid="payment-cancel-qr" onClick={() => { void stage.cancel(); }}>{label('cancelQr')}</Button>}
      {stage.canInquire && <Button variant="outline" onClick={() => { void stage.inquire(); }}>{label('askTerminal')}</Button>}
      {stage.canConfirm && reviewDialog}
    </div>
    {showSubmit && <Button ref={submitRef} className="w-full h-16 text-xl font-bold" disabled={!stage.canSubmit} onClick={() => { void stage.submit(); }}>{paymentSubmitLabel(stage)}</Button>}
  </div>;
}
