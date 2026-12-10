import { Banknote } from 'lucide-react';
import { groupedSatangText } from '@/lib/bahtText';
import type { CashChange } from '@/lib/changeToGive';
import { cn } from '@/lib/utils';

/**
 * SCRUM-1232 — "Change to give ฿460", large, with "Cash received ฿1,000" under
 * it: drawn near the top of each completed-sale screen (Tickets, F&B, Shop, the
 * phone till), staff side only. Nothing at all when there is no change to give
 * (`changeToGive` answered null).
 */
export function ChangeToGiveNotice({ change, className }: { change: CashChange | null; className?: string }) {
  if (!change) return null;
  return (
    <div
      role="status"
      data-testid="change-to-give"
      className={cn('rounded-xl border-2 border-amber-500/50 bg-amber-500/10 px-5 py-3 text-center', className)}
    >
      {/* `max-sm:text-2xl`: on a phone the line stays on one row up to ฿9,999. */}
      <p className="flex items-center justify-center gap-2 text-3xl max-sm:text-2xl font-bold tabular-nums">
        <Banknote className="w-7 h-7 shrink-0 text-amber-500" />
        <span>Change to give ฿{groupedSatangText(change.changeSatang)}</span>
      </p>
      <p className="mt-0.5 text-base text-muted-foreground tabular-nums">
        Cash received ฿{groupedSatangText(change.receivedSatang)}
      </p>
    </div>
  );
}
