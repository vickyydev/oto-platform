import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ArrowLeft, Check, CheckCircle2, Wallet } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getEnabledPaymentMethods, paymentMethodIcon, paymentMethodKind } from '@/lib/payments';
import type { PaymentStageController } from '@/lib/usePaymentStage';
import { voucherPriceUnavailableLine } from '@/lib/tillVoucher';
import { PaymentTenderPanel, paymentSubmitLabel } from './PaymentTenderPanel';
import { bahtText } from '@/lib/bahtText';

interface StepPaymentProps {
  total: number;
  selectedMethod: string | null;
  onSelectMethod: (method: string) => void;
  onComplete: () => void;
  onBack: () => void;
  /**
   * S2-09a: what the platform said about writing this sale — the "saving…" line
   * and, when it fails, the panel that says so and offers Try again. It is
   * rendered inside the step rather than beside it so the approved layout keeps
   * its scroll and its footer.
   */
  notice?: ReactNode;
  /** A write is in flight: the confirm button must not start a second attempt. */
  busy?: boolean;
  /** What the button says while busy. Defaults to the sale being saved. */
  busyLabel?: string;
  /**
   * A line in this cart is priced at a tier nobody has set a price for, so
   * `total` is the ฿0 that stands in for the missing price (SCRUM-316).
   *
   * The staff half of the same moment the customer display guards: "Amount Due
   * ฿0" beside a panel that says no price is set. Dashed while it holds, and
   * Confirm shut with it.
   *
   * Like the display's, a second lock rather than the first: three routes set
   * this step without passing the order panel's Pay button and none of them
   * asks whether the cart is priced, but `TicketCard` refuses a tier it cannot
   * price, so no such line reaches the cart today. Callers that price their own
   * carts (the party tab) leave it unset and nothing changes for them.
   */
  unpriced?: boolean;
  /** SCRUM-807: the voucher price is not back; no amount may be collected yet. */
  pricePending?: boolean;
  /**
   * SCRUM-847 — WHY THE VOUCHER PRICE IS NOT COMING, when nothing is on its
   * way: the platform's own refusal, what it said when it failed, or "Vouchers
   * can only be redeemed online" when nothing answered (`voucherUnpricedReason`,
   * the sentence the voucher's card carries). Null or unset while the platform
   * is still being asked, and the line then says the step is waiting.
   *
   * The price is asked again when the order changes, never on a timer and not
   * by coming back to this step, so the line names the two ways out.
   */
  priceUnavailable?: string | null;
  /**
   * THE SALE OWES NOTHING (L38) — a voucher took it to ฿0, or it is a hand-over
   * prize or a free item on its own. There is no tender to choose, so the
   * method grid gives way to "No payment needed" and the button closes the sale
   * without one: the restaurant till's rule for a ฿0 order (`FnbPayment`).
   * Set by the ticket till from the platform's figure; callers that leave it
   * unset keep the grid at every total.
   */
  nothingToPay?: boolean;
  paymentStage?: PaymentStageController;
  /** SCRUM-732 — this sale is paid in one tender: no part amount is offered. */
  fixedAmount?: boolean;
  /**
   * SCRUM-774 — the ticket till's "Hold sale" and "Save as partly paid"
   * (`HoldSaleButtons`), drawn above Back and Confirm. Callers without Held
   * sales leave it unset and nothing changes for them.
   */
  holdControls?: ReactNode;
  /**
   * SCRUM-1236 — drawn at the right of the step's title row, where the owner's
   * design puts Hold sale (the counter till passes its compact Hold buttons
   * here instead of `holdControls`).
   */
  headerActions?: ReactNode;
  /**
   * SCRUM-884 — Back and Confirm stay at the panel's foot in the split view
   * (the counter till's column under @xl, below). Only the counter till's
   * column turns this on: the party modals draw this step in their own
   * `max-w-md` frame, under @xl at every window, and pass false so their
   * footer is the prototype's row, static and unpainted. Defaults to on.
   */
  stickyFoot?: boolean;
  /**
   * Why the sale could not be saved when this step opened (the till's stock
   * check refused the cart). Drawn with the payment's own refusal, beside
   * Back and Confirm, where staff are looking.
   */
  saveRefusal?: string | null;
}

/**
 * SCRUM-1236 — THE METHOD TILES AS THE OWNER'S DESIGN DRAWS THEM, from the
 * step's @xl (a panel 576px wide and more): before a method is chosen, tall
 * tiles with the icon over the name; once one is chosen, a row of 64px tiles
 * with the icon beside the name and a tick on the chosen one. One accent for
 * every kind, the till's own colour. Under @xl (the split view's panel, the
 * phone, the party modals) the tiles stand as before: two columns, the icon
 * over the name, names whole (SCRUM-882).
 */
const TILE = 'relative min-w-0 flex flex-col items-center justify-center gap-2 p-3 rounded-[14px] border bg-card shadow-none cursor-pointer transition-all';
const TILE_OPEN = '@xl:h-[120px] @xl:gap-2.5';
const TILE_ROW = '@xl:h-16 @xl:flex-row @xl:gap-2.5 @xl:py-2';
const TILE_CHOSEN = 'border-[1.5px] border-primary bg-primary/10';

export function StepPayment({ total, selectedMethod, onSelectMethod, onComplete, onBack, notice, busy, busyLabel, unpriced, pricePending, priceUnavailable, nothingToPay, paymentStage, fixedAmount, holdControls, headerActions, stickyFoot = true, saveRefusal = null }: StepPaymentProps) {
  const methods = getEnabledPaymentMethods();
  if (paymentStage) {
    selectedMethod = paymentStage.state.method;
    total = paymentStage.state.outstandingSatang / 100;
    busy = busy || paymentStage.busy;
  }
  const isQrPending = !!selectedMethod && paymentMethodKind(selectedMethod) === 'qr';
  // Only a priced ฿0 owes nothing: an unpriced cart's ฿0 stands in for a
  // missing price and keeps Confirm shut.
  const amountUnavailable = unpriced || pricePending;
  // SCRUM-902 — a resumed sale's balance not read yet: a dash, never ฿0 or
  // "No payment needed" for the moment before the platform answers.
  const balanceUnread = Boolean(paymentStage?.recovering);
  const free = Boolean(paymentStage ? total === 0 : nothingToPay) && !balanceUnread && !amountUnavailable && total === 0;
  /**
   * THE ANSWER TO CONFIRM, BESIDE CONFIRM. On an iPad held sideways the foot
   * stays put while the tender scrolls under it, and a refusal drawn in the
   * tender ("Cannot complete sale — stock too low: …") landed below the
   * screen: staff pressed Confirm and saw nothing happen. With the foot kept
   * (`stickyFoot`) the payment's refusal is drawn in the foot, over Back and
   * Confirm, and the tender leaves it out.
   */
  const footRefusal = stickyFoot && paymentStage ? (paymentStage.state.error ?? saveRefusal) : null;

  const chosen = Boolean(selectedMethod);
  const chosenLabel = selectedMethod ? methods.find((m) => m.id === selectedMethod)?.label ?? null : null;

  return (
    /* On an iPad held sideways (under 760px tall) the amount and the method
       tiles are drawn tighter, so Hold sale stands above the foot on the first
       view at 744; below that (660) it is reached by the step's own scroll,
       which keeps a foot's height clear at its end (`scroll-pb-28`), so a
       control scrolled to is never left under Back and Confirm. 1440 x 900
       is as before.
       SCRUM-1236 — the owner's design: a title row ("Payment", the chosen
       method, the till's Hold sale at its right), Amount Due in a card, the
       method tiles, then the tender; Back and Confirm stay at the foot. */
    <div data-testid="payment-step" className={`@container flex flex-col min-w-0 w-full h-full overflow-y-auto animate-in fade-in slide-in-from-right-4 duration-300${stickyFoot ? ' md:max-xl:scroll-pb-28' : ''}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 @xl:min-h-9 compact:mb-2">
        <p className="flex min-w-0 items-baseline gap-2.5">
          <span className="text-[22px] font-bold leading-tight">Payment</span>
          {chosenLabel && !free && <span className="ml-1.5 text-sm text-muted-foreground">{chosenLabel}</span>}
        </p>
        {headerActions}
      </div>
      <div className="mb-3 rounded-2xl border bg-card px-[18px] py-3.5 compact:mb-2 compact:py-2.5">
        <h2 className="text-xs font-bold uppercase tracking-[0.5px] text-muted-foreground">Amount Due</h2>
        <div className="mt-0.5 break-words text-[40px] font-extrabold leading-none text-primary tabular-nums compact:text-[32px]">{amountUnavailable ? '—' : balanceUnread ? '—' : `฿${bahtText(total)}`}</div>
      </div>

      {free ? (
        <Card className="rounded-2xl p-5 border-primary/40 bg-primary/5 shadow-none" data-testid="no-payment-needed">
          <div className="flex items-center gap-4">
            <div className="h-12 w-12 rounded-full bg-primary/20 text-primary flex items-center justify-center shrink-0">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-bold">No payment needed</h3>
              <p className="text-muted-foreground">
                This sale is fully covered — nothing to collect.
              </p>
            </div>
          </div>
        </Card>
      ) : (
        <>
          <h3 className={cn('mb-2.5 text-[13px] font-bold uppercase tracking-[0.5px] text-muted-foreground', chosen && 'sr-only')}>Select Payment Method</h3>
          {/* SCRUM-882 — the tiles follow the PANEL's width (`@container` on
              the step), as the customer-type cards do, not the window's: in
              the split till view the panel is ~310px on a 1440px screen, and
              three `sm:` tiles there broke "PromptPay", even "Cash", mid-word
              and pushed Confirm below the window. Below `@xl` they are the
              phone's two columns; from `@xl` (576px, where three tiles hold
              "PromptPay" and "Наличные" whole) the design's row. Labels wrap
              only between words. Below `@xl` Back's width and Confirm's
              padding and type tighten too, so Confirm reads on two lines and
              stays on screen at 1440x900. */}
          <div
            className={cn('grid gap-3 grid-cols-2', chosen ? '@xl:gap-2.5' : '@xl:gap-3', methods.length === 1 && 'grid-cols-1',
              methods.length >= 4 ? '@3xl:grid-cols-4' : methods.length === 3 ? '@xl:grid-cols-3' : '')}
          >
            {methods.map((m) => {
              const Icon = paymentMethodIcon(m.kind);
              const selected = selectedMethod === m.id;
              return (
                <Card
                  key={m.id}
                  className={cn(TILE, chosen ? TILE_ROW : TILE_OPEN, selected ? TILE_CHOSEN : 'hover:border-primary/60')}
                  onClick={() => { if (paymentStage?.locked || amountUnavailable) return; paymentStage?.selectMethod(m.id); onSelectMethod(m.id); }}
                  aria-disabled={paymentStage?.locked || busy || amountUnavailable}
                >
                  {selected && (
                    <div className="absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center bg-primary text-primary-foreground">
                      <Check className="w-3 h-3" strokeWidth={3} />
                    </div>
                  )}
                  <Icon aria-hidden="true" className={cn('h-6 w-6 shrink-0 @xl:h-[22px] @xl:w-[22px]', selected ? 'text-primary' : 'text-muted-foreground')} />
                  <h3 className={cn('max-w-full text-center text-lg font-bold', chosen ? '@xl:text-[15px]' : '@xl:text-base')}>{m.label}</h3>
                </Card>
              );
            })}
          </div>

          {/* SCRUM-1236 — nothing chosen yet: the space the tender takes says what Confirm is waiting for. */}
          {!chosen && !amountUnavailable && (
            <div className="mt-3 hidden flex-1 flex-col items-center justify-center gap-2.5 rounded-2xl border bg-card p-5 text-center @xl:flex" data-testid="payment-no-method">
              <span aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-full bg-background text-muted-foreground/70"><Wallet className="h-6 w-6" /></span>
              <span className="text-[15px] font-bold">No payment method selected</span>
              <span className="text-[13px] text-muted-foreground">Pick one to continue</span>
            </div>
          )}

          {isQrPending && !paymentStage && (
            <div className="mt-6 rounded-xl border border-violet-500/30 bg-violet-500/10 p-4 text-sm text-muted-foreground">
              <span className="font-bold text-foreground">QR shown to customer.</span> Confirm once the
              gateway reports the payment as received.
            </div>
          )}
        </>
      )}

      {pricePending && (priceUnavailable
        ? <div role="alert" className="mt-3 mb-4 rounded-[12px] border border-amber-500/40 bg-amber-500/5 p-4" data-testid="voucher-price-unavailable">{voucherPriceUnavailableLine(priceUnavailable)}</div>
        : <p role="status" className="mt-3 mb-4 text-sm text-muted-foreground">Waiting for the voucher price...</p>)}
      {notice}
      {paymentStage && !amountUnavailable && <PaymentTenderPanel stage={paymentStage} showSubmit={false} look="till" {...(fixedAmount ? { fixedAmount } : {})} {...(stickyFoot ? { errorShownElsewhere: true } : {})} />}
      {holdControls}

      {/* SCRUM-884 — in the split view at 1440x900 the tender (Partial
          payment, Cash received, Change) under two rows of tiles pushed Back
          and Confirm below the window. On a till screen (`md:`) whose panel is
          under @xl the row stays at the panel's foot while what is above it
          scrolls, on the column's own ground (the background with the
          column's card tint over it). From @xl, on the phone, and in the
          party modals (`stickyFoot={false}`), as before. On an iPad held
          sideways (a window 768 to 1279 wide) the panel is over @xl, but the
          screen is short: a stock or voucher notice pushed Confirm below it,
          so there too the row stays at the foot. */}
      <div className={`mt-auto pt-6 compact:pt-3 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4${stickyFoot
        ? ' md:@max-xl:sticky md:@max-xl:bottom-0 md:@max-xl:z-10 md:@max-xl:pb-1 md:@max-xl:bg-background md:@max-xl:bg-linear-to-b md:@max-xl:from-card/30 md:@max-xl:to-card/30'
          + ' md:max-xl:sticky md:max-xl:bottom-0 md:max-xl:z-10 md:max-xl:pb-1 md:max-xl:bg-background md:max-xl:bg-linear-to-b md:max-xl:from-card/30 md:max-xl:to-card/30'
        : ''}${footRefusal ? ' flex-wrap' : ''}`}>
        {/* While a gateway QR is pending, Back is the way out of it: the QR is
            cancelled and this step stays, back at "Select Payment Method". */}
        <Button variant="outline" size="lg" className="w-full sm:w-24 @xl:w-[84px] shrink-0 h-16 @xl:h-14 compact:h-12 gap-2 rounded-[14px] @xl:px-2 @xl:text-[15px] font-semibold"
          onClick={paymentStage?.canCancel ? () => { void paymentStage.cancel(); } : onBack}
          disabled={busy || (paymentStage && !paymentStage.canBack && !paymentStage.canCancel)}>
          <ArrowLeft aria-hidden="true" className="hidden h-[18px] w-[18px] @xl:block" />
          Back
        </Button>
        <Button
          size="lg"
          className="min-w-0 sm:flex-1 min-h-16 @xl:min-h-14 compact:min-h-12 h-auto py-3 px-4 @xl:px-2 whitespace-normal text-lg @xl:text-[15px] font-bold rounded-[14px]"
          disabled={(paymentStage ? !paymentStage.canSubmit : (!selectedMethod && !free)) || busy || amountUnavailable}
          onClick={paymentStage ? () => { void paymentStage.submit(); } : onComplete}
        >
          {paymentStage ? paymentSubmitLabel(paymentStage, 'Confirm Payment Received') : busy
            ? (busyLabel ?? 'Saving the sale…')
            : free
              ? 'Complete Sale'
              : 'Confirm Payment Received'}
        </Button>
        {/* Drawn first, on a line of its own over Back and Confirm. */}
        {footRefusal && <div role="alert" data-testid="payment-foot-refusal"
          className="order-first basis-full w-full rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm">{footRefusal}</div>}
      </div>
    </div>
  );
}
