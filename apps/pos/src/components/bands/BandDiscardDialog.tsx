import { useEffect, useRef, useState } from 'react';
import { Ban, Loader2 } from 'lucide-react';
import {
  BAND_DISCARD_NO_REFUND,
  bandDiscardTitle,
  newId,
  type BandDiscardAnswer,
} from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/api/client';
import { bandDiscardApi } from '@/api/bandDiscard';
import { toast } from '@/hooks/use-toast';

/**
 * SCRUM-1200 — THE CONFIRMATION WINDOW FOR "DISCARD BAND": names the band (its
 * short code, kids or adult), takes an optional reason, and says that nothing
 * is refunded. One press keeps its action id until it has a definite answer,
 * so a press whose answer was lost is sent again as the same discard.
 */

export interface DiscardableBand {
  id: string;
  kind: 'kid' | 'adult';
  shortCode: string | null;
  /** The guest or child the band was issued to, when known. */
  name?: string | null;
}

/** Whether a failed press is settled (a refusal in words) or may have reached the platform. */
const settled = (err: unknown) => err instanceof ApiError && err.status < 500 && err.code !== 'IDEMPOTENCY_IN_FLIGHT';

export function BandDiscardDialog({
  band,
  onOpenChange,
  onDiscarded,
}: {
  /** The band to discard; null keeps the window closed. */
  band: DiscardableBand | null;
  onOpenChange: (open: boolean) => void;
  onDiscarded: (answer: BandDiscardAnswer) => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const actionId = useRef<string | null>(null);

  const bandId = band?.id ?? null;
  useEffect(() => {
    // A fresh window, a fresh press.
    setReason('');
    actionId.current = bandId ? newId() : null;
  }, [bandId]);

  const confirm = async () => {
    if (!band || busy) return;
    const id = actionId.current ?? newId();
    actionId.current = id;
    setBusy(true);
    try {
      const answer = await bandDiscardApi.discard(band.id, {
        ...(reason.trim() ? { reason: reason.trim() } : {}),
        actionId: id,
      });
      actionId.current = null;
      // SCRUM-1200 — a party band on the tab: whether its charge went with it, or a manager must refund it.
      toast({
        title: `${bandDiscardTitle(band)} discarded`,
        description: answer.tabCharge ? `It no longer opens the gate. ${answer.tabCharge.note}` : 'It no longer opens the gate.',
        ...(answer.tabCharge && !answer.tabCharge.takenOff ? { variant: 'destructive' as const } : {}),
      });
      onDiscarded(answer);
      onOpenChange(false);
    } catch (err) {
      if (settled(err)) actionId.current = newId();
      toast({
        title: 'Band not discarded',
        description: err instanceof Error ? err.message : 'The platform did not answer. Press again to try the same discard.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={band !== null} onOpenChange={(open) => !busy && onOpenChange(open)}>
      <DialogContent className="sm:max-w-md" data-testid="band-discard-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Ban className="w-5 h-5 text-destructive" />
            Discard {band ? bandDiscardTitle(band).toLowerCase() : 'band'}?
          </DialogTitle>
          <DialogDescription>
            {band?.name ? `Issued to ${band.name}. ` : ''}
            The band stops working at the gate straight away. {BAND_DISCARD_NO_REFUND}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <label className="text-sm font-medium text-muted-foreground" htmlFor="band-discard-reason">
            Reason (optional)
          </label>
          <Textarea
            id="band-discard-reason"
            value={reason}
            maxLength={200}
            placeholder="For example: issued twice by mistake"
            onChange={(e) => setReason(e.target.value)}
            data-testid="band-discard-reason"
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={busy} onClick={() => void confirm()} data-testid="band-discard-confirm">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ban className="w-4 h-4" />}
            Discard band
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
