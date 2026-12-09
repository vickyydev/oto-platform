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
    <Card className="p-4 shrink-0 bg-card/50" data-testid="sale-band-discards">
      <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">Bands</div>
      <div className="space-y-2">
        {bands.map((b) => {
          const state = bandStateLine(b, fmt);
          return (
            <div key={b.id} className="text-sm border-l-2 border-primary/40 pl-3" data-testid="sale-band-row">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium flex items-center gap-1.5 min-w-0">
                  <Tag className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span className="truncate">
                    <span className="font-mono">{b.shortCode ?? 'No code'}</span>
                    {` · ${b.kind === 'kid' ? 'Kids band' : 'Adult band'}`}
                    {b.childName ? ` · ${b.childName}` : ''}
                  </span>
                </span>
                {mayDiscardBand(b) && mayDiscard && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1 shrink-0"
                    onClick={() => setDiscarding({ id: b.id, kind: b.kind, shortCode: b.shortCode, name: b.childName })}
                    data-testid="sale-band-discard"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Discard band
                  </Button>
                )}
              </div>
              {state && (
                <div className={`text-xs ${b.discarded ? 'text-rose-400' : 'text-muted-foreground'}`}>{state}</div>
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
