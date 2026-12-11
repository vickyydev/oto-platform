import { useState, type ReactNode } from 'react';
import { bandShortCode } from '@oto/shared';
import { ChargeTarget, FnbOrderLine, ManualDiscount, Wristband } from '@/types';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { describeModifiers } from '@/lib/fnb';
import { taxRowsOf, type TaxBreakdownBaht } from '@/lib/cartWire';
import { formatDiscountDetail, formatDiscountTarget } from '@/lib/manualDiscount';
import { bahtText } from '@/lib/bahtText';
import { StaffBenefitBreakdown, type StaffBenefitBreakdownData } from '@/components/fnb/StaffBenefitBreakdown';
import { PromoCodeEntry, type PromoCodeRow } from '@/components/fnb/PromoCodeEntry';
import type { OrderColumn } from '@/lib/orderPanelFold';
import {
  DiscountOrVoucherButton,
  DiscountOrVoucherWindow,
  type AppliedDiscount,
} from '@/components/shared/DiscountOrVoucherWindow';
import { OrderRail } from '@/components/shared/OrderRail';
import { Wallet, UserRound, ShoppingCart, Trash2, X, Pencil, BadgePercent, StickyNote, Gift, ChevronUp, ChevronRight, History, QrCode as QrCodeIcon } from 'lucide-react';

/** The synthetic order-scope ManualDiscount id the staff-benefit preview is folded into (see pages/OrderStation.tsx). */
const STAFF_BENEFIT_DISCOUNT_ID = 'staff-benefit';

interface FnbCartProps {
  wristband: Wristband | null;
  chargeTarget?: ChargeTarget;
  lines: FnbOrderLine[];
  total: number;
  manualDiscounts: ManualDiscount[];
  manualAmounts: Record<string, number>;
  taxBreakdown: TaxBreakdownBaht;
  /** Per-primitive relief breakdown for the currently-scanned staff benefit, if any. */
  benefitBreakdown?: StaffBenefitBreakdownData | null;
  /**
   * WHERE THE FIGURES ON THIS PANEL CAME FROM (S2-09b) — drawn just above the
   * charge button, where the person taking the money is already looking.
   *
   * Passed in rather than decided here: this component draws an order, and
   * which engine priced it is the station's business. It renders nothing when
   * the platform priced the order and agreed with the till, so the approved
   * layout is unchanged in ordinary use.
   */
  priceNote?: ReactNode;
  /**
   * WHY THE CHARGE BUTTON IS OFF, beyond an empty order — SCRUM-342.
   *
   * Set when the order as it stands cannot be sold: the platform refused to
   * price it, so the press could only carry the guest to the payment screen and
   * meet the same rule at commit. Null when there is no such reason, which
   * includes an order this till priced on its own — that figure is the
   * documented fallback and the panel says whose it is.
   *
   * Passed in rather than decided here, for the reason `priceNote` is: this
   * component draws an order, and whether the platform will take it is the
   * station's business. The reason is not drawn twice — `priceNote` above the
   * button already names it — it rides the button as its title.
   */
  chargeBlockedReason?: string | null;
  /**
   * THE PROMO CODES ON THIS ORDER, as the quote reports them (SCRUM-362) — the
   * amounts are whoever priced the order's, the same as every other figure on
   * this panel. Absent leaves the entry off entirely, which is what every
   * screen that does not enter codes gets.
   */
  promoCodes?: PromoCodeRow[];
  /** The refusal for the last code staff entered, shown under the field. */
  promoError?: string;
  onChangeQty: (lineId: string, qty: number) => void;
  onEditLine: (line: FnbOrderLine) => void;
  onClear: () => void;
  onCheckout: () => void;
  onSwitchTab: () => void;
  onAddManualDiscount: () => void;
  onRemoveManualDiscount: (id: string) => void;
  onApplyPromoCode?: (code: string) => void;
  onRemovePromoCode?: (code: string) => void;
  onScanStaffBenefit?: () => void;
  /**
   * SCRUM-1205 — set when the order already carries its one discount: the
   * promo code entry and "Add manual discount" are greyed and this says which
   * discount the order has. `staffBenefitBlocked` greys "Scan staff benefit"
   * when that discount is not the benefit (a new scan replaces a benefit).
   */
  oneDiscountNote?: string | null;
  staffBenefitBlocked?: boolean;
  /**
   * S2-10b — THE LUCKY WHEEL VOUCHER, in the till's own two places
   * (`components/till/OrderSummary.tsx`): `voucherLine` is the voucher as a line
   * of the order — the item a free-item voucher puts on the bill, or the prize a
   * hand-over voucher is (C2) — drawn with the order's rows, and `voucher` is the
   * Redeem voucher entry with the held voucher's card, drawn under the promo
   * code entry. An order holding only a voucher's Kids Pizza, or only a
   * hand-over prize, is not empty: it is charged at the platform's ฿0. The
   * station passes `voucherLine` only for those two kinds, so a voucher that
   * takes money off leaves an order with no rows empty. Absent on every screen
   * that does not redeem vouchers.
   */
  voucherLine?: ReactNode;
  voucher?: ReactNode;
  /**
   * SCRUM-1213 — THE COUNTER'S COLUMN (the iPad mini layout), as the ticket
   * till's (`components/till/OrderSummary.tsx`): the lines are the only part
   * that scrolls, the promo code, voucher, manual discount and staff benefit
   * open behind one "Discount or voucher" button, the tax rows and Charge stay
   * at the foot, and the column folds to a rail. Absent on the party tab.
   */
  column?: OrderColumn;
  /** Column only — a voucher's refusal: in the window while it is open, else above the foot. */
  voucherNotice?: ReactNode;
  /** Column only — a refusal at the moment of use (Cancel refused), above the foot. */
  notices?: ReactNode;
  /** Column only — the held voucher as the "Discount or voucher" button names it. */
  appliedVoucher?: AppliedDiscount | null;
}

function ManualDiscountRow({
  label,
  amount,
  reason,
  appliedBy,
  onRemove,
}: {
  label: string;
  amount: number;
  reason: string;
  appliedBy: string;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center justify-between text-emerald-500 bg-emerald-500/10 p-3 rounded-lg">
      <div className="flex items-center gap-2 min-w-0">
        <BadgePercent className="w-4 h-4 shrink-0" />
        <div className="min-w-0">
          <div className="font-medium text-sm truncate">{label}</div>
          <div className="text-xs text-emerald-500/70 truncate">
            {reason} · {appliedBy}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className="font-bold tabular-nums">-฿{bahtText(amount)}</span>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 text-emerald-500 hover:bg-emerald-500/20 hover:text-emerald-600"
          onClick={onRemove}
        >
          <Trash2 className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}

export function FnbCart({
  wristband,
  chargeTarget,
  lines,
  total,
  manualDiscounts,
  manualAmounts,
  taxBreakdown,
  benefitBreakdown,
  priceNote,
  chargeBlockedReason,
  promoCodes,
  promoError,
  onChangeQty,
  onEditLine,
  onClear,
  onCheckout,
  onSwitchTab,
  onAddManualDiscount,
  onRemoveManualDiscount,
  onApplyPromoCode,
  onRemovePromoCode,
  onScanStaffBenefit,
  oneDiscountNote,
  staffBenefitBlocked,
  voucherLine,
  voucher,
  column,
  voucherNotice,
  notices,
  appliedVoucher,
}: FnbCartProps) {
  const isEmpty = lines.length === 0 && !voucherLine;
  const chargeBlocked = Boolean(chargeBlockedReason);
  const [showLedger, setShowLedger] = useState(false);
  // SCRUM-1213 — the "Discount or voucher" window, in the counter's column.
  const [discountOpen, setDiscountOpen] = useState(false);
  const ledger = wristband?.ledger;

  const lineDiscountsFor = (id: string) =>
    manualDiscounts.filter((md) => md.scope === 'line' && md.targetLineId === id);
  // The staff-benefit relief gets its own per-primitive breakdown card below
  // (via `benefitBreakdown`) instead of the generic aggregate discount row.
  const orderDiscounts = manualDiscounts.filter(
    (md) => md.scope === 'order' && md.id !== STAFF_BENEFIT_DISCOUNT_ID
  );

  // SCRUM-1236 — in the column the tab is the design's compact card: a 34px
  // round mark, the name in 13px, the line under it in 11px, on the page's tint.
  const tabCard = column ? 'rounded-[12px] border bg-background px-2.5 py-1.5 mb-2.5 shrink-0' : 'rounded-[12px] border bg-card p-4 mb-4 shrink-0';
  const tabMark = column
    ? 'w-[34px] h-[34px] rounded-full border bg-card flex items-center justify-center shrink-0'
    : 'w-11 h-11 rounded-[12px] flex items-center justify-center shrink-0';
  const tabMarkIcon = column ? 'w-4 h-4' : 'w-6 h-6';
  const tabName = column ? 'text-[13px] font-bold leading-tight' : 'font-bold leading-tight';
  const tabLine = column ? 'text-[11px] text-muted-foreground' : 'text-xs text-muted-foreground';
  const tabHeader = (
    <div className={tabCard}>
      {wristband ? (
        <div>
          <div className="flex items-center gap-3">
            <div className={`${tabMark} bg-primary/20 text-primary`}>
              <UserRound className={tabMarkIcon} />
            </div>
            <div className="min-w-0 flex-1">
              <div className={`${tabName} truncate`}>{wristband.customerNickname}</div>
              <div className={`flex flex-wrap items-center gap-x-1 gap-y-0.5 ${tabLine}`}>
                <Wallet className="w-3 h-3" />
                <span className="whitespace-nowrap tabular-nums">฿{bahtText(wristband.creditBalanceTHB)} credit</span>
                <span className="opacity-50">•</span>
                <span className="min-w-0 max-w-full break-all font-mono" data-testid="fnb-band-reference">#{bandShortCode(wristband.code) ?? wristband.code}</span>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {ledger && ledger.length > 0 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground"
                  onClick={() => setShowLedger((v) => !v)}
                  aria-label={showLedger ? 'Hide ledger' : 'Show wallet history'}
                  title="Wallet history"
                >
                  <History className="w-4 h-4" />
                </Button>
              )}
              <Button variant="ghost" size="icon" className={column ? 'h-11 w-11 shrink-0 text-muted-foreground' : undefined} onClick={onSwitchTab} aria-label="Switch tab">
                <X className="w-5 h-5" />
              </Button>
            </div>
          </div>
          {showLedger && ledger && ledger.length > 0 && (
            <div className="mt-3 pt-3 border-t border-border/50">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground mb-2">
                <History className="w-3 h-3" />
                Wallet history
                <button
                  type="button"
                  className="ml-auto flex items-center gap-0.5 text-muted-foreground hover:text-foreground transition-colors"
                  onClick={() => setShowLedger(false)}
                >
                  <ChevronUp className="w-3 h-3" />
                  Hide
                </button>
              </div>
              <div className="space-y-1">
                {ledger.slice().reverse().map((entry, i) => (
                  <div key={i} className="flex items-center justify-between text-xs">
                    <span className="capitalize text-muted-foreground">
                      {entry.kind}
                      <span className="opacity-70"> · {entry.source.replace(/_/g, ' ')}</span>
                      {entry.by && <span className="opacity-60"> · {entry.by}</span>}
                      <span className="opacity-40 ml-1">{new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </span>
                    <span className={`tabular-nums font-semibold ${entry.amountTHB < 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                      {entry.amountTHB > 0 ? '+' : ''}฿{bahtText(entry.amountTHB)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : chargeTarget ? (
        <div className="flex items-center gap-3">
          <div className={`${tabMark} bg-primary/20 text-primary`}>
            <UserRound className={tabMarkIcon} />
          </div>
          <div className="min-w-0 flex-1">
            <div className={`${tabName} truncate`}>{chargeTarget.parentName}</div>
            <div className={`flex items-center gap-1 ${tabLine}`}>
              {chargeTarget.phone && <span className="font-mono">{chargeTarget.phone}</span>}
              {chargeTarget.phone && <span className="opacity-50">•</span>}
              <span className="truncate">{chargeTarget.partyTitle}</span>
            </div>
          </div>
          <Button variant="ghost" size="icon" className={column ? 'h-11 w-11 shrink-0 text-muted-foreground' : undefined} onClick={onSwitchTab} aria-label="Switch tab">
            <X className="w-5 h-5" />
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <div className={`${tabMark} ${column ? 'text-muted-foreground' : 'bg-muted text-muted-foreground'}`}>
            <UserRound className={tabMarkIcon} />
          </div>
          <div className="min-w-0 flex-1">
            <div className={tabName}>Guest order</div>
            <div className={tabLine}>No wristband — pay by cash or card</div>
          </div>
          <Button variant="ghost" size="icon" className={column ? 'h-11 w-11 shrink-0 text-muted-foreground' : undefined} onClick={onSwitchTab} aria-label="Scan wristband">
            <X className="w-5 h-5" />
          </Button>
        </div>
      )}
    </div>
  );

  // SCRUM-1236 — in the column Clear is the design's small outlined button, 44px tall for a finger.
  const clearButton = !isEmpty && (
    <button
      type="button"
      onClick={onClear}
      className={column
        ? 'flex items-center gap-1.5 h-11 px-3 rounded-lg border bg-card text-xs font-semibold text-muted-foreground hover:text-destructive transition-colors'
        : 'flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive transition-colors'}
    >
      <Trash2 className="w-3.5 h-3.5" />
      Clear
    </button>
  );
  // SCRUM-1213 — in the column the title row carries the fold, beside Clear.
  const titleEnd = column ? (
    <div className="flex items-center gap-1.5 shrink-0">
      {clearButton}
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="h-11 w-11 shrink-0 rounded-[12px]"
        aria-label="Fold the order panel"
        aria-expanded
        data-testid="order-fold"
        onClick={() => column.onFold(true)}
      >
        <ChevronRight className="w-5 h-5" />
      </Button>
    </div>
  ) : clearButton;

  const orderTitle = (
    <div className={`flex items-center justify-between shrink-0 ${column ? 'mb-2.5' : 'mb-3'}`}>
      <div className={`flex items-center gap-2 font-bold ${column ? 'text-lg' : ''}`}>
        <ShoppingCart className={column ? 'w-[18px] h-[18px] text-primary' : 'w-5 h-5'} />
        Order
        {!isEmpty && (
          <span className="text-muted-foreground font-medium">
            ({lines.length + (voucherLine ? 1 : 0)})
          </span>
        )}
      </div>
      {titleEnd}
    </div>
  );

  const emptyState = (
    <div className="flex-1 flex flex-col items-center justify-center text-center text-muted-foreground px-4">
      <ShoppingCart className="w-10 h-10 mb-3 opacity-40" />
      <p>Tap menu items to add them to the order.</p>
    </div>
  );

  const linesList = (
    <div className="space-y-2">
      {lines.map((line) => {
        const mods = describeModifiers(line.menuItem, line.selectedModifiers);
        const isPrepaid = !!line.isPrepaid;
        return (
          <div
            key={line.id}
            className={`rounded-[12px] border ${column ? 'px-3 py-2.5' : 'p-2.5'} ${isPrepaid ? 'bg-violet-500/10 border-violet-500/40' : column ? 'bg-card' : 'bg-background'}`}
          >
            <div className="flex items-center gap-2">
              {isPrepaid ? (
                <div className="min-w-0 flex-1">
                  <div className="font-bold leading-tight flex items-center gap-1.5">
                    <Gift className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    {/* SCRUM-503: the panel's own ink, as the lines beside it; the prototype's violet-100 was
                        drawn for a dark surface and read pale-on-pale here, so it stays behind `dark:`. */}
                    <span className="truncate text-foreground dark:text-violet-100">{line.menuItem.name}</span>
                    {/* SCRUM-503: the badge, the note and the ฿0 take the deep violet the mobile order
                        station already uses on light; the prototype's pale shades stay behind `dark:`. */}
                    <span className="ml-1 rounded px-1.5 py-0.5 bg-violet-500/30 text-violet-800 dark:text-violet-300 text-[10px] font-bold uppercase tracking-wide shrink-0">
                      Prepaid
                    </span>
                  </div>
                  <div className="text-xs text-violet-700 dark:text-violet-400/70 italic mt-0.5">Already paid at check-in</div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onEditLine(line)}
                  className="min-w-0 flex-1 text-left group"
                  aria-label={`Edit ${line.menuItem.name}`}
                >
                  <div className="font-bold leading-tight flex items-center gap-1.5">
                    {/* SCRUM-1236 — on a small screen the narrow column clamps the name to two lines, never "F…". */}
                    <span className="truncate compact:whitespace-normal compact:line-clamp-2 compact:break-words">{line.menuItem.name}</span>
                    {line.variantLabel && (
                      <span className="shrink-0 rounded px-1.5 py-0.5 bg-primary/15 text-primary text-[10px] font-bold uppercase tracking-wide">
                        {line.variantLabel}
                      </span>
                    )}
                    <Pencil className="w-3.5 h-3.5 text-muted-foreground group-hover:text-primary shrink-0" />
                  </div>
                  {mods.length > 0 ? (
                    <div className={`text-xs leading-snug truncate ${column ? 'text-primary font-semibold' : 'text-primary/90'}`}>{mods.join(', ')}</div>
                  ) : !line.note?.trim() ? (
                    // Walk 2, X14 — once a note is saved it is shown under the line, and this hint goes.
                    <div className="text-xs text-muted-foreground italic truncate compact:whitespace-normal compact:line-clamp-2">Tap to add a note</div>
                  ) : null}
                </button>
              )}
              {isPrepaid ? (
                <button
                  type="button"
                  onClick={() => onChangeQty(line.id, 0)}
                  className="h-7 w-7 flex items-center justify-center rounded-lg text-violet-400 hover:bg-violet-500/20 transition-colors shrink-0"
                  aria-label={`Remove ${line.menuItem.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              ) : (
                <QuantityStepper
                  value={line.qty}
                  onChange={(q) => onChangeQty(line.id, q)}
                  size="sm"
                  ariaLabel={line.menuItem.name}
                />
              )}
              <div className={`font-bold tabular-nums shrink-0 w-16 compact:w-auto compact:min-w-10 text-right ${isPrepaid ? 'text-violet-700 dark:text-violet-300' : ''}`}>
                {isPrepaid ? '฿0' : `฿${bahtText(line.lineTotal)}`}
              </div>
            </div>
            {line.note && (
              <div className="flex items-start gap-1.5 mt-2 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-300">
                <StickyNote className="w-3.5 h-3.5 shrink-0 mt-px" />
                <span className="leading-snug">{line.note}</span>
              </div>
            )}
            {lineDiscountsFor(line.id).map((md) => {
              const amt = manualAmounts[md.id] ?? 0;
              if (amt <= 0) return null;
              return (
                <div key={md.id} className="mt-2">
                  <ManualDiscountRow
                    label={formatDiscountDetail(md)}
                    amount={amt}
                    reason={md.reason}
                    appliedBy={md.appliedBy}
                    onRemove={() => onRemoveManualDiscount(md.id)}
                  />
                </div>
              );
            })}
          </div>
        );
      })}
      {voucherLine}
    </div>
  );

  // SCRUM-1213 — in the column the window closes first, so the next window
  // opens on the station rather than over this one.
  const addManualDiscount = column
    ? () => {
        setDiscountOpen(false);
        onAddManualDiscount();
      }
    : onAddManualDiscount;
  const scanStaffBenefit = column && onScanStaffBenefit
    ? () => {
        setDiscountOpen(false);
        onScanStaffBenefit();
      }
    : onScanStaffBenefit;

  const discountControls = (
    <>
      {benefitBreakdown && (
        <div className="mb-3">
          <StaffBenefitBreakdown
            data={benefitBreakdown}
            onRemove={() => onRemoveManualDiscount(STAFF_BENEFIT_DISCOUNT_ID)}
          />
        </div>
      )}

      {/* Promo codes, where the entry is above the manual discounts — the
          order the till's panel puts them in. */}
      {onApplyPromoCode && onRemovePromoCode && (
        <div className="mb-3">
          <PromoCodeEntry
            applied={promoCodes ?? []}
            {...(promoError ? { error: promoError } : {})}
            disabled={isEmpty || !!oneDiscountNote}
            onApply={onApplyPromoCode}
            onRemove={onRemovePromoCode}
          />
        </div>
      )}

      {voucher && <div className="mb-3">{voucher}</div>}
      {discountOpen && voucherNotice && <div className="mb-3">{voucherNotice}</div>}

      {orderDiscounts.map((md) => {
        const amt = manualAmounts[md.id] ?? 0;
        if (amt <= 0) return null;
        return (
          <div key={md.id} className="mb-3">
            <ManualDiscountRow
              label={`${formatDiscountTarget(md)} · ${formatDiscountDetail(md)}`}
              amount={amt}
              reason={md.reason}
              appliedBy={md.appliedBy}
              onRemove={() => onRemoveManualDiscount(md.id)}
            />
          </div>
        );
      })}

      {/* SCRUM-1205 — one discount per order: which one this order has. */}
      {oneDiscountNote && (
        <p className="mb-2 px-1 text-xs text-foreground/60" data-testid="one-discount-note">{oneDiscountNote}</p>
      )}

      <Button
        variant="outline"
        className="w-full gap-2 border-dashed mb-2"
        disabled={isEmpty || !!oneDiscountNote}
        onClick={addManualDiscount}
      >
        <BadgePercent className="w-4 h-4" />
        Add manual discount
      </Button>

      {onScanStaffBenefit && (
        <Button
          variant="outline"
          className="w-full gap-2 border-dashed mb-4"
          disabled={isEmpty || !!staffBenefitBlocked}
          onClick={scanStaffBenefit}
        >
          <QrCodeIcon className="w-4 h-4" />
          Scan staff benefit
        </Button>
      )}
    </>
  );

  const chargeFoot = (
    <>
      {!isEmpty &&
        taxRowsOf(taxBreakdown).map((row) => (
          <div
            key={row.key}
            className="flex justify-between text-sm text-muted-foreground mb-1"
          >
            <span>{row.label}</span>
            <span className="tabular-nums">฿{bahtText(row.amount)}</span>
          </div>
        ))}

      {priceNote && <div className="mt-3">{priceNote}</div>}

      <Button
        size="lg"
        // SCRUM-1236 — in the column the design's 56px Charge.
        className={column ? 'w-full h-(--btn) rounded-[14px] compact:rounded-[12px] text-[17px] font-bold mt-3' : 'w-full h-16 text-xl font-bold mt-3'}
        disabled={isEmpty || chargeBlocked}
        title={chargeBlockedReason ?? undefined}
        onClick={onCheckout}
      >
        Charge ฿{bahtText(total)}
      </Button>
    </>
  );

  /*
   * SCRUM-1213 — THE F&B COLUMN, as the ticket till's: the title with its fold
   * and Clear; the tab (band, party or guest); the lines, the only part that
   * scrolls; one "Discount or voucher" button and any refusal waiting; the tax
   * rows and Charge, which never move. Folded, the column is the rail: the
   * number of items, the total and this panel's Charge.
   */
  if (column) {
    const benefitAmount = benefitBreakdown?.totalReliefTHB ?? manualAmounts[STAFF_BENEFIT_DISCOUNT_ID] ?? 0;
    const applied: AppliedDiscount[] = [
      ...(promoCodes ?? []).map((promo) => ({
        key: `code:${promo.code}`,
        label: `Promo code ${promo.code}`,
        amount: `-฿${bahtText(promo.amount)}`,
        ...(onRemovePromoCode ? { onRemove: () => onRemovePromoCode(promo.code) } : {}),
      })),
      ...(appliedVoucher ? [appliedVoucher] : []),
      ...(benefitBreakdown || manualDiscounts.some((md) => md.id === STAFF_BENEFIT_DISCOUNT_ID)
        ? [{
            key: 'benefit',
            label: benefitBreakdown ? `Staff benefit (${benefitBreakdown.scannedOperatorName})` : 'Staff benefit',
            amount: benefitAmount > 0 ? `-฿${bahtText(benefitAmount)}` : null,
            onRemove: () => onRemoveManualDiscount(STAFF_BENEFIT_DISCOUNT_ID),
          }]
        : []),
      ...manualDiscounts
        .filter((md) => md.id !== STAFF_BENEFIT_DISCOUNT_ID)
        .map((md) => {
          const amt = manualAmounts[md.id] ?? 0;
          return {
            key: `manual:${md.id}`,
            label: `Manual discount (${formatDiscountDetail(md)})`,
            amount: amt > 0 ? `-฿${bahtText(amt)}` : null,
            onRemove: () => onRemoveManualDiscount(md.id),
          };
        }),
    ];

    if (column.folded) {
      return (
        <OrderRail
          count={lines.reduce((n, line) => n + line.qty, 0) + (voucherLine ? 1 : 0)}
          total={`฿${bahtText(total)}`}
          payLabel={`Charge ฿${bahtText(total)}`}
          payDisabled={isEmpty || chargeBlocked}
          payTitle={chargeBlockedReason ?? null}
          onPay={onCheckout}
          held={chargeBlockedReason ? { words: 'Charge held', reason: chargeBlockedReason } : null}
          attention={Boolean(voucherNotice || notices)}
          onOpen={() => column.onFold(false)}
        />
      );
    }

    return (
      <div className="flex flex-col h-full">
        {orderTitle}

        {tabHeader}

        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto -mx-2 px-2 pt-1" data-testid="fnb-cart-scroll">
          {isEmpty ? emptyState : linesList}
        </div>

        <div className="shrink-0 mt-3 space-y-3">
          <DiscountOrVoucherButton applied={applied} onOpen={() => setDiscountOpen(true)} />
          {!discountOpen && voucherNotice}
          {notices}
        </div>

        <div className="shrink-0 mt-3 pt-3 border-t [&>:first-child]:mt-0">
          {chargeFoot}
        </div>

        <DiscountOrVoucherWindow open={discountOpen} onOpenChange={setDiscountOpen}>
          {discountControls}
        </DiscountOrVoucherWindow>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {tabHeader}

      {orderTitle}

      {/* On an iPad held sideways (768 to 1279 wide) the lines and the codes
          under them scroll together in their own part, and the tax rows and
          Charge stay at the panel's foot, as on the ticket till's panel. From
          1280, and on a phone, the part is `display: contents`: as before. */}
      <div className="contents md:max-xl:flex md:max-xl:flex-col md:max-xl:flex-1 md:max-xl:min-h-0 md:max-xl:overflow-y-auto md:max-xl:-mx-2 md:max-xl:px-2" data-testid="fnb-cart-scroll">
      {isEmpty ? (
        emptyState
      ) : (
        <ScrollArea className="flex-1 min-h-28 -mx-2 px-2 [&_[data-radix-scroll-area-viewport]>div]:!block md:max-xl:shrink-0 md:max-xl:basis-auto">
          {linesList}
        </ScrollArea>
      )}

      <div className="shrink-0 pt-4 mt-2 border-t">
        {discountControls}
      </div>
      </div>

      {/* The panel's foot. The first row's top margin gives the gap above it
          the size it had when both stood in one block (the larger of the
          button's bottom margin and its own): after "Scan staff benefit"
          (16px) none; after "Add manual discount" (8px) 4px of a 12px one. */}
      <div className={`shrink-0 ${onScanStaffBenefit ? '[&>:first-child]:mt-0' : '[&>.mt-3:first-child]:mt-1'}`}>
        {chargeFoot}
      </div>
    </div>
  );
}
