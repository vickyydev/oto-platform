import { useState, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { printApi } from '@/api/platform';
import { cautionSentence, reprintCautions, type ReprintCaution } from '@/lib/printingState';

/**
 * SCRUM-1208 — A REPRINT ASKS FIRST.
 *
 * A reprint from History was accepted, and printed nothing, on a band printer
 * that had swallowed the sale's bands minutes before. Before a reprint goes to
 * a printer that is in a fault, or that has jobs still waiting, or jobs of the
 * last ten minutes it was sent and did not confirm, this window says so and
 * asks. With nothing to say — or with the platform not answering, which the
 * link banner already reports — the reprint goes at once, as it always has.
 */
export function useReprintGuard(stationId: string | null): {
  guard: (roles: readonly string[], proceed: () => void) => Promise<void>;
  dialog: ReactNode;
} {
  const [pending, setPending] = useState<{ cautions: ReprintCaution[]; proceed: () => void } | null>(null);

  const guard = async (roles: readonly string[], proceed: () => void): Promise<void> => {
    if (!stationId) {
      proceed();
      return;
    }
    let cautions: ReprintCaution[] = [];
    try {
      const { printers, jobs } = await printApi.stationPrinting(stationId);
      cautions = reprintCautions(printers, jobs, roles, new Date());
    } catch {
      // The read is a courtesy: a till that cannot make it reprints as before.
    }
    if (cautions.length === 0) {
      proceed();
      return;
    }
    setPending({ cautions, proceed });
  };

  const dialog = (
    <Dialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
      <DialogContent className="sm:max-w-md" data-testid="reprint-check">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-500" />
            Check the printer first
          </DialogTitle>
          <DialogDescription>
            Earlier prints may still come out, or may not have come out at all.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-1">
          {pending?.cautions.map((c) => (
            <div
              key={c.printer.deviceId}
              className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm"
            >
              <div className="font-medium">{cautionSentence(c)}</div>
              {c.fault && <div className="text-xs text-muted-foreground mt-0.5">{c.fault.check}</div>}
            </div>
          ))}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => setPending(null)}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              const p = pending;
              setPending(null);
              p?.proceed();
            }}
          >
            Reprint anyway
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { guard, dialog };
}
