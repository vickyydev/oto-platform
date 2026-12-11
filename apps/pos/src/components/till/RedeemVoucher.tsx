import { useEffect, useState, type ReactNode } from 'react';
import { boothStaffLabel } from '@oto/shared';
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Ban, CheckCircle2, Gift, Printer, ShieldX, Ticket, Trash2, Wallet, X } from 'lucide-react';
import {
  vouchersApi,
  type IssuableDefinition,
  type IssuedVoucher,
  type VoucherCredit,
  type VoucherView,
} from '@/api/vouchers';
import { useManagerApproval } from '@/lib/managerApproval';
import { ManagerApprovalDialog } from '@/components/till/ManagerApprovalDialog';
import type { QuotedVoucher } from '@/api/sales';
import type { AppliedDiscount } from '@/components/shared/DiscountOrVoucherWindow';
import {
  RECENT_SALE_MS,
  formatVoucherStamp,
  unsupportedVoucherMessage,
  type HeldVoucher,
  type RungUpSale,
  type VoucherRefusal,
} from '@/lib/tillVoucher';

/**
 * S2-10b (SCRUM-207) — THE LUCKY WHEEL VOUCHER IN THE ORDER PANEL.
 *
 * Five pieces, each in the panel's own clothes and nothing new:
 *
 *   - the Redeem voucher entry — the promo code box's row, field and button,
 *     directly under it (`components/till/OrderSummary.tsx`): a code typed
 *     off the slip, the owner's fallback while there is no scanner;
 *   - the voucher card — the applied-code row's emerald, carrying what the
 *     voucher is and what to hand over or take off, in the platform's words,
 *     with where and when it was printed, by whom, and until when it is good;
 *   - the voucher's line — the prototype's own free-item row (Gift, ฿0), for
 *     the item a free-item voucher puts on the bill and for the prize a
 *     hand-over voucher is;
 *   - the refusal — the panel's notice box, in the promo box's rose, with the
 *     platform's own sentence (`TillRefusalNotice`, which also says why the
 *     till's Cancel could not void a sale). When the voucher is on an unpaid
 *     sale left at this till, it also shows that sale and the offer to void
 *     it (`RungUpSaleOffer`);
 *   - the used note — one emerald line on the confirmation.
 *
 * None of them decides anything. What a voucher is, what it is worth and
 * whether it can be used are the platform's answers (`lib/tillVoucher.ts`).
 */

/** Booth, when printed and until when — as the lookup answered. */
export function voucherProvenance(view: VoucherView): string[] {
  const parts: string[] = [];
  if (view.issuedBooth) parts.push(view.issuedBooth.name);
  parts.push(`printed ${formatVoucherStamp(view.issuedAt, { time: true })}`);
  parts.push(view.expiresAt ? `valid until ${formatVoucherStamp(view.expiresAt)}` : 'never expires');
  return parts;
}

/**
 * Who the slip names, the way its Staff line names them, so the counter can
 * hold the card against the paper: a booth slip's roster label ("Tom and
 * Jerry", SCRUM-694), else the account that issued it at a counter
 * (`boothStaffLabel`: "Nok (S-7KMQ)"). A booth slip with nobody on that day's
 * roster still printed — nobody on the roster never stops the wheel — and
 * the card says so rather than leaving the line out.
 */
export function voucherPrintedBy(view: VoucherView): string {
  const label = view.staffLabel?.trim();
  if (label) return `Printed by ${label}`;
  const who = view.issuedBy ? boothStaffLabel(view.issuedBy.name, view.issuedBy.code) : null;
  return who ? `Printed by ${who}` : 'Printed by: unattributed';
}

/**
 * SCRUM-1040 — a hand-over prize whose stock item the count says is empty at
 * this park (the Mystery Box): the warning staff read on the card. The count
 * can be behind the shelf and the family has won it, so it is a warning and
 * never a refusal — the prize is still rung up and handed over, and the
 * platform records what the count did not hold. Null when the count holds one,
 * and for every voucher that takes nothing off a shelf.
 */
export function prizeStockWarning(view: Pick<VoucherView, 'effect' | 'prizeStock'>): string | null {
  const stock = view.prizeStock;
  if (view.effect.type !== 'hand_over' || !stock || stock.available > 0) return null;
  return `Out of stock: the count says no ${stock.name} is left. You can still hand it over.`;
}

/** Whole baht, as the panel prints every other figure. */
const baht = (satang: number): string => `฿${Math.round(satang) / 100}`;

interface RedeemVoucherEntryProps {
  /** Resolves true when the voucher went on the cart — the field is then cleared. */
  onRedeem: (code: string) => Promise<boolean>;
  /**
   * The code of the voucher on the cart, when one is (SCRUM-430). The field
   * clears when a voucher lands by any road: the offer on a refusal voids the
   * unpaid sale and then holds the voucher without passing through
   * `onRedeem`, and the code it was typed with was staying in the box.
   */
  heldCode?: string | null;
  busy?: boolean;
  disabled?: boolean;
}

export function UnsupportedVoucherAlert({ refusal, onDismiss }: { refusal: VoucherRefusal | null; onDismiss: () => void }) {
  if (refusal?.code !== 'UNSUPPORTED_VOUCHER_INPUT') return null;
  return <AlertDialog open onOpenChange={open => { if (!open) onDismiss(); }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Voucher not accepted</AlertDialogTitle>
        <AlertDialogDescription>{refusal.message}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter><AlertDialogAction>Back to sale</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

/** The typed entry, under the promo code box and built like it. */
export function RedeemVoucherEntry({ onRedeem, heldCode, busy, disabled }: RedeemVoucherEntryProps) {
  const [input, setInput] = useState('');
  useEffect(() => {
    if (heldCode) setInput('');
  }, [heldCode]);
  const redeem = () => {
    const code = input.trim();
    if (!code || busy || disabled) return;
    void onRedeem(code).then((held) => {
      if (held || unsupportedVoucherMessage(code)) setInput('');
    });
  };
  return (
    <div className="flex gap-2">
      <input
        type="text"
        value={input}
        onChange={(e) => setInput(e.target.value.toUpperCase())}
        onKeyDown={(e) => {
          if (e.key === 'Enter') redeem();
        }}
        placeholder="Voucher code…"
        aria-label="Redeem voucher"
        data-reads-scans
        autoComplete="off"
        spellCheck={false}
        className="flex-1 h-9 rounded-xl border border-foreground/10 bg-black/20 px-3 text-sm font-mono uppercase tracking-wide placeholder:normal-case placeholder:tracking-normal text-foreground placeholder:text-foreground/30 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-colors"
        disabled={disabled}
      />
      <Button
        size="sm"
        variant="outline"
        className="h-9 px-3 shrink-0"
        disabled={disabled || busy || !input.trim()}
        onClick={redeem}
      >
        {busy ? 'Checking…' : 'Redeem'}
      </Button>
    </div>
  );
}

interface VoucherCardProps {
  held: HeldVoucher;
  /** The quote's answer for this voucher; null while the platform has not priced it. */
  quoted: QuotedVoucher | null;
  busy?: boolean;
  /** Absent once the sale is rung up: the voucher then goes only with a void. */
  onRemove?: () => void;
  /**
   * Why the platform's figure is not on the card: the platform's own refusal
   * of the quote in its words, or — only when the till is offline or nothing
   * answered — that it could not be asked. A voucher's value is only ever the
   * platform's, so the card never guesses one.
   */
  note?: string | null;
  /** Said in place of the platform's line under the prize name (a Golden Ticket on a campaign redeem). */
  summary?: string;
}

/**
 * The figure the voucher card shows: what the voucher takes off this sale, in
 * the platform's own amount for this cart, or what it hands over.
 */
export function voucherFigure(held: HeldVoucher, quoted: QuotedVoucher | null): string {
  const { view } = held;
  const effect = view.effect.type;
  // A free item and a hand-over prize take nothing off the bill; the others do,
  // and the figure is the platform's own for this cart.
  const takesOff =
    effect === 'amount_off' ||
    effect === 'percent_off' ||
    effect === 'free_kids_ticket' ||
    // SCRUM-798 — the Golden Ticket takes its child's day off the line it is rung up on.
    effect === 'gift_ticket';
  return !takesOff
    ? effect === 'free_item'
      ? 'Free'
      : view.effect.type === 'wallet_credit'
        ? `+${baht(view.effect.valueSatang)} credit`
        : 'Hand over'
    : quoted
      ? quoted.applicable
        ? `-${baht(quoted.amountSatang)}`
        : '—'
      : '…';
}

/**
 * SCRUM-1213 — the held voucher as the order column's "Discount or voucher"
 * button names it: its code and the card's own figure. `onRemove` is the
 * card's remove press, absent where the card has none (a rung-up sale).
 */
export function appliedVoucherOf(
  held: HeldVoucher,
  quoted: QuotedVoucher | null,
  onRemove?: () => void,
): AppliedDiscount {
  return {
    key: `voucher:${held.code}`,
    label: `Voucher ${held.code}`,
    amount: voucherFigure(held, quoted),
    ...(onRemove ? { onRemove } : {}),
  };
}

/** The held voucher: what it is, what it does to this sale, where it came from. */
export function VoucherCard({ held, quoted, busy, onRemove, note, summary }: VoucherCardProps) {
  const { view } = held;
  const stockWarning = prizeStockWarning(view);
  const figure = voucherFigure(held, quoted);
  return (
    <div className="text-emerald-500 bg-emerald-500/10 p-3 rounded-lg" data-testid="voucher-card">
      <div className="flex justify-between items-start gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <Ticket className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <div className="font-medium leading-tight">{view.prize.nameEn}</div>
            <div className="text-sm text-emerald-400 leading-snug">{summary ?? view.summary}</div>
            <div className="text-xs text-emerald-500/70 font-mono">
              {held.code} · {voucherSourceLabel(view.source)}
            </div>
            <div className="text-xs text-emerald-500/70 leading-snug">
              {voucherProvenance(view).join(' · ')}
            </div>
            <div className="text-xs text-emerald-500/70 leading-snug" data-testid="voucher-printed-by">
              {voucherPrintedBy(view)}
            </div>
            {stockWarning && (
              // The till's own "Out of stock" line (`MerchGrid`), with the station
              // strip's lighter red on the dark theme (SCRUM-997) — a warning, not a block.
              <div
                className="flex items-start gap-1.5 text-xs font-bold leading-snug text-destructive dark:text-red-300 mt-0.5"
                data-testid="voucher-prize-stock"
              >
                <Ban className="w-3.5 h-3.5 mt-px shrink-0" />
                <span>{stockWarning}</span>
              </div>
            )}
            {quoted && !quoted.applicable && quoted.reason && (
              <div className="text-xs text-amber-400 leading-snug mt-0.5">{quoted.reason}</div>
            )}
            {!quoted && note && (
              <div className="text-xs text-amber-400 leading-snug mt-0.5">{note}</div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-bold tabular-nums">{figure}</span>
          {onRemove && (
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 text-emerald-500 hover:bg-emerald-500/20 hover:text-emerald-600"
              onClick={onRemove}
              disabled={busy}
              aria-label="Remove voucher"
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Whether the voucher is itself what the sale hands over — a free item, or a
 * hand-over prize — and so a line of the order rather than something taken off
 * it. Such a voucher is a sale on its own: Pay (and the restaurant till's
 * Charge) runs for it with nothing else on the cart, and the platform closes
 * it at ฿0.
 */
export function voucherIsGift(held: HeldVoucher | null): boolean {
  const type = held?.view.effect.type;
  // S2-14a round 5: a wallet credit is a sale on its own too — it loads the
  // credit when its ฿0 sale closes.
  return type === 'free_item' || type === 'hand_over' || type === 'wallet_credit';
}

/** Where the paper came from, in the card's words. */
export function voucherSourceLabel(source: string): string {
  switch (source) {
    case 'booth':
      return 'Lucky Wheel voucher';
    case 'campaign':
      return 'Campaign voucher';
    case 'manual':
      return 'Till voucher';
    case 'legacy':
      return 'Voucher (old system)';
    default:
      return 'Voucher';
  }
}

/**
 * The voucher as a cart line — the prototype's free-item row: what is handed
 * over, the code it came from, ฿0 to pay. A free item names its product; a
 * hand-over prize names the prize the family won.
 */
export function VoucherFreeItemLine({ held }: { held: HeldVoucher }) {
  const { effect, prize } = held.view;
  const name =
    effect.type === 'free_item'
      ? effect.product.name
      : effect.type === 'hand_over'
        ? prize.nameEn
        : effect.type === 'wallet_credit'
          ? `${baht(effect.valueSatang)} wallet credit`
          : null;
  if (!name) return null;
  return (
    <div className="p-3 rounded-xl bg-card border" data-testid="voucher-free-item">
      <div className="flex justify-between items-center">
        <div className="flex items-center gap-2 min-w-0">
          <Gift className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold text-emerald-300 leading-tight truncate">{name}</div>
            <div className="text-xs text-emerald-400/70 font-mono">{held.code} · Voucher</div>
          </div>
        </div>
        <span className="font-bold text-emerald-300 shrink-0">฿0</span>
      </div>
    </div>
  );
}

/** "less than a minute", "1 minute", "12 minutes". */
function minutesAgo(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'less than a minute';
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

/**
 * THE UNPAID SALE A VOUCHER WAS LEFT ON, and the offer to void it — C1.
 *
 * Shown inside the refusal when the platform names an unpaid sale rung up at
 * this till that this screen did not ring up (`lib/tillVoucher.ts`): the till
 * was left mid-payment, or another screen at the same till rang it up. Which
 * sale it is — till, time, amount — is on the card so the person choosing can
 * tell. The void is a press, never automatic, and a sale rung up less than
 * `RECENT_SALE_MS` ago says it may still be being paid for on another screen.
 *
 * `onVoid` is absent for an account without the void permission; the card then
 * keeps the disabled button and explains which permission it needs.
 */
function RungUpSaleOffer({
  sale,
  busy,
  onVoid,
  onResume,
  resumeReason,
  voidReason,
  voidLabel = 'Void that unpaid sale and use the voucher here',
  onPay,
  payLabel = 'Pay it',
  payRefusal = null,
  paying = false,
  bar = false,
}: {
  sale: RungUpSale;
  busy?: boolean;
  /**
   * SCRUM-1213 — drawn in the unpaid-sale bar across the top of the selling
   * area: the facts beside the presses, each press a finger high. The same
   * words, presses and order as the card.
   */
  bar?: boolean;
  /** SCRUM-1204 — Resume is reading the charge: every press waits, and the void does not say it is voiding. */
  paying?: boolean;
  onVoid?: () => void;
  /**
   * Continue the sale on this screen's payment step: offered only for a sale
   * this account rang up at this station (`lib/leftBehindSale.ts`), the one
   * a reload took from under the person paying for it.
   */
  onResume?: () => void;
  resumeReason?: string | null;
  voidReason?: string | null;
  /** SCRUM-407 — the press's words where no voucher is waiting on the void. */
  voidLabel?: string;
  /** SCRUM-1204 — Resume, on a found Add Drop-Off charge: its own form and payment window, the same charge. */
  onPay?: () => void;
  /** SCRUM-1204 — the words on that press. */
  payLabel?: string;
  /** SCRUM-1204 — why that charge cannot be resumed, in the platform's plain words. */
  payRefusal?: string | null;
}) {
  const facts = [
    sale.stationName ? `Unpaid sale at ${sale.stationName}` : 'Unpaid sale',
    sale.occurredAt ? `rung up ${formatVoucherStamp(sale.occurredAt, { time: true })}` : null,
    sale.grossSatang !== null ? baht(sale.grossSatang) : null,
  ].filter(Boolean);
  const age = sale.occurredAt ? Date.now() - new Date(sale.occurredAt).getTime() : null;
  const recent = age !== null && !Number.isNaN(age) && age < RECENT_SALE_MS;
  // The card stacks its presses full width; the bar sets them side by side.
  const press = bar ? 'h-auto min-h-11 whitespace-normal px-5 py-2' : 'h-auto w-full whitespace-normal py-1.5';
  const said = (
    <>
      <div className="text-xs leading-snug text-rose-700/90 dark:text-rose-300/90">{facts.join(' · ')}</div>
      {recent && (
        <div className="text-xs leading-snug text-amber-800 dark:text-amber-400">
          Rung up {minutesAgo(Math.max(0, age))} ago — if it is being paid for on another screen,
          finish it there instead.
        </div>
      )}
      {payRefusal && (
        <div role="alert" className="text-xs leading-snug font-medium text-rose-700 dark:text-rose-300" data-testid="pay-dropoff-charge-refusal">
          {payRefusal}
        </div>
      )}
    </>
  );
  const presses = (
    <>
      {(onPay || payRefusal) && (
        <Button size="sm" className={press} disabled={!onPay || !!payRefusal || busy || paying}
          onClick={onPay} data-testid="resume-dropoff-charge">{payLabel}</Button>
      )}
      {(onResume || resumeReason) && (
        <Button size="sm" className={press} disabled={!onResume || busy || paying}
          onClick={onResume} data-testid="resume-sale">Resume this sale</Button>
      )}
      {resumeReason && <span className="text-xs leading-snug">{resumeReason}</span>}
      <Button
        size="sm" variant="outline"
        className={`${press} ${bar ? '' : 'text-left '}border-rose-500/40 text-rose-700 hover:bg-rose-500/20 hover:text-rose-800 dark:text-rose-300 dark:hover:text-rose-200`}
        disabled={!onVoid || busy || paying}
        onClick={onVoid}
      >
        {busy ? 'Voiding the sale…' : voidLabel}
      </Button>
      {!onVoid && (
        <span className="text-xs leading-snug text-rose-700/70 dark:text-rose-300/70">
          {voidReason ?? "Voiding a sale needs the till's void permission. Ask a manager."}
        </span>
      )}
      {paying && <span className="text-xs leading-snug">Opening the charge. Wait for it to load.</span>}
    </>
  );
  if (bar) {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="rung-up-sale">
        <div className="min-w-[12rem] flex-1 space-y-1">{said}</div>
        <div className="flex flex-wrap items-center gap-2">{presses}</div>
      </div>
    );
  }
  return (
    <div className="mt-2 space-y-2 border-t border-rose-500/30 pt-2" data-testid="rung-up-sale">
      {said}
      {presses}
    </div>
  );
}

/**
 * SCRUM-407 — AN UNPAID SALE LEFT AT THIS TILL, found when the till opened
 * (`lib/leftBehindSale.ts`): a reload or a tab pressed mid-payment took the
 * screen that rang it up. The C1 card, in the same rose notice, offering the
 * void; a sale that has taken money is refused by the platform in its words.
 */
export function LeftBehindSaleNotice({
  sale,
  busy,
  onVoid,
  onResume,
  onOpenParty,
  onResumeDropOff,
  resumeRefusal,
  voidReason,
  paying,
  onDismiss,
  bar = false,
}: {
  sale: RungUpSale & { partySettlement?: { eventId: string }; dropOffCharge?: { mayResume: boolean } };
  busy?: boolean;
  /** Absent for an account without the void permission. */
  onVoid?: () => void;
  /** Present only for a sale this account rang up at this station: continue it here. */
  onResume?: () => void;
  /** SCRUM-889 — the way to the party page, for a party's settlement. */
  onOpenParty?: () => void;
  /** SCRUM-1204 — Resume, for an Add Drop-Off charge rung up at this till (any staff who may add a Drop-Off). */
  onResumeDropOff?: () => void;
  /** SCRUM-1204 — why the found Add Drop-Off charge cannot be resumed, in plain words. */
  resumeRefusal?: string | null;
  voidReason?: string | null;
  /** SCRUM-1204 — Resume is reading the charge. */
  paying?: boolean;
  onDismiss: () => void;
  /**
   * SCRUM-1213 — the card as a full-width bar at the top of the selling area
   * (the iPad mini layout): the same words, presses and permissions.
   */
  bar?: boolean;
}) {
  if (sale.partySettlement) return <PartySettlementLeftOpen sale={sale} onDismiss={onDismiss} bar={bar} {...(onOpenParty ? { onOpenParty } : {})} />;
  // SCRUM-1204 — an Add Drop-Off charge: Resume it in the add's own form and window, or Cancel it.
  if (sale.dropOffCharge) {
    return (
      <TillRefusalNotice
        message="An Add Drop-Off payment at this till was left unpaid"
        onDismiss={onDismiss}
        testId="left-behind-dropoff-charge"
        bar={bar}
      >
        <RungUpSaleOffer
          sale={sale}
          bar={bar}
          voidLabel="Cancel"
          payLabel="Resume"
          payRefusal={resumeRefusal ?? (onResumeDropOff ? null : 'Ask a manager to resume this charge.')}
          voidReason={voidReason ?? null}
          paying={paying === true}
          {...(busy !== undefined ? { busy } : {})}
          {...(onVoid ? { onVoid } : {})}
          {...(onResumeDropOff ? { onPay: onResumeDropOff } : {})}
        />
      </TillRefusalNotice>
    );
  }
  return (
    <TillRefusalNotice
      message={onResume ? 'Your sale rung up at this till was left unpaid' : 'A sale rung up at this till was left unpaid'}
      onDismiss={onDismiss}
      testId="left-behind-sale"
      bar={bar}
    >
      <RungUpSaleOffer
        sale={sale}
        bar={bar}
        resumeReason={resumeRefusal ?? null}
        voidLabel="Void that unpaid sale"
        {...(busy !== undefined ? { busy } : {})}
        {...(onVoid ? { onVoid } : {})}
        {...(onResume ? { onResume } : {})}
      />
    </TillRefusalNotice>
  );
}

/**
 * SCRUM-889 — A PARTY'S SETTLEMENT LEFT OPEN AT THIS TILL. Settle party rang
 * the party up here and its balance is still to take. It is never reopened on
 * the Tickets tab as a ticket order, and never voided from here: the party
 * page's Resume settlement takes the balance (its Cancel settlement is the way
 * out), so the card says where it is and takes staff there. No amount: the
 * sale's gross is not what is owed once the deposit is on it, and the party
 * page names the balance.
 */
function PartySettlementLeftOpen({
  sale,
  onOpenParty,
  onDismiss,
  bar = false,
}: {
  sale: RungUpSale;
  onOpenParty?: () => void;
  onDismiss: () => void;
  bar?: boolean;
}) {
  const facts = [
    sale.stationName ? `Party settlement at ${sale.stationName}` : 'Party settlement',
    sale.occurredAt ? `rung up ${formatVoucherStamp(sale.occurredAt, { time: true })}` : null,
  ].filter(Boolean);
  return (
    <TillRefusalNotice
      message="Party settlement open — Resume on the party page"
      onDismiss={onDismiss}
      testId="left-behind-party-settlement"
      bar={bar}
    >
      <div className={bar ? 'mt-1 flex flex-wrap items-center gap-x-4 gap-y-2' : 'mt-2 space-y-2 border-t border-rose-500/30 pt-2'}>
        <div className={`text-xs leading-snug text-rose-700/90 dark:text-rose-300/90${bar ? ' min-w-[12rem] flex-1' : ''}`}>{facts.join(' · ')}</div>
        {onOpenParty && (
          <Button
            size="sm"
            className={bar ? 'h-auto min-h-11 whitespace-normal px-5 py-2' : 'h-auto w-full whitespace-normal py-1.5'}
            onClick={onOpenParty}
            data-testid="open-party-page"
          >
            Open the party page
          </Button>
        )}
      </div>
    </TillRefusalNotice>
  );
}

/** A voucher that did not go on the cart, and the platform's reason why. */
export function VoucherRefusalCard({
  refusal,
  onDismiss,
  onVoidRungUp,
  busy,
}: {
  refusal: VoucherRefusal;
  onDismiss: () => void;
  /** The offer's press (`TillVoucher.voidRungUp`); absent without the void permission. */
  onVoidRungUp?: () => void;
  busy?: boolean;
}) {
  return (
    <TillRefusalNotice
      message={refusal.message}
      detail={refusal.voucherCode || null}
      onDismiss={onDismiss}
      testId="voucher-refusal"
    >
      {refusal.rungUp && (
        <RungUpSaleOffer
          sale={refusal.rungUp}
          {...(busy !== undefined ? { busy } : {})}
          {...(onVoidRungUp ? { onVoid: onVoidRungUp } : {})}
        />
      )}
    </TillRefusalNotice>
  );
}

/**
 * The panel's rose notice: something the platform said no to, in its words.
 * The voucher's refusal, and the till's Cancel refused — a sale that has taken
 * money is refunded, not voided — so the sale stays on screen and says why.
 *
 * The ink is the light back office's deep rose, with the pale rose kept behind
 * `dark:` — the recipe `SaleWriteStatus` follows (SCRUM-359) — because the pale
 * rose, drawn for the dark theme, is faint on its own 10% tint on the light
 * till, and this notice now carries the choice to void a sale.
 */
export function TillRefusalNotice({
  message,
  detail,
  onDismiss,
  testId,
  children,
  bar = false,
}: {
  message: string;
  /** A second line in the code face — the voucher's code, where there is one. */
  detail?: string | null;
  onDismiss: () => void;
  testId: string;
  /** What the notice offers beyond its sentence — the unpaid sale and its void. */
  children?: ReactNode;
  /**
   * SCRUM-1213 — the notice as a full-width bar at the top of the selling
   * area (the unpaid-sale card): the same rose, words and presses, with the
   * dismiss a finger high.
   */
  bar?: boolean;
}) {
  if (bar) {
    return (
      <div
        role="alert"
        data-testid={testId}
        className="flex items-start gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-700 dark:text-rose-300"
      >
        <ShieldX className="w-5 h-5 mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-sm leading-snug">{message}</div>
          {detail && <div className="text-xs font-mono text-rose-700/70 dark:text-rose-300/70">{detail}</div>}
          {children}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-11 w-11 shrink-0 -my-1.5 -mr-2 text-rose-700 hover:bg-rose-500/20 hover:text-rose-800 dark:text-rose-300 dark:hover:text-rose-200"
          onClick={onDismiss}
          aria-label="Dismiss"
        >
          <X className="w-5 h-5" />
        </Button>
      </div>
    );
  }
  return (
    <div
      role="alert"
      data-testid={testId}
      className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-rose-700 dark:text-rose-300"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0 flex-1">
          <ShieldX className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-sm leading-snug">{message}</div>
            {detail && <div className="text-xs font-mono text-rose-700/70 dark:text-rose-300/70">{detail}</div>}
            {children}
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 shrink-0 text-rose-700 hover:bg-rose-500/20 hover:text-rose-800 dark:text-rose-300 dark:hover:text-rose-200"
          onClick={onDismiss}
          aria-label="Dismiss"
        >
          <X className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}

/**
 * On the confirmation: the voucher the payment used up. A free item or a
 * hand-over prize is said as what to do now that the sale is closed — "Hand
 * over: Kids Pizza" — because the card's line at the scan was said before
 * anything was used up; a voucher that took money off keeps the platform's own
 * line for what it took.
 */
export function VoucherUsedNote({ held }: { held: HeldVoucher }) {
  const { effect, prize, summary } = held.view;
  const line =
    effect.type === 'free_item'
      ? `Hand over: ${effect.product.name}`
      : effect.type === 'hand_over'
        ? `Hand over: ${prize.nameEn}`
        : effect.type === 'wallet_credit'
          ? `${baht(effect.valueSatang)} credit loaded`
          : summary;
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-4 py-1.5 text-sm font-semibold text-emerald-500"
        data-testid="voucher-used"
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>
          Voucher <span className="font-mono">{held.code}</span> used · {line}
        </span>
      </div>
      {effect.type === 'wallet_credit' && <VoucherCreditLoaded voucherId={held.view.id} />}
    </div>
  );
}

/**
 * S2-14a round 5 — THE WALLET A WALLET-CREDIT VOUCHER LOADED, on the
 * confirmation: its balance and its ONE QR, in the platform's figures, and the
 * credit voucher to print for the guest. Read from the platform after the
 * close (`GET /vouchers/:id/credit`); the till computes nothing.
 */
export function VoucherCreditLoaded({ voucherId }: { voucherId: string }) {
  const [credit, setCredit] = useState<VoucherCredit | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    vouchersApi
      .credit(voucherId)
      .then((answer) => {
        if (live) setCredit(answer);
      })
      .catch((err: unknown) => {
        if (live) setNote(err instanceof Error ? err.message : 'The loaded credit could not be read.');
      });
    return () => {
      live = false;
    };
  }, [voucherId]);
  const print = () => {
    setBusy(true);
    vouchersApi
      .printCredit(voucherId)
      .then((answer) => setNote(answer.print.note ?? 'Credit voucher sent to the printer.'))
      .catch((err: unknown) => setNote(err instanceof Error ? err.message : 'The credit voucher could not be printed.'))
      .finally(() => setBusy(false));
  };
  if (!credit?.wallet) {
    return note ? <div className="text-xs text-amber-400">{note}</div> : null;
  }
  return (
    <div
      className="flex flex-wrap items-center justify-center gap-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-500"
      data-testid="voucher-credit-loaded"
    >
      <Wallet className="w-4 h-4 shrink-0" />
      <span>
        Wallet <span className="font-mono">{credit.qrCode}</span> · {baht(credit.wallet.balanceSatang)} to spend
      </span>
      <Button size="sm" variant="outline" className="h-7 px-2" disabled={busy} onClick={print}>
        <Printer className="w-3.5 h-3.5 mr-1" />
        {busy ? 'Printing…' : 'Print credit voucher'}
      </Button>
      {note && <span className="w-full text-center text-xs text-emerald-500/70">{note}</span>}
    </div>
  );
}

/**
 * Staging F4 — whether a promotion's redemptions are all taken, by the
 * platform's own figures on the picker (`redeemed` of `usageLimit`). The
 * platform refuses to issue one (`VOUCHER_LIMIT_REACHED`); the picker greys it.
 */
export function definitionUsedUp(d: Pick<IssuableDefinition, 'usageLimit' | 'redeemed'>): boolean {
  return d.usageLimit !== null && d.redeemed >= d.usageLimit;
}

/**
 * A promotion as the Issue picker names it: its name and, when it has a limit,
 * how much of it is used — and, SCRUM-482, "(needs a manager)" on a credit
 * voucher this till's person may issue only with a manager approving.
 */
export function issueOptionLabel(
  d: Pick<IssuableDefinition, 'nameEn' | 'usageLimit' | 'redeemed' | 'needsManager'>,
): string {
  const name = d.usageLimit !== null ? `${d.nameEn} (${d.redeemed}/${d.usageLimit} used)` : d.nameEn;
  return d.needsManager ? `${name} (needs a manager)` : name;
}

/**
 * S2-14a round 5 — ISSUE A VOUCHER AT THE TILL: pick one of the park's
 * promotions the platform says this till may issue today, and the platform
 * mints the code and prints the slip on this till's receipt printer. Built
 * like the Redeem voucher row it sits under; what was issued, or why not, is
 * the platform's answer in its words.
 */
export function IssueVoucherEntry({ memberId, disabled }: { memberId?: string | null; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<IssuableDefinition[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!open || options) return;
    let live = true;
    vouchersApi
      .issuable()
      .then((res) => {
        if (live) setOptions(res.definitions);
      })
      .catch((err: unknown) => {
        if (live) {
          setOptions([]);
          setAnswer({ ok: false, text: err instanceof Error ? err.message : 'The promotions could not be read.' });
        }
      });
    return () => {
      live = false;
    };
  }, [open, options]);
  const usedUpChosen = (options ?? []).some((d) => d.id === chosen && definitionUsedUp(d));
  const chosenDef = (options ?? []).find((d) => d.id === chosen);
  // SCRUM-482 — a credit voucher this person may issue only with a manager approving on the spot.
  const approval = useManagerApproval();
  const [approving, setApproving] = useState(false);
  const issued = (res: IssuedVoucher) =>
    setAnswer({
      ok: true,
      text: `Issued ${res.voucher.nameEn} · ${res.voucher.code}${res.print.note ? ` — ${res.print.note}` : ' — printing'}`,
    });
  const refused = (err: unknown) => {
    setAnswer({ ok: false, text: err instanceof Error ? err.message : 'The voucher was not issued.' });
    // Used up since the list was read: read it again, so the picker greys it.
    if ((err as { code?: unknown } | null)?.code === 'VOUCHER_LIMIT_REACHED') {
      setChosen('');
      setOptions(null);
    }
  };
  const issue = () => {
    if (!chosen || busy || usedUpChosen) return;
    setAnswer(null);
    if (chosenDef?.needsManager) {
      approval.reset();
      setApproving(true);
      return;
    }
    setBusy(true);
    vouchersApi
      .issue(chosen, memberId ?? null)
      .then(issued)
      .catch(refused)
      .finally(() => setBusy(false));
  };
  const approveAndPrint = () => {
    if (!chosen) return;
    setBusy(true);
    void approval
      .submit((typed) => vouchersApi.issue(chosen, memberId ?? null, undefined, typed))
      .then((outcome) => {
        if (!outcome) return;
        if (outcome.ok) {
          setApproving(false);
          issued(outcome.value);
        } else if (!outcome.approvalRefused) {
          // Not about the manager (used up, switched off, offline): said on the row, as any issue's refusal is.
          setApproving(false);
          refused(outcome.error);
        }
      })
      .finally(() => setBusy(false));
  };
  const backFromApproval = () => {
    approval.reset();
    setApproving(false);
  };
  if (!open) {
    return (
      <button
        type="button"
        className="text-xs text-foreground/50 underline-offset-2 hover:underline disabled:opacity-40"
        disabled={disabled}
        onClick={() => setOpen(true)}
        data-testid="issue-voucher-open"
      >
        Issue a voucher…
      </button>
    );
  }
  return (
    <>
      <IssueVoucherRow
        options={options}
        chosen={chosen}
        busy={busy}
        {...(disabled !== undefined ? { disabled } : {})}
        answer={answer}
        onChoose={setChosen}
        onIssue={issue}
        onClose={() => setOpen(false)}
      />
      <ManagerApprovalDialog
        open={approving}
        voucherName={chosenDef?.nameEn ?? 'This voucher'}
        phone={approval.phone}
        password={approval.password}
        busy={approval.busy}
        error={approval.error}
        onPhone={approval.setPhone}
        onPassword={approval.setPassword}
        onApprove={approveAndPrint}
        onBack={backFromApproval}
      />
    </>
  );
}

/**
 * The open Issue row, drawn from what the entry holds — its own component so
 * the layout and the picker's greyed promotions can be checked without a
 * browser.
 */
export function IssueVoucherRow({
  options,
  chosen,
  busy,
  disabled,
  answer,
  onChoose,
  onIssue,
  onClose,
}: {
  options: IssuableDefinition[] | null;
  chosen: string;
  busy: boolean;
  disabled?: boolean;
  answer: { ok: boolean; text: string } | null;
  onChoose: (id: string) => void;
  onIssue: () => void;
  onClose: () => void;
}) {
  const usedUpChosen = (options ?? []).some((d) => d.id === chosen && definitionUsedUp(d));
  const placeholder = options ? 'Choose a promotion…' : 'Loading…';
  const chosenDef = (options ?? []).find((d) => d.id === chosen);
  return (
    <div className="min-w-0 max-w-full space-y-1.5" data-testid="issue-voucher">
      {/*
        Staging F7 — the row wraps inside the order panel: a long promotion name
        no longer widens the select past the panel (which scrolled the till half
        sideways and pushed Close out of view). The select may shrink to nothing
        (`min-w-0`) and the buttons drop to their own line.

        SCRUM-484 — and the select now always takes the whole first line
        (`basis-full`). Sharing it with the buttons left it 160px in the 360px
        panel, which cut its own prompt to "Choose a prom…" and every promotion
        to its first two words. A name longer than the panel is still cut — a
        closed select draws one line — so the select carries the chosen
        promotion's full name as its tooltip.
      */}
      <div className="flex flex-wrap gap-2 min-w-0" data-testid="issue-voucher-row">
        <select
          value={chosen}
          onChange={(e) => onChoose(e.target.value)}
          aria-label="Voucher to issue"
          title={chosenDef ? issueOptionLabel(chosenDef) : placeholder}
          className="min-w-0 w-full flex-1 basis-full h-9 rounded-xl border border-foreground/10 bg-black/20 px-3 text-sm text-foreground truncate focus:outline-none focus:ring-2 focus:ring-primary/50"
          disabled={disabled || busy || !options}
        >
          <option value="">{placeholder}</option>
          {(options ?? []).map((d) => (
            // Staging F4 — a promotion whose redemptions are all taken is shown,
            // greyed and not choosable: the platform would refuse to issue it.
            <option key={d.id} value={d.id} disabled={definitionUsedUp(d)}>
              {issueOptionLabel(d)}
            </option>
          ))}
        </select>
        <div className="flex gap-2 shrink-0 ml-auto">
          <Button size="sm" variant="outline" className="h-9 px-3 shrink-0" disabled={disabled || busy || !chosen || usedUpChosen} onClick={onIssue}>
            {busy ? 'Issuing…' : 'Issue & print'}
          </Button>
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={onClose} aria-label="Close">
            <X className="w-4 h-4" />
          </Button>
        </div>
      </div>
      {answer && (
        <div className={`text-xs leading-snug ${answer.ok ? 'text-emerald-500' : 'text-rose-700 dark:text-rose-300'}`}>
          {answer.text}
        </div>
      )}
    </div>
  );
}
