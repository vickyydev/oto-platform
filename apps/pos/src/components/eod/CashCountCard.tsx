import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { Banknote } from 'lucide-react';
import { AmountInput } from './AmountInput';
import { differenceFlag, drawerDifference, drawerDifferenceLabel } from '@/lib/endOfDay';
import { cn } from '@/lib/utils';
import { EndOfDay } from '@/types';
import { groupedBahtText } from '@/lib/bahtText';

/**
 * Cash is reconciled by a physical drawer count for the whole branch: staff enter the
 * counted cash, and the card derives cash income (counted − float) and flags it against
 * the POS's expected cash take. The start-of-day float is NOT typed here — it's carried
 * over from the cash left in the drawer at the previous night's close (read-only).
 */
export function CashCountCard({
  cashCount,
  expectedCashTHB,
  floatSourceLabel,
  readOnly,
  onCounted,
  children,
}: {
  cashCount: EndOfDay['cashCount'];
  expectedCashTHB: number;
  /** Provenance of the start-of-day float, e.g. "carried from 2026-06-14 close". */
  floatSourceLabel: string;
  readOnly: boolean;
  onCounted: (v: number | null) => void;
  /** S2-15a — the day's paid-outs and safe drops, shown under the figures when there are any. */
  children?: ReactNode;
}) {
  const income = cashCount.cashIncomeTHB;
  const diff = drawerDifference(income, expectedCashTHB);
  const flag = differenceFlag(diff);

  // SCRUM-1236 — as the owner's design draws it: the count and the carried
  // float side by side, the three figures under them, the notes after.
  return (
    <Card className="rounded-[14px] bg-card shadow-none px-4 pt-3 pb-3.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-bold mb-2.5">
        <Banknote className="w-4 h-4 text-primary" />
        Cash count
        <span className="text-xs font-medium text-muted-foreground">· whole branch drawer</span>
      </div>

      <div className="grid grid-cols-2 gap-2 items-end">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Counted cash
          <AmountInput
            ariaLabel="Counted cash"
            value={cashCount.countedTHB}
            disabled={readOnly}
            onChange={onCounted}
          />
        </label>
        <div className="flex flex-col gap-1 text-xs text-muted-foreground min-w-0">
          <span>
            Float (start of day) · <span>{floatSourceLabel}</span>
          </span>
          <div
            className="h-11 rounded-[10px] bg-muted/30 border border-border/60 px-3 flex items-center justify-end text-base font-semibold text-foreground tabular-nums"
            aria-label="Start-of-day float (carried over)"
          >
            ฿{groupedBahtText(cashCount.floatTHB ?? 0)}
          </div>
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-3 gap-2">
        <div className="rounded-[10px] bg-background px-3 py-2.5">
          <div className="text-xs text-muted-foreground">Cash income</div>
          <div className="text-xl font-extrabold tabular-nums">
            {income === null ? '—' : `฿${groupedBahtText(income)}`}
          </div>
          <div className="text-[11px] text-muted-foreground">counted − float</div>
        </div>
        <div className="rounded-[10px] bg-primary/10 px-3 py-2.5">
          <div className="text-xs text-muted-foreground">Expected cash</div>
          <div className="text-xl font-extrabold tabular-nums">฿{groupedBahtText(expectedCashTHB)}</div>
          <div className="text-[11px] text-muted-foreground">from POS</div>
        </div>
        <div className="rounded-[10px] bg-background px-3 py-2.5">
          <div className="text-xs text-muted-foreground">Difference</div>
          <div
            className={cn(
              'text-xl font-extrabold tabular-nums',
              flag === 'ok' && 'text-emerald-700 dark:text-emerald-400',
              flag === 'off' && 'text-rose-700 dark:text-rose-400',
              flag === 'pending' && 'text-muted-foreground',
            )}
          >
            {diff === null
              ? '—'
              : `${diff > 0 ? '+' : diff < 0 ? '-' : ''}฿${groupedBahtText(Math.abs(diff))}`}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {drawerDifferenceLabel(diff)}
          </div>
        </div>
      </div>
      {children}
    </Card>
  );
}
