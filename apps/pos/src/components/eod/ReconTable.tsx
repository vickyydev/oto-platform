import { EdcTerminal, ReconLine } from '@/types';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { channelLabel, lineFlag, ReconFlag } from '@/lib/endOfDay';
import { AmountInput } from './AmountInput';
import { cn } from '@/lib/utils';
import { groupedBahtText } from '@/lib/bahtText';

const DIFF_CLASS: Record<ReconFlag, string> = {
  ok: 'text-emerald-700 dark:text-emerald-400',
  off: 'text-rose-700 dark:text-rose-400',
  pending: 'text-muted-foreground',
};

function diffText(line: ReconLine): string {
  if (line.actualTHB === null) return '—';
  const sign = line.differenceTHB > 0 ? '+' : line.differenceTHB < 0 ? '-' : '';
  return `${sign}฿${groupedBahtText(Math.abs(line.differenceTHB))}`;
}

/**
 * The reconciliation grid: one row per payment channel (each EDC terminal listed
 * separately by TID) showing Expected | Actual | Difference. The cash row's actual
 * is derived from the drawer count (entered in the Cash count card), so it's shown
 * read-only here. Difference turns green within tolerance, red when off.
 *
 * SCRUM-1236 — as the owner's design draws it: small capital headings, a
 * finger-high row per channel, the Actual field a fixed width at the right.
 */
const HEAD = 'h-8 text-[11px] font-bold uppercase tracking-[0.5px] text-muted-foreground';
export function ReconTable({
  lines,
  terminals,
  readOnly,
  onActual,
}: {
  lines: ReconLine[];
  terminals: EdcTerminal[];
  readOnly: boolean;
  onActual: (channel: string, value: number | null) => void;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className={HEAD}>Channel</TableHead>
          <TableHead className={cn(HEAD, 'text-right w-[110px]')}>Expected</TableHead>
          <TableHead className={cn(HEAD, 'text-right w-[166px]')}>Actual</TableHead>
          <TableHead className={cn(HEAD, 'text-right w-[100px]')}>Difference</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((l) => {
          const flag = lineFlag(l);
          const label = channelLabel(l.channel, terminals);
          return (
            <TableRow key={l.channel}>
              <TableCell className="py-1 text-[13px] font-semibold">{label}</TableCell>
              <TableCell className="py-1 text-right text-[13px] tabular-nums">
                ฿{groupedBahtText(l.expectedTHB)}
              </TableCell>
              <TableCell className="py-1 text-right">
                {l.channel === 'cash' ? (
                  <span className="text-[13px] text-muted-foreground tabular-nums">
                    {l.actualTHB === null
                      ? 'from cash count'
                      : `฿${groupedBahtText(l.actualTHB)}`}
                  </span>
                ) : (
                  <AmountInput
                    className="ml-auto w-[150px]"
                    ariaLabel={`Actual for ${label}`}
                    value={l.actualTHB}
                    disabled={readOnly}
                    onChange={(v) => onActual(l.channel, v)}
                  />
                )}
              </TableCell>
              <TableCell
                className={cn('py-1 text-right text-[13px] tabular-nums font-semibold', DIFF_CLASS[flag])}
              >
                {diffText(l)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
