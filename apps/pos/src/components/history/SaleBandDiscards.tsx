import { useState } from 'react';
import { Ban, Tag } from 'lucide-react';
import { mayDiscardBand, type BandDiscardView } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useOperator } from '@/auth/OperatorContext';
import { bandStateLine } from '@/lib/bandDiscard';
import { BandDiscardDialog, type DiscardableBand } from '@/components/bands/BandDiscardDialog';

/**
 * SCRUM-1200 — THE SALE'S BANDS IN HISTORY, each with "Discard band", beside
 * the reprint history: a band issued by mistake is stopped here, and a band
 * discarded shows "Discarded by <name> at <time>" with the reason. A band
 * stopped by a full refund says so. Nothing here refunds anything.
 */

interface SaleBand {
  id: string;
  kind: 'kid' | 'adult';
  status: string;
  shortCode: string | null;
  childName: string | null;
  /** From the platform's sale read since SCRUM-1200; absent on an older read. */
  discarded?: BandDiscardView | null;
}

export function SaleBandDiscards({
  bands,
  fmt,
  onChange,
}: {
  bands: readonly SaleBand[];
  fmt: (iso: string) => string;
  onChange: () => void;
}) {
  const { can } = useOperator();
  const [discarding, setDiscarding] = useState<DiscardableBand | null>(null);
  if (bands.length === 0) return null;
  const mayDiscard = can('pos:band:discard');
  return (
    // SCRUM-1236 — the owner's Bands card: each band on a cream row, Discard at its end.
    <Card className="px-3.5 pt-2 pb-2.5 shrink-0 bg-card shadow-none rounded-[12px]" data-testid="sale-band-discards">
      <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-1">Bands</div>
      <div className="space-y-1">
        {bands.map((b) => {
          const state = bandStateLine(b, fmt);
          return (
            <div key={b.id} className="text-xs rounded-[10px] bg-background px-2.5 py-1" data-testid="sale-band-row">
              <div className="flex items-center justify-between gap-2 min-h-8">
                <span className="flex items-center gap-2 min-w-0">
                  <Tag className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span className="truncate text-muted-foreground">
                    <span className="font-mono font-semibold text-foreground">{b.shortCode ?? 'No code'}</span>
                    {` · ${b.kind === 'kid' ? 'Kids band' : 'Adult band'}`}
                    {b.childName ? ` · ${b.childName}` : ''}
                  </span>
                </span>
                {mayDiscardBand(b) && mayDiscard && (
                  <Button
                    variant="outline"
                    className="h-11 px-2.5 rounded-lg bg-card text-xs font-semibold gap-1.5 shrink-0"
                    onClick={() => setDiscarding({ id: b.id, kind: b.kind, shortCode: b.shortCode, name: b.childName })}
                    data-testid="sale-band-discard"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Discard band
                  </Button>
                )}
              </div>
              {state && (
                <div className={`text-xs pb-0.5 ${b.discarded ? 'text-rose-700 dark:text-rose-400' : 'text-muted-foreground'}`}>{state}</div>
              )}
            </div>
          );
        })}
      </div>
      <BandDiscardDialog
        band={discarding}
        onOpenChange={(open) => !open && setDiscarding(null)}
        onDiscarded={() => onChange()}
      />
    </Card>
  );
}
