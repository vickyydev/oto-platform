import { useState, type ReactNode } from 'react';
import { ManualDiscount, MerchOrderLine, Wristband } from '@/types';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { availableMerchQuantity } from '@/api/stock';
import { resolveRateToday } from '@/lib/pricingMode';
import { taxRowsOf, type TaxBreakdownBaht } from '@/lib/cartWire';
import { formatDiscountDetail, formatDiscountTarget } from '@/lib/manualDiscount';
import { bahtText } from '@/lib/bahtText';
import { PromoCodeEntry, type PromoCodeRow } from '@/components/fnb/PromoCodeEntry';
import type { OrderColumn } from '@/lib/orderPanelFold';
import {
  DiscountOrVoucherButton,
  DiscountOrVoucherWindow,
  type AppliedDiscount,
} from '@/components/shared/DiscountOrVoucherWindow';
import { OrderRail } from '@/components/shared/OrderRail';
import {
  Wallet,
  UserRound,
  ShoppingBag,
  Trash2,
  X,
  BadgePercent,
  ChevronRight,
} from 'lucide-react';

interface MerchCartProps {
  wristband: Wristband | null;
  /** SCRUM-1204 — the order's customer an "Add to this order" sale belongs to, in place of "Guest sale". */
  customerName?: string | null;
  lines: MerchOrderLine[];
  total: number;
  manualDiscounts: ManualDiscount[];
  manualAmounts: Record<string, number>;
  taxBreakdown: TaxBreakdownBaht;
  /**
   * WHERE THE FIGURES ON THIS PANEL CAME FROM (S2-09b), drawn just above the
   * charge button. Passed in, because which engine priced the sale is the
   * station's business and not this panel's; it renders nothing when the
   * platform priced it and agreed with the till.
   */
  priceNote?: ReactNode;
  /**
   * WHY THE CHARGE BUTTON IS OFF, beyond an empty sale — SCRUM-352, the same
   * prop the F&B panel takes (`components/fnb/FnbCart.tsx`, SCRUM-342).
   *
   * Set when the sale as it stands cannot be sold: the platform refused to
   * price it, so the press could only carry the guest to the payment screen and
   * meet the same rule at commit. Null when there is no such reason, which
   * includes a sale this till priced on its own — that figure is the documented
   * fallback and the panel says whose it is.
   *
   * Passed in rather than decided here, for the reason `priceNote` is: this
   * component draws a sale, and whether the platform will take it is the
   * station's business. The reason is not drawn twice — `priceNote` above the
   * button already names it — it rides the button as its title.
   */
  chargeBlockedReason?: string | null;
  /**
   * THE PROMO CODES ON THIS SALE, as the quote reports them (SCRUM-362) — the
   * same prop the F&B panel takes, drawn by the same component, so a code reads
   * identically at either counter. Absent leaves the entry off.
   */
  promoCodes?: PromoCodeRow[];
  /** The refusal for the last code staff entered, shown under the field. */
  promoError?: string;
  onChangeQty: (lineId: string, qty: number) => void;
  onClear: () => void;
  onCheckout: () => void;
  onSwitchTab: () => void;
  onAddManualDiscount: () => void;
  onRemoveManualDiscount: (id: string) => void;
  onApplyPromoCode?: (code: string) => void;
  onRemovePromoCode?: (code: string) => void;
  /**
   * SCRUM-1205 — set when the sale already carries its one discount: the
   * promo code entry and "Add manual discount" are greyed and this says which.
   */
  oneDiscountNote?: string | null;
  /**
   * SCRUM-1213 — THE COUNTER'S COLUMN (the iPad mini layout), as the ticket
   * till's (`components/till/OrderSummary.tsx`): the lines are the only part
   * that scrolls, the promo code and manual discount open behind one "Discount
   * or voucher" button, the tax rows and Charge stay at the foot, and the
   * column folds to a rail. Absent on the phone till.
   */
  column?: OrderColumn;
  /** Column only — a refusal at the moment of use (Cancel refused), above the foot. */
  notices?: ReactNode;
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

export function MerchCart({
  wristband,
  customerName,
  lines,
  total,
  manualDiscounts,
  manualAmounts,
  taxBreakdown,
  priceNote,
  chargeBlockedReason,
  promoCodes,
  promoError,
  onChangeQty,
  onClear,
  onCheckout,
  onSwitchTab,
  onAddManualDiscount,
  onRemoveManualDiscount,
  onApplyPromoCode,
  onRemovePromoCode,
  oneDiscountNote,
  column,
  notices,
}: MerchCartProps) {
  const isEmpty = lines.length === 0;
  const chargeBlocked = Boolean(chargeBlockedReason);
  // SCRUM-1213 — the "Discount or voucher" window, in the counter's column.
  const [discountOpen, setDiscountOpen] = useState(false);

  const lineDiscountsFor = (id: string) =>
    manualDiscounts.filter((md) => md.scope === 'line' && md.targetLineId === id);
  const orderDiscounts = manualDiscounts.filter((md) => md.scope === 'order');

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
        <div className="flex items-center gap-3">
          <div className={`${tabMark} bg-primary/20 text-primary`}>
            <UserRound className={tabMarkIcon} />
          </div>
          <div className="min-w-0 flex-1">
            <div className={`${tabName} truncate`}>
              {wristband.customerNickname}
            </div>
            <div className={`flex items-center gap-1 ${tabLine}`}>
              <Wallet className="w-3 h-3" />
              <span className="tabular-nums">฿{bahtText(wristband.creditBalanceTHB ?? 0)} credit</span>
              <span className="opacity-50">•</span>
              <span className="font-mono">#{wristband.code}</span>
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
            <div className={tabName}>{customerName || 'Guest sale'}</div>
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
        <ShoppingBag className={column ? 'w-[18px] h-[18px] text-primary' : 'w-5 h-5'} />
        Sale
        {!isEmpty && <span className="text-muted-foreground font-medium">({lines.length})</span>}
      </div>
      {titleEnd}
    </div>
  );

  const emptyState = (
    <div className="flex-1 flex flex-col items-center justify-center text-center text-muted-foreground px-4">
      <ShoppingBag className="w-10 h-10 mb-3 opacity-40" />
      <p>Tap shop items to add them to the sale.</p>
    </div>
  );

  const linesList = (
    <div className="space-y-2">
      {lines.map((line) => (
        <div key={line.id} className={`rounded-[12px] border ${column ? 'px-3 py-2.5 bg-card' : 'p-2.5 bg-background'}`}>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="font-bold leading-tight truncate">
                {line.merchItem.name}
                {line.variantLabel && (
                  <span className="ml-1 text-sm font-normal text-muted-foreground">
                    ({line.variantLabel})
                  </span>
                )}
              </div>
              <div className="text-xs text-muted-foreground tabular-nums">
                ฿{bahtText(resolveRateToday(line.merchItem.price))} each
              </div>
            </div>
            <QuantityStepper
              value={line.qty}
              max={availableMerchQuantity(line.merchItem, line.variantId)}
              onChange={(q) => onChangeQty(line.id, q)}
              size="sm"
              ariaLabel={line.merchItem.name}
            />
            <div className="font-bold tabular-nums shrink-0 w-16 text-right">
              ฿{bahtText(line.lineTotal)}
            </div>
          </div>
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
      ))}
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

  const discountControls = (
    <>
      {/* Promo codes above the manual discounts — the order the till's panel
          puts them in. */}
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

      {/* SCRUM-1205 — one discount per order: which one this sale has. */}
      {oneDiscountNote && (
        <p className="mb-2 px-1 text-xs text-foreground/60" data-testid="one-discount-note">{oneDiscountNote}</p>
      )}
      <Button
        variant="outline"
        className="w-full gap-2 border-dashed mb-4"
        disabled={isEmpty || !!oneDiscountNote}
        onClick={addManualDiscount}
      >
        <BadgePercent className="w-4 h-4" />
        Add manual discount
      </Button>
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
   * SCRUM-1213 — THE SHOP COLUMN, as the ticket till's: the title with its
   * fold and Clear; the tab (band or guest); the lines, the only part that
   * scrolls; one "Discount or voucher" button and any refusal waiting; the tax
   * rows and Charge, which never move. Folded, the column is the rail: the
   * number of items, the total and this panel's Charge.
   */
  if (column) {
    const applied: AppliedDiscount[] = [
      ...(promoCodes ?? []).map((promo) => ({
        key: `code:${promo.code}`,
        label: `Promo code ${promo.code}`,
        amount: `-฿${bahtText(promo.amount)}`,
        ...(onRemovePromoCode ? { onRemove: () => onRemovePromoCode(promo.code) } : {}),
      })),
      ...manualDiscounts.map((md) => {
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
          count={lines.reduce((n, line) => n + line.qty, 0)}
          total={`฿${bahtText(total)}`}
          payLabel={`Charge ฿${bahtText(total)}`}
          payDisabled={isEmpty || chargeBlocked}
          payTitle={chargeBlockedReason ?? null}
          onPay={onCheckout}
          held={chargeBlockedReason ? { words: 'Charge held', reason: chargeBlockedReason } : null}
          attention={Boolean(notices)}
          onOpen={() => column.onFold(false)}
        />
      );
    }

    return (
      <div className="flex flex-col h-full">
        {orderTitle}

        {tabHeader}

        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto -mx-2 px-2 pt-1" data-testid="merch-cart-scroll">
          {isEmpty ? emptyState : linesList}
        </div>

        <div className="shrink-0 mt-3 space-y-3">
          <DiscountOrVoucherButton applied={applied} onOpen={() => setDiscountOpen(true)} />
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
      <div className="contents md:max-xl:flex md:max-xl:flex-col md:max-xl:flex-1 md:max-xl:min-h-0 md:max-xl:overflow-y-auto md:max-xl:-mx-2 md:max-xl:px-2" data-testid="merch-cart-scroll">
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

      {/* The panel's foot. `[&>:first-child]:mt-0`: the gap above it is the
          one the button over it keeps, as when both stood in one block. */}
      <div className="shrink-0 [&>:first-child]:mt-0">
        {chargeFoot}
      </div>
    </div>
  );
}
