import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Check, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getEnabledPaymentMethods, paymentMethodIcon, paymentMethodKind } from '@/lib/payments';
import type { PaymentMethodKind } from '@/types';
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

// Visual accent per method KIND (the tender list itself is configured in Admin).
const KIND_STYLE: Record<
  PaymentMethodKind,
  { accent: string; ring: string; hover: string; iconBg: string; iconColor: string }
> = {
  cash: {
    accent: 'bg-emerald-500',
    ring: 'border-emerald-500 ring-1 ring-emerald-500 bg-emerald-500/10',
    hover: 'hover:border-emerald-500 hover:bg-emerald-500/5',
    iconBg: 'bg-emerald-500/20',
    iconColor: 'text-emerald-500',
  },
  card: {
    accent: 'bg-blue-500',
    ring: 'border-blue-500 ring-1 ring-blue-500 bg-blue-500/10',
    hover: 'hover:border-blue-500 hover:bg-blue-500/5',
    iconBg: 'bg-blue-500/20',
    iconColor: 'text-blue-500',
  },
  qr: {
    accent: 'bg-violet-500',
    ring: 'border-violet-500 ring-1 ring-violet-500 bg-violet-500/10',
    hover: 'hover:border-violet-500 hover:bg-violet-500/5',
    iconBg: 'bg-violet-500/20',
    iconColor: 'text-violet-500',
  },
  other: {
    accent: 'bg-slate-500',
    ring: 'border-slate-400 ring-1 ring-slate-400 bg-slate-400/10',
    hover: 'hover:border-slate-400 hover:bg-slate-400/5',
    iconBg: 'bg-slate-400/20',
    iconColor: 'text-slate-300',
  },
};

export function StepPayment({ total, selectedMethod, onSelectMethod, onComplete, onBack, notice, busy, busyLabel, unpriced, pricePending, priceUnavailable, nothingToPay, paymentStage, fixedAmount, holdControls, stickyFoot = true, saveRefusal = null }: StepPaymentProps) {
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

  return (
    /* On an iPad held sideways (under 760px tall) the amount and the method
       tiles are drawn tighter, so Hold sale stands above the foot on the first
       view at 744; below that (660) it is reached by the step's own scroll,
       which keeps a foot's height clear at its end (`scroll-pb-28`), so a
       control scrolled to is never left under Back and Confirm. 1440 x 900
       is as before. */
    <div data-testid="payment-step" className={`@container flex flex-col min-w-0 w-full h-full overflow-y-auto animate-in fade-in slide-in-from-right-4 duration-300${stickyFoot ? ' md:max-xl:scroll-pb-28' : ''}`}>
      <div className={`mb-4 @xl:mb-8 text-center${stickyFoot ? ' [@media(max-height:760px)]:@xl:mb-3' : ''}`}>
        <h2 className={`text-4xl font-bold tracking-tight mb-2${stickyFoot ? ' [@media(max-height:760px)]:text-3xl [@media(max-height:760px)]:mb-1' : ''}`}>Amount Due</h2>
        <div className={`text-5xl sm:text-6xl break-words font-black text-primary${stickyFoot ? ' [@media(max-height:760px)]:sm:text-5xl' : ''}`}>{amountUnavailable ? '—' : balanceUnread ? '—' : `฿${bahtText(total)}`}</div>
      </div>

      {free ? (
        <Card className="p-6 border-primary/40 bg-primary/5" data-testid="no-payment-needed">
          <div className="flex items-center gap-4">
            <div className="h-14 w-14 rounded-full bg-primary/20 text-primary flex items-center justify-center shrink-0">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-xl font-bold">No payment needed</h3>
              <p className="text-muted-foreground">
                This sale is fully covered — nothing to collect.
              </p>
            </div>
          </div>
        </Card>
      ) : (
        <>
          <h3 className="text-xl font-bold mb-4">Select Payment Method</h3>
          {/* SCRUM-882 — the tiles follow the PANEL's width (`@container` on
              the step), as the customer-type cards do, not the window's: in
              the split till view the panel is ~310px on a 1440px screen, and
              three `sm:` tiles there broke "PromptPay", even "Cash", mid-word
              and pushed Confirm below the window. Below `@xl` they are the
              phone's two columns and sizes; from `@xl` (576px, where three
              prototype tiles hold "PromptPay" and "Наличные" whole) the
              prototype's row. Labels wrap only between words. Below `@xl`
              the amount's margin, Back's width and Confirm's padding and type
              tighten too, so Confirm reads on two lines and stays on screen
              at 1440x900. */}
          <div
            className={cn('grid gap-3 @xl:gap-4', methods.length > 1 ? 'grid-cols-2' : 'grid-cols-1',
              methods.length >= 4 ? '@3xl:grid-cols-4' : methods.length === 3 ? '@xl:grid-cols-3' : '')}
          >
            {methods.map((m) => {
              const Icon = paymentMethodIcon(m.kind);
              const style = KIND_STYLE[m.kind] ?? KIND_STYLE.other;
              const selected = selectedMethod === m.id;
              return (
                <Card
                  key={m.id}
                  className={cn(
                    'relative min-w-0 flex flex-col items-center justify-center p-3 @xl:p-6 cursor-pointer transition-all',
                    stickyFoot && '[@media(max-height:760px)]:@xl:p-3',
                    selected ? style.ring : style.hover
                  )}
                  onClick={() => { if (paymentStage?.locked || amountUnavailable) return; paymentStage?.selectMethod(m.id); onSelectMethod(m.id); }}
                  aria-disabled={paymentStage?.locked || busy || amountUnavailable}
                >
                  {selected && (
                    <div className={cn('absolute top-3 right-3 w-7 h-7 rounded-full flex items-center justify-center text-foreground', style.accent)}>
                      <Check className="w-4 h-4" />
                    </div>
                  )}
                  <div className={cn('h-14 w-14 @xl:h-20 @xl:w-20 rounded-full flex items-center justify-center mb-3 @xl:mb-4',
                    stickyFoot && '[@media(max-height:760px)]:@xl:h-14 [@media(max-height:760px)]:@xl:w-14 [@media(max-height:760px)]:@xl:mb-2', style.iconBg)}>
                    <Icon className={cn('h-10 w-10', style.iconColor)} />
                  </div>
                  <h3 className="max-w-full text-center text-lg @xl:text-2xl font-bold">{m.label}</h3>
                </Card>
              );
            })}
          </div>

          {isQrPending && !paymentStage && (
            <div className="mt-6 rounded-xl border border-violet-500/30 bg-violet-500/10 p-4 text-sm text-muted-foreground">
              <span className="font-bold text-foreground">QR shown to customer.</span> Confirm once the
              gateway reports the payment as received.
            </div>
          )}
        </>
      )}

      {pricePending && (priceUnavailable
        ? <div role="alert" className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4" data-testid="voucher-price-unavailable">{voucherPriceUnavailableLine(priceUnavailable)}</div>
        : <p role="status" className="mb-4 text-sm text-muted-foreground">Waiting for the voucher price...</p>)}
      {notice}
      {paymentStage && !amountUnavailable && <PaymentTenderPanel stage={paymentStage} showSubmit={false} {...(fixedAmount ? { fixedAmount } : {})} {...(stickyFoot ? { errorShownElsewhere: true } : {})} />}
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
      <div className={`mt-auto pt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4${stickyFoot
        ? ' md:@max-xl:sticky md:@max-xl:bottom-0 md:@max-xl:z-10 md:@max-xl:pb-1 md:@max-xl:bg-background md:@max-xl:bg-linear-to-b md:@max-xl:from-card/30 md:@max-xl:to-card/30'
          + ' md:max-xl:sticky md:max-xl:bottom-0 md:max-xl:z-10 md:max-xl:pb-1 md:max-xl:bg-background md:max-xl:bg-linear-to-b md:max-xl:from-card/30 md:max-xl:to-card/30'
        : ''}${footRefusal ? ' flex-wrap' : ''}`}>
        {/* While a gateway QR is pending, Back is the way out of it: the QR is
            cancelled and this step stays, back at "Select Payment Method". */}
        <Button variant="outline" size="lg" className="w-full sm:w-24 @xl:w-32 shrink-0 h-16"
          onClick={paymentStage?.canCancel ? () => { void paymentStage.cancel(); } : onBack}
          disabled={busy || (paymentStage && !paymentStage.canBack && !paymentStage.canCancel)}>
          Back
        </Button>
        <Button
          size="lg"
          className="min-w-0 sm:flex-1 min-h-16 h-auto py-3 px-4 @xl:px-8 whitespace-normal text-lg @xl:text-xl font-bold"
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
