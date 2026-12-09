import { useState } from 'react';
import { Ban } from 'lucide-react';
import { mayDiscardBand, type PartyArrivalBand } from '@oto/shared';
import { bandStateLine, bandTimeOf } from '@/lib/bandDiscard';
import { Button } from '@/components/ui/button';
import { BandDiscardDialog, type DiscardableBand } from '@/components/bands/BandDiscardDialog';

/**
 * SCRUM-1200 — THE PARTY'S BANDS, newest first, inside the Arrivals block:
 * every band of the party's check-ins (an arrival's or a named guest's), each
 * live one with "Discard band". A discarded band shows who discarded it and
 * when; the arrived count drops with it, and a new band is issued the usual
 * way with the Issue buttons above.
 */

export function PartyArrivalBands({
  bands,
  mayDiscard,
  onChange,
}: {
  bands: readonly PartyArrivalBand[];
  /** `pos:band:discard`, read by the party page. */
  mayDiscard: boolean;
  onChange: () => void;
}) {
  const [discarding, setDiscarding] = useState<DiscardableBand | null>(null);
  if (bands.length === 0) return null;
  return (
    <div className="mt-4" data-testid="party-arrival-bands">
      <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">Bands issued</div>
      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
        {bands.map((b) => {
          const state = bandStateLine(b, bandTimeOf);
          return (
            <div
              key={b.id}
              className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm ${
                b.status === 'active' ? '' : 'opacity-70'
              }`}
              data-testid="party-arrival-band"
            >
              <div className="min-w-0">
                <div className="truncate">
                  <span className="font-mono font-semibold">{b.shortCode ?? 'No code'}</span>
                  <span className="text-muted-foreground">
                    {` · ${b.kind === 'kid' ? 'Kids band' : 'Adult band'}`}
                    {b.guestName ? ` · ${b.guestName}` : ''}
                    {` · ${bandTimeOf(b.createdAt)}`}
                  </span>
                </div>
                {state && <div className={`text-xs ${b.discarded ? 'text-rose-400' : 'text-muted-foreground'}`}>{state}</div>}
              </div>
              {mayDiscardBand(b) && mayDiscard && (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1 shrink-0"
                  onClick={() => setDiscarding({ id: b.id, kind: b.kind, shortCode: b.shortCode, name: b.guestName })}
                  data-testid="party-arrival-band-discard"
                >
                  <Ban className="w-3.5 h-3.5" />
                  Discard band
                </Button>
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
    </div>
  );
}
