import { useState } from 'react';
import { Ban } from 'lucide-react';
import type { BandDiscardView } from '@oto/shared';
import { bandStateLine, bandTimeOf } from '@/lib/bandDiscard';
import { Button } from '@/components/ui/button';
import { useOperator } from '@/auth/OperatorContext';
import { BandDiscardDialog, type DiscardableBand } from '@/components/bands/BandDiscardDialog';

/**
 * SCRUM-1200 — "DISCARD BAND" AFTER A SCAN AT THE TILL, and what a discarded
 * band says when it is scanned: "Discarded by <name> at <time>" with the
 * reason. The scan's own read (`GET /sales/band-holder`) carries the band's id,
 * short code and discard since SCRUM-1200; an older read carries none, and
 * then nothing is shown here. After a discard the window closes, so the next
 * scan reads the band as it now is.
 */

interface ScannedBand {
  kind: 'kid' | 'adult';
  status: string;
  name: string | null;
  bandId?: string;
  shortCode?: string | null;
  discarded?: BandDiscardView | null;
}

export function BandScanDiscard({ holder, onDone }: { holder: ScannedBand; onDone: () => void }) {
  const { can } = useOperator();
  const [discarding, setDiscarding] = useState<DiscardableBand | null>(null);
  if (holder.discarded) {
    return (
      <p role="status" className="rounded border border-rose-400 p-2 text-sm" data-testid="band-scan-discarded">
        {bandStateLine(holder, bandTimeOf)}
      </p>
    );
  }
  if (!holder.bandId || holder.status !== 'active' || !can('pos:band:discard')) return null;
  const band: DiscardableBand = {
    id: holder.bandId,
    kind: holder.kind,
    shortCode: holder.shortCode ?? null,
    name: holder.name,
  };
  return (
    <>
      <Button variant="outline" className="gap-1" onClick={() => setDiscarding(band)} data-testid="band-scan-discard">
        <Ban className="w-4 h-4" />
        Discard band
      </Button>
      <BandDiscardDialog
        band={discarding}
        onOpenChange={(open) => !open && setDiscarding(null)}
        onDiscarded={() => onDone()}
      />
    </>
  );
}
