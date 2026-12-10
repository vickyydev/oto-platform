import { ChevronRight, Hourglass } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { HeldSalesState } from '@/lib/heldSales';

/**
 * SCRUM-1225 — "HELD SALES · N", always in sight: the button that opens the
 * branch's Held sales list in its window (`HeldSalesWindow`). On the counter's
 * till it stands at the top of the Current Order panel, and as a tile on the
 * folded rail (`rail`); on the phone, atop its first step. Amber while
 * anything is held (the list's own tint), a dashed outline when nothing is,
 * in the shape of the "Discount or voucher" button. Its own file, so an order
 * panel that draws it does not load the desk behind it.
 */
export function heldSalesWords(held: HeldSalesState): string {
  if (held.error) return 'Held sales · list not read';
  if (!held.loaded) return 'Held sales';
  return `Held sales · ${held.counts.held + held.counts.partPaid}`;
}

export function HeldSalesButton({
  held,
  onOpen,
  rail = false,
  compact = false,
}: {
  held: HeldSalesState;
  onOpen: () => void;
  rail?: boolean;
  /**
   * SCRUM-1236 — beside the Current Order title, as the owner's design draws
   * it: a small 28px button with the same words, amber while anything is held.
   */
  compact?: boolean;
}) {
  const count = held.counts.held + held.counts.partPaid;
  const waiting = held.loaded && count > 0;
  const words = heldSalesWords(held);
  const tint = waiting
    ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:text-amber-200'
    : 'border-dashed border-foreground/25 text-muted-foreground hover:bg-muted/50';
  if (rail) {
    return (
      <button
        type="button"
        onClick={onOpen}
        data-testid="held-sales-open"
        title={words}
        className={cn(
          'flex min-h-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5 text-[11px] font-semibold leading-tight transition-colors',
          tint,
        )}
      >
        <Hourglass className="h-4 w-4" />
        Held sales
        {held.loaded && <span className="tabular-nums">{held.error ? '!' : count}</span>}
      </button>
    );
  }
  if (compact) {
    return (
      <button
        type="button"
        onClick={onOpen}
        data-testid="held-sales-open"
        title={words}
        className={cn(
          'flex h-7 min-w-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors',
          waiting ? tint : 'border-border bg-card text-foreground hover:bg-muted/50',
        )}
      >
        <Hourglass className="h-3.5 w-3.5 shrink-0" />
        {/* SCRUM-1236 — on a small screen (the owner's responsive note) the
            narrow column has no room for the words beside its title: the
            hourglass and the count, as the folded rail draws them, the words
            its tooltip and its name for a screen reader. */}
        <span className="min-w-0 truncate compact:sr-only">{words}</span>
        {held.loaded && (
          <span aria-hidden="true" className="hidden tabular-nums compact:inline">{held.error ? '!' : count}</span>
        )}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="held-sales-open"
      className={cn(
        'flex h-11 w-full shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors',
        tint,
      )}
    >
      <Hourglass className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate text-left">{words}</span>
      <ChevronRight className="h-4 w-4 shrink-0" />
    </button>
  );
}
