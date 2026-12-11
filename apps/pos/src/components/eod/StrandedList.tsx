import {
  STRANDED_REASON_LABEL,
  STRANDED_RESOLUTION_REASONS,
  type EodOverride,
  type EodStrandedRow,
  type StrandedResolutionReason,
} from '@oto/shared';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { Users } from 'lucide-react';

const timeOf = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function RowDetail({ row }: { row: EodStrandedRow }) {
  const title = row.kind === 'band' ? `Band ${row.bandCode ?? ''}`.trim() : (row.childName ?? 'Child');
  const parts: string[] = [];
  if (row.kind === 'band' && row.lastGateEvent) {
    parts.push(
      `Last ${row.lastGateEvent.kind} ${timeOf(row.lastGateEvent.at)}${row.lastGateEvent.stationName ? ` · ${row.lastGateEvent.stationName}` : ''}`,
    );
  }
  if (row.kind === 'checkin' && row.checkedInAt) parts.push(`Checked in ${timeOf(row.checkedInAt)}`);
  if (row.kind === 'checkin' && row.bandCode) parts.push(`Band ${row.bandCode}`);
  if (row.sale?.receiptNumber) parts.push(`Sale ${row.sale.receiptNumber}`);
  const guardian = [row.guardian?.name, row.guardian?.phone].filter(Boolean).join(' · ');
  // SCRUM-960 — a band's code has no break in it (staging's ran to 47
  // characters): `wrap-anywhere` lets it break inside its line, so the row is
  // never wider than the card. Without it the phone's End of Day was drawn as
  // wide as the code, and Close Day, Download CSV and the notice under it ran
  // off the right of the screen (picture 17b). Words still wrap between words.
  return (
    <div className="min-w-0">
      <div className="text-sm font-medium wrap-anywhere">
        {title}
        {row.childrenWithBand > 0 && (
          <span className="font-normal text-muted-foreground">
            {' '}
            + {row.childrenWithBand} {row.childrenWithBand === 1 ? 'child' : 'children'}
          </span>
        )}
      </div>
      {parts.length > 0 && <div className="text-xs text-muted-foreground wrap-anywhere">{parts.join(' · ')}</div>}
      {guardian && <div className="text-xs text-muted-foreground">Guardian: {guardian}</div>}
    </div>
  );
}

/**
 * S2-15a round 2 — UI ADDITION. Who the branch still counts inside at close:
 * bands whose last gate passage was an entry, and children still checked in.
 * Each is cleared with the reason it is stranded; while any is left, Close Day
 * needs a manager's reason. On a closed day, the override is shown with the
 * rows it was given over. Same cards and muted rows as the rest of the tab.
 */
export function StrandedList({
  rows,
  override,
  readOnly,
  resolving,
  error,
  canOverride,
  overrideReason,
  onOverrideReason,
  onResolve,
  compact = false,
}: {
  rows: readonly EodStrandedRow[];
  override: EodOverride | null;
  readOnly: boolean;
  resolving: string | null;
  error: string | null;
  canOverride: boolean;
  overrideReason: string;
  onOverrideReason: (reason: string) => void;
  onResolve: (row: EodStrandedRow, reason: StrandedResolutionReason) => void;
  compact?: boolean;
}) {
  const shown = readOnly ? (override?.stranded ?? []) : rows;
  if (shown.length === 0) return null;
  // SCRUM-1236 — the iPad's End of Day as the owner's design draws it: each
  // one on a row with its three ways out at the right (under it where the row
  // is narrow), the count of those left beside the title. The phone
  // (`compact`) keeps its own.
  const till = !compact;
  return (
    <Card className={cn(compact ? 'p-4 bg-card/50' : '@container/stranded rounded-[14px] bg-card shadow-none px-4 pt-3 pb-3.5')}>
      <div
        className={cn(
          'flex items-center gap-2 text-sm',
          till ? 'flex-wrap justify-between font-bold mb-2.5' : 'font-medium text-muted-foreground mb-3',
        )}
      >
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <Users className="w-4 h-4 text-primary" />
          Still counted inside
          <span className={till ? 'text-xs font-medium text-muted-foreground' : 'font-normal'}>
            {readOnly ? '· at close' : '· resolve each before Close Day'}
          </span>
        </span>
        {till && !readOnly && (
          <span className="shrink-0 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
            {shown.length} inside
          </span>
        )}
      </div>
      <div className={till ? 'space-y-1.5' : 'space-y-2'}>
        {shown.map((row) => (
          <div
            key={`${row.kind}:${row.subjectId}`}
            className={
              till
                ? 'rounded-[10px] bg-background px-3 py-2.5 flex flex-col gap-2 @2xl/stranded:flex-row @2xl/stranded:items-center @2xl/stranded:justify-between'
                : 'rounded-[12px] bg-muted/40 p-3 space-y-2'
            }
          >
            <RowDetail row={row} />
            {!readOnly && (
              <div className={cn('flex flex-wrap gap-2', compact && 'grid grid-cols-1', till && 'shrink-0')}>
                {STRANDED_RESOLUTION_REASONS.map((reason) => (
                  <Button
                    key={reason}
                    variant="outline"
                    size="sm"
                    className={compact ? 'h-10 w-full' : 'h-11 bg-card'}
                    disabled={resolving !== null}
                    onClick={() => onResolve(row, reason)}
                  >
                    {STRANDED_REASON_LABEL[reason]}
                  </Button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {error && !readOnly && (
        <p role="alert" className="mt-3 text-xs text-amber-600">
          {error}
        </p>
      )}
      {readOnly && override && (
        <div className="mt-3 rounded-xl bg-muted/50 px-4 py-3 text-sm">
          <span className="font-semibold">Closed by manager override.</span>{' '}
          <span className="text-muted-foreground">
            {override.reason} — {override.by.name ?? 'Unknown'}
          </span>
        </div>
      )}
      {!readOnly && (
        <div className="mt-4">
          {canOverride ? (
            <label className="flex flex-col gap-1.5 text-sm text-muted-foreground">
              Manager override — close with these still counted inside
              <Textarea
                value={overrideReason}
                placeholder="Why the day closes with people still counted inside…"
                onChange={(e) => onOverrideReason(e.target.value)}
                className="min-h-[64px] bg-muted/50 [color-scheme:dark]"
              />
            </label>
          ) : (
            <p className="text-xs text-muted-foreground">
              Resolve each one, or ask a manager to close the day with a reason.
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
