import type { ReactNode } from 'react';
import { ChevronRight, Tag, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/**
 * SCRUM-1213 — ONE "DISCOUNT OR VOUCHER" BUTTON IN THE ORDER PANEL (the
 * owner's answer 4 on the iPad mini layout).
 *
 * The promo code, the voucher code, Issue a voucher, the manual discount and
 * (at F&B) the staff benefit stood one under another in the order column and
 * squeezed the lines to nothing on a small screen. They now open behind one
 * button, in a window holding each cart's own controls, unchanged: the same
 * fields, labels, permissions and presses, with SCRUM-1205's one-discount
 * greying and its reason inside the window as it was in the panel.
 *
 * With a discount on the order the button says which one and its amount, as
 * that discount's own row says them, and its bin takes it off in one press.
 */

/** A discount the order carries, as the button names it. */
export interface AppliedDiscount {
  key: string;
  /** Which discount: "Promo code ZZTEN", "Voucher ABC123", "Manual discount (10% off)". */
  label: string;
  /** What it does to the bill, as its own row prints it ("-฿50", "Free item"); null while it has no figure. */
  amount: string | null;
  /** The row's own remove; absent where it has none (a voucher on a sale already rung up). */
  onRemove?: () => void;
}

/** The button's words for what the order carries, or null when it carries nothing. */
export function appliedDiscountWords(applied: readonly AppliedDiscount[]): string | null {
  const first = applied[0];
  if (!first) return null;
  const more = applied.length > 1 ? ` (+${applied.length - 1} more)` : '';
  return `${first.label}${more}${first.amount ? ` · ${first.amount}` : ''}`;
}

export function DiscountOrVoucherButton({
  applied,
  onOpen,
}: {
  applied: readonly AppliedDiscount[];
  onOpen: () => void;
}) {
  const first = applied[0];
  if (!first) {
    return (
      <button
        type="button"
        onClick={onOpen}
        data-testid="discount-or-voucher"
        className="flex h-11 w-full shrink-0 items-center gap-2 rounded-xl border border-dashed border-foreground/25 px-3 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted/50"
      >
        <Tag className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-left">Discount or voucher</span>
        <ChevronRight className="h-4 w-4 shrink-0" />
      </button>
    );
  }
  const words = appliedDiscountWords(applied)!;
  const more = applied.length > 1 ? ` (+${applied.length - 1} more)` : '';
  // One press takes it off: the bin beside the button is the discount's own
  // remove. With more than one (an order from before SCRUM-1205) each keeps
  // its own bin inside the window.
  const removable = applied.length === 1 ? first.onRemove : undefined;
  return (
    <div className="flex shrink-0 items-stretch gap-2" data-testid="discount-or-voucher-applied">
      <button
        type="button"
        onClick={onOpen}
        data-testid="discount-or-voucher"
        aria-label={`Discount or voucher: ${words}`}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 text-sm font-semibold text-emerald-500 transition-colors hover:bg-emerald-500/20"
      >
        <Tag className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-left">{`${first.label}${more}`}</span>
        {first.amount && <span className="shrink-0 font-bold tabular-nums">{first.amount}</span>}
        <ChevronRight className="h-4 w-4 shrink-0" />
      </button>
      {removable && (
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-11 w-11 shrink-0 border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/20 hover:text-emerald-600"
          aria-label={`Remove ${first.label}`}
          data-testid="discount-or-voucher-remove"
          onClick={removable}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

/**
 * The window. Its body is the cart's own controls; it scrolls as one piece
 * only when they are taller than the screen, and Done (44 px) closes it.
 */
export function DiscountOrVoucherWindow({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] max-w-md flex-col"
        aria-describedby={undefined}
        data-testid="discount-or-voucher-window"
      >
        <DialogHeader>
          <DialogTitle>Discount or voucher</DialogTitle>
        </DialogHeader>
        <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6 py-1">{children}</div>
        <Button type="button" className="h-11 w-full shrink-0" onClick={() => onOpenChange(false)}>
          Done
        </Button>
      </DialogContent>
    </Dialog>
  );
}
