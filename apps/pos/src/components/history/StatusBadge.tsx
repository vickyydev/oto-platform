import { TxnStatus } from '@/types';
import { cn } from '@/lib/utils';

/**
 * SCRUM-238 — two states the prototype never had.
 *
 * Its three badges all describe money that was taken. The platform's ledger
 * also holds an order that was rung up and never paid for (`tendering`) and one
 * that was voided, and both turn up in a real day's History. Showing either as
 * "Paid" would put a figure in front of staff that nobody collected, so they get
 * their own words in the same badge.
 */
type BadgeStatus = TxnStatus | 'unpaid' | 'on_tab' | 'part_paid' | 'voided';

const CONFIG: Record<BadgeStatus, { label: string; className: string }> = {
  on_tab: { label: 'On F&B tab', className: 'bg-amber-500/15 text-amber-800 dark:text-amber-400 border-amber-500/30' },
  paid: { label: 'Paid', className: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-400 border-emerald-500/30' },
  partially_refunded: {
    label: 'Partial refund',
    className: 'bg-amber-500/15 text-amber-800 dark:text-amber-400 border-amber-500/30',
  },
  refunded: { label: 'Refunded', className: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30' },
  unpaid: {
    label: 'Unpaid',
    className: 'bg-amber-500/15 text-amber-800 dark:text-amber-400 border-amber-500/30',
  },
  // SCRUM-890 — still open, with money taken on it: what is left is the balance.
  part_paid: {
    label: 'Partly paid',
    className: 'bg-amber-500/15 text-amber-800 dark:text-amber-400 border-amber-500/30',
  },
  voided: { label: 'Voided', className: 'bg-muted text-muted-foreground border-border' },
};

export function StatusBadge({ status, className }: { status: BadgeStatus; className?: string }) {
  const { label, className: tone } = CONFIG[status];
  return (
    <span
      className={cn(
        // SCRUM-1236 — the design's 22px pill; the light theme's tones read on its cream.
        'inline-flex items-center h-[22px] rounded-full border px-2.5 text-[11px] font-bold whitespace-nowrap',
        tone,
        className,
      )}
    >
      {label}
    </span>
  );
}
