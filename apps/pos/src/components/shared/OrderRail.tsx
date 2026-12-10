import type { ReactNode } from 'react';
import { AlertTriangle, ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * SCRUM-1213 — THE FOLDED ORDER PANEL: a 96 px rail with the number of items,
 * the total and Pay, and the button that opens the panel again.
 *
 * The rail is drawn by each order panel from its own figures, and its Pay is
 * the panel's Pay: the same handler, the same disabled state and the same
 * reason on it, and the same words ("Pay ฿1,040", "Charge ฿460"). Folding
 * never hides what staff must act on: while Pay is held the rail says so, and
 * a refusal waiting in the panel is marked; both open the panel.
 */
export function OrderRail({
  count,
  total,
  payLabel,
  payDisabled,
  payTitle,
  onPay,
  held,
  attention,
  onOpen,
  extra,
}: {
  /** The number of items on the order. */
  count: number;
  /** The panel's total, as its foot prints it ("—" while it cannot be totalled). */
  total: string;
  /** The panel's own words on its Pay or Charge. */
  payLabel: string;
  payDisabled: boolean;
  /** The reason hung on the panel's Pay, when there is one. */
  payTitle?: string | null;
  onPay: () => void;
  /** Pay is held: what the rail says ("Pay held") and the reason. */
  held?: { words: string; reason: string } | null;
  /** A refusal or notice is waiting in the panel. */
  attention?: boolean;
  onOpen: () => void;
  /** SCRUM-1225 — a panel's own tile under the total (the ticket till's Held sales). */
  extra?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col items-stretch gap-2" data-testid="order-rail">
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full shrink-0 px-0"
        aria-label="Open the order panel"
        aria-expanded={false}
        onClick={onOpen}
      >
        <ChevronLeft className="h-5 w-5" />
      </Button>
      <div className="mt-2 shrink-0 text-center">
        <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Order</div>
        <div className="text-2xl font-bold tabular-nums" data-testid="order-rail-count">{count}</div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{count === 1 ? 'item' : 'items'}</div>
        <div className="mt-1 break-words font-bold tabular-nums text-primary" data-testid="order-rail-total">{total}</div>
      </div>
      {extra}
      {attention && (
        <button
          type="button"
          onClick={onOpen}
          data-testid="order-rail-attention"
          aria-label="Needs attention: open the order panel"
          className="flex min-h-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-1 py-1.5 text-[11px] font-semibold leading-tight text-rose-700 dark:text-rose-300"
        >
          <AlertTriangle className="h-4 w-4" />
          Needs attention
        </button>
      )}
      {held && (
        <button
          type="button"
          onClick={onOpen}
          data-testid="order-rail-held"
          aria-label={`${held.words}: ${held.reason} Open the order panel`}
          title={held.reason}
          className="flex min-h-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-1 py-1.5 text-[11px] font-semibold leading-tight text-amber-800 dark:text-amber-300"
        >
          <AlertTriangle className="h-4 w-4" />
          {held.words}
        </button>
      )}
      <div className="flex-1" />
      <Button
        size="lg"
        className="h-auto min-h-20 w-full shrink-0 whitespace-normal break-words px-1 py-2 text-base font-bold leading-tight"
        onClick={onPay}
        disabled={payDisabled}
        title={payTitle ?? undefined}
      >
        {payLabel}
      </Button>
    </div>
  );
}
