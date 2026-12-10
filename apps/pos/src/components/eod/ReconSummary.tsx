import { Card } from '@/components/ui/card';
import { CheckCircle2, AlertTriangle, Hourglass } from 'lucide-react';
import { EndOfDay } from '@/types';
import { reconVerdict, RECON_TOLERANCE_THB } from '@/lib/endOfDay';
import { cn } from '@/lib/utils';
import { groupedBahtText } from '@/lib/bahtText';

/**
 * Prominent bottom-line: total expected vs total actual and the day's net over/short,
 * with a single verdict — green "balanced", red flag when any channel is off, amber
 * while counts are still outstanding.
 */
export function ReconSummary({ record, look }: {
  record: EndOfDay;
  /** SCRUM-1236 — the iPad's End of Day as the owner's design draws it; the phone keeps its own. */
  look?: 'till';
}) {
  const till = look === 'till';
  const verdict = reconVerdict(record);
  const over = record.totalDifferenceTHB;
  const countedLines = record.lines.filter((line) => line.actualTHB !== null).length;
  const hasCount = countedLines > 0;
  const partialCount = hasCount && countedLines < record.lines.length;

  const hasVariance = record.lines.some((line) => line.actualTHB !== null && line.differenceTHB !== 0);
  const styles = {
    ok: { ring: 'border-emerald-500/40 bg-emerald-500/10', text: 'text-emerald-400', Icon: CheckCircle2, label: hasVariance ? `Within ฿${groupedBahtText(RECON_TOLERANCE_THB)} per channel` : 'Balanced' },
    off: { ring: 'border-rose-500/40 bg-rose-500/10', text: 'text-rose-400', Icon: AlertTriangle, label: 'Out of balance' },
    pending: { ring: 'border-amber-500/40 bg-amber-500/10', text: 'text-amber-400', Icon: Hourglass, label: 'Counts outstanding' },
  }[verdict];

  // The design's darker words on the light tint, where the phone keeps its own.
  const textClass = till
    ? { ok: 'text-emerald-700 dark:text-emerald-300', off: 'text-rose-700 dark:text-rose-300', pending: 'text-amber-800 dark:text-amber-300' }[verdict]
    : styles.text;
  const { Icon } = styles;
  const overText = `${over > 0 ? '+' : over < 0 ? '-' : ''}฿${groupedBahtText(Math.abs(over))}`;

  return (
    <Card className={cn(till ? 'rounded-[14px] shadow-none px-4 py-3 border' : 'p-5 border', styles.ring)}>
      <div className={cn('flex flex-wrap items-center justify-between', till ? 'gap-3 h-full' : 'gap-4')}>
        <div className={cn('flex items-center gap-2', till ? 'text-sm font-bold' : 'font-semibold', textClass)}>
          <Icon className="w-5 h-5" />
          {styles.label}
        </div>
        <div className={cn('flex items-center text-sm', till ? 'gap-5' : 'gap-6')}>
          <div className="text-right">
            <div className={cn('text-muted-foreground', till && 'text-[11px]')}>Expected</div>
            <div className={cn('tabular-nums', till ? 'text-base font-extrabold whitespace-nowrap' : 'text-lg font-bold')}>
              ฿{groupedBahtText(record.totalExpectedTHB)}
            </div>
          </div>
          <div className="text-right">
            <div className={cn('text-muted-foreground', till && 'text-[11px]')}>{partialCount ? 'Counted so far' : 'Actual'}</div>
            <div className={cn('tabular-nums', till ? 'text-base font-extrabold whitespace-nowrap' : 'text-lg font-bold')}>
              {hasCount ? `฿${groupedBahtText(record.totalActualTHB)}` : 'Awaiting count'}
            </div>
          </div>
          <div className="text-right">
            <div className={cn('text-muted-foreground', till && 'text-[11px]')}>{partialCount ? 'Over / short so far' : 'Over / short'}</div>
            <div className={cn('tabular-nums', till ? 'text-base font-extrabold whitespace-nowrap' : 'text-lg font-bold', textClass)}>{hasCount ? overText : 'Awaiting count'}</div>
          </div>
        </div>
      </div>
    </Card>
  );
}
